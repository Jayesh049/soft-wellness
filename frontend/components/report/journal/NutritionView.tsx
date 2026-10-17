"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { apiUrl } from "../../../lib/api-base";
import { FoodIcon } from "../../../lib/food-icon";
import { nutritionForElement, type ResolvedElementFix } from "../../../lib/nutrition-elements";
import { ageMonthsOf, isChildPatient, isVegFood, patientAgeText, sourceLabel, type FoodItem } from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis, ReportPatient } from "../../../lib/types";
import { passageProvenance, type ClassicalPassage } from "./shared";

type Passage = ClassicalPassage & { kind?: "food" | "yoga" };
type EvidencePack = { organ: string; label?: string; food: Passage[]; yoga: Passage[] };
type SupportSection = "foods" | "7-day" | "21-day";

type OrganGroup = {
  slug: string;
  name: string;
  analyses: ElementOrganAnalysis[];
  eat: FoodItem[];
  limit: FoodItem[];
};

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MEAL_SLOTS = ["Breakfast", "Lunch", "Dinner"];

function dedupeFoods(foods: FoodItem[]): FoodItem[] {
  return foods.filter((food, index) => foods.findIndex((candidate) => candidate.name === food.name) === index);
}

function parseRange(text?: string): { low?: number; high?: number; kind: "between" | "atLeast" | "atMost" } | null {
  if (!text) return null;
  // Strip OCR debris like "104 mg/dl <= 99.9" → "<= 99.9"
  let cleaned = text.replace(/,/g, "").trim();
  cleaned = cleaned
    .replace(/^-?\d+(?:\.\d+)?\s*[a-zµ/%²³^\d.]*\s*(?=(?:<=|≥|>=|≤|<|>))/i, "")
    .trim();

  const between = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (between) {
    const low = Number(between[1]);
    const high = Number(between[2]);
    if (Number.isFinite(low) && Number.isFinite(high) && high > low) {
      return { low, high, kind: "between" };
    }
  }
  const atLeast = cleaned.match(/(?:≥|>=|>|at\s*least|min\.?)\s*(-?\d+(?:\.\d+)?)/i);
  if (atLeast) {
    const low = Number(atLeast[1]);
    if (Number.isFinite(low)) return { low, kind: "atLeast" };
  }
  const atMost = cleaned.match(/(?:≤|<=|at\s*most|max\.?|up\s*to|<)\s*(-?\d+(?:\.\d+)?)/i);
  if (atMost) {
    const high = Number(atMost[1]);
    if (Number.isFinite(high)) return { high, kind: "atMost" };
  }
  return null;
}

/** Printed text that embeds the result (OCR bleed) is not a usable interval. */
function isNoisyRangeText(text: string | undefined, value?: number): boolean {
  if (!text) return true;
  const t = text.replace(/,/g, "").trim();
  if (value != null && Number.isFinite(value)) {
    const re = new RegExp(`^\\s*${String(value).replace(".", "\\.")}\\b`, "i");
    if (re.test(t) && /<=|≥|>=|≤|</.test(t)) return true;
  }
  // "104 mg/dl <= 99.9" style: number + unit + comparator
  if (/^\s*-?\d+(?:\.\d+)?\s*[a-zµ/%].{0,12}(?:<=|≥|>=|≤|<)/i.test(t)) return true;
  return false;
}

/** Best interval text for the gauge — clean printed first, else trained/correct. */
function gaugeRangeText(a: ElementOrganAnalysis): string | undefined {
  const printed = a.printedRange;
  const correct = a.referenceText;
  if (printed && !isNoisyRangeText(printed, a.measuredValue) && parseRange(printed)) return printed;
  if (correct && parseRange(correct)) return correct;
  // Last resort: strip OCR and parse noisy printed anyway
  if (printed && parseRange(printed)) return printed;
  return correct || printed || undefined;
}

/** Prefer lab-printed range for sanity checks; fall back to trained text. */
function displayRangeText(a: ElementOrganAnalysis): string | undefined {
  if (a.printedRange && !isNoisyRangeText(a.printedRange, a.measuredValue)) return a.printedRange;
  return a.referenceText || a.printedRange || undefined;
}

function correctRangeText(a: ElementOrganAnalysis): string | undefined {
  return a.referenceText || a.printedRange || undefined;
}

