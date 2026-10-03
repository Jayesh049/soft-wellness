"use client";

/**
 * Billing (patients): what is due, your invoices, paying through Stripe Checkout and the tips you
 * have given, in three layouts chosen by the theme:
 *   Nordic Morning — a header with the amount due in large light numerals, a row of figures,
 *                    then the list beside a white invoice "ticket", all on hairlines.
 *   Deep Harbor    — balance, tabs and list in the list pane; the open invoice in the detail pane.
 *   Sage Journal   — a page header, four small figure cards, then the list card and the invoice.
 * Same data and actions as the Soft Wellness version: GET /billing/invoices, /billing/tips and
 * /billing/summary when the section opens, POST /billing/verify when Stripe sends you back.
 * Pay follows what the server can take (components/platform/payments.ts): Stripe Checkout,
 * a "Test payment" dialog in sandbox mode (POST /billing/sandbox/complete; nothing is charged
 * and the invoice is labelled as a test), or a plain note that online payment is not available.
 * Manage payments opens the Stripe portal only when Stripe is the provider. These routes are for
 * patients only, so doctors are shown the way to Earnings instead of an error.
 * A VOID invoice (the doctor declined the visit) shows as Cancelled and is never payable; a
 * checkout answered { alreadyPaid }, or refused because the invoice is no longer due, refreshes
 * the list. /billing/summary refreshes the shared payments status, and a call refused with
 * "payments_unavailable" switches it off. Back from Stripe, /billing/verify is retried with
 * backoff and its failures never read as "not paid": Stripe has already reported the payment.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { platformApi, PlatformApiError, type Role } from "../platform-api";
import { useMinLoader } from "../../../lib/use-min-loader";
import { useTrackedLoading } from "../../../lib/loading-gate";
import { MIN_LOADER_MS, PANEL_LOADER_MIN_MS, sleep } from "../../../lib/min-loader";
import { usePtTheme } from "../pt/theme";
import { PtIcon } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { PtView, SageSprig, Tag } from "./common";
import { TestPaymentModal } from "./PtModals";
import {
  LONG_TOAST_MS,
  PAYMENTS_OFF,
  PAYMENT_CONFIRM_RETRY_MS,
  invoicePaymentNote,
  isFinalRefusal,
  isPaymentsUnavailable,
  isUnknownOutcome,
  usePayments,
  usePaymentsActions,
} from "../payments";

export type BillingViewProps = {
  active: boolean;
  /** ms: how long the message stays up (payment messages the person must not miss stay longer). */
  onToast: (msg: string, kind?: "ok" | "gold" | "err", ms?: number) => void;
  verifySessionId?: string | null;
  userName?: string;
  /** Billing is for patients; a doctor is pointed to Earnings. */
  role?: Role;
  onOpenEarnings?: () => void;
};

type InvoiceRow = {
  id: string;
  shortId: string;
  type: string;
  description: string;
  amount: number;
  currency: string;
  status: string;
  date: string;
  consultationId?: string | null;
  tipId?: string | null;
  doctorName?: string | null;
  doctorSpecialty?: string | null;
  /** Paid in sandbox mode: no money moved. */
  testPayment?: boolean;
};

type TipRow = {
  id: string;
  provider: string;
  amount: number;
  note: string;
  status: string;
  date: string;
  testPayment?: boolean;
};

type Summary = {
  total: number;
  amountDue: number;
  breakdown: { CONSULTATION: number; LAB: number; TIP: number };
  monthLabel: string;
  allUpToDate: boolean;
};

type BillTab = "invoices" | "tips";
type LineItem = { description: string; qty: number; rate: number; amount: number };
type Tone = "ok" | "warn" | "danger" | "line";

