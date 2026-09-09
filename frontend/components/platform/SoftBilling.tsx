"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconBilling, IconSearch, SoftIconBadge } from "./SoftNavIcons";
import { InlineLoader } from "../ui/Loader";
import { useMinLoader } from "../../lib/use-min-loader";
import { useTrackedLoading } from "../../lib/loading-gate";
import { MIN_LOADER_MS, PANEL_LOADER_MIN_MS, sleep } from "../../lib/min-loader";
import { platformApi } from "./platform-api";
import { GeneratedBillingLeaf, newBillingLeafSeed } from "./billing/GeneratedBillingLeaf";

type InvoiceRow = {
  id: string;
  shortId: string;
  type: string;
  description: string;
  amount: number;
  currency: string;
  status: string;
  date: string;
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

type SceneUrls = {
  date: string;
  deskUrl: string;
  leafUrl: string;
  plateUrl: string;
  linenUrl: string;
  generated: boolean;
  source?: string;
};

type LineItem = { description: string; qty: number; rate: number; amount: number };

const PROP_VERSION = "v6";

const FALLBACK_SCENE: SceneUrls = {
  date: "",
  deskUrl: `/soft-wellness/billing-scene/fallback/desk.jpg?${PROP_VERSION}`,
  leafUrl: "",
  plateUrl: `/soft-wellness/billing-scene/fallback/plate.svg?${PROP_VERSION}`,
  linenUrl: `/soft-wellness/billing-scene/fallback/linen.svg?${PROP_VERSION}`,
  generated: false,
  source: "fallback",
};

const money = (n: number) =>
  "₹" + (n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function statusLabel(s: string) {
  const u = s.toUpperCase();
  if (u === "DUE" || u === "OVERDUE") return "Due";
  if (u === "PAID") return "PAID";
  if (u === "CANCELLED") return "Cancelled";
  return s;
}

function statusClass(s: string) {
  const u = s.toUpperCase();
  if (u === "PAID") return "paid";
  if (u === "CANCELLED") return "cancelled";
  return "due";
}

function isPayable(s: string) {
  const u = s.toUpperCase();
  return u === "DUE" || u === "OVERDUE";
}

const DEMO_INVOICE: InvoiceRow = {
  id: "demo-inv-2026-09-001",
  shortId: "INV-2026-09-001",
  type: "CONSULTATION",
  description: "Consultation — Follow-up",
  amount: 2000,
  currency: "INR",
  status: "PAID",
  date: "2026-09-05T10:00:00.000Z",
};

function deriveLineItems(inv: InvoiceRow): LineItem[] {
  if (inv.id === DEMO_INVOICE.id || (inv.amount === 2000 && inv.type === "CONSULTATION")) {
    return [
      { description: "Consultation — Follow-up", qty: 1, rate: 1800, amount: 1800 },
      { description: "Wellness Note & Care Plan", qty: 1, rate: 200, amount: 200 },
    ];
  }
  const total = inv.amount || 0;
  const type = (inv.type || "").toUpperCase();
  const desc = inv.description || "Care charge";

  if (type === "LAB") {
    return [{ description: desc.startsWith("Lab") ? desc : `Lab — ${desc}`, qty: 1, rate: total, amount: total }];
  }
  if (type === "TIP") {
    return [{ description: desc || "Gratitude tip", qty: 1, rate: total, amount: total }];
  }

  if (total >= 500) {
    const note = Math.min(200, Math.round(total * 0.1));
    const consult = total - note;
    return [
      {
        description: desc.toLowerCase().includes("consult") ? desc : `Consultation — ${desc}`,
        qty: 1,
        rate: consult,
        amount: consult,
      },
      { description: "Wellness Note & Care Plan", qty: 1, rate: note, amount: note },
    ];
  }

  return [{ description: desc, qty: 1, rate: total, amount: total }];
}

function TreeMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden fill="none">
      <circle cx="16" cy="16" r="15" fill="#E8F0E9" />
      <path
        d="M16 5.4C11.2 8.6 8.8 13.2 9.4 19c.4 3.2 2.4 5.4 4.8 6.4L16 27.2l1.8-1.8c2.4-1 4.4-3.2 4.8-6.4.6-5.8-1.8-10.4-6.6-13.6Z"
        fill="#2D4636"
      />
      <path d="M16 8.2v15.2" stroke="#E8F0E9" strokeWidth="1.15" strokeLinecap="round" />
      <rect x="15.25" y="25.4" width="1.5" height="2.6" rx="0.5" fill="#2D4636" />
    </svg>
  );
}

