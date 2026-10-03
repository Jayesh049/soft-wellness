"use client";

/**
 * Earnings (doctors): the tips patients have sent, in three layouts chosen by the theme:
 *   Nordic Morning — a header, four figures in large light numerals, then the recent tips on hairlines.
 *   Deep Harbor    — the figures in the list pane, the recent tips in the detail pane.
 *   Sage Journal   — a page header, four small figure cards and a card with the recent tips.
 * Same data as before, all loaded by PlatformApp: the totals from GET /earnings (paid tips) and the
 * list from GET /tips/received. Consultation fees are not part of these figures, and the page says so.
 * The four figures count real payments only; test tips (sandbox, no money moved) are counted on a
 * separate line and tagged "Test payment" in the list.
 */
import { useId } from "react";
import type { ReceivedTip } from "../platform-api";
import type { EarningsAgg } from "./types";
import { usePayments } from "../payments";
import { usePtTheme } from "../pt/theme";
import { PtIcon, type PtIconName } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { rupees } from "../pt/format";
import { Avatar, PtView, SageSprig, Tag } from "./common";

export type EarningsViewProps = {
  active: boolean;
  tips: ReceivedTip[];
  error: string | null;
  agg: EarningsAgg | null;
};

/** The list rows can carry more than the declared type (an id, the date or a time string). */
type TipLine = ReceivedTip & { id?: string; date?: string; time?: string; initials?: string };

const FEES_NOTE = "These figures count paid tips only, not test payments. Consultation fees are not included here.";

