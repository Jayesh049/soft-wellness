"use client";

/**
 * Trends — how each marker moved across saved reports. Needs ≥2 journal
 * entries; until then it shows a gentle empty state.
 */
import { useEffect, useMemo, useState } from "react";
import { listEntries, type JournalEntry } from "../../../lib/journal-store";
import { formatCardDate, PercentilePill } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

type Series = {
  elementKey: string;
  elementName: string;
  unit?: string | null;
  points: Array<{ analyzedAt: string; value: number; status: string }>;
};

function buildSeries(entries: JournalEntry[]): Series[] {
  const byKey = new Map<string, Series>();
  const ordered = [...entries].sort((a, b) => +new Date(a.analyzedAt) - +new Date(b.analyzedAt));
  for (const e of ordered) {
    for (const m of e.markers) {
      if (m.value == null) continue;
      const s = byKey.get(m.elementKey) ?? {
        elementKey: m.elementKey,
        elementName: m.elementName,
        unit: m.unit,
        points: []
      };
      s.points.push({ analyzedAt: e.analyzedAt, value: m.value, status: m.status });
      byKey.set(m.elementKey, s);
    }
  }
  return [...byKey.values()]
    .filter((s) => s.points.length >= 2)
    .sort((a, b) => b.points.length - a.points.length);
}

function TrendRow({ s }: { s: Series }) {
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
      <PercentilePill elementKey={s.elementKey} value={last.value} />
    </article>
  );
}

export function TrendsView() {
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
        <div className="hj-trend-grid">
          {series.slice(0, 12).map((s) => (
            <TrendRow s={s} key={s.elementKey} />
          ))}
        </div>
      )}
    </section>
  );
}
