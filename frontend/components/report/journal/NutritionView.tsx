"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { apiUrl } from "../../../lib/api-base";
import { FoodIcon } from "../../../lib/food-icon";
import { nutritionForElement, type ResolvedElementFix } from "../../../lib/nutrition-elements";
import { ageMonthsOf, isChildPatient, isVegFood, patientAgeText, sourceLabel, type FoodItem } from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis, ReportPatient } from "../../../lib/types";
import {
  JournalBadge,
  JournalEmptyState,
  SegmentedControl,
  passageProvenance,
  statusPhrase,
  statusTone,
  type ClassicalPassage
} from "./shared";
import { clipText, plainDashes } from "./plain-text";
import { plainRange } from "./plain-copy";

type Passage = ClassicalPassage & { kind?: "food" | "yoga" };
type EvidencePack = { organ: string; label?: string; food: Passage[]; yoga: Passage[] };
type SupportSection = "foods" | "7-day" | "21-day";

const SUPPORT_SECTIONS: ReadonlyArray<{ value: SupportSection; label: string }> = [
  { value: "foods", label: "All foods for this system" },
  { value: "7-day", label: "7-day plan" },
  { value: "21-day", label: "21-day plan" }
];

type OrganGroup = {
  slug: string;
  name: string;
  analyses: ElementOrganAnalysis[];
  eat: FoodItem[];
  limit: FoodItem[];
};

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MEAL_SLOTS = ["Breakfast", "Lunch", "Dinner"];

/** The two range names the journal uses (never "correct" or "optimal"). */
const LAB_RANGE = "Your lab's range";
const STANDARD_RANGE = "Standard range";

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

  // "70 to under 100" is a range whose upper limit is not itself in range (fasting glucose).
  const between = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to(?:\s+under)?)\s*(-?\d+(?:\.\d+)?)/i);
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

/** Best interval text for the gauge: the lab's clean printed range first, else the standard range. */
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

/** Names a range by where it came from: the lab's own print, or the standard range. */
function rangeName(a: ElementOrganAnalysis, text: string | undefined): string {
  return text && a.printedRange && text === a.printedRange ? LAB_RANGE : STANDARD_RANGE;
}