function whenOf(t: TipLine): string {
  const raw = t.date || t.time;
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** "After consultation" or the patient's note; "Tip" when there is none. */
function noteOf(t: TipLine): string {
  const n = (t.type || "").trim();
  return n && n.toLowerCase() !== "tip" ? n : "";
}

type Figure = { k: string; label: string; value: string; icon: PtIconName };

function figuresOf(agg: EarningsAgg | null): Figure[] {
  return [
    { k: "total", label: "Total in tips", value: agg ? rupees(agg.total) : "—", icon: "wallet" },
    { k: "month", label: "This month", value: agg ? rupees(agg.thisMonth) : "—", icon: "calendar" },
    { k: "count", label: "Tips received", value: agg ? String(agg.count) : "—", icon: "gift" },
    { k: "avg", label: "Average tip", value: agg ? rupees(agg.avg) : "—", icon: "trendingUp" },
  ];
}

export function EarningsView(props: EarningsViewProps) {
  const { theme } = usePtTheme();
  return (
    <PtView active={props.active} label="Earnings" className={`pt-earnings pt-earnings--${theme}`}>
      {theme === "harbor" ? <HarborEarnings {...props} /> : theme === "sage" ? <SageEarnings {...props} /> : <NordicEarnings {...props} />}
    </PtView>
  );
}

/** Test tips (sandbox, no money moved), counted apart from the real figures; nothing when there are none. */
function TestTipsLine({ agg, className = "" }: { agg: EarningsAgg | null; className?: string }) {
  if (!agg || !agg.testCount) return null;
  const n = agg.testCount;
  return (
    <p className={`pt-note earn-test ${className}`.trim()}>
      <Tag tone="line">Test payment</Tag> {n} test {n === 1 ? "tip" : "tips"} ({rupees(agg.testTotal)}), no money moved. They are not
      counted in the totals.
    </p>
  );
}

/** The recent tips (shared markup, styled per theme). */
function TipList({ tips, error, className = "" }: { tips: TipLine[]; error: string | null; className?: string }) {
  const payments = usePayments();
  if (error) {
    return (
      <p className="earn-error" role="alert">
        <PtIcon name="alert" size={16} />
        {error}
      </p>
    );
  }
  if (tips.length === 0) {
    return <p className="earn-empty">{payments.loaded && !payments.tips ? "Tips are not available yet." : "No tips yet."}</p>;
  }
  return (
    <ul className={`earn-tips ${className}`.trim()}>
      {tips.map((t, i) => {
        const note = noteOf(t);
        const when = whenOf(t);
        return (
          <li key={t.id || i} className="earn-tip">
            <Avatar name={t.patient} initials={t.initials} size="sm" />
            <span className="earn-tip__text">
              <strong>{t.patient}</strong>
              <span>{[note, when].filter(Boolean).join(" · ") || "Tip"}</span>
            </span>
            {t.testPayment ? <Tag tone="line">Test payment</Tag> : null}
            <b className="earn-tip__amt">{t.amount}</b>
          </li>
        );
      })}
    </ul>
  );
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicEarnings({ tips, error, agg }: EarningsViewProps) {
  const hid = "nearn" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div className="ptn-wrap nearn">
      <header className="nearn-head">
        <p className="pt-kicker">Your practice</p>
        <h1 className="nearn-title">Earnings</h1>
        <p className="nearn-sub">Tips from your patients.</p>
      </header>
      <dl className="nearn-figs">
        {figuresOf(agg).map((f) => (
          <div key={f.k} className="nearn-fig">
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
      <section className="nearn-mod" aria-labelledby={hid}>
        <h2 className="nearn-mod__label" id={hid}>
          Recent tips
        </h2>
        <div className="nearn-mod__body">
          <TipList tips={tips} error={error} />
          <TestTipsLine agg={agg} />
          <p className="pt-note">{FEES_NOTE}</p>
        </div>
      </section>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborEarnings({ tips, error, agg }: EarningsViewProps) {
  const hid = "hearn" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div className="pth-split hearn">
      <div className="pth-list">
        <div className="pth-list__head">
          <p className="hearn-kicker">Your practice</p>
          <h1 className="pt-h1">Earnings</h1>
          <p className="hearn-sub">Tips from your patients.</p>
        </div>
        <dl className="hearn-figs">
          {figuresOf(agg).map((f) => (
            <div key={f.k} className="hearn-fig">
              <dt>
                <PtIcon name={f.icon} size={15} />
                {f.label}
              </dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
        <p className="pth-list__foot">{FEES_NOTE}</p>
      </div>
      <div className="pth-detail">
        <PtBar crumbs={["Earnings", "Recent tips"]} />
        <div className="pth-body hearn-body">
          <section className="pt-card" aria-labelledby={hid}>
            <div className="pt-card__head">
              <h2 className="pt-card__title" id={hid}>
                Recent tips
              </h2>
            </div>
            <TipList tips={tips} error={error} className="hearn-tips" />
            <TestTipsLine agg={agg} />
          </section>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageEarnings({ tips, error, agg }: EarningsViewProps) {
  const hid = "searn" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const tints = ["butter", "sage", "blush", "sky"];
  return (
    <div className="searn">
      <header className="searn-head">
        <span className="searn-head__ico" aria-hidden>
          <PtIcon name="wallet" size={22} strokeWidth={1.7} />
        </span>
        <div>
          <h1 className="searn-title">Earnings</h1>
          <p className="searn-sub">Tips from your patients.</p>
        </div>
      </header>
      <dl className="searn-figs">
        {figuresOf(agg).map((f, i) => (
          <div key={f.k} className={`searn-fig searn-fig--${tints[i]}`}>
            <dt>
              <span className="searn-fig__ico" aria-hidden>
                <PtIcon name={f.icon} size={17} />
              </span>
              {f.label}
            </dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
      <section className="searn-card" aria-labelledby={hid}>
        <h2 className="searn-h2" id={hid}>
          Recent tips
        </h2>
        <TipList tips={tips} error={error} className="searn-tips" />
        <TestTipsLine agg={agg} />
        <p className="pt-note searn-note">{FEES_NOTE}</p>
        <SageSprig className="searn-sprig" />
      </section>
    </div>
  );
}