const money = (n: number) => "₹" + (n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

/* Back from Stripe Checkout with billing=success: Stripe has reported the payment, so none of these says "not paid". */
const STRIPE_CONFIRMING = "Payment received by Stripe, still confirming. Do not pay again; it will show in Billing shortly.";
const STRIPE_NOT_CONFIRMED =
  "Stripe reported the payment, but it is not confirmed yet. Do not pay again; it will show in Billing once it is confirmed.";
const STRIPE_SERVER_OFF = "Stripe reported the payment, but this server cannot confirm it right now. Do not pay again.";
/** /billing/verify answered invoice_void: Stripe has the payment, but the invoice was cancelled first, so it was not recorded as paid. */
const STRIPE_PAID_VOID =
  "Stripe reports this payment as paid, but the invoice had already been cancelled, so it was not recorded as paid here and it needs a refund. Keep your Stripe receipt. Do not pay again.";

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** VOID: the doctor declined the visit, so its invoice was cancelled and nothing is owed. */
function isCancelled(s: string) {
  const u = s.toUpperCase();
  return u === "CANCELLED" || u === "VOID";
}

function statusLabel(s: string) {
  const u = s.toUpperCase();
  if (u === "DUE" || u === "OVERDUE") return "Due";
  if (u === "PAID") return "Paid";
  if (isCancelled(u)) return "Cancelled";
  if (u === "PENDING") return "Pending";
  if (u === "CREATED") return "Not completed";
  return s;
}

function statusTone(s: string): Tone {
  const u = s.toUpperCase();
  if (u === "PAID") return "ok";
  if (isCancelled(u)) return "line";
  if (u === "FAILED") return "danger";
  return "warn";
}

function isPayable(s: string) {
  const u = s.toUpperCase();
  return u === "DUE" || u === "OVERDUE";
}

function deriveLineItems(inv: InvoiceRow): LineItem[] {
  const total = inv.amount || 0;
  const type = (inv.type || "").toUpperCase();
  const doctor = inv.doctorName?.trim();
  const specialty = inv.doctorSpecialty?.trim();
  const withDoctor = doctor
    ? specialty
      ? `Consultation with ${doctor} (${specialty})`
      : `Consultation with ${doctor}`
    : inv.description || "Consultation";
  if (type === "LAB") {
    return [
      {
        description: inv.description?.startsWith("Lab") ? inv.description : `Lab — ${inv.description || "Service"}`,
        qty: 1,
        rate: total,
        amount: total,
      },
    ];
  }
  if (type === "TIP") {
    return [{ description: doctor ? `Tip to ${doctor}` : inv.description || "Gratitude tip", qty: 1, rate: total, amount: total }];
  }
  return [{ description: withDoctor, qty: 1, rate: total, amount: total }];
}

/* ═══════════════════════ the model every layout reads ═══════════════════════ */

function useBillingModel({ active, onToast, verifySessionId, userName, role, onOpenEarnings }: BillingViewProps) {
  const uid = "bill" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const isDoctor = role === "doctor";
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [tips, setTips] = useState<TipRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const payments = usePayments();
  const paymentsActions = usePaymentsActions();
  // Sandbox mode: the invoice waits for the person to confirm a Test payment dialog.
  // unsure: a "Complete test payment" call failed without an answer (timeout, outage), so it may have been recorded.
  const [testPay, setTestPay] = useState<{ open: boolean; title: string; amount: number; busy: boolean; unsure: boolean; sessionId: string }>({
    open: false,
    title: "",
    amount: 0,
    busy: false,
    unsure: false,
    sessionId: "",
  });
  const [tab, setTab] = useState<BillTab>("invoices");
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(active && !isDoctor);
  const [redirecting, setRedirecting] = useState<string | null>(null);
  const [selectedInv, setSelectedInv] = useState<string | null>(null);
  const [selectedTip, setSelectedTip] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const verifiedSessionRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    try {
      setError(null);
      if (!opts?.silent && !hasLoadedRef.current) setPageLoading(true);
      const [inv, tip, sum] = await Promise.all([
        platformApi<{ invoices?: InvoiceRow[] }>("/billing/invoices"),
        platformApi<{ tips?: TipRow[] }>("/billing/tips"),
        platformApi<{ summary?: Summary; stripeConfigured?: boolean; payments?: unknown }>("/billing/summary"),
      ]);
      setInvoices(inv.invoices || []);
      setTips(tip.tips || []);
      setSummary(sum.summary || null);
      // The summary carries the same payments status as /billing/config: the newest answer wins.
      paymentsActions.fromReply(sum);
      hasLoadedRef.current = true;
    } catch (e) {
      setError((e as Error).message || "Could not load billing");
    } finally {
      setPageLoading(false);
    }
  }, [paymentsActions]);

  /**
   * Back from Stripe Checkout: confirm the session, then refresh. Stripe has already reported the
   * payment, so a failure here never means "not paid": no error tone, always "do not pay again".
   * A timeout, an outage (5xx) or a rate limit (429) is retried with backoff; the session id was
   * already taken off the URL, so this loop is the only place that still holds it. If every try
   * fails, Stripe's webhook settles the payment.
   */
  const confirmStripeReturn = useCallback(
    async (sessionId: string) => {
      const body = JSON.stringify({ sessionId });
      for (let attempt = 0; ; attempt += 1) {
        try {
          const data = await platformApi<{ kind?: string; status?: string }>("/billing/verify", { method: "POST", body });
          if (data.kind === "tip") onToast("Tip sent, thank you!", "gold");
          else onToast("Payment confirmed, thank you!", "ok");
          break;
        } catch (e) {
          if (paymentsActions.noteFailure(e)) {
            onToast(STRIPE_SERVER_OFF, "gold", LONG_TOAST_MS);
            break;
          }
          if (e instanceof PlatformApiError && e.code === "invoice_void") {
            onToast(STRIPE_PAID_VOID, "gold", LONG_TOAST_MS);
            break;
          }
          if (isFinalRefusal(e) || attempt >= PAYMENT_CONFIRM_RETRY_MS.length) {
            onToast(STRIPE_NOT_CONFIRMED, "gold", LONG_TOAST_MS);
            break;
          }
          if (attempt === 0) onToast(STRIPE_CONFIRMING, "gold", LONG_TOAST_MS);
          await sleep(PAYMENT_CONFIRM_RETRY_MS[attempt]);
        }
      }
      await load({ silent: true });
    },
    [load, onToast, paymentsActions]
  );

  useEffect(() => {
    if (!active || !verifySessionId || verifiedSessionRef.current === verifySessionId) return;
    verifiedSessionRef.current = verifySessionId;
    void confirmStripeReturn(verifySessionId);
  }, [active, verifySessionId, confirmStripeReturn]);

  useEffect(() => {
    if (active && !isDoctor) void load({ silent: hasLoadedRef.current });
  }, [active, isDoctor, load]);

  /* Keep an invoice (and a tip) open so the detail is never empty when there is something to show. */
  useEffect(() => {
    if (!active) return;
    if (!(selectedInv && invoices.some((i) => i.id === selectedInv))) setSelectedInv(invoices[0]?.id ?? null);
  }, [active, invoices, selectedInv]);
  useEffect(() => {
    if (!active) return;
    if (!(selectedTip && tips.some((t) => t.id === selectedTip))) setSelectedTip(tips[0]?.id ?? null);
  }, [active, tips, selectedTip]);

  /** A payment call failed: say so honestly, and refresh when the server says the invoice is no longer due. */
  const payFailed = (e: unknown, fallback: string) => {
    if (paymentsActions.noteFailure(e)) {
      onToast(`${invoicePaymentNote(PAYMENTS_OFF)} Nothing was charged.`, "gold");
      return;
    }
    // A cancelled invoice is not a fault: say so plainly.
    const cancelled = e instanceof PlatformApiError && e.code === "invoice_void";
    onToast((e as Error).message || fallback, cancelled ? "gold" : "err");
    // Any refusal a retry cannot change (4xx other than 408 and 429): checkout answers 400 invoice_void for a
    // cancelled invoice, 400 "not payable" for one paid elsewhere (another tab, a webhook), 409 from the test
    // payment. The list on screen is out of date, so show the current state.
    if (isFinalRefusal(e)) void load({ silent: true });
  };

  const pay = async (invoiceId: string) => {
    if (!payments.invoices) {
      onToast(invoicePaymentNote(payments), "gold");
      return;
    }
    if (busyId) return;
    setBusyId(invoiceId);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const data = await platformApi<{ url?: string; sandbox?: boolean; sessionId?: string; amount?: number; alreadyPaid?: boolean }>(
        "/billing/checkout",
        {
          method: "POST",
          body: JSON.stringify({
            invoiceId,
            successUrl: `${origin}/platform/billing?billing=success&session_id={CHECKOUT_SESSION_ID}&invoice=${invoiceId}`,
            cancelUrl: `${origin}/platform/billing?billing=cancel`,
          }),
        }
      );
      // Paid already (another tab, or a payment that settled late): nothing to open, just show it.
      if (data.alreadyPaid) {
        onToast("This invoice is already paid.", "ok");
        await load({ silent: true });
        return;
      }
      if (data.sandbox && data.sessionId) {
        const inv = invoices.find((i) => i.id === invoiceId);
        setTestPay({
          open: true,
          busy: false,
          unsure: false,
          sessionId: data.sessionId,
          amount: data.amount ?? inv?.amount ?? 0,
          title: inv ? `${inv.shortId}: ${inv.description}` : "Invoice",
        });
        return;
      }
      if (data.url) {
        setRedirecting("Opening secure checkout…");
        await sleep(MIN_LOADER_MS);
        window.location.href = data.url;
        return;
      }
      // Only the provider's own page takes a payment; an answer without one changed nothing.
      onToast("Checkout could not be started. Nothing was charged.", "err");
    } catch (e) {
      payFailed(e, "Checkout could not be started. Nothing was charged.");
    } finally {
      setBusyId(null);
    }
  };

  const completeTestPay = async () => {
    if (!testPay.sessionId || testPay.busy) return;
    setTestPay((t) => ({ ...t, busy: true }));
    try {
      await platformApi("/billing/sandbox/complete", { method: "POST", body: JSON.stringify({ sessionId: testPay.sessionId }) });
      setTestPay((t) => ({ ...t, open: false, busy: false }));
      onToast("Test payment recorded. No money moved.", "ok");
      await load();
    } catch (e) {
      // Payments switched off, or the invoice was settled or cancelled meanwhile: the dialog has nothing left to do.
      const settled = e instanceof PlatformApiError && e.status === 409;
      const unsure = isUnknownOutcome(e);
      setTestPay((t) => ({ ...t, busy: false, unsure: t.unsure || unsure, open: t.open && !settled && !isPaymentsUnavailable(e) }));
      if (unsure) onToast("The test payment could not be confirmed. Try again, or close this and check the invoice.", "err");
      else payFailed(e, "The test payment failed. The invoice is still due.");
    }
  };

  /** Closing the dialog: ignored while a call is in flight, and honest when an earlier call went unanswered. */
  const cancelTestPay = () => {
    if (testPay.busy) return;
    setTestPay((t) => ({ ...t, open: false }));
    if (testPay.unsure) {
      onToast("Test payment closed. If it went through, the invoice shows as paid. No money moved.", "gold");
      void load({ silent: true });
      return;
    }
    onToast("Test payment cancelled. The invoice is still due.", "gold");
  };

  const openPortal = async () => {
    // The portal is Stripe's; with any other provider (or none) there is nothing to manage online.
    if (payments.provider !== "stripe") {
      onToast(invoicePaymentNote(payments), "gold");
      return;
    }
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const data = await platformApi<{ url?: string }>("/billing/portal", {
        method: "POST",
        body: JSON.stringify({ returnUrl: `${origin}/platform/billing` }),
      });
      if (data.url) {
        setRedirecting("Opening billing portal…");
        await sleep(MIN_LOADER_MS);
        window.location.href = data.url;
      } else onToast("Could not open billing portal", "err");
    } catch (e) {
      if (paymentsActions.noteFailure(e)) onToast(invoicePaymentNote(PAYMENTS_OFF), "gold");
      else onToast((e as Error).message || "Billing portal unavailable", "err");
    }
  };

  const firstDue = invoices.find((i) => isPayable(i.status)) || null;

  /** Pay the next invoice that is due (one at a time), or open the portal when nothing is due. */
  const primaryPay = () => {
    if (firstDue) {
      setTab("invoices");
      setSelectedInv(firstDue.id);
      void pay(firstDue.id);
      return;
    }
    void openPortal();
  };

  const pickTab = (next: BillTab) => {
    setTab(next);
    setQ("");
  };

  const filteredInvoices = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return invoices;
    return invoices.filter(
      (inv) =>
        inv.shortId.toLowerCase().includes(qq) ||
        inv.description.toLowerCase().includes(qq) ||
        inv.status.toLowerCase().includes(qq) ||
        (inv.doctorName || "").toLowerCase().includes(qq)
    );
  }, [invoices, q]);

  const filteredTips = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return tips;
    return tips.filter((t) => t.provider.toLowerCase().includes(qq) || (t.note || "").toLowerCase().includes(qq));
  }, [tips, q]);

  const amountDue = summary?.amountDue || 0;
  const loadingFirst = pageLoading && !summary && !error;
  const showPageLoader = useMinLoader(active && loadingFirst, PANEL_LOADER_MIN_MS);
  useTrackedLoading(active && (Boolean(redirecting) || loadingFirst));

  return {
    uid,
    isDoctor,
    onOpenEarnings,
    loading: showPageLoader,
    error,
    retry: () => void load(),
    redirecting,
    summary,
    amountDue,
    paidThisMonth: summary?.total || 0,
    monthLabel: summary?.monthLabel || "This month",
    allUpToDate: Boolean(summary?.allUpToDate ?? amountDue === 0),
    invoices,
    tips,
    tab,
    pickTab,
    q,
    setQ,
    filteredInvoices,
    filteredTips,
    selectedInvoice: invoices.find((i) => i.id === selectedInv) || null,
    selectedTip: tips.find((t) => t.id === selectedTip) || null,
    pickInvoice: setSelectedInv,
    pickTip: setSelectedTip,
    busyId,
    pay: (id: string) => void pay(id),
    canPay: payments.invoices,
    secureLine: invoicePaymentNote(payments),
    primaryPay,
    // The button pays one invoice, so it names that invoice's amount, never the total due.
    // Until the server has said what it can take, the button neither offers nor refuses a payment.
    // "Nothing due" only after billing loaded without an error and the server's amount due is 0.
    primaryLabel: firstDue
      ? !payments.loaded
        ? "Checking payment options…"
        : payments.invoices
          ? `Pay next invoice (${money(firstDue.amount)})`
          : "Online payment not available"
      : payments.provider === "stripe"
        ? "Manage payments"
        : error
          ? "Billing not loaded"
          : !summary
            ? "Loading billing…"
            : amountDue === 0
              ? "Nothing due"
              : "Manage payments",
    primaryDisabled: firstDue ? !payments.invoices : payments.provider !== "stripe",
    /** The server has said it cannot take tips (false while the status is still loading). */
    tipsOff: payments.loaded && !payments.tips,
    testPay,
    completeTestPay: () => void completeTestPay(),
    cancelTestPay,
    billedTo: userName?.trim() || "Patient",
  };
}

