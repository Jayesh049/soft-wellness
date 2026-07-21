"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { platformApi } from "./platform-api";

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

const money = (n: number) =>
  "₹" + (n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const PAGE_SIZE = 8;

function monthRangeLabel() {
  const start = new Date();
  start.setDate(1);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return `${fmt(start)} – ${fmt(end)}`;
}

export function SoftBilling({
  active,
  onToast,
}: {
  active: boolean;
  onToast: (msg: string, kind?: "ok" | "gold" | "err") => void;
}) {
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [tips, setTips] = useState<TipRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedInv, setSelectedInv] = useState<string | null>(null);
  const [showAllTips, setShowAllTips] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [inv, tip, sum] = await Promise.all([
        platformApi<{ invoices?: InvoiceRow[] }>("/billing/invoices"),
        platformApi<{ tips?: TipRow[] }>("/billing/tips"),
        platformApi<{ summary?: Summary }>("/billing/summary"),
      ]);
      setInvoices(inv.invoices || []);
      setTips(tip.tips || []);
      setSummary(sum.summary || null);
    } catch (e) {
      setError((e as Error).message || "Could not load billing");
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const pay = async (invoiceId: string) => {
    setBusyId(invoiceId);
    try {
      const data = await platformApi<{
        simulated?: boolean;
        url?: string;
      }>("/billing/checkout", {
        method: "POST",
        body: JSON.stringify({ invoiceId }),
      });
      if (data.simulated) {
        onToast("Payment recorded (simulated — add Stripe keys for live checkout).", "ok");
        await load();
      } else if (data.url) {
        window.location.href = data.url;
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

  const filtered = useMemo(() => {
    return invoices.filter((inv) => {
      if (filter === "all") return true;
      return inv.status.toLowerCase() === filter;
    });
  }, [invoices, filter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pageRows = filtered.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);
  const tipRows = showAllTips ? tips : tips.slice(0, 4);

  const b = summary?.breakdown || { CONSULTATION: 0, LAB: 0, TIP: 0 };
  const total = Math.max(summary?.total || 0, 1);
  const pct = (n: number) => Math.round((n / total) * 100);

  const details = useMemo(() => {
    const types = [
      { key: "CONSULTATION", label: "Consultation", icon: "steth" },
      { key: "LAB", label: "Lab", icon: "lab" },
      { key: "TIP", label: "Tips", icon: "heart" },
    ] as const;
    return types.map((t) => {
      const rows = invoices.filter((i) => i.type === t.key && i.status === "PAID");
      const amount = b[t.key];
      const latest = rows[0]?.date;
      return {
        ...t,
        count: rows.length,
        amount,
        date: latest
          ? new Date(latest).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })
          : "—",
        rows,
      };
    });
  }, [invoices, b]);

  const downloadStatement = () => {
    const payload = {
      month: summary?.monthLabel || monthRangeLabel(),
      total: summary?.total || 0,
      breakdown: b,
      invoices: invoices.filter((i) => i.status === "PAID"),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `soft-wellness-statement-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast("Statement downloaded", "ok");
  };

  const statusLabel = (s: string) => {
    const u = s.toUpperCase();
    if (u === "DUE" || u === "OVERDUE") return "Overdue";
    if (u === "PAID") return "Paid";
    if (u === "CANCELLED") return "Cancelled";
    return s;
  };

  const statusClass = (s: string) => {
    const u = s.toUpperCase();
    if (u === "PAID") return "paid";
    if (u === "CANCELLED") return "cancelled";
    return "overdue";
  };

  const donutCirc = 2 * Math.PI * 15.5;
  const cPct = pct(b.CONSULTATION);
  const lPct = pct(b.LAB);
  const tPct = pct(b.TIP);

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-bill-page">
        {/* Statement summary (mockup) */}
        <header className="sw-stmt-head">
          <div>
            <h1>Statement summary</h1>
            <p>Here&apos;s a summary of your account activity.</p>
          </div>
          <div className="sw-stmt-actions">
            <button type="button" className="sw-stmt-btn" onClick={downloadStatement}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path d="M12 4v12M7 12l5 5 5-5M5 20h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Download statement
            </button>
            <button type="button" className="sw-stmt-btn range">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                <rect x="4" y="5" width="16" height="15" rx="2" stroke="currentColor" strokeWidth="1.6" />
                <path d="M8 3v4M16 3v4M4 10h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              {monthRangeLabel()}
              <span aria-hidden>▾</span>
            </button>
          </div>
        </header>

        {error && <p className="sw-err">{error}</p>}

        <section className="sw-stmt-summary-card">
          <div className="sw-stmt-left">
            <span className="sw-stmt-lbl">This month ({monthRangeLabel()})</span>
            <strong className="sw-stmt-total">{money(summary?.total || 0)}</strong>
            <span className={`sw-stmt-badge${summary?.allUpToDate ? " ok" : ""}`}>
              {summary?.allUpToDate ? (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M8 12.5l2.5 2.5L16 9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                  All payments up to date
                </>
              ) : (
                <>Amount due {money(summary?.amountDue || 0)}</>
              )}
            </span>
            <div className="sw-stmt-leaf" aria-hidden />
          </div>
          <div className="sw-stmt-right">
            <h3>Monthly spend breakdown</h3>
            <div className="sw-stmt-break-row">
              <div className="sw-stmt-donut" aria-hidden>
                <svg viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="#E8EDE4" strokeWidth="4" />
                  <circle
                    cx="18"
                    cy="18"
                    r="15.5"
                    fill="none"
                    stroke="#2D5A43"
                    strokeWidth="4"
                    strokeDasharray={`${(cPct / 100) * donutCirc} ${donutCirc}`}
                    strokeDashoffset="0"
                    transform="rotate(-90 18 18)"
                  />
                  <circle
                    cx="18"
                    cy="18"
                    r="15.5"
                    fill="none"
                    stroke="#8FA392"
                    strokeWidth="4"
                    strokeDasharray={`${(lPct / 100) * donutCirc} ${donutCirc}`}
                    strokeDashoffset={`${-((cPct / 100) * donutCirc)}`}
                    transform="rotate(-90 18 18)"
                  />
                  <circle
                    cx="18"
                    cy="18"
                    r="15.5"
                    fill="none"
                    stroke="#D4C4A8"
                    strokeWidth="4"
                    strokeDasharray={`${(tPct / 100) * donutCirc} ${donutCirc}`}
                    strokeDashoffset={`${-((cPct + lPct) / 100) * donutCirc}`}
                    transform="rotate(-90 18 18)"
                  />
                </svg>
              </div>
              <ul className="sw-stmt-legend">
                <li>
                  <i className="c" />
                  <span>Consultation</span>
                  <strong>
                    {money(b.CONSULTATION)} <em>{cPct}%</em>
                  </strong>
                </li>
                <li>
                  <i className="l" />
                  <span>Lab</span>
                  <strong>
                    {money(b.LAB)} <em>{lPct}%</em>
                  </strong>
                </li>
                <li>
                  <i className="t" />
                  <span>Tips</span>
                  <strong>
                    {money(b.TIP)} <em>{tPct}%</em>
                  </strong>
                </li>
              </ul>
            </div>
            <button
              type="button"
              className="sw-stmt-link"
              onClick={() => {
                setExpandAll(true);
                setExpanded({ CONSULTATION: true, LAB: true, TIP: true });
              }}
            >
              View category details ›
            </button>
          </div>
        </section>

        <section className="sw-stmt-details-card">
          <div className="sw-stmt-details-h">
            <h3>Statement details</h3>
            <button
              type="button"
              className="sw-stmt-expand"
              onClick={() => {
                const next = !expandAll;
                setExpandAll(next);
                setExpanded(
                  next
                    ? { CONSULTATION: true, LAB: true, TIP: true }
                    : { CONSULTATION: false, LAB: false, TIP: false }
                );
              }}
            >
              {expandAll ? "Collapse all" : "Expand all"} ▾
            </button>
          </div>
          <div className="sw-stmt-rows">
            {details.map((d) => {
              const open = expanded[d.key];
              return (
                <div key={d.key} className="sw-stmt-row-wrap">
                  <button
                    type="button"
                    className="sw-stmt-row"
                    onClick={() => setExpanded((p) => ({ ...p, [d.key]: !p[d.key] }))}
                  >
                    <span className={`sw-stmt-row-ico ${d.icon}`} aria-hidden>
                      {d.icon === "steth" ? "🩺" : d.icon === "lab" ? "🧪" : "♡"}
                    </span>
                    <div className="sw-stmt-row-main">
                      <strong>{d.label}</strong>
                      <span>
                        {d.count} {d.key === "TIP" ? (d.count === 1 ? "payment" : "payments") : d.count === 1 ? "charge" : "charges"}
                        {" · "}
                        {d.date}
                      </span>
                    </div>
                    <strong className="sw-stmt-row-amt">{money(d.amount)}</strong>
                    <span className="sw-stmt-chev">{open ? "▴" : "▾"}</span>
                  </button>
                  {open && d.rows.length > 0 && (
                    <ul className="sw-stmt-sub">
                      {d.rows.slice(0, 5).map((r) => (
                        <li key={r.id}>
                          <span>{r.description}</span>
                          <span>{money(r.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
          <div className="sw-stmt-total-row">
            <span>Total spent</span>
            <strong>{money(summary?.total || 0)}</strong>
          </div>
        </section>

        <div className="sw-stmt-footbar">
          <span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
              <path d="M12 3l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-3z" stroke="currentColor" strokeWidth="1.6" />
            </svg>
            Your payments are secure and your information is always protected.
          </span>
          <button type="button" className="sw-stmt-learn" onClick={() => onToast("Pay due invoices below with Stripe Checkout.", "gold")}>
            Learn more about billing ↗
          </button>
        </div>

        {/* Invoices + payment + tips (existing) */}
        <header className="sw-bill-page-head sw-bill-pay-section">
          <div className="sw-bill-title-block">
            <span className="sw-bill-leaf" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path
                  d="M12 21c0-8 6-12 10-14-1 8-5 12-10 14C7 19 3 15 2 7c4 2 10 6 10 14z"
                  fill="currentColor"
                  opacity="0.9"
                />
              </svg>
            </span>
            <div>
              <h1>Pay &amp; invoices</h1>
              <p>View your invoices, payment methods, and tips history.</p>
            </div>
          </div>
          <button type="button" className="sw-bill-help" onClick={() => onToast("Billing help is available in Settings.", "gold")}>
            <span aria-hidden>?</span>
            Get help
          </button>
        </header>

        <div className="sw-bill-layout">
          <section className="sw-bill-card sw-bill-invoices">
            <div className="sw-bill-card-h">
              <h3>Invoices</h3>
              <div className="sw-bill-filter">
                <select
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">All Status</option>
                  <option value="paid">Paid</option>
                  <option value="due">Due</option>
                  <option value="overdue">Overdue</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>

            <div className="sw-bill-table">
              <div className="sw-bill-tr head">
                <span>Invoice</span>
                <span>Date</span>
                <span>Description</span>
                <span>Amount</span>
                <span>Status</span>
                <span />
              </div>
              {pageRows.length === 0 ? (
                <p className="sw-muted sw-bill-empty">No invoices yet.</p>
              ) : (
                pageRows.map((inv) => (
                  <button
                    type="button"
                    className={`sw-bill-tr row${selectedInv === inv.id ? " on" : ""}`}
                    key={inv.id}
                    onClick={() => {
                      setSelectedInv(inv.id);
                      if (inv.status === "DUE" || inv.status === "OVERDUE") void pay(inv.id);
                    }}
                  >
                    <span className="id">{inv.shortId}</span>
                    <span>
                      {new Date(inv.date).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </span>
                    <span className="desc">{inv.description}</span>
                    <span className="amt">{money(inv.amount)}</span>
                    <span>
                      <em className={`sw-pill ${statusClass(inv.status)}`}>
                        {busyId === inv.id ? "…" : statusLabel(inv.status)}
                      </em>
                    </span>
                    <span className="chev" aria-hidden>
                      ›
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="sw-bill-pager">
              <div className="sw-bill-pages">
                <button type="button" disabled={pageSafe <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Previous page">
                  ‹
                </button>
                {Array.from({ length: Math.min(3, totalPages) }, (_, i) => i + 1).map((n) => (
                  <button type="button" key={n} className={pageSafe === n ? "on" : ""} onClick={() => setPage(n)}>
                    {n}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={pageSafe >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                >
                  ›
                </button>
              </div>
              <span className="sw-bill-showing">
                Showing {(pageSafe - 1) * PAGE_SIZE + (pageRows.length ? 1 : 0)}–
                {(pageSafe - 1) * PAGE_SIZE + pageRows.length} of {filtered.length}
              </span>
            </div>
          </section>

          <div className="sw-bill-side">
            <section className="sw-bill-card sw-bill-pay">
              <div className="sw-bill-side-h">
                <span className="sw-bill-ico" aria-hidden>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <rect x="2" y="5" width="20" height="14" rx="2" stroke="currentColor" strokeWidth="1.6" />
                    <path d="M2 10h20" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </span>
                <div>
                  <h3>Payment Method</h3>
                  <p>Manage your saved payment method.</p>
                </div>
              </div>

              <div className="sw-bill-visa">
                <div className="sw-bill-visa-top">
                  <span className="sw-visa-logo">VISA</span>
                  <button type="button" className="sw-bill-more" aria-label="More">
                    ⋮
                  </button>
                </div>
                <div className="sw-bill-visa-main">
                  <strong>
                    Visa ending in 4242 <em className="sw-default">Default</em>
                  </strong>
                  <span>Expires 04/28</span>
                </div>
              </div>

              <button
                type="button"
                className="sw-bill-add"
                onClick={() => {
                  const due = invoices.find((i) => i.status === "DUE" || i.status === "OVERDUE");
                  if (due) void pay(due.id);
                  else onToast("No due invoice — Stripe Checkout opens when you pay an invoice.", "gold");
                }}
              >
                + Add payment method
              </button>
              <p className="sw-bill-secure">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <rect x="5" y="11" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="1.6" />
                  <path d="M8 11V8a4 4 0 118 0v3" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                Your payment information is secure and encrypted.
              </p>
            </section>

            <section className="sw-bill-card sw-bill-tips-card">
              <div className="sw-bill-side-h">
                <span className="sw-bill-ico heart" aria-hidden>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M12 20s-7-4.5-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.5-7 10-7 10z"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <div>
                  <h3>Tips History</h3>
                  <p>Gratuities you&apos;ve shared with your care team.</p>
                </div>
              </div>

              {tipRows.length === 0 ? (
                <p className="sw-muted">No tips sent yet.</p>
              ) : (
                <div className="sw-bill-tips-table">
                  <div className="sw-bill-tips-tr head">
                    <span>Date</span>
                    <span>Provider</span>
                    <span>Amount</span>
                    <span>Note</span>
                  </div>
                  {tipRows.map((t) => (
                    <div className="sw-bill-tips-tr" key={t.id}>
                      <span>
                        {new Date(t.date).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                      <span>{t.provider}</span>
                      <span>{money(t.amount)}</span>
                      <span className="note">{t.note || "—"}</span>
                    </div>
                  ))}
                </div>
              )}
              {tips.length > 4 && (
                <button type="button" className="sw-bill-view-all" onClick={() => setShowAllTips((v) => !v)}>
                  {showAllTips ? "Show less" : "View all tips"}
                </button>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