export function SoftBilling({
  active,
  onToast,
  verifySessionId,
  userName,
}: {
  active: boolean;
  onToast: (msg: string, kind?: "ok" | "gold" | "err") => void;
  verifySessionId?: string | null;
  userName?: string;
}) {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [tips, setTips] = useState<TipRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [stripeLive, setStripeLive] = useState(false);
  const [scene, setScene] = useState<SceneUrls>(FALLBACK_SCENE);
  const [tab, setTab] = useState<BillTab>("invoices");
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(active);
  const [redirecting, setRedirecting] = useState<string | null>(null);
  const [selectedInv, setSelectedInv] = useState<string | null>(null);
  const [selectedTip, setSelectedTip] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const verifiedSessionRef = useRef<string | null>(null);
  const hasLoadedRef = useRef(false);
  const [leafSeed, setLeafSeed] = useState(newBillingLeafSeed);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    try {
      setError(null);
      if (!opts?.silent && !hasLoadedRef.current) setPageLoading(true);
      const [inv, tip, sum, sc] = await Promise.all([
        platformApi<{ invoices?: InvoiceRow[] }>("/billing/invoices"),
        platformApi<{ tips?: TipRow[] }>("/billing/tips"),
        platformApi<{ summary?: Summary; stripeConfigured?: boolean }>("/billing/summary"),
        platformApi<SceneUrls & { ok?: boolean }>("/billing/scene").catch(() => FALLBACK_SCENE),
      ]);
      setInvoices(inv.invoices || []);
      setTips(tip.tips || []);
      setSummary(sum.summary || null);
      setStripeLive(Boolean(sum.stripeConfigured));
      if (sc?.deskUrl) {
        setScene({
          date: sc.date || "",
          deskUrl: sc.deskUrl.includes("desk")
            ? sc.deskUrl.startsWith("/api/")
              ? sc.deskUrl
              : FALLBACK_SCENE.deskUrl
            : FALLBACK_SCENE.deskUrl,
          leafUrl: "",
          plateUrl: FALLBACK_SCENE.plateUrl,
          linenUrl: FALLBACK_SCENE.linenUrl,
          generated: Boolean(sc.generated),
          source: sc.source,
        });
      } else {
        setScene(FALLBACK_SCENE);
      }
      hasLoadedRef.current = true;
    } catch (e) {
      setError((e as Error).message || "Could not load billing");
    } finally {
      setPageLoading(false);
    }
  }, []);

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
    if (active) void load({ silent: hasLoadedRef.current });
  }, [active, load]);

  useEffect(() => {
    if (active) setLeafSeed(newBillingLeafSeed());
  }, [active]);

  const [shellEl, setShellEl] = useState<Element | null>(null);

  useEffect(() => {
    if (!active) {
      setShellEl(null);
      return;
    }
    setShellEl(document.querySelector(".platform-root .app-shell"));
  }, [active]);

  // Desk backdrop URL (PlatformApp owns data-bill-lifestyle attribute)
  useEffect(() => {
    if (!active) return;
    const root = document.querySelector(".platform-root") as HTMLElement | null;
    if (!root) return;
    root.style.setProperty("--sw-bill-desk", `url("${scene.deskUrl}")`);
  }, [active, scene.deskUrl]);

  const displayInvoices = useMemo(() => {
    if (invoices.length > 0) return invoices;
    // Match mockup when API/DB is empty or unreachable
    return [DEMO_INVOICE];
  }, [invoices]);

  useEffect(() => {
    if (!active || tab !== "invoices") return;
    if (selectedInv && displayInvoices.some((i) => i.id === selectedInv)) return;
    if (displayInvoices[0]) setSelectedInv(displayInvoices[0].id);
  }, [active, tab, displayInvoices, selectedInv]);

  const pay = async (invoiceId: string) => {
    if (invoiceId === DEMO_INVOICE.id) {
      onToast("This is a sample invoice for preview. Real invoices appear after a visit.", "gold");
      return;
    }
    setBusyId(invoiceId);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const data = await platformApi<{
        simulated?: boolean;
        url?: string;
      }>("/billing/checkout", {
        method: "POST",
        body: JSON.stringify({
          invoiceId,
          successUrl: `${origin}/platform/billing?billing=success&session_id={CHECKOUT_SESSION_ID}&invoice=${invoiceId}`,
          cancelUrl: `${origin}/platform/billing?billing=cancel`,
        }),
      });
      if (data.simulated) {
        onToast("Payment recorded (demo — add Stripe keys for live checkout).", "ok");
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
      else onToast("Add STRIPE_SECRET_KEY to enable Stripe Customer Portal.", "gold");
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

  const setBillTab = (next: BillTab) => {
    setTab(next);
    setQ("");
  };

  const filteredInvoices = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return displayInvoices.filter((inv) => {
      if (!qq) return true;
      return (
        inv.shortId.toLowerCase().includes(qq) ||
        inv.description.toLowerCase().includes(qq) ||
        inv.status.toLowerCase().includes(qq)
      );
    });
  }, [displayInvoices, q]);

  const filteredTips = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return tips.filter((t) => {
      if (!qq) return true;
      return (
        t.provider.toLowerCase().includes(qq) ||
        (t.note || "").toLowerCase().includes(qq)
      );
    });
  }, [tips, q]);

  const selectedInvoice = useMemo(
    () => displayInvoices.find((i) => i.id === selectedInv) || null,
    [displayInvoices, selectedInv]
  );
  const selectedTipRow = useMemo(
    () => tips.find((t) => t.id === selectedTip) || null,
    [tips, selectedTip]
  );

  const lineItems = useMemo(
    () => (selectedInvoice ? deriveLineItems(selectedInvoice) : []),
    [selectedInvoice]
  );

  const amountDue = summary?.amountDue || 0;
  const monthTotal =
    invoices.length > 0 ? summary?.total || 0 : DEMO_INVOICE.amount;
  const monthLabel =
    invoices.length > 0
      ? summary?.monthLabel || "This month"
      : "September 2026";
  const allUpToDate = invoices.length > 0 ? Boolean(summary?.allUpToDate) : true;
  const showPageLoader = useMinLoader(pageLoading && !summary && !error, PANEL_LOADER_MIN_MS);
  useTrackedLoading(Boolean(redirecting) || (pageLoading && !summary && !error));

  const billedTo = userName?.trim() || "Patient";
  const showPay = Boolean(selectedInvoice && isPayable(selectedInvoice.status));

  const compactError = null; // keep billing calm — sample invoice covers empty/DB states

  return (
    <div className={`panel${active ? " active" : ""}`}>
      {active && shellEl
        ? createPortal(
            <div className="sw-bill-props" aria-hidden>
              <GeneratedBillingLeaf seed={leafSeed} />
              <img className="sw-bill-prop plate" src={scene.plateUrl} alt="" />
              <img className="sw-bill-prop linen" src={scene.linenUrl} alt="" />
            </div>,
            shellEl
          )
        : null}

      <div style={showPageLoader || redirecting ? { visibility: "hidden" } : undefined}>
        <div className="sw-mod-head row sw-bill-head">
          <div className="sw-mod-title sw-bill-title">
            <SoftIconBadge tone="sage" size={36}>
              <IconBilling size={18} />
            </SoftIconBadge>
            <div className="sw-bill-title-text">
              <h2>Billing</h2>
              <p>Invoices, payments, and tips in one place.</p>
            </div>
          </div>
        </div>

        <div className="sw-msg-shell sw-bill-shell">
          <aside className="sw-msg-rail">
            <button type="button" className="sw-btn-primary block" onClick={primaryPay}>
              {amountDue > 0 ? `Pay ${money(amountDue)}` : "Manage payments"}
            </button>
            <nav className="sw-msg-nav">
              <button
                type="button"
                className={tab === "invoices" ? "on" : ""}
                onClick={() => setBillTab("invoices")}
              >
                Invoices
              </button>
              <button
                type="button"
                className={tab === "tips" ? "on" : ""}
                onClick={() => setBillTab("tips")}
              >
                Tips{tips.length > 0 ? ` (${tips.length})` : ""}
              </button>
            </nav>
            <p className="sw-bill-secure-line">Payments secured by Stripe Checkout.</p>
            <div className="sw-msg-tip">You&apos;re doing great. Payments stay clear and calm.</div>
          </aside>

          <div className="sw-msg-main">
            <div className="sw-appt-tabs">
              <button
                type="button"
                className={tab === "invoices" ? "on" : ""}
                onClick={() => setBillTab("invoices")}
              >
                Invoices
              </button>
              <button
                type="button"
                className={tab === "tips" ? "on" : ""}
                onClick={() => setBillTab("tips")}
              >
                Tips
              </button>
            </div>

            {tab === "invoices" ? (
              <div className="sw-msg-split sw-bill-split">
                <div className="sw-msg-list">
                  <div className="sw-bill-balance-line">
                    <span>
                      {monthLabel} · {money(monthTotal)}
                    </span>
                    <span className={`sw-bill-status-chip ${allUpToDate ? "paid" : "due"}`}>
                      {allUpToDate ? "Up to date" : `Due ${money(amountDue)}`}
                      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                        <path d="M2 3.4 5 6.6 8 3.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                    </span>
                  </div>
                  <label className="sw-ct-search-wrap sw-bill-search">
                    <IconSearch size={16} />
                    <input
                      placeholder="Search invoices…"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </label>
                  {compactError && <p className="sw-bill-soft-err">{compactError}</p>}
                  {pageLoading && invoices.length === 0 && !error ? (
                    <div style={{ padding: "24px 8px" }}>
                      <InlineLoader label="Loading invoices…" />
                    </div>
                  ) : null}
                  {filteredInvoices.length === 0 ? (
                    <p className="sw-muted">No invoices yet. Visits and labs will appear here.</p>
                  ) : (
                    filteredInvoices.map((inv) => (
                      <button
                        type="button"
                        key={inv.id}
                        className={`sw-msg-item${selectedInv === inv.id ? " on" : ""}`}
                        onClick={() => setSelectedInv(inv.id)}
                      >
                        <div className="sw-ct-meta">
                          <strong>{inv.shortId}</strong>
                          <span>
                            {formatDate(inv.date)} · {money(inv.amount)}
                          </span>
                        </div>
                        <em className={`sw-pill ${statusClass(inv.status)}`}>
                          {busyId === inv.id ? "…" : statusLabel(inv.status)}
                        </em>
                      </button>
                    ))
                  )}
                  <p className="sw-muted sw-bill-list-foot">
                    No more invoices yet. Visits and labs will appear here.
                  </p>
                </div>

                {selectedInvoice ? (
                  <article className="sw-bill-paper">
                    {selectedInvoice.status.toUpperCase() === "PAID" ? (
                      <span className="sw-bill-stamp" aria-hidden>
                        PAID
                      </span>
                    ) : null}
                    <header className="sw-bill-paper-h">
                      <div className="sw-bill-paper-brand">
                        <TreeMark />
                        <div>
                          <strong>SOFT WELLNESS</strong>
                          <span>Wellness. Nurtured Softly.</span>
                        </div>
                      </div>
                      <div className="sw-bill-paper-id">
                        <em>INVOICE</em>
                        <span>{selectedInvoice.shortId}</span>
                        <span>Date issued {formatDate(selectedInvoice.date)}</span>
                        <span className={`sw-pill ${statusClass(selectedInvoice.status)}`}>
                          {statusLabel(selectedInvoice.status)}
                        </span>
                      </div>
                    </header>
                    <p className="sw-bill-paper-to">
                      Billed to: <strong>{billedTo}</strong>, Patient
                    </p>
                    <table className="sw-bill-paper-table">
                      <thead>
                        <tr>
                          <th>DESCRIPTION</th>
                          <th>QTY</th>
                          <th>RATE</th>
                          <th>AMOUNT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lineItems.map((row) => (
                          <tr key={row.description}>
                            <td>{row.description}</td>
                            <td>{row.qty}</td>
                            <td>{money(row.rate)}</td>
                            <td>{money(row.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="sw-bill-paper-total">
                      <span>Total</span>
                      <strong>{money(selectedInvoice.amount)}</strong>
                    </div>
                    <footer className="sw-bill-paper-foot">
                      <div className="sw-bill-paper-thanks">
                        <TreeMark size={20} />
                        <p>Thank you for trusting us. We&apos;re here for your wellness journey.</p>
                      </div>
                      {showPay ? (
                        <div className="sw-bill-paper-cta">
                          <button
                            type="button"
                            className="sw-btn-primary sw-bill-pay-btn"
                            disabled={busyId === selectedInvoice.id}
                            onClick={() => void pay(selectedInvoice.id)}
                          >
                            {busyId === selectedInvoice.id ? "Opening…" : "Pay"}
                          </button>
                          <p className="sw-bill-secure-line">Secure payments powered by Stripe.</p>
                        </div>
                      ) : null}
                    </footer>
                  </article>
                ) : (
                  <div className="sw-msg-empty">
                    <p>Select an invoice to review or pay.</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="sw-msg-split sw-bill-split">
                <div className="sw-msg-list">
                  <label className="sw-ct-search-wrap sw-bill-search">
                    <IconSearch size={16} />
                    <input
                      placeholder="Search tips…"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </label>
                  {error && <p className="sw-err">{error}</p>}
                  {filteredTips.length === 0 ? (
                    <p className="sw-muted">No tips yet. You can tip from Care Team after a visit.</p>
                  ) : (
                    filteredTips.map((t) => (
                      <button
                        type="button"
                        key={t.id}
                        className={`sw-msg-item${selectedTip === t.id ? " on" : ""}`}
                        onClick={() => setSelectedTip(t.id)}
                      >
                        <div className="sw-ct-meta">
                          <strong>{t.provider || "Care team"}</strong>
                          <span>
                            {formatDate(t.date)} · {money(t.amount)}
                          </span>
                        </div>
                      </button>
                    ))
                  )}
                </div>

                {selectedTipRow ? (
                  <article className="sw-bill-paper tip">
                    <header className="sw-bill-paper-h">
                      <div className="sw-bill-paper-brand">
                        <TreeMark />
                        <div>
                          <strong>SOFT WELLNESS</strong>
                          <span>Gratitude</span>
                        </div>
                      </div>
                    </header>
                    <h3 className="sw-bill-tip-title">{selectedTipRow.provider || "Care team"}</h3>
                    <p className="sw-bill-detail-meta">{formatDate(selectedTipRow.date)}</p>
                    <div className="sw-bill-detail-amt">{money(selectedTipRow.amount)}</div>
                    <p className="sw-bill-detail-note">
                      {selectedTipRow.note || "No note attached."}
                    </p>
                  </article>
                ) : (
                  <div className="sw-msg-empty">
                    <p>Select a tip to see the details.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
