"use client";

/**
 * Lab Results — summary cards + centered detail modal (first reference image).
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { nutritionForElement, type ResolvedElementFix } from "../../../lib/nutrition-elements";
import { isVegFood } from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis } from "../../../lib/types";
import { formatValue, isAbnormal, statusPhrase } from "./shared";

type TabId = "needs" | "normal" | "all";

function parseRange(text?: string): { low?: number; high?: number; kind: "between" | "atLeast" | "atMost" } | null {
  if (!text) return null;
  let cleaned = text.replace(/,/g, "").trim();
  cleaned = cleaned.replace(/^-?\d+(?:\.\d+)?\s*[a-zµ/%²³^\d.]*\s*(?=(?:<=|≥|>=|≤|<|>))/i, "").trim();
  const between = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (between) {
    const low = Number(between[1]);
    const high = Number(between[2]);
    if (Number.isFinite(low) && Number.isFinite(high) && high > low) return { low, high, kind: "between" };
  }
  const atLeast = cleaned.match(/(?:≥|>=|>|at\s*least|min\.?)\s*(-?\d+(?:\.\d+)?)/i);
  if (atLeast && Number.isFinite(Number(atLeast[1]))) return { low: Number(atLeast[1]), kind: "atLeast" };
  const atMost = cleaned.match(/(?:≤|<=|at\s*most|max\.?|up\s*to|<)\s*(-?\d+(?:\.\d+)?)/i);
  if (atMost && Number.isFinite(Number(atMost[1]))) return { high: Number(atMost[1]), kind: "atMost" };
  return null;
}

function rangeText(a: ElementOrganAnalysis): string | undefined {
  const printed = a.printedRange;
  const correct = a.referenceText;
  if (correct && parseRange(correct)) return correct;
  if (printed && parseRange(printed)) return printed;
  return correct || printed;
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function markerIcon(a: ElementOrganAnalysis): string {
  const k = `${a.elementKey} ${a.elementName}`.toLowerCase();
  if (/hemoglobin|haemoglobin|hematocrit|rbc|blood|ferritin|iron|rdw|mch|mcv/.test(k)) return "💧";
  if (/ldl|hdl|cholesterol|trigly|lipid|apo/.test(k)) return "❤️";
  if (/glucose|hba1c|sugar|insulin/.test(k)) return "🩸";
  if (/vitamin|b12|folate|d\b/.test(k)) return "☀️";
  if (/tsh|t3|t4|thyroid/.test(k)) return "🦋";
  if (/liver|alt|ast|bilirubin|ggt/.test(k)) return "🌿";
  if (/kidney|creatinine|urea|egfr/.test(k)) return "💧";
  return "🔬";
}

function CompareGauge({ a }: { a: ElementOrganAnalysis }) {
  const range = parseRange(rangeText(a));
  const value = a.measuredValue;
  if (!range || value === undefined) return null;

  let scaleMin: number;
  let scaleMax: number;
  let bandStart: number;
  let bandEnd: number;
  if (range.kind === "between" && range.low != null && range.high != null) {
    const span = Math.max(range.high - range.low, 1e-6);
    const pad = Math.max(span * 0.55, Math.abs(value - range.low) * 1.35, Math.abs(value - range.high) * 1.35);
    scaleMin = Math.min(range.low - pad, value - pad * 0.15);
    scaleMax = Math.max(range.high + pad, value + pad * 0.15);
    bandStart = range.low;
    bandEnd = range.high;
  } else if (range.kind === "atMost" && range.high != null) {
    scaleMin = 0;
    scaleMax = Math.max(range.high * 1.4, value * 1.15);
    bandStart = 0;
    bandEnd = range.high;
  } else if (range.kind === "atLeast" && range.low != null) {
    scaleMin = Math.min(0, value);
    scaleMax = Math.max(range.low * 1.7, value * 1.15);
    bandStart = range.low;
    bandEnd = scaleMax;
  } else {
    return null;
  }

  const denom = scaleMax - scaleMin || 1;
  const pct = (n: number) => Math.max(3, Math.min(97, ((n - scaleMin) / denom) * 100));
  const style = {
    "--marker-position": String(pct(value)),
    "--range-start": String(pct(bandStart)),
    "--range-end": String(pct(bandEnd))
  } as CSSProperties;

  const lowLabel =
    range.kind === "between" && range.low != null
      ? formatNum(range.low)
      : range.kind === "atMost"
        ? "0"
        : range.low != null
          ? formatNum(range.low)
          : "";
  const highLabel =
    range.kind === "between" && range.high != null
      ? formatNum(range.high)
      : range.kind === "atMost" && range.high != null
        ? formatNum(range.high)
        : "";

  return (
    <div className={`hj-lab-compare s-${a.status}`} style={style}>
      <span className="hj-lab-compare-title">Compared to Reference Range</span>
      <div className="hj-lab-compare-track" aria-hidden>
        <span className="zone lo" />
        <span className="zone ok" />
        <span className="zone hi" />
        <i className="pin">
          <b>{formatNum(value)}</b>
        </i>
      </div>
      <div className="hj-lab-compare-ticks">
        <span style={{ left: `calc(var(--range-start) * 1%)` }}>{lowLabel}</span>
        {highLabel ? <span style={{ left: `calc(var(--range-end) * 1%)` }}>{highLabel}</span> : null}
      </div>
    </div>
  );
}

function SummaryCard({ a, onSelect }: { a: ElementOrganAnalysis; onSelect: () => void }) {
  const phrase = statusPhrase(a);
  const unit = (a.measuredUnit ?? "").trim();
  const value =
    a.measuredValue === undefined ? "—" : Number.isInteger(a.measuredValue) ? String(a.measuredValue) : String(a.measuredValue);

  return (
    <button type="button" className={`hj-lab-card${isAbnormal(a) ? " needs" : ""}`} onClick={onSelect}>
      <span className="hj-lab-card-icon" aria-hidden>
        {markerIcon(a)}
      </span>
      <strong className="hj-lab-card-name">{a.elementName}</strong>
      <span className={`hj-lab-card-badge s-${a.status}`}>{phrase}</span>
      <p className={`hj-lab-card-value s-${a.status}`}>
        {value}
        {unit ? <small>{unit}</small> : null}
      </p>
      <em>Ref. Range: {rangeText(a) ?? "—"}</em>
      <i className="ti ti-chevron-right" aria-hidden />
    </button>
  );
}

function DetailModal({
  a,
  checked,
  onToggle,
  vegOnly,
  onClose
}: {
  a: ElementOrganAnalysis;
  checked: Set<string>;
  onToggle: (key: string) => void;
  vegOnly: boolean;
  onClose: () => void;
}) {
  const phrase = statusPhrase(a);
  const fix: ResolvedElementFix | null = nutritionForElement(a.elementKey, a.status);
  const actions = (a.howToFix?.length
    ? a.howToFix
    : fix?.note
      ? [fix.note]
      : ["Eat foods that support this marker", "Stay hydrated", "Follow up with your clinician"]
  ).slice(0, 4);
  const helpFoods = (fix?.eat ?? []).filter((f) => (vegOnly ? isVegFood(f) : true)).slice(0, 6);
  const why =
    a.whatItMeans ||
    fix?.why ||
    "This marker was read from your report. Review it with a clinician for personal advice.";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="hj-lab-modal-root" role="presentation" onClick={onClose}>
      <div
        className="hj-lab-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${a.elementName} details`}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="hj-lab-modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>

        <header className="hj-lab-modal-head">
          <span className="hj-lab-modal-icon" aria-hidden>
            {markerIcon(a)}
          </span>
          <div>
            <h2>{a.elementName}</h2>
            <b className={`s-${a.status}`}>{phrase}</b>
          </div>
        </header>

        <div className="hj-lab-modal-result">
          <div className="hj-lab-your">
            <span>Your Result</span>
            <strong className={`s-${a.status}`}>{formatValue(a)}</strong>
            <small>Reference Range: {rangeText(a) ?? "Not provided"}</small>
          </div>
          <CompareGauge a={a} />
        </div>

        <section className="hj-lab-modal-block">
          <h3>
            <span aria-hidden>?</span> Why it matters
          </h3>
          <p>{why}</p>
        </section>

        <section className="hj-lab-modal-block">
          <h3>
            <span aria-hidden>📋</span> What you can do
          </h3>
          <ul>
            {actions.map((step, i) => {
              const key = `${a.elementKey}:${i}`;
              const on = checked.has(key);
              return (
                <li key={key}>
                  <button type="button" className={on ? "on" : ""} onClick={() => onToggle(key)} aria-pressed={on}>
                    <i aria-hidden>{on ? "✓" : "•"}</i>
                    {step}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {helpFoods.length ? (
          <section className="hj-lab-modal-block foods">
            <h3>
              <span aria-hidden>🌿</span> Foods that help
            </h3>
            <div className="hj-lab-modal-foods">
              {helpFoods.map((food) => (
                <figure key={food.name}>
                  <span aria-hidden>{food.emoji || "🥗"}</span>
                  <figcaption>{food.name}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        ) : null}

        <footer className="hj-lab-modal-foot">
          This information is for educational purposes only and not a substitute for professional medical advice.
        </footer>
      </div>
    </div>
  );
}

export function LabsView({
  analyses,
  analyzedAt: _analyzedAt,
  checked,
  onToggle,
  vegOnly
}: {
  analyses: ElementOrganAnalysis[];
  analyzedAt: number;
  checked: Set<string>;
  onToggle: (key: string) => void;
  vegOnly: boolean;
}) {
  const [tab, setTab] = useState<TabId>("needs");
  const needs = useMemo(() => analyses.filter(isAbnormal), [analyses]);
  const normals = useMemo(() => analyses.filter((a) => !isAbnormal(a)), [analyses]);
  const visible = tab === "needs" ? needs : tab === "normal" ? normals : analyses;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const selected = selectedKey
    ? analyses.find((a) => a.elementKey === selectedKey) ?? null
    : null;

  return (
    <section className="hj-labs-v2 hj-labs-modal-ui">
      <div className="hj-labs-toolbar">
        <div className="hj-tabs" role="tablist" aria-label="Result filters">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "all"}
            className={tab === "all" ? "active" : ""}
            onClick={() => setTab("all")}
          >
            All Results
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "needs"}
            className={tab === "needs" ? "active" : ""}
            onClick={() => setTab("needs")}
          >
            Needs Attention ({needs.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "normal"}
            className={tab === "normal" ? "active" : ""}
            onClick={() => setTab("normal")}
          >
            Normal
          </button>
        </div>
      </div>

      <div className="hj-lab-card-grid">
        {visible.length === 0 ? (
          <div className="hj-empty">
            {tab === "needs"
              ? "Nothing flagged for extra care in this report."
              : tab === "normal"
                ? "No in-range markers to show."
                : "No marker details were available for this report."}
          </div>
        ) : (
          visible.map((a) => (
            <SummaryCard
              key={`${a.elementKey}-${a.organSlug}`}
              a={a}
              onSelect={() => setSelectedKey(a.elementKey)}
            />
          ))
        )}
      </div>

      {selected ? (
        <DetailModal
          a={selected}
          checked={checked}
          onToggle={onToggle}
          vegOnly={vegOnly}
          onClose={() => setSelectedKey(null)}
        />
      ) : null}
    </section>
  );
}