/**
 * Group the out-of-range markers by organ. The analyzer's verdict is used as
 * it is (the same one Overview and Lab Results show): a second check here
 * against a re-parsed range made the three pages disagree on one value.
 */
function groupByOrgan(needs: ElementOrganAnalysis[], patient?: ReportPatient | null): OrganGroup[] {
  const groups = new Map<string, OrganGroup>();
  for (const analysis of needs) {
    const slug = analysis.organSlug || "general";
    const group = groups.get(slug) ?? {
      slug,
      name: analysis.organName || slug,
      analyses: [],
      eat: [],
      limit: []
    };
    // Dedupe markers by element key — reports often list a marker twice
    // (summary page + detailed panel). Keep the one with a value + range.
    const existing = group.analyses.find((item) => item.elementKey === analysis.elementKey);
    if (existing) {
      if (existing.measuredValue === undefined && analysis.measuredValue !== undefined) {
        group.analyses[group.analyses.indexOf(existing)] = analysis;
      }
    } else {
      group.analyses.push(analysis);
    }
    const fix = nutritionForElement(analysis.elementKey, analysis.status, patient);
    if (fix) {
      group.eat.push(...fix.eat);
      group.limit.push(...(fix.goEasy ?? []));
    }
    groups.set(slug, group);
  }
  return [...groups.values()]
    .filter((group) => group.analyses.length > 0)
    .map((group) => ({
      ...group,
      eat: dedupeFoods(group.eat),
      limit: dedupeFoods(group.limit)
    }));
}

function matchPassages(food: FoodItem, pool: Passage[]): Passage[] {
  const words = food.name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 4 && !["with", "high", "rich", "good", "seed", "seeds"].includes(word));
  if (!words.length) return [];
  return pool.filter((passage) => words.some((word) => passage.quote.toLowerCase().includes(word)));
}

