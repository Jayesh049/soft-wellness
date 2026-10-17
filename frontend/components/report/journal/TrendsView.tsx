"use client";

/**
 * Trends — how each marker moved across saved reports. Needs ≥2 journal
 * entries; until then it shows a gentle empty state.
 *
 * Only like is compared with like: a series is one marker in one unit (a
 * glucose in mg/dL and one in mmol/L are two series, never one line). The
 * percentile pill compares with adult reports, so a child's trends omit it.
 */
import { useEffect, useMemo, useState } from "react";
import { listEntries, type JournalEntry } from "../../../lib/journal-store";
import { isChildPatient } from "../../../lib/nutrition-kb";
import type { ReportPatient } from "../../../lib/types";
import { formatCardDate, PercentilePill } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

type Series = {
  key: string;
  elementKey: string;
  elementName: string;
  unit?: string | null;
  points: Array<{ analyzedAt: string; value: number; status: string }>;
};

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
  // A marker saved in two units shows each unit as its own series, named with the unit.
  const keysPerMarker = new Map<string, number>();
  for (const s of series) keysPerMarker.set(s.elementKey, (keysPerMarker.get(s.elementKey) ?? 0) + 1);
  return series
    .map((s) => ((keysPerMarker.get(s.elementKey) ?? 0) > 1 && s.unit ? { ...s, elementName: `${s.elementName} (${s.unit})` } : s))
    .sort((a, b) => b.points.length - a.points.length);
}

function TrendRow({ s, showPercentile }: { s: Series; showPercentile: boolean }) {
  const last = s.points[s.points.length - 1]!;
  const prev = s.points[s.points.length - 2]!;
  const delta = last.value - prev.value;
  const arrow = delta > 0 ? "↑" : delta < 0 ? "↓" : "→";
  const max = Math.max(...s.points.map((p) => p.value), 1);
  return (
    <article className="hj-trend">
      <header>
        <strong>{s.elementName}</strong>
        <span className={`hj-trend-delta${last.status !== "normal" ? " alert" : ""}`}>
          {prev.value} → {last.value}
          {s.unit ? ` ${s.unit}` : ""} {arrow}
        </span>
      </header>
      <div className="hj-trend-bars" aria-hidden>
        {s.points.slice(-8).map((p, i) => (
          <div className="hj-trend-bar-wrap" key={i} title={`${formatCardDate(p.analyzedAt)}: ${p.value}`}>
            <div
              className={`hj-trend-bar${p.status !== "normal" ? " alert" : ""}`}
              style={{ height: `${Math.max(12, Math.round((p.value / max) * 46))}px` }}
            />
          </div>
        ))}
      </div>
      <p className="hj-trend-dates">
        {formatCardDate(s.points[0]!.analyzedAt)} – {formatCardDate(last.analyzedAt)} · {s.points.length} reports
      </p>
      {showPercentile ? <PercentilePill elementKey={s.elementKey} value={last.value} /> : null}
    </article>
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
        <HjModuleLoader label="Reading your journal…" />
      ) : series.length === 0 ? (
        <p className="hj-empty">
          Trends appear once you analyze your <strong>next</strong> report — then you&apos;ll see each
          marker move over time (e.g. LDL 104 → 98). 📈
        </p>
      ) : (
        <>
          <p className="hj-trend-caveat">
            Trends treat every saved report as the same person and compare a marker only with itself in the same unit.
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