type M = ReturnType<typeof useBillingModel>;

export function BillingView(props: BillingViewProps) {
  const { theme } = usePtTheme();
  const m = useBillingModel(props);
  return (
    <PtView active={props.active} label="Billing" className={`pt-billing pt-billing--${theme}`}>
      {theme === "harbor" ? <HarborBilling m={m} /> : theme === "sage" ? <SageBilling m={m} /> : <NordicBilling m={m} />}
      <TestPaymentModal state={m.testPay} onClose={m.cancelTestPay} onConfirm={m.completeTestPay} />
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

const LIST_FOOT = "Showing invoices linked to your bookings and tips only.";
const NO_INVOICES = "No invoices yet for your account. When a doctor accepts a visit you booked, its invoice appears here.";
const NO_TIPS = "No tips yet. You can send one from a visit chat or a doctor's reply on the board.";
const TIPS_OFF = "Tips are not available yet.";

/** A sandbox payment (or an old unconfirmed one): no money moved, so the row says so. */
function TestTag({ on }: { on?: boolean }) {
  return on ? <Tag tone="line">Test payment</Tag> : null;
}

function LoadError({ m }: { m: M }) {
  if (!m.error) return null;
  return (
    <div className="bill-error" role="alert">
      <PtIcon name="alert" size={17} />
      <span>{m.error}</span>
      <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={m.retry}>
        Retry
      </button>
    </div>
  );
}

function Redirecting({ m }: { m: M }) {
  if (!m.redirecting) return null;
  return (
    <p className="bill-redirect" role="status">
      <span className="bill-spin" aria-hidden />
      {m.redirecting}
    </p>
  );
}

function PrimaryPay({ m, className = "pt-btn pt-btn--primary" }: { m: M; className?: string }) {
  return (
    <button type="button" className={className} onClick={m.primaryPay} disabled={m.primaryDisabled || Boolean(m.busyId) || Boolean(m.redirecting)}>
      <PtIcon name={m.amountDue > 0 ? "card" : "wallet"} size={16} />
      {m.primaryLabel}
    </button>
  );
}

function Tabs({ m, className = "" }: { m: M; className?: string }) {
  return (
    <div className={`pt-seg bill-tabs ${className}`.trim()} role="group" aria-label="Show">
      <button type="button" aria-pressed={m.tab === "invoices"} onClick={() => m.pickTab("invoices")}>
        Invoices
        {m.invoices.length ? <span className="bill-tabs__n">{m.invoices.length}</span> : null}
      </button>
      <button type="button" aria-pressed={m.tab === "tips"} onClick={() => m.pickTab("tips")}>
        Tips
        {m.tips.length ? <span className="bill-tabs__n">{m.tips.length}</span> : null}
      </button>
    </div>
  );
}

function Search({ m, className = "" }: { m: M; className?: string }) {
  const id = `${m.uid}-q`;
  const label = m.tab === "invoices" ? "Search invoices" : "Search tips";
  return (
    <div className={`bill-search ${className}`.trim()}>
      <label htmlFor={id} className="pt-sr">
        {label}
      </label>
      <span className="bill-search__ico" aria-hidden>
        <PtIcon name="search" size={16} />
      </span>
      <input
        id={id}
        className="bill-search__input"
        type="search"
        placeholder={`${label}…`}
        value={m.q}
        onChange={(e) => m.setQ(e.target.value)}
      />
    </div>
  );
}

/** Loading, empty and no-match states of whichever list is showing. */
function ListState({ m }: { m: M }) {
  if (m.loading) {
    return (
      <p className="bill-state" role="status">
        {m.tab === "invoices" ? "Loading invoices…" : "Loading tips…"}
      </p>
    );
  }
  const all = m.tab === "invoices" ? m.invoices.length : m.tips.length;
  const shown = m.tab === "invoices" ? m.filteredInvoices.length : m.filteredTips.length;
  if (all === 0 && !m.error) {
    return <p className="bill-state">{m.tab === "invoices" ? NO_INVOICES : m.tipsOff ? TIPS_OFF : NO_TIPS}</p>;
  }
  if (all > 0 && shown === 0) {
    return (
      <div className="bill-state bill-state--empty">
        <p>Nothing matches “{m.q.trim()}”.</p>
        <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => m.setQ("")}>
          Clear search
        </button>
      </div>
    );
  }
  return null;
}

function invoiceLine(inv: InvoiceRow) {
  return inv.doctorName ? `${inv.doctorName} · ${formatDate(inv.date)}` : formatDate(inv.date);
}

function Brand({ variant }: { variant: "nordic" | "harbor" | "sage" }) {
  if (variant === "harbor") {
    return (
      <span className="bill-brand bill-brand--harbor">
        <span className="bill-brand__mark" aria-hidden>
          <PtIcon name="pulse" size={16} strokeWidth={2.2} />
        </span>
        <span>
          <strong>Agents Assemble</strong>
          <small>Doctors &amp; Patients</small>
        </span>
      </span>
    );
  }
  if (variant === "sage") {
    return (
      <span className="bill-brand bill-brand--sage">
        <span className="bill-brand__mark" aria-hidden>
          <PtIcon name="leaf" size={18} />
        </span>
        <span>
          <strong>Soft Wellness</strong>
          <small>by Agents Assemble</small>
        </span>
      </span>
    );
  }
  return (
    <span className="bill-brand bill-brand--nordic">
      <strong>
        agents<span>.</span>assemble
      </strong>
      <small>Doctors &amp; Patients</small>
    </span>
  );
}

/** The invoice itself: who, what, how much, and Pay when it is due. */
function InvoiceDoc({ m, inv, variant, className = "" }: { m: M; inv: InvoiceRow; variant: "nordic" | "harbor" | "sage"; className?: string }) {
  const items = deriveLineItems(inv);
  const paid = inv.status.toUpperCase() === "PAID";
  const payable = isPayable(inv.status);
  const busy = m.busyId === inv.id;
  const hid = `${m.uid}-doc-${variant}`;
  return (
    <article className={`bill-doc ${className}`.trim()} aria-labelledby={hid}>
      {paid ? (
        <span className="bill-stamp" aria-hidden>
          Paid
        </span>
      ) : null}
      <header className="bill-doc__head">
        <Brand variant={variant} />
        <div className="bill-doc__id">
          <span className="bill-doc__kicker">Invoice</span>
          <h2 className="bill-doc__no" id={hid}>
            {inv.shortId}
          </h2>
          <span className="bill-doc__date">Issued {formatDate(inv.date)}</span>
          <Tag tone={statusTone(inv.status)}>{statusLabel(inv.status)}</Tag>
          {inv.testPayment ? <Tag tone="line">Test payment</Tag> : null}
        </div>
      </header>
      <dl className="bill-doc__parties">
        <div>
          <dt>Billed to</dt>
          <dd>{m.billedTo}, Patient</dd>
        </div>
        {inv.doctorName ? (
          <div>
            <dt>Care with</dt>
            <dd>
              {inv.doctorName}
              {inv.doctorSpecialty ? ` · ${inv.doctorSpecialty}` : ""}
            </dd>
          </div>
        ) : null}
      </dl>
      <div className="bill-table__wrap">
        <table className="bill-table">
          <caption className="pt-sr">Invoice items</caption>
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col">Qty</th>
              <th scope="col">Rate</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((row) => (
              <tr key={row.description}>
                <td>{row.description}</td>
                <td>{row.qty}</td>
                <td>{money(row.rate)}</td>
                <td>{money(row.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={3}>
                Total
              </th>
              <td>{money(inv.amount)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <footer className="bill-doc__foot">
        <p className="bill-doc__thanks">Thank you for trusting us. We&apos;re here for your wellness journey.</p>
        {isCancelled(inv.status) ? <p className="bill-secure">This visit was declined, so this invoice was cancelled. Nothing is owed.</p> : null}
        {payable ? (
          <div className="bill-doc__pay">
            <button
              type="button"
              className="pt-btn pt-btn--primary"
              disabled={!m.canPay || busy || Boolean(m.redirecting)}
              onClick={() => m.pay(inv.id)}
            >
              <PtIcon name="lock" size={15} />
              {busy ? "Opening…" : `Pay ${money(inv.amount)}`}
            </button>
            <p className="bill-secure">{m.secureLine}</p>
          </div>
        ) : null}
      </footer>
    </article>
  );
}

function TipDoc({ m, t, className = "" }: { m: M; t: TipRow; className?: string }) {
  const hid = `${m.uid}-tip`;
  return (
    <article className={`bill-tip ${className}`.trim()} aria-labelledby={hid}>
      <span className="bill-doc__kicker">Tip</span>
      <h2 className="bill-tip__who" id={hid}>
        {t.provider || "Care team"}
      </h2>
      <p className="bill-tip__date">
        {formatDate(t.date)}
        {t.status ? (
          <>
            {" "}
            <Tag tone={statusTone(t.status)}>{statusLabel(t.status)}</Tag>
            {t.testPayment ? (
              <>
                {" "}
                <Tag tone="line">Test payment</Tag>
              </>
            ) : null}
          </>
        ) : null}
      </p>
      <p className="bill-tip__amt">{money(t.amount)}</p>
      <p className="bill-tip__note">{t.note || "No note attached."}</p>
    </article>
  );
}

/** What the open item area shows: the invoice or tip, or a short hint. */
function Detail({ m, variant, docClass }: { m: M; variant: "nordic" | "harbor" | "sage"; docClass?: string }) {
  if (m.loading) return null;
  if (m.tab === "invoices") {
    return m.selectedInvoice ? (
      <InvoiceDoc m={m} inv={m.selectedInvoice} variant={variant} className={docClass} />
    ) : m.invoices.length ? (
      <p className="bill-none">Select an invoice to review or pay.</p>
    ) : null;
  }
  return m.selectedTip ? (
    <TipDoc m={m} t={m.selectedTip} className={docClass} />
  ) : m.tips.length ? (
    <p className="bill-none">Select a tip to see the details.</p>
  ) : null;
}

/** Doctors: Billing holds patients' invoices; their own money is under Earnings. */
function DoctorNote({ m, className = "" }: { m: M; className?: string }) {
  return (
    <div className={`bill-doctor ${className}`.trim()}>
      <p>Billing is where patients see and pay their invoices. As a doctor, the tips you receive are under Earnings.</p>
      {m.onOpenEarnings ? (
        <button type="button" className="pt-btn pt-btn--primary" onClick={m.onOpenEarnings}>
          <PtIcon name="wallet" size={16} />
          Open earnings
        </button>
      ) : null}
    </div>
  );
}

type Figure = { k: string; label: string; value: string; note?: string; tone?: "due" | "ok" };

function figuresOf(m: M): Figure[] {
  return [
    m.amountDue > 0
      ? { k: "due", label: "Due now", value: money(m.amountDue), tone: "due" }
      : { k: "due", label: "Due now", value: money(0), note: "All up to date", tone: "ok" },
    { k: "paid", label: `Paid in ${m.monthLabel}`, value: money(m.paidThisMonth) },
    { k: "inv", label: "Invoices", value: String(m.invoices.length) },
    { k: "tips", label: "Tips given", value: String(m.tips.length) },
  ];
}

function InvoiceRows({ m, rowClass, children }: { m: M; rowClass: string; children: (inv: InvoiceRow) => ReactNode }) {
  return (
    <ul className="bill-rows">
      {m.filteredInvoices.map((inv) => (
        <li key={inv.id}>
          <button
            type="button"
            className={rowClass}
            aria-current={m.selectedInvoice?.id === inv.id ? "true" : undefined}
            onClick={() => m.pickInvoice(inv.id)}
          >
            {children(inv)}
          </button>
        </li>
      ))}
    </ul>
  );
}

function TipRows({ m, rowClass, children }: { m: M; rowClass: string; children: (t: TipRow) => ReactNode }) {
  return (
    <ul className="bill-rows">
      {m.filteredTips.map((t) => (
        <li key={t.id}>
          <button type="button" className={rowClass} aria-current={m.selectedTip?.id === t.id ? "true" : undefined} onClick={() => m.pickTip(t.id)}>
            {children(t)}
          </button>
        </li>
      ))}
    </ul>
  );
}

const showList = (m: M) => !m.loading && (m.tab === "invoices" ? m.filteredInvoices.length > 0 : m.filteredTips.length > 0);

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicBilling({ m }: { m: M }) {
  if (m.isDoctor) {
    return (
      <div className="ptn-wrap nbill">
        <header className="nbill-head">
          <div>
            <p className="pt-kicker">Payments</p>
            <h1 className="nbill-title">Billing</h1>
          </div>
        </header>
        <DoctorNote m={m} className="nbill-doctor" />
      </div>
    );
  }
  return (
    <div className="ptn-wrap nbill">
      <header className="nbill-head">
        <div className="nbill-head__text">
          <p className="pt-kicker">Payments</p>
          <h1 className="nbill-title">Billing</h1>
          <p className="nbill-sub">Invoices, payments and tips in one place.</p>
        </div>
        <div className="nbill-head__side">
          <PrimaryPay m={m} />
          <p className="nbill-secure">
            <PtIcon name="lock" size={14} />
            {m.secureLine}
          </p>
        </div>
      </header>
      <Redirecting m={m} />
      <LoadError m={m} />

      {!m.loading && m.summary ? (
        <dl className="nbill-figs">
          {figuresOf(m).map((f) => (
            <div key={f.k} className={`nbill-fig${f.tone ? ` nbill-fig--${f.tone}` : ""}`}>
              <dt>{f.label}</dt>
              <dd className="bill-fig__v">{f.value}</dd>
              {f.note ? <dd className="bill-fig__note">{f.note}</dd> : null}
            </div>
          ))}
        </dl>
      ) : null}

      <div className="nbill-cols">
        <section className="nbill-list" aria-labelledby={`${m.uid}-n-list`} aria-busy={m.loading || undefined}>
          <h2 className="pt-sr" id={`${m.uid}-n-list`}>
            {m.tab === "invoices" ? "Invoices" : "Tips"}
          </h2>
          <Tabs m={m} className="nbill-tabs" />
          {(m.tab === "invoices" ? m.invoices.length : m.tips.length) > 0 ? <Search m={m} className="nbill-search" /> : null}
          <ListState m={m} />
          {showList(m) && m.tab === "invoices" ? (
            <InvoiceRows m={m} rowClass="nbill-row">
              {(inv) => (
                <>
                  <span className="nbill-row__main">
                    <strong>{inv.shortId}</strong>
                    <span>{invoiceLine(inv)}</span>
                  </span>
                  <span className="nbill-row__side">
                    <b>{m.busyId === inv.id ? "…" : money(inv.amount)}</b>
                    <Tag tone={statusTone(inv.status)}>{statusLabel(inv.status)}</Tag>
                    <TestTag on={inv.testPayment} />
                  </span>
                </>
              )}
            </InvoiceRows>
          ) : null}
          {showList(m) && m.tab === "tips" ? (
            <TipRows m={m} rowClass="nbill-row">
              {(t) => (
                <>
                  <span className="nbill-row__main">
                    <strong>{t.provider || "Care team"}</strong>
                    <span>{formatDate(t.date)}</span>
                  </span>
                  <span className="nbill-row__side">
                    <b>{money(t.amount)}</b>
                    <TestTag on={t.testPayment} />
                  </span>
                </>
              )}
            </TipRows>
          ) : null}
          {m.tab === "invoices" && m.filteredInvoices.length > 0 && !m.loading ? <p className="bill-foot">{LIST_FOOT}</p> : null}
        </section>

        <section className="nbill-detail" aria-label={m.tab === "invoices" ? "Open invoice" : "Open tip"}>
          <Detail m={m} variant="nordic" docClass="nbill-ticket" />
        </section>
      </div>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborBilling({ m }: { m: M }) {
  if (m.isDoctor) {
    return (
      <div className="pth-detail hbill-solo">
        <PtBar crumbs={["Billing"]} />
        <div className="pth-body">
          <h1 className="pt-h1">Billing</h1>
          <section className="pt-card" aria-label="Billing for doctors">
            <DoctorNote m={m} />
          </section>
        </div>
      </div>
    );
  }
  const crumb =
    m.tab === "invoices" ? (m.selectedInvoice ? m.selectedInvoice.shortId : "Invoices") : m.selectedTip ? m.selectedTip.provider || "Tip" : "Tips";
  return (
    <div className="pth-split hbill">
      <div className="pth-list">
        <div className="pth-list__head">
          <p className="hbill-kicker">Payments</p>
          <h1 className="pt-h1">Billing</h1>
          <p className="hbill-sub">Invoices, payments and tips in one place.</p>
          {!m.loading && m.summary ? (
            <div className={`hbill-balance${m.amountDue > 0 ? " is-due" : ""}`}>
              <p className="hbill-balance__label">{m.amountDue > 0 ? "Due now" : "All up to date"}</p>
              <p className="hbill-balance__amt">{money(m.amountDue)}</p>
              <p className="hbill-balance__month">
                Paid in {m.monthLabel}: {money(m.paidThisMonth)}
              </p>
              <PrimaryPay m={m} className="pt-btn pt-btn--primary pt-btn--block" />
            </div>
          ) : null}
          <Tabs m={m} className="hbill-tabs" />
          {(m.tab === "invoices" ? m.invoices.length : m.tips.length) > 0 ? <Search m={m} className="hbill-search" /> : null}
        </div>
        <div className="pth-group" aria-busy={m.loading || undefined}>
          <h2>{m.tab === "invoices" ? "Invoices" : "Tips given"}</h2>
          <ListState m={m} />
          {showList(m) && m.tab === "invoices" ? (
            <InvoiceRows m={m} rowClass="pth-row hbill-row">
              {(inv) => (
                <>
                  <span className={`pth-ico pth-ico--${isPayable(inv.status) ? "warn" : "ok"}`} aria-hidden>
                    <PtIcon name="receipt" size={16} />
                  </span>
                  <span className="pth-row__body">
                    <span className="pth-row__top">
                      <strong>{inv.shortId}</strong>
                      <b>{m.busyId === inv.id ? "…" : money(inv.amount)}</b>
                    </span>
                    <span className="hbill-row__sub">{invoiceLine(inv)}</span>
                    <Tag tone={statusTone(inv.status)}>{statusLabel(inv.status)}</Tag>
                    {inv.testPayment ? " " : null}
                    <TestTag on={inv.testPayment} />
                  </span>
                </>
              )}
            </InvoiceRows>
          ) : null}
          {showList(m) && m.tab === "tips" ? (
            <TipRows m={m} rowClass="pth-row hbill-row">
              {(t) => (
                <>
                  <span className="pth-ico pth-ico--info" aria-hidden>
                    <PtIcon name="gift" size={16} />
                  </span>
                  <span className="pth-row__body">
                    <span className="pth-row__top">
                      <strong>{t.provider || "Care team"}</strong>
                      <b>{money(t.amount)}</b>
                    </span>
                    <span className="hbill-row__sub">{formatDate(t.date)}</span>
                    <TestTag on={t.testPayment} />
                  </span>
                </>
              )}
            </TipRows>
          ) : null}
        </div>
        <p className="pth-list__foot hbill-foot">
          <PtIcon name="lock" size={13} /> {m.secureLine}
          {m.tab === "invoices" && m.invoices.length ? (
            <>
              <br />
              {LIST_FOOT}
            </>
          ) : null}
        </p>
      </div>

      <div className="pth-detail">
        <PtBar crumbs={["Billing", crumb]} />
        <div className="pth-body hbill-body">
          <Redirecting m={m} />
          <LoadError m={m} />
          <Detail m={m} variant="harbor" docClass="pt-card hbill-doc" />
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageBilling({ m }: { m: M }) {
  const head = (
    <header className="sbill-head">
      <span className="sbill-head__ico" aria-hidden>
        <PtIcon name="receipt" size={22} strokeWidth={1.7} />
      </span>
      <div>
        <h1 className="sbill-title">Billing</h1>
        <p className="sbill-sub">Invoices, payments and tips in one place.</p>
      </div>
    </header>
  );
  if (m.isDoctor) {
    return (
      <div className="sbill">
        {head}
        <section className="sbill-card" aria-label="Billing for doctors">
          <DoctorNote m={m} />
        </section>
      </div>
    );
  }
  const tints = ["butter", "sage", "sky", "blush"];
  return (
    <div className="sbill">
      <div className="sbill-bar">
        {head}
        <div className="sbill-bar__pay">
          <PrimaryPay m={m} />
          <p className="sbill-secure">
            <PtIcon name="lock" size={14} />
            {m.secureLine}
          </p>
        </div>
      </div>
      <Redirecting m={m} />
      <LoadError m={m} />

      {!m.loading && m.summary ? (
        <dl className="sbill-figs">
          {figuresOf(m).map((f, i) => (
            <div key={f.k} className={`sbill-fig sbill-fig--${tints[i]}`}>
              <dt>{f.label}</dt>
              <dd className="bill-fig__v">{f.value}</dd>
              {f.note ? <dd className="bill-fig__note">{f.note}</dd> : null}
            </div>
          ))}
        </dl>
      ) : null}

      <div className="sbill-grid">
        <section className="sbill-card sbill-list" aria-labelledby={`${m.uid}-s-list`} aria-busy={m.loading || undefined}>
          <div className="sbill-list__head">
            <h2 className="sbill-h2" id={`${m.uid}-s-list`}>
              {m.tab === "invoices" ? "Your invoices" : "Tips you gave"}
            </h2>
            <Tabs m={m} />
          </div>
          {(m.tab === "invoices" ? m.invoices.length : m.tips.length) > 0 ? <Search m={m} className="sbill-search" /> : null}
          <ListState m={m} />
          {showList(m) && m.tab === "invoices" ? (
            <InvoiceRows m={m} rowClass="sbill-row">
              {(inv) => (
                <>
                  <span className={`sbill-ico sbill-ico--${isPayable(inv.status) ? "butter" : "sage"}`} aria-hidden>
                    <PtIcon name="receipt" size={18} />
                  </span>
                  <span className="sbill-row__text">
                    <strong>{inv.shortId}</strong>
                    <span>{invoiceLine(inv)}</span>
                  </span>
                  <span className="sbill-row__side">
                    <b>{m.busyId === inv.id ? "…" : money(inv.amount)}</b>
                    <Tag tone={statusTone(inv.status)}>{statusLabel(inv.status)}</Tag>
                    <TestTag on={inv.testPayment} />
                  </span>
                </>
              )}
            </InvoiceRows>
          ) : null}
          {showList(m) && m.tab === "tips" ? (
            <TipRows m={m} rowClass="sbill-row">
              {(t) => (
                <>
                  <span className="sbill-ico sbill-ico--blush" aria-hidden>
                    <PtIcon name="gift" size={18} />
                  </span>
                  <span className="sbill-row__text">
                    <strong>{t.provider || "Care team"}</strong>
                    <span>{formatDate(t.date)}</span>
                  </span>
                  <span className="sbill-row__side">
                    <b>{money(t.amount)}</b>
                    <TestTag on={t.testPayment} />
                  </span>
                </>
              )}
            </TipRows>
          ) : null}
          {m.tab === "invoices" && m.filteredInvoices.length > 0 && !m.loading ? <p className="bill-foot">{LIST_FOOT}</p> : null}
        </section>

        <section className="sbill-card sbill-detail" aria-label={m.tab === "invoices" ? "Open invoice" : "Open tip"}>
          <Detail m={m} variant="sage" />
          <SageSprig className="sbill-sprig" />
        </section>
      </div>
    </div>
  );
}