function PassageList({ items }: { items: Passage[] }) {
  return (
    <>
      {items.map((passage, index) => (
        <blockquote className="hj-passage" key={`${passage.sourceId}-${passage.lineStart}-${index}`}>
          <p>“{passage.quote}”</p>
          <cite>
            {passage.sourceTitle.replace(/\s*\(.*$/, "")}
            {passageProvenance(passage) ? ` · ${passageProvenance(passage)}` : ""}
            {passage.url ? (
              <>
                {" · "}
                <a
                  href={passage.url.replace(/\/download\//, "/details/").replace(/\/[^/]+_djvu\.txt$/, "")}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  archive ↗
                </a>
              </>
            ) : null}
          </cite>
        </blockquote>
      ))}
    </>
  );
}

function FoodCard({ food, passages }: { food: FoodItem; passages: Passage[] }) {
  const diet = food.diet ?? "veg";
  const badge = diet === "veg" ? "Veg" : diet === "egg" ? "Egg" : "Non-veg";
  return (
    <article className="hj-foodcard">
      <div className="hj-foodcard-head">
        <FoodIcon name={food.name} group={food.group} />
        <div>
          <strong className="hj-foodcard-name">{food.name}</strong>
          <span className={`hj-diet-badge d-${diet}`}>{badge}</span>
        </div>
      </div>
      <p className="hj-foodcard-why">{food.why}</p>
      {food.howToEat ? (
        <p className="hj-howto">
          <span className="hj-howto-lbl">Suggested use</span>
          {food.howToEat}
        </p>
      ) : null}
      <div className="hj-foodcard-srcs">{food.sourceRefs.map((source) => sourceLabel(source)).join(" · ")}</div>
      {passages.length ? (
        <details className="hj-classical hj-food-texts">
          <summary>📖 Where this is written — indexed books ({passages.length})</summary>
          <PassageList items={passages} />
        </details>
      ) : null}
    </article>
  );
}

/** Units are comparable only when the value's unit matches the range's unit family. */
function unitsComparable(analysis: ElementOrganAnalysis): boolean {
  const unit = (analysis.measuredUnit ?? "").toLowerCase();
  const refText = (gaugeRangeText(analysis) ?? "").toLowerCase();
  const valIsPercent = unit.includes("%");
  const refIsPercent = refText.includes("%");
  if (unit && refText && refIsPercent !== valIsPercent) return false;
  return true;
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

function formatWithUnit(n: number, unit?: string): string {
  const u = (unit ?? "").trim();
  if (!u) return formatNum(n);
  if (u === "%") return `${formatNum(n)}%`;
  return `${formatNum(n)} ${u}`;
}

function formatValue(analysis: ElementOrganAnalysis): string {
  if (analysis.measuredValue === undefined) return "Not available";
  return formatWithUnit(analysis.measuredValue, analysis.measuredUnit);
}

function shortMarkerBlurb(analysis: ElementOrganAnalysis, fix: ResolvedElementFix | null): string {
  const raw = (fix?.why ?? analysis.whatItMeans ?? "").trim();
  if (!raw) return analysis.organName || "Lab marker";
  const first = raw.split(/[.!?]/)[0]?.trim() ?? raw;
  return first.length > 72 ? `${first.slice(0, 69).trim()}…` : first;
}

type MarkerScale = {
  value: number;
  unit?: string;
  kind: "between" | "atLeast" | "atMost";
  bandLabel: string;
  bandStart?: number;
  bandEnd?: number;
  position: number;
  lowPosition: number;
  highPosition: number;
  gapText: string | null;
  gapSide: "below" | "above" | "inside" | null;
  styleVars: CSSProperties;
};

/** Shared scale math — works for every marker (between / ≥ / ≤). */
function buildMarkerScale(analysis: ElementOrganAnalysis): MarkerScale | null {
  const range = parseRange(gaugeRangeText(analysis));
  const value = analysis.measuredValue;
  if (!range || value === undefined || !unitsComparable(analysis)) return null;

  const low = range.low;
  const high = range.high;
  const unit = analysis.measuredUnit;
  let scaleMin: number;
  let scaleMax: number;
  let bandStart: number;
  let bandEnd: number;

  if (range.kind === "between" && low != null && high != null) {
    const span = Math.max(high - low, 1e-6);
    const pad = Math.max(span * 0.45, Math.abs(value - low) * 1.4, Math.abs(value - high) * 1.4, span * 0.2);
    scaleMin = Math.min(low - pad, value - pad * 0.25);
    scaleMax = Math.max(high + pad, value + pad * 0.25);
    bandStart = low;
    bandEnd = high;
  } else if (range.kind === "atLeast" && low != null) {
    const span = Math.max(Math.abs(low) * 0.5, Math.abs(value - low) * 1.2, 1);
    scaleMin = Math.min(0, low - span, value - span * 0.2);
    scaleMax = Math.max(low + span * 2, value * 1.15, low * 1.5);
    bandStart = low;
    bandEnd = scaleMax;
  } else if (range.kind === "atMost" && high != null) {
    const span = Math.max(Math.abs(high) * 0.5, Math.abs(value - high) * 1.2, 1);
    scaleMin = Math.min(0, high - span * 2, value - span * 0.2);
    scaleMax = Math.max(high + span, value + span * 0.25, high * 1.25);
    bandStart = scaleMin;
    bandEnd = high;
  } else {
    return null;
  }

  const denom = scaleMax - scaleMin || 1;
  const pct = (n: number) => Math.max(0, Math.min(100, ((n - scaleMin) / denom) * 100));
  const position = Math.max(4, Math.min(96, pct(value)));
  const lowPosition = Math.max(4, Math.min(96, pct(bandStart)));
  const highPosition = Math.max(4, Math.min(96, pct(bandEnd)));

  const cleanBand =
    range.kind === "between" && low != null && high != null
      ? unit === "%"
        ? `${formatNum(low)}–${formatNum(high)}%`
        : `${formatNum(low)}–${formatNum(high)}${unit ? ` ${unit}` : ""}`
      : range.kind === "atLeast"
        ? `≥ ${formatWithUnit(low!, unit)}`
        : `≤ ${formatWithUnit(high!, unit)}`;

  let gapText: string | null = null;
  let gapSide: MarkerScale["gapSide"] = null;
  if (range.kind === "between" && low != null && high != null) {
    if (value < low) {
      gapSide = "below";
      gapText = `${formatWithUnit(low - value, unit)} below healthy range`;
    } else if (value > high) {
      gapSide = "above";
      gapText = `${formatWithUnit(value - high, unit)} above healthy range`;
    } else {
      gapSide = "inside";
      gapText = "Within healthy range";
    }
  } else if (range.kind === "atLeast" && low != null) {
    if (value < low) {
      gapSide = "below";
      gapText = `${formatWithUnit(low - value, unit)} below healthy minimum`;
    } else {
      gapSide = "inside";
      gapText = "At or above healthy minimum";
    }
  } else if (range.kind === "atMost" && high != null) {
    if (value > high) {
      gapSide = "above";
      gapText = `${formatWithUnit(value - high, unit)} above healthy maximum`;
    } else {
      gapSide = "inside";
      gapText = "At or below healthy maximum";
    }
  }

  const gapTarget = gapSide === "above" ? highPosition : lowPosition;
  const gapLeft = Math.min(position, gapTarget);
  const gapWidth = Math.abs(gapTarget - position);

  return {
    value,
    unit,
    kind: range.kind,
    bandLabel: cleanBand,
    bandStart: range.kind === "atMost" ? undefined : low,
    bandEnd: range.kind === "atLeast" ? undefined : high,
    position,
    lowPosition,
    highPosition,
    gapText,
    gapSide,
    styleVars: {
      "--marker-position": String(position),
      "--range-start": String(lowPosition),
      "--range-end": String(highPosition),
      "--gap-left": String(gapLeft),
      "--gap-width": String(gapWidth),
      "--band-mid": String((lowPosition + highPosition) / 2)
    } as CSSProperties
  };
}

function MarkerList({
  group,
  selectedKey,
  onSelect
}: {
  group: OrganGroup;
  selectedKey: string;
  onSelect: (key: string) => void;
}) {
  return (
    <section className="hj-nut-panel hj-nut-markers">
      <header>
        <strong>Disturbed markers</strong>
        <span>Abnormal results only</span>
      </header>
      <div className="hj-nut-marker-list">
        {group.analyses.map((analysis) => {
          const labLine = displayRangeText(analysis);
          const correct = analysis.referenceText;
          const showCorrect =
            Boolean(correct) &&
            Boolean(analysis.printedRange) &&
            correct !== analysis.printedRange &&
            !isNoisyRangeText(analysis.printedRange, analysis.measuredValue);
          return (
            <button
              type="button"
              key={`${analysis.elementKey}-${analysis.organSlug}`}
              className={selectedKey === analysis.elementKey ? "active" : ""}
              onClick={() => onSelect(analysis.elementKey)}
            >
              <i className={`s-${analysis.status}`} />
              <strong className="hj-nut-marker-name">{analysis.elementName}</strong>
              <b className={`s-${analysis.status}`}>{verdictLabel(analysis)}</b>
              <small className="hj-nut-marker-meta">
                {labLine ? `Lab: ${labLine}` : "Lab range not printed"}
                {showCorrect ? ` · Correct: ${correct}` : ""}
              </small>
              <em>{formatValue(analysis)}</em>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** One consistent verdict word for a disturbed marker (never "Normal" here). */
function verdictLabel(a: ElementOrganAnalysis): string {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (a.status === "informational") return "Reference only";
  if (a.band && a.band.toLowerCase() !== "normal") return a.band;
  return cap(a.status === "abnormal" ? "Out of range" : a.status);
}

function MarkerScaleRail({ scale }: { scale: MarkerScale }) {
  const you = formatWithUnit(scale.value, scale.unit);
  const startVal =
    scale.bandStart != null ? formatWithUnit(scale.bandStart, scale.unit) : null;
  const endVal = scale.bandEnd != null ? formatWithUnit(scale.bandEnd, scale.unit) : null;

  const LABEL_GAP = 14;
  const youNearStart = Math.abs(scale.position - scale.lowPosition) < LABEL_GAP;
  const youNearEnd = Math.abs(scale.position - scale.highPosition) < LABEL_GAP;
  const startNearEnd = Math.abs(scale.highPosition - scale.lowPosition) < LABEL_GAP;

  const showStartTick =
    scale.kind === "between" && startVal != null && !youNearStart && !startNearEnd;
  const showEndTick =
    (scale.kind === "between" || scale.kind === "atMost") &&
    endVal != null &&
    !youNearEnd &&
    !(scale.kind === "between" && startNearEnd);
  const showTargetTick = scale.kind === "atLeast" && startVal != null && !youNearStart;

  return (
    <div className={`hj-mc-scale gap-${scale.gapSide ?? "none"}`} style={scale.styleVars}>
      <div className="hj-mc-rail" aria-hidden>
        <span className="hj-mc-rail-base" />
        <span className="hj-mc-rail-you" />
        <span className="hj-mc-rail-band" />
        {scale.gapSide === "below" || scale.gapSide === "above" ? (
          <span className="hj-mc-rail-gap" />
        ) : null}
        <i className="dot you" />
        {scale.kind !== "atMost" ? <i className="dot start" /> : null}
        {scale.kind !== "atLeast" ? <i className="dot end" /> : null}
      </div>

      <div className="hj-mc-scale-labels" aria-hidden>
        <div className="you" style={{ left: `calc(var(--marker-position) * 1%)` }}>
          <strong>{you}</strong>
        </div>
        {showStartTick || showTargetTick ? (
          <div className="start" style={{ left: `calc(var(--range-start) * 1%)` }}>
            <strong>{startVal}</strong>
          </div>
        ) : null}
        {showEndTick ? (
          <div className="end" style={{ left: `calc(var(--range-end) * 1%)` }}>
            <strong>{endVal}</strong>
          </div>
        ) : null}
      </div>

      <div className="hj-mc-legend">
        <div className="you">
          <strong>{you}</strong>
          <span>Your value</span>
        </div>
        {scale.gapText ? (
          <div className={`gap ${scale.gapSide === "inside" ? "inside" : ""}`}>
            <span>{scale.gapText}</span>
          </div>
        ) : null}
        <div className="band">
          <strong>{scale.bandLabel}</strong>
          <span>
            {scale.kind === "atMost"
              ? "Healthy maximum"
              : scale.kind === "atLeast"
                ? "Healthy minimum"
                : "Healthy band"}
          </span>
        </div>
      </div>
    </div>
  );
}

function SelectedMarker({
  analysis,
  fix
}: {
  analysis: ElementOrganAnalysis;
  fix: ResolvedElementFix | null;
}) {
  const verdict = verdictLabel(analysis);
  const scale = buildMarkerScale(analysis);
  const blurb = shortMarkerBlurb(analysis, fix);
  const note = fix?.why ?? analysis.whatItMeans;

  return (
    <section className={`hj-nut-panel hj-nut-selected hj-marker-card s-${analysis.status}`}>
      <div className="hj-mc-head">
        <div className="hj-mc-title">
          <span className="hj-mc-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
              <path
                d="M12 3.2c-2.8 3.4-6.2 6.3-6.2 10a6.2 6.2 0 0 0 12.4 0c0-3.7-3.4-6.6-6.2-10Z"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div>
            <h2>{analysis.elementName}</h2>
            <p>{blurb}</p>
          </div>
        </div>
        <b className={`hj-mc-badge s-${analysis.status}`}>
          <i />
          {verdict}
        </b>
      </div>

      <div className="hj-mc-compare">
        <article>
          <header>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden>
              <circle cx="12" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.6" />
              <path d="M5.5 19c1.4-3 3.7-4.5 6.5-4.5S17.1 16 18.5 19" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            Your value
          </header>
          <strong className={`s-${analysis.status}`}>{formatValue(analysis)}</strong>
          <small>
            {analysis.printedRange && !isNoisyRangeText(analysis.printedRange, analysis.measuredValue)
              ? `Lab print: ${analysis.printedRange}`
              : analysis.referenceText
                ? `Reference: ${analysis.referenceText}`
                : "From your report"}
          </small>
        </article>
        <article>
          <header>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden>
              <path d="M12 3.5 19 6v5.2c0 4.4-2.9 7.4-7 8.8-4.1-1.4-7-4.4-7-8.8V6l7-2.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="m9.2 12.1 1.9 1.9 3.7-3.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Healthy band
          </header>
          <strong className="ok">
            {scale?.bandLabel ?? correctRangeText(analysis) ?? "Not provided"}
          </strong>
          <small>Optimal range</small>
        </article>
      </div>

      {scale ? (
        <MarkerScaleRail scale={scale} />
      ) : (
        <p className="hj-nut-range-fallback">
          Numeric range/unit not comparable for a gauge — see Lab Results for full detail.
        </p>
      )}

      {note ? (
        <footer className="hj-mc-foot">
          <p>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden>
              <path d="M7 4.5h7.2L19 9.2V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V6A1.5 1.5 0 0 1 7 4.5Z" stroke="currentColor" strokeWidth="1.5" />
              <path d="M14 4.8V9h4.3" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            {note}
          </p>
        </footer>
      ) : null}
      {fix?.note ? <p className="hj-nut-medical-note">{fix.note}</p> : null}
    </section>
  );
}

function FoodEvidenceCell({ food, packFood }: { food: FoodItem; packFood: Passage[] }) {
  const labels = food.sourceRefs.map((source) => sourceLabel(source)).join(", ");
  const passage = matchPassages(food, packFood)[0];
  return (
    <div className="hj-nut-evidence">
      {labels ? <span className="hj-nut-guideline">{labels}</span> : null}
      {passage ? (
        <a
          className="hj-nut-book"
          href={(passage.url || "").replace(/\/download\//, "/details/").replace(/\/[^/]+_djvu\.txt$/, "")}
          target="_blank"
          rel="noopener noreferrer"
          title={`“${passage.quote.slice(0, 180)}…”`}
        >
          📖 {passage.sourceTitle.replace(/\s*\(.*$/, "")}
          {passage.lineStart ? ` · line ${passage.lineStart.toLocaleString()}` : ""}
        </a>
      ) : null}
    </div>
  );
}

function CorrectiveTable({ foods, packFood }: { foods: FoodItem[]; packFood: Passage[] }) {
  return (
    <section className="hj-nut-panel hj-nut-corrective">
      <header>
        <strong>Corrective nutrition support</strong>
        <span>{foods.length} relevant foods</span>
      </header>
      {foods.length ? (
        <div className="hj-nut-food-table">
          <div className="hj-nut-food-table-head">
            <span>Food</span><span>Why it may help</span><span>Suggested use</span><span>Source</span>
          </div>
          {foods.map((food) => (
            <div className="hj-nut-food-row" key={food.name}>
              <div><FoodIcon name={food.name} group={food.group} size={34} className="compact" /><strong>{food.name}</strong></div>
              <p>{food.why}</p>
              <p>{food.howToEat ?? "Include it as part of a balanced meal."}</p>
              <FoodEvidenceCell food={food} packFood={packFood} />
            </div>
          ))}
        </div>
      ) : (
        <p className="hj-nut-no-foods">This marker needs medical review; a food-based correction is not appropriate.</p>
      )}
    </section>
  );
}

function MealPlan({
  days,
  marker,
  foods,
  sources,
  ageMonths
}: {
  days: 7 | 21;
  marker: ElementOrganAnalysis;
  foods: FoodItem[];
  sources: string[];
  /** The patient's age in months; null when the report shows none. */
  ageMonths: number | null;
}) {
  // Only foods go into meals: herbs, spices, sunlight and habits ("herb" group)
  // are never rotated into breakfast, lunch or dinner.
  const mealFoods = foods.filter((food) => food.group !== "herb");
  const schedule = Array.from({ length: days }, (_, dayIndex) => ({
    day: dayIndex + 1,
    foods: MEAL_SLOTS.map((slot, slotIndex) => ({
      slot,
      food: mealFoods[(dayIndex * MEAL_SLOTS.length + slotIndex) % Math.max(mealFoods.length, 1)]
    })).filter((entry) => entry.food)
  }));

  if (ageMonths !== null && ageMonths < 6) {
    return (
      <p className="hj-nut-no-foods">
        A meal plan is not made for a baby under 6 months: breast milk or infant formula only (WHO). The paediatrician
        decides the next step for this result.
      </p>
    );
  }

  if (!mealFoods.length) {
    return <p className="hj-nut-no-foods">A meal plan is not generated because this marker requires medical management.</p>;
  }

  return (
    <div className="hj-nut-plan">
      <div className="hj-nut-plan-intro">
        <div>
          <span>{days}-day nutritional support plan</span>
          <strong>{marker.elementName} · {marker.status}</strong>
          <p>Built from foods linked to this disturbed marker and rotated for variety. It supports care; it does not guarantee normalization.</p>
        </div>
        <div className="hj-nut-plan-basis">
          <span>Plan evidence</span>
          <p>{sources.length ? sources.join(" · ") : "Relevant indexed nutrition sources"}</p>
        </div>
      </div>
      <div className="hj-nut-plan-grid">
        {schedule.map((day) => (
          <article key={day.day}>
            <header><span>Day {day.day}</span><small>{DAY_NAMES[(day.day - 1) % 7]}</small></header>
            {day.foods.map(({ slot, food }) => (
              <div className="hj-nut-plan-meal" key={`${day.day}-${slot}`}>
                <FoodIcon name={food.name} group={food.group} size={30} className="compact" />
                <div><small>{slot}</small><strong>{food.name}</strong></div>
              </div>
            ))}
          </article>
        ))}
      </div>
    </div>
  );
}

/** Deduped, in-range markers for the separate "Normal" section. */
function NormalMarkers({ normals }: { normals: ElementOrganAnalysis[] }) {
  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out: ElementOrganAnalysis[] = [];
    for (const a of normals) {
      if (!a.elementKey || seen.has(a.elementKey)) continue;
      seen.add(a.elementKey);
      out.push(a);
    }
    return out.sort((a, b) => a.elementName.localeCompare(b.elementName));
  }, [normals]);
  if (rows.length === 0) return null;
  return (
    <details className="hj-nut-normal">
      <summary>
        <span className="hj-nut-normal-tick" aria-hidden>✓</span> Normal markers — no action needed ({rows.length})
      </summary>
      <div className="hj-nut-normal-grid">
        {rows.map((a) => (
          <div className="hj-nut-normal-row" key={a.elementKey}>
            <strong>{a.elementName}</strong>
            <span>{formatValue(a)}</span>
            <small>Lab print: {displayRangeText(a) ?? "—"}</small>
            <b>Normal</b>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Says whose foods these are: a child's age, or that the report shows no age. */
function AgeNote({ patient }: { patient?: ReportPatient | null }) {
  const age = patientAgeText(patient);
  if (isChildPatient(patient)) {
    return (
      <p className="hj-nut-age-note">
        Shown for a child of {age ?? "the age on the report"}: foods that do not suit this age (such as honey under 1,
        whole nuts under 5, tea, coffee and herbal preparations) are left out.
      </p>
    );
  }
  if (ageMonthsOf(patient) === null) {
    return (
      <p className="hj-nut-age-note">
        The report does not show an age, so these are adult food lists. If this report is for a child, follow the
        paediatrician&apos;s advice instead.
      </p>
    );
  }
  return null;
}

export function NutritionView({
  needs,
  normals = [],
  vegOnly,
  patient
}: {
  needs: ElementOrganAnalysis[];
  normals?: ElementOrganAnalysis[];
  vegOnly: boolean;
  /** The report's patient: every list follows the age (milk only under 6 months). */
  patient?: ReportPatient | null;
}) {
  const groups = useMemo(() => groupByOrgan(needs, patient), [needs, patient]);
  const ageMonths = ageMonthsOf(patient);
  const [activeOrgan, setActiveOrgan] = useState(groups[0]?.slug ?? "");
  const [selectedKey, setSelectedKey] = useState(groups[0]?.analyses[0]?.elementKey ?? "");
  const [section, setSection] = useState<SupportSection>("foods");
  const [pack, setPack] = useState<EvidencePack | null>(null);

  const group = groups.find((item) => item.slug === activeOrgan) ?? groups[0];
  const selected = group?.analyses.find((item) => item.elementKey === selectedKey) ?? group?.analyses[0];
  const selectedFix = selected ? nutritionForElement(selected.elementKey, selected.status, patient) : null;
  const selectedFoods = useMemo(() => {
    if (!selectedFix) return [];
    return vegOnly ? selectedFix.eat.filter(isVegFood) : selectedFix.eat;
  }, [selectedFix, vegOnly]);
  const allFoods = useMemo(() => {
    if (!group) return [];
    return vegOnly ? group.eat.filter(isVegFood) : group.eat;
  }, [group, vegOnly]);

  useEffect(() => {
    if (!group) return;
    if (!group.analyses.some((item) => item.elementKey === selectedKey)) {
      setSelectedKey(group.analyses[0]?.elementKey ?? "");
    }
  }, [group, selectedKey]);

  useEffect(() => {
    if (!group) return;
    let cancelled = false;
    setPack(null);
    void fetch(apiUrl(`/api/nutrition/organ-evidence?organ=${encodeURIComponent(group.slug)}`))
      .then((response) => (response.ok ? response.json() : null))
      .then((data: EvidencePack | null) => {
        if (!cancelled) {
          setPack(data ? { organ: group.slug, food: data.food ?? [], yoga: data.yoga ?? [], label: data.label } : { organ: group.slug, food: [], yoga: [] });
        }
      })
      .catch(() => {
        if (!cancelled) setPack({ organ: group.slug, food: [], yoga: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [group]);

  if (!group || !selected) {
    // "Nothing was read" is not "everything is in range": never an all-clear for an unread report.
    const nothingRead = needs.length === 0 && normals.length === 0;
    return (
      <section className="hj-view">
        <AgeNote patient={patient} />
        <p className="hj-empty">
          {nothingRead
            ? "No lab values were read from this report, so there is no food plan. Upload the lab's original PDF or a clearer scan."
            : "✓ No disturbed markers: every value we read is in range. 🌿"}
        </p>
        <NormalMarkers normals={normals} />
      </section>
    );
  }

  const planSources = [
    ...(selectedFix?.sources ?? []).map(sourceLabel),
    ...(pack?.food ?? []).map((passage) => passage.sourceTitle.replace(/\s*\(.*$/, ""))
  ].filter((source, index, list) => list.indexOf(source) === index);

  return (
    <section className="hj-view hj-nutrition-v2">
      <AgeNote patient={patient} />
      <nav className="hj-nut-organ-tabs" aria-label="Disturbed marker systems">
        {groups.map((item) => (
          <button
            type="button"
            key={item.slug}
            className={item.slug === group.slug ? "active" : ""}
            onClick={() => {
              setActiveOrgan(item.slug);
              setSelectedKey(item.analyses[0]?.elementKey ?? "");
              setSection("foods");
            }}
          >
            <span>{item.name}</span><b>{item.analyses.length} {item.analyses.length === 1 ? "issue" : "issues"}</b>
          </button>
        ))}
      </nav>

      <div className="hj-nut-primary">
        <MarkerList group={group} selectedKey={selected.elementKey} onSelect={setSelectedKey} />
        <SelectedMarker analysis={selected} fix={selectedFix} />
        <CorrectiveTable foods={selectedFoods} packFood={pack?.food ?? []} />
      </div>

      <section className="hj-nut-support">
        <header className="hj-nut-support-head">
          <div>
            <span>Nutrition support for {group.name}</span>
            <p>Choose the full food library or a marker-specific plan.</p>
          </div>
          <nav aria-label="Nutrition support sections">
            <button type="button" className={section === "foods" ? "active" : ""} onClick={() => setSection("foods")}>All foods for this system</button>
            <button type="button" className={section === "7-day" ? "active" : ""} onClick={() => setSection("7-day")}>7-day plan</button>
            <button type="button" className={section === "21-day" ? "active" : ""} onClick={() => setSection("21-day")}>21-day plan</button>
          </nav>
        </header>

        {section === "foods" ? (
          <>
            <div className="hj-foodcards">
              {allFoods.map((food) => (
                <FoodCard key={food.name} food={food} passages={matchPassages(food, pack?.food ?? []).slice(0, 3)} />
              ))}
            </div>
            {group.limit.length ? (
              <details className="hj-nut-limit">
                <summary>Foods and habits to limit ({group.limit.length})</summary>
                <div className="hj-foodcards">
                  {group.limit.map((food) => <FoodCard key={food.name} food={food} passages={[]} />)}
                </div>
              </details>
            ) : null}
          </>
        ) : null}
        {section === "7-day" ? (
          <MealPlan days={7} marker={selected} foods={selectedFoods} sources={planSources} ageMonths={ageMonths} />
        ) : null}
        {section === "21-day" ? (
          <MealPlan days={21} marker={selected} foods={selectedFoods} sources={planSources} ageMonths={ageMonths} />
        ) : null}

        <p className="hj-nut-disclaimer">
          Educational nutrition support only. High or low laboratory values can have causes that food alone cannot correct; review the result with a qualified clinician.
        </p>
      </section>

      <NormalMarkers normals={normals} />
    </section>
  );
}
