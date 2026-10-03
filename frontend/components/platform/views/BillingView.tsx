"use client";

/**
 * Billing (patients): what is due, your invoices, paying through Stripe Checkout and the tips you
 * have given, in three layouts chosen by the theme:
 *   Nordic Morning — a header with the amount due in large light numerals, a row of figures,
 *                    then the list beside a white invoice "ticket", all on hairlines.
 *   Deep Harbor    — balance, tabs and list in the list pane; the open invoice in the detail pane.
 *   Sage Journal   — a page header, four small figure cards, then the list card and the invoice.
 * Same data and actions as the Soft Wellness version: GET /billing/invoices, /billing/tips and
 * /billing/summary when the section opens, POST /billing/verify when Stripe sends you back,
 * Pay opens Stripe Checkout (POST /billing/checkout) and Manage payments the Stripe portal
 * (POST /billing/portal). These routes are for patients only, so doctors are shown the way to
 * Earnings instead of an error.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { platformApi, type Role } from "../platform-api";
import { useMinLoader } from "../../../lib/use-min-loader";
import { useTrackedLoading } from "../../../lib/loading-gate";
import { MIN_LOADER_MS, PANEL_LOADER_MIN_MS, sleep } from "../../../lib/min-loader";
import { usePtTheme } from "../pt/theme";
import { PtIcon } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { PtView, SageSprig, Tag } from "./common";

export type BillingViewProps = {
  active: boolean;
  onToast: (msg: string, kind?: "ok" | "gold" | "err") => void;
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
};

type TipRow = {
  id: string;
  provider: string;
  amount: number;
  note: string;
  status: string;
  date: string;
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

function formatDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function statusLabel(s: string) {
  const u = s.toUpperCase();
  if (u === "DUE" || u === "OVERDUE") return "Due";
  if (u === "PAID") return "Paid";
  if (u === "CANCELLED") return "Cancelled";
  if (u === "PENDING") return "Pending";
  return s;
}

function statusTone(s: string): Tone {
  const u = s.toUpperCase();
  if (u === "PAID") return "ok";
  if (u === "CANCELLED") return "line";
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
  const [stripeLive, setStripeLive] = useState(false);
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
        platformApi<{ summary?: Summary; stripeConfigured?: boolean }>("/billing/summary"),
      ]);
      setInvoices(inv.invoices || []);
      setTips(tip.tips || []);
      setSummary(sum.summary || null);
      setStripeLive(Boolean(sum.stripeConfigured));
      hasLoadedRef.current = true;
    } catch (e) {
      setError((e as Error).message || "Could not load billing");
    } finally {
      setPageLoading(false);
    }
  }, []);

  /* Back from Stripe Checkout: confirm the session once, then refresh. */
  useEffect(() => {
    if (!active || !verifySessionId || verifiedSessionRef.current === verifySessionId) return;
    verifiedSessionRef.current = verifySessionId;
    void (async () => {
      try {
        const data = await platformApi<{ kind?: string; status?: string }>("/billing/verify", {
          method: "POST",
          body: JSON.stringify({ sessionId: verifySessionId }),
        });
        if (data.kind === "tip") onToast("Tip sent — thank you!", "gold");
        else onToast("Payment confirmed — thank you!", "ok");
        await load();
      } catch (e) {
        onToast((e as Error).message || "Could not confirm payment", "err");
      }
    })();
  }, [active, verifySessionId, load, onToast]);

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

  const pay = async (invoiceId: string) => {
    setBusyId(invoiceId);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const data = await platformApi<{ simulated?: boolean; url?: string }>("/billing/checkout", {
        method: "POST",
        body: JSON.stringify({
          invoiceId,
          successUrl: `${origin}/platform/billing?billing=success&session_id={CHECKOUT_SESSION_ID}&invoice=${invoiceId}`,
          cancelUrl: `${origin}/platform/billing?billing=cancel`,
        }),
      });
      if (data.simulated) {
        onToast("Payment recorded in demo mode — no card was charged.", "ok");
        await load();
      } else if (data.url) {
        setRedirecting("Opening secure checkout…");
        await sleep(MIN_LOADER_MS);
        window.location.href = data.url;
        return;
      } else {
        onToast("Checkout started", "ok");
        await load();
      }
    } catch (e) {
      onToast((e as Error).message || "Payment failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const openPortal = async () => {
    if (!stripeLive) {
      const due = invoices.find((i) => isPayable(i.status));
      if (due) void pay(due.id);
      else onToast("Managing payments online isn't available yet.", "gold");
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
      onToast((e as Error).message || "Billing portal unavailable", "err");
    }
  };

  /** Pay what is due (the first payable invoice), or open the portal when nothing is due. */
  const primaryPay = () => {
    const due = invoices.find((i) => isPayable(i.status));
    if (due) {
      setTab("invoices");
      setSelectedInv(due.id);
      void pay(due.id);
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
    primaryPay,
    primaryLabel: amountDue > 0 ? `Pay ${money(amountDue)}` : "Manage payments",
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
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

const SECURE_LINE = "Payments secured by Stripe Checkout.";
const LIST_FOOT = "Showing invoices linked to your bookings and tips only.";
const NO_INVOICES = "No invoices yet for your account. Book a visit with a doctor and the fee will appear here for you to pay.";
const NO_TIPS = "No tips yet. You can tip from Care Team after a visit.";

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
    <button type="button" className={className} onClick={m.primaryPay} disabled={Boolean(m.busyId) || Boolean(m.redirecting)}>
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
  if (all === 0 && !m.error) return <p className="bill-state">{m.tab === "invoices" ? NO_INVOICES : NO_TIPS}</p>;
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
        {payable ? (
          <div className="bill-doc__pay">
            <button type="button" className="pt-btn pt-btn--primary" disabled={busy || Boolean(m.redirecting)} onClick={() => m.pay(inv.id)}>
              <PtIcon name="lock" size={15} />
              {busy ? "Opening…" : `Pay ${money(inv.amount)}`}
            </button>
            <p className="bill-secure">Secure payments powered by Stripe.</p>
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
            {SECURE_LINE}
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
                  </span>
                </>
              )}
            </TipRows>
          ) : null}
        </div>
        <p className="pth-list__foot hbill-foot">
          <PtIcon name="lock" size={13} /> {SECURE_LINE}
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
            {SECURE_LINE}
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
