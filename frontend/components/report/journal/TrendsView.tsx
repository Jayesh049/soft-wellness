"use client";

/**
 * Trends: how each test moved across saved reports. Needs two or more saved
 * reports; until then it shows a calm empty state.
 *
 * Only like is compared with like: a series is one test in one unit (a
 * glucose in mg/dL and one in mmol/L are two series, never one line). The
 * percentile pill compares with adult reports, so a child's trends omit it.
 *
 * Each card says, in words and colour, whether the latest result moved toward
 * its range (green) or away from it (red), plots the values on a scale fitted
 * to them, labels the first and last values, and lists every value in a table.
 */
import { useEffect, useMemo, useState } from "react";
import { listEntries, type JournalEntry } from "../../../lib/journal-store";
import { isChildPatient } from "../../../lib/nutrition-kb";
import type { ReportPatient } from "../../../lib/types";
import { JournalBadge, JournalCard, JournalEmptyState, PercentilePill, formatJournalDate, type JournalTone } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

type Point = { analyzedAt: string; value: number; status: string };

type Series = {
  key: string;
  elementKey: string;
  elementName: string;
  unit?: string | null;
  points: Point[];
};

/** At most this many reports are plotted per test (the latest ones). */
const MAX_POINTS = 8;

/** Units match after case and spacing are ignored ("mg/dL" and "mg/dl" are one unit). */
function unitKey(unit?: string | null): string {
  return (unit ?? "").replace(/\s+/g, "").toLowerCase();
}

function buildSeries(entries: JournalEntry[]): Series[] {
  const byKey = new Map<string, Series>();
  const ordered = [...entries].sort((a, b) => +new Date(a.analyzedAt) - +new Date(b.analyzedAt));
  for (const e of ordered) {
    for (const m of e.markers) {
      if (m.value == null) continue;
      const key = `${m.elementKey}|${unitKey(m.unit)}`;
      const s = byKey.get(key) ?? {
        key,
        elementKey: m.elementKey,
        elementName: m.elementName,
        unit: m.unit,
        points: []
      };
      s.points.push({ analyzedAt: e.analyzedAt, value: m.value, status: m.status });
      byKey.set(key, s);
    }
  }
  const series = [...byKey.values()].filter((s) => s.points.length >= 2);
  // A test saved in two units shows each unit as its own series, named with the unit.
  const keysPerMarker = new Map<string, number>();
  for (const s of series) keysPerMarker.set(s.elementKey, (keysPerMarker.get(s.elementKey) ?? 0) + 1);
  return series
    .map((s) => ((keysPerMarker.get(s.elementKey) ?? 0) > 1 && s.unit ? { ...s, elementName: `${s.elementName}, ${s.unit}` } : s))
    .sort((a, b) => b.points.length - a.points.length);
}

type Direction = { word: string; tone: JournalTone; icon: string };

const OUT_WORD: Record<string, string> = { high: "high", low: "low", abnormal: "out of range" };

/**
 * Whether the latest result moved toward its range or away from it, from the
 * two latest saved statuses and values. Improving is green, worsening red, and
 * the word always says which.
 */
export function trendDirection(prev: Point, last: Point): Direction {
  const judged = (s: string) => s === "normal" || s in OUT_WORD;
  if (!judged(prev.status) || !judged(last.status)) {
    return { word: "No range to compare", tone: "neutral", icon: "ti-minus" };
  }
  const prevIn = prev.status === "normal";
  const lastIn = last.status === "normal";
  const delta = last.value - prev.value;
  if (prevIn && lastIn) return { word: delta === 0 ? "No change, in range" : "Still in range", tone: "good", icon: "ti-circle-check" };
  if (!prevIn && lastIn) return { word: "Back in range", tone: "good", icon: "ti-circle-check" };
  if (prevIn && !lastIn) return { word: `Now ${OUT_WORD[last.status]}`, tone: "crit", icon: "ti-alert-triangle" };
  // Out of range both times: the direction says whether it is getting closer.
  if (prev.status === last.status && (last.status === "high" || last.status === "low")) {
    if (delta === 0) return { word: `No change, still ${last.status}`, tone: "warn", icon: "ti-minus" };
    const closer = last.status === "high" ? delta < 0 : delta > 0;
    return closer
      ? { word: "Improving", tone: "good", icon: last.status === "high" ? "ti-trending-down" : "ti-trending-up" }
      : { word: "Worsening", tone: "crit", icon: last.status === "high" ? "ti-trending-up" : "ti-trending-down" };
  }
  return { word: `Still ${OUT_WORD[last.status]}`, tone: "warn", icon: "ti-alert-triangle" };
}