/** True when two range texts give the same limits ("7 - 56" and "7-56 U/L" are one range). */
function sameRange(a: string | undefined, b: string | undefined): boolean {
  const x = parseRange(a);
  const y = parseRange(b);
  if (!x || !y) return (a ?? "").trim() === (b ?? "").trim();
  return x.kind === y.kind && x.low === y.low && x.high === y.high;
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

function archiveHref(url: string): string {
  return url.replace(/\/download\//, "/details/").replace(/\/[^/]+_djvu\.txt$/, "");
}

function PassageList({ items }: { items: Passage[] }) {
  return (
    <>
      {items.map((passage, index) => (
        <blockquote className="hj-passage" key={`${passage.sourceId}-${passage.lineStart}-${index}`}>
          <p>“{plainDashes(passage.quote)}”</p>
          <cite>
            {passage.sourceTitle.replace(/\s*\(.*$/, "")}
            {passageProvenance(passage) ? ` · ${passageProvenance(passage)}` : ""}
            {passage.url ? (
              <>
                {" · "}
                <a href={archiveHref(passage.url)} target="_blank" rel="noopener noreferrer">
                  Read on archive.org
                  <i className="ti ti-external-link" aria-hidden />
                </a>
              </>
            ) : null}
          </cite>
        </blockquote>
      ))}
    </>
  );
}

function FoodCard({ food, passages, inTable = false }: { food: FoodItem; passages: Passage[]; inTable?: boolean }) {
  const diet = food.diet ?? "veg";
  const badge = diet === "veg" ? "Veg" : diet === "egg" ? "Egg" : "Non-veg";
  // A food the table above already explains keeps a short card: its why and
  // suggested use are not written out a second time on the same screen.
  return (
    <article className={`hj-foodcard hj-lift${inTable ? " is-in-table" : ""}`}>
      <div className="hj-foodcard-head">
        <FoodIcon name={food.name} group={food.group} />
        <div>
          <strong className="hj-foodcard-name">{food.name}</strong>
          <span className={`hj-diet-badge d-${diet}`}>{badge}</span>
        </div>
      </div>
      {inTable ? null : <p className="hj-foodcard-why">{plainDashes(food.why)}</p>}
      {food.howToEat && !inTable ? (
        <p className="hj-howto">
          <span className="hj-howto-lbl">Suggested use</span>
          {plainDashes(food.howToEat)}
        </p>
      ) : null}
      <div className="hj-foodcard-srcs">{food.sourceRefs.map((source) => sourceLabel(source)).join(" · ")}</div>
      {passages.length ? (
        <details className="hj-classical hj-food-texts">
          <summary>
            <i className="ti ti-book" aria-hidden />
            Where this is written ({passages.length} {passages.length === 1 ? "passage" : "passages"})
            <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
          </summary>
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

type MarkerScale = {
  value: number;
  unit?: string;
  kind: "between" | "atLeast" | "atMost";
  /** Which range the scale shows: the lab's printed one or the standard one. */
  rangeLabel: string;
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
  const rangeText = gaugeRangeText(analysis);
  const range = parseRange(rangeText);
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
        ? `${formatNum(low)} to ${formatNum(high)}%`
        : `${formatNum(low)} to ${formatNum(high)}${unit ? ` ${unit}` : ""}`
      : range.kind === "atLeast"
        ? `At least ${formatWithUnit(low!, unit)}`
        : `Up to ${formatWithUnit(high!, unit)}`;

  let gapText: string | null = null;
  let gapSide: MarkerScale["gapSide"] = null;
  if (range.kind === "between" && low != null && high != null) {
    if (value < low) {
      gapSide = "below";
      gapText = `${formatWithUnit(low - value, unit)} below the range`;
    } else if (value > high) {
      gapSide = "above";
      gapText = `${formatWithUnit(value - high, unit)} above the range`;
    } else {
      gapSide = "inside";
      gapText = "Within the range";
    }
  } else if (range.kind === "atLeast" && low != null) {
    if (value < low) {
      gapSide = "below";
      gapText = `${formatWithUnit(low - value, unit)} below the lower limit`;
    } else {
      gapSide = "inside";
      gapText = "At or above the lower limit";
    }
  } else if (range.kind === "atMost" && high != null) {
    if (value > high) {
      gapSide = "above";
      gapText = `${formatWithUnit(value - high, unit)} above the upper limit`;
    } else {
      gapSide = "inside";
      gapText = "At or below the upper limit";
    }
  }

  const gapTarget = gapSide === "above" ? highPosition : lowPosition;
  const gapLeft = Math.min(position, gapTarget);
  const gapWidth = Math.abs(gapTarget - position);

  return {
    value,
    unit,
    kind: range.kind,
    rangeLabel: rangeName(analysis, rangeText),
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
  const count = group.analyses.length;
  return (
    <section className="hj-nut-panel hj-nut-markers" aria-label="Results that need attention">
      <header>
        <strong>Needs attention</strong>
        <span>
          {count} {count === 1 ? "result" : "results"}
        </span>
      </header>
      <div className="hj-nut-marker-list">
        {group.analyses.map((analysis) => (
          <button
            type="button"
            key={`${analysis.elementKey}-${analysis.organSlug}`}
            className={selectedKey === analysis.elementKey ? "active" : ""}
            aria-pressed={selectedKey === analysis.elementKey}
            onClick={() => onSelect(analysis.elementKey)}
          >
            <i className={`s-${analysis.status}`} aria-hidden />
            <strong className="hj-nut-marker-name">{analysis.elementName}</strong>
            <JournalBadge tone={statusTone(analysis)} className="hj-nut-marker-badge">
              {statusPhrase(analysis)}
            </JournalBadge>
            <em>{formatValue(analysis)}</em>
          </button>
        ))}
      </div>
    </section>
  );
}

function MarkerScaleRail({ scale }: { scale: MarkerScale }) {
  const startVal =
    scale.bandStart != null ? formatWithUnit(scale.bandStart, scale.unit) : null;
  const endVal = scale.bandEnd != null ? formatWithUnit(scale.bandEnd, scale.unit) : null;

  const LABEL_GAP = 14;
  const startNearEnd = Math.abs(scale.highPosition - scale.lowPosition) < LABEL_GAP;

  // "You" sits above the rail and the range's ends below it, so a value just
  // past one end (the common "slightly high") never hides that end's number.
  const showStartTick = scale.kind === "between" && startVal != null && !startNearEnd;
  const showEndTick =
    (scale.kind === "between" || scale.kind === "atMost") &&
    endVal != null &&
    !(scale.kind === "between" && startNearEnd);
  const showTargetTick = scale.kind === "atLeast" && startVal != null;

  // The value itself is written once, in the "Your value" box above; the
  // scale only marks where it sits ("You") against the range's ends.
  return (
    <div className={`hj-mc-scale gap-${scale.gapSide ?? "none"}`} style={scale.styleVars} aria-hidden>
      <div className="hj-mc-scale-labels is-above">
        <div className="you" style={{ left: `calc(var(--marker-position) * 1%)` }}>
          <strong>You</strong>
        </div>
      </div>
      <div className="hj-mc-rail">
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

      <div className="hj-mc-scale-labels">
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
  const scale = buildMarkerScale(analysis);
  const note = fix?.why ?? analysis.whatItMeans;
  const band = analysis.band && analysis.band.toLowerCase() !== "normal" ? analysis.band : null;

  // One range is shown: the one the scale uses, named by where it came from.
  const shownRange = scale ? null : displayRangeText(analysis);
  const rangeLabel = scale?.rangeLabel ?? rangeName(analysis, shownRange ?? undefined);
  const rangeValue = scale?.bandLabel ?? (shownRange ? plainRange(shownRange) : "Not printed on the report");
  const otherRange =
    rangeLabel === LAB_RANGE &&
    analysis.referenceText &&
    !sameRange(analysis.referenceText, analysis.printedRange)
      ? analysis.referenceText
      : null;

  return (
    <section className={`hj-nut-panel hj-nut-selected hj-marker-card s-${analysis.status}`}>
      <div className="hj-mc-head">
        <div className="hj-mc-title">
          <span className="hj-mc-icon" aria-hidden>
            <i className="ti ti-droplet" />
          </span>
          <div>
            <h2>{analysis.elementName}</h2>
            <p>
              {analysis.organName}
              {band ? ` · ${band}` : ""}
            </p>
          </div>
        </div>
        <JournalBadge tone={statusTone(analysis)} className="hj-mc-badge">
          {statusPhrase(analysis)}
        </JournalBadge>
      </div>

      <div className="hj-mc-compare">
        <article>
          <header>
            <i className="ti ti-user" aria-hidden />
            Your value
          </header>
          <strong className={`s-${analysis.status}`}>{formatValue(analysis)}</strong>
          <small>{scale?.gapText ?? "From your report"}</small>
        </article>
        <article>
          <header>
            <i className="ti ti-ruler-2" aria-hidden />
            {rangeLabel}
          </header>
          <strong className="ok">{rangeValue}</strong>
          <small>
            {otherRange
              ? `${STANDARD_RANGE}: ${plainRange(otherRange)}`
              : rangeLabel === LAB_RANGE
                ? "As printed on your report"
                : "Used because the report has no readable range"}
          </small>
        </article>
      </div>

      {scale ? (
        <MarkerScaleRail scale={scale} />
      ) : (
        <p className="hj-nut-range-fallback">
          No scale is drawn for this test because its value and range cannot be compared directly. Lab results has the
          full detail.
        </p>
      )}

      {note ? (
        <footer className="hj-mc-foot">
          <p>
            <i className="ti ti-info-circle" aria-hidden />
            {plainDashes(note)}
          </p>
        </footer>
      ) : null}
      {fix?.note ? <p className="hj-nut-medical-note">{plainDashes(fix.note)}</p> : null}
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
          href={archiveHref(passage.url || "")}
          target="_blank"
          rel="noopener noreferrer"
          title={`“${clipText(plainDashes(passage.quote), 180)}”`}
        >
          <i className="ti ti-book" aria-hidden />
          {passage.sourceTitle.replace(/\s*\(.*$/, "")}
          {passage.lineStart ? ` · line ${passage.lineStart.toLocaleString()}` : ""}
        </a>
      ) : null}
    </div>
  );
}

function CorrectiveTable({ foods, packFood }: { foods: FoodItem[]; packFood: Passage[] }) {
  return (
    <section className="hj-nut-panel hj-nut-corrective" aria-label="Foods that may help">
      <header>
        <strong>Foods that may help</strong>
        <span>
          {foods.length} {foods.length === 1 ? "food" : "foods"}
        </span>
      </header>
      {foods.length ? (
        <>
          <p className="hj-nut-scroll-hint">
            <i className="ti ti-arrows-horizontal" aria-hidden />
            Swipe sideways to see every column.
          </p>
          <div className="hj-nut-food-table" role="region" aria-label="Foods that may help, as a table" tabIndex={0}>
            <div className="hj-nut-food-table-head">
              <span>Food</span><span>Why it may help</span><span>Suggested use</span><span>Source</span>
            </div>
            {foods.map((food) => (
              <div className="hj-nut-food-row" key={food.name}>
                <div><FoodIcon name={food.name} group={food.group} size={34} className="compact" /><strong>{food.name}</strong></div>
                <p>{plainDashes(food.why)}</p>
                <p>{plainDashes(food.howToEat ?? "Include it as part of a balanced meal.")}</p>
                <FoodEvidenceCell food={food} packFood={packFood} />
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="hj-nut-no-foods">Food is not the way to treat this result. Review it with your doctor.</p>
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
        A meal plan is not made for a baby under 6 months: breast milk or infant formula only (WHO). The pediatrician
        decides the next step for this result.
      </p>
    );
  }

  if (!mealFoods.length) {
    return <p className="hj-nut-no-foods">No meal plan is made for this result because it needs medical care, not a diet change.</p>;
  }

  return (
    <div className="hj-nut-plan">
      <div className="hj-nut-plan-intro">
        <div>
          <span>{days}-day meal plan</span>
          <strong>
            {marker.elementName}: {statusPhrase(marker)}
          </strong>
          <p>
            Built from the foods linked to this result and rotated for variety. It supports your care and cannot promise
            a change in the result.
          </p>
        </div>
        <div className="hj-nut-plan-basis">
          <span>Sources</span>
          <p>{sources.length ? sources.join(" · ") : "The nutrition sources in this journal"}</p>
        </div>
      </div>
      <div className="hj-nut-plan-grid">
        {schedule.map((day) => (
          <article key={day.day}>
            <header><span>Day {day.day}</span><small>{DAY_NAMES[(day.day - 1) % 7]}</small></header>
            {day.foods.map(({ slot, food }) => (
              <div className="hj-nut-plan-meal" key={`${day.day}-${slot}`}>
                <FoodIcon name={food.name} group={food.group} size={30} className="compact" />
                <div><small>{slot}</small><strong title={food.name}>{food.name}</strong></div>
              </div>
            ))}
          </article>
        ))}
      </div>
    </div>
  );
}

/** Deduped, in-range markers for the separate "In range" section. */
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
        <span className="hj-nut-normal-tick" aria-hidden>
          <i className="ti ti-check" />
        </span>
        <span>
          In range ({rows.length})<em>No action needed</em>
        </span>
        <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
      </summary>
      <div className="hj-nut-normal-grid">
        {rows.map((a) => {
          const range = displayRangeText(a);
          return (
            <div className="hj-nut-normal-row" key={a.elementKey}>
              <strong>{a.elementName}</strong>
              <span>{formatValue(a)}</span>
              <small>
                {range ? `${rangeName(a, range)}: ${plainRange(range)}` : "—"}
              </small>
              <JournalBadge tone={statusTone(a)} className="hj-nut-normal-badge">
                {statusPhrase(a)}
              </JournalBadge>
            </div>
          );
        })}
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
        pediatrician&apos;s advice instead.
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
  /** Foods the "Foods that may help" table already shows for the selected test. */
  const tableNames = useMemo(() => new Set(selectedFoods.map((food) => food.name)), [selectedFoods]);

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
      <section className="hj-view hj-nutrition-v2">
        <AgeNote patient={patient} />
        {nothingRead ? (
          <JournalEmptyState title="No lab values were read from this report" icon="ti-file-search">
            So there is no food plan yet. Upload the lab&apos;s original PDF or a clearer scan.
          </JournalEmptyState>
        ) : (
          <JournalEmptyState title="No results need attention" icon="ti-circle-check">
            Every value we read is in range, so there are no foods to correct. Keep your usual balanced plate.
          </JournalEmptyState>
        )}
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
      <nav className="hj-nut-organ-tabs" aria-label="Body systems with results that need attention">
        {groups.map((item) => {
          const count = item.analyses.length;
          const on = item.slug === group.slug;
          return (
            <button
              type="button"
              key={item.slug}
              className={on ? "active" : ""}
              aria-pressed={on}
              onClick={() => {
                setActiveOrgan(item.slug);
                setSelectedKey(item.analyses[0]?.elementKey ?? "");
                setSection("foods");
              }}
            >
              <span>{item.name}</span>
              <b>
                {count}
                <span className="sr-only"> {count === 1 ? "result needs" : "results need"} attention</span>
              </b>
            </button>
          );
        })}
      </nav>

      <div className="hj-nut-primary">
        <MarkerList group={group} selectedKey={selected.elementKey} onSelect={setSelectedKey} />
        <SelectedMarker analysis={selected} fix={selectedFix} />
        <CorrectiveTable foods={selectedFoods} packFood={pack?.food ?? []} />
      </div>

      <section className="hj-nut-support">
        <header className="hj-nut-support-head">
          <div>
            <h2>Nutrition support for {group.name}</h2>
            <p>Every food for this body system, or a 7 or 21-day meal plan for {selected.elementName}.</p>
          </div>
          <SegmentedControl
            options={SUPPORT_SECTIONS}
            value={section}
            onChange={setSection}
            label="Nutrition support sections"
          />
        </header>

        {section === "foods" ? (
          <>
            {allFoods.some((food) => tableNames.has(food.name)) ? (
              <p className="hj-foodcard-ref">
                <i className="ti ti-table" aria-hidden />
                Foods already in the table above are shown in short here; the table says why each may help and how
                to use it.
              </p>
            ) : null}
            <div className="hj-foodcards">
              {allFoods.map((food) => (
                <FoodCard
                  key={food.name}
                  food={food}
                  passages={matchPassages(food, pack?.food ?? []).slice(0, 3)}
                  inTable={tableNames.has(food.name)}
                />
              ))}
            </div>
            {group.limit.length ? (
              <details className="hj-nut-limit">
                <summary>
                  <i className="ti ti-hand-stop" aria-hidden />
                  Foods and habits to limit ({group.limit.length})
                  <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
                </summary>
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
          Educational nutrition support only. High or low lab values can have causes that food alone cannot correct;
          review the result with a qualified clinician.
        </p>
      </section>

      <NormalMarkers normals={normals} />
    </section>
  );
}