/** A value as printed: at most two decimals, digit grouping for big counts. */
function fmt(n: number): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/** "Oct 17, 2026", or "Jan 3, 2026 to Oct 17, 2026" when the two dates differ. */
function dateSpan(first: string, last: string): string {
  const a = formatJournalDate(first);
  const b = formatJournalDate(last);
  return a === b ? a : `${a} to ${b}`;
}

/*
 * Chart geometry, in percent of the plot box. The line is an SVG stretched to
 * the box; the dots and every label are HTML placed at the same percentages,
 * so dots stay round and text keeps its size at any card width.
 */
const X_START = 6;
const X_SPAN = 88;
const Y_TOP = 26;
const Y_SPAN = 64;

/** A clean step (1, 2 or 5 times a power of ten) that splits `range` into at most four parts. */
function niceStep(range: number): number {
  const exp = Math.pow(10, Math.floor(Math.log10(range)));
  for (const m of [1, 2, 5]) if (range / (m * exp) <= 4) return m * exp;
  return 10 * exp;
}

/**
 * The plotted scale: the values with a little room above and below, rounded
 * out to clean numbers so the two scale labels read easily.
 */
function niceDomain(min: number, max: number): [number, number] {
  const span = max - min;
  const pad = span === 0 ? Math.max(Math.abs(max) * 0.1, 1) : span * 0.25;
  const lo = min - pad;
  const hi = max + pad;
  const step = niceStep(hi - lo);
  // Rounding never adds float noise to a label (0.1 + 0.2 style).
  const round = (n: number) => Number(n.toPrecision(12));
  const niceLo = round(Math.floor(lo / step) * step);
  const niceHi = round(Math.ceil(hi / step) * step);
  // A count or a level is never below zero: the scale does not invent one.
  return [min >= 0 ? Math.max(0, niceLo) : niceLo, niceHi];
}

function TrendChart({ points, unit, tone }: { points: Point[]; unit?: string | null; tone: JournalTone }) {
  const values = points.map((p) => p.value);
  const [lo, hi] = niceDomain(Math.min(...values), Math.max(...values));
  const x = (i: number) => (points.length === 1 ? 50 : X_START + (i * X_SPAN) / (points.length - 1));
  const y = (v: number) => Y_TOP + (1 - (v - lo) / (hi - lo || 1)) * Y_SPAN;
  const at = (left: number, top: number) => ({ left: `${left}%`, top: `${top}%` });
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(2)},${y(p.value).toFixed(2)}`).join(" ");
  // Label every value when there are few; otherwise the first and the last.
  const labelled = (i: number) => points.length <= 4 || i === 0 || i === points.length - 1;
  const align = (i: number) =>
    points.length > 1 && i === 0 ? " is-start" : points.length > 1 && i === points.length - 1 ? " is-end" : "";
  // The values are also in the card's text and its "Every value" table, so the drawing is hidden from screen readers.
  return (
    <div className="hj-trend-plot" aria-hidden>
      <span className="hj-trend-tick" style={at(0, y(hi))}>
        {fmt(hi)}
      </span>
      <span className="hj-trend-tick" style={at(0, y(lo))}>
        {fmt(lo)}
      </span>
      <svg className="hj-trend-lines" viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <line className="hj-trend-axis" x1="0" x2="100" y1={y(hi)} y2={y(hi)} />
        <line className="hj-trend-axis" x1="0" x2="100" y1={y(lo)} y2={y(lo)} />
        <path className="hj-trend-line" d={path} />
      </svg>
      {points.map((p, i) => {
        const last = i === points.length - 1;
        return (
          <span key={`${p.analyzedAt}-${i}`}>
            <span
              className={`hj-trend-dot${last ? ` is-last tone-${tone}` : ""}`}
              style={at(x(i), y(p.value))}
              title={`${formatJournalDate(p.analyzedAt, { time: true })}: ${fmt(p.value)}${unit ? ` ${unit}` : ""}`}
            />
            {labelled(i) ? (
              <span className={`hj-trend-value${last ? " is-last" : ""}${align(i)}`} style={at(x(i), y(p.value))}>
                {fmt(p.value)}
              </span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

function TrendRow({ s, showPercentile }: { s: Series; showPercentile: boolean }) {
  const last = s.points[s.points.length - 1]!;
  const prev = s.points[s.points.length - 2]!;
  const dir = trendDirection(prev, last);
  const shown = s.points.slice(-MAX_POINTS);
  const unit = s.unit ? ` ${s.unit}` : "";
  return (
    <JournalCard as="article" reveal className={`hj-trend tone-${dir.tone}`}>
      <header>
        <h2 className="hj-trend-name">{s.elementName}</h2>
        <JournalBadge tone={dir.tone} icon={dir.icon} className="hj-trend-badge">
          {dir.word}
        </JournalBadge>
      </header>
      <p className="hj-trend-delta" title="The previous report, then the latest one">
        <span className="sr-only">Previous report: </span>
        <span className="hj-trend-from">{fmt(prev.value)}</span>
        <i className="ti ti-arrow-right" aria-hidden />
        <span className="sr-only">, latest report: </span>
        <strong>
          {fmt(last.value)}
          {unit}
        </strong>
      </p>
      <TrendChart points={shown} unit={s.unit} tone={dir.tone} />
      <p className="hj-trend-dates">
        {dateSpan(shown[0]!.analyzedAt, last.analyzedAt)} · {s.points.length} reports
        {s.points.length > MAX_POINTS ? `, the latest ${MAX_POINTS} shown` : ""}
      </p>
      <details className="hj-trend-table">
        <summary>Every value</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Report</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {[...s.points].reverse().map((p, i) => (
              <tr key={`${p.analyzedAt}-${i}`}>
                <td>{formatJournalDate(p.analyzedAt, { time: true })}</td>
                <td>
                  {fmt(p.value)}
                  {unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {showPercentile ? <PercentilePill elementKey={s.elementKey} value={last.value} /> : null}
    </JournalCard>
  );
}

export function TrendsView({ patient }: { patient?: ReportPatient | null } = {}) {
  const child = isChildPatient(patient);
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listEntries().then((rows) => {
      if (!cancelled) setEntries(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const series = useMemo(() => (entries ? buildSeries(entries) : []), [entries]);

  return (
    <section className="hj-view">
      {entries === null ? (
        <HjModuleLoader label="Reading your past reports" />
      ) : series.length === 0 ? (
        <JournalEmptyState title="No trends yet" icon="ti-chart-line">
          Trends appear after you analyze your next report. Then you can see how each result changes from one report to
          the next, for example LDL 104 to 98.
        </JournalEmptyState>
      ) : (
        <>
          <p className="hj-trend-caveat">
            Trends assume every saved report is for the same person, and compare each test only with itself, in the same
            unit. Green means the latest result is in its range or moved toward it; red means it moved away from it.
            {child ? " This report is for a child, so the comparison with adult reports is not shown." : ""}
          </p>
          <div className="hj-trend-grid">
            {series.slice(0, 12).map((s) => (
              <TrendRow s={s} key={s.key} showPercentile={!child} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
