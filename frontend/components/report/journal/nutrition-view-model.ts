/**
 * The Nutrition page's pure helpers (DESIGN 6.1): the range and its scale, the groups of
 * results that need attention with their foods, the meal plans, the split of the other rows
 * (in range, not judged, outside the lab's printed range) and the classical passage match.
 *
 * No React here, so tests import these functions instead of copying them. Every food list comes
 * from the shared functions (nutritionForElement for one result, buildOrganPlan for a body
 * system) with one report context, so the page shows what the other food pages show.
 */
import type { ElementOrganAnalysis, LabCatalogRow, ReportPatient } from "../../../lib/types";
import {
  buildOrganPlan,
  HELP_LEVEL_RANK,
  HERBAL_PREPARATION,
  ORGAN_NAME,
  ORGAN_SYSTEM_NAME,
  type FoodItem,
  type FoodRole,
  type NutritionEntry
} from "../../../lib/nutrition-kb";
import { nutritionForElement, type DoctorLine, type ResolvedElementFix } from "../../../lib/nutrition-elements";
import {
  nutritionContextFor,
  reportNutritionNotes,
  type NutritionContext,
  type NutritionContextRow
} from "../../../lib/nutrition-context";

/* ── ranges ──────────────────────────────────────────────────────────────── */
/** The two range names the journal uses (never "correct" or "optimal"). */
export const LAB_RANGE = "Your lab's range";
export const STANDARD_RANGE = "Standard range";

export type RangeKind = "between" | "atLeast" | "atMost";
export type ParsedRange = {
  kind: RangeKind;
  low?: number;
  high?: number;
  /** The limits as written in the range text (never rounded). */
  lowText?: string;
  highText?: string;
  /** "> 16" or "70 to under 100" or "< 5.7": the limit itself is outside the range. */
  exclusive?: boolean;
};

const NUM = String.raw`-?\d+(?:\.\d+)?`;
const BETWEEN = new RegExp(String.raw`(${NUM})\s*(?:-|–|—|to(\s+under)?)\s*(${NUM})`, "i");
const AT_LEAST = new RegExp(String.raw`(≥|>=|>|\bat\s*least\b|\bmore\s+than\b|\bmin(?:imum)?\b\.?)\s*:?\s*(${NUM})`, "i");
const AT_MOST = new RegExp(String.raw`(≤|<=|<|\bat\s*most\b|\bup\s*to\b|\bless\s+than\b|\bmax(?:imum)?\b\.?)\s*:?\s*(${NUM})`, "i");

/**
 * Reads a printed or standard range: text in brackets is dropped first ("(WHO 2024, child 5 to
 * 11 years)"), then whichever comes first wins, a comparator ("at least 11.5", "<= 99.9",
 * "> 16") or "X to Y" ("70 to under 100", "11.0-14.0").
 */
export function parseRange(text?: string | null): ParsedRange | null {
  if (!text) return null;
  let cleaned = text
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/,/g, "")
    .trim();
  // OCR debris such as "104 mg/dl <= 99.9" (the result bled into the range) keeps only "<= 99.9".
  cleaned = cleaned.replace(/^-?\d+(?:\.\d+)?\s*[a-zµ/%²³^\d.]*\s*(?=(?:<=|≥|>=|≤|<|>))/i, "").trim();

  const candidates: Array<{ index: number; range: ParsedRange }> = [];
  const between = BETWEEN.exec(cleaned);
  if (between) {
    const low = Number(between[1]);
    const high = Number(between[3]);
    if (Number.isFinite(low) && Number.isFinite(high) && high > low) {
      candidates.push({
        index: between.index,
        range: { kind: "between", low, high, lowText: between[1], highText: between[3], ...(between[2] ? { exclusive: true } : {}) }
      });
    }
  }
  const atLeast = AT_LEAST.exec(cleaned);
  if (atLeast) {
    const low = Number(atLeast[2]);
    if (Number.isFinite(low)) {
      candidates.push({ index: atLeast.index, range: { kind: "atLeast", low, lowText: atLeast[2], ...(/^>$|more/i.test(atLeast[1]) ? { exclusive: true } : {}) } });
    }
  }
  const atMost = AT_MOST.exec(cleaned);
  if (atMost) {
    const high = Number(atMost[2]);
    if (Number.isFinite(high)) {
      candidates.push({ index: atMost.index, range: { kind: "atMost", high, highText: atMost[2], ...(/^<$|less/i.test(atMost[1]) ? { exclusive: true } : {}) } });
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.index - b.index);
  return candidates[0].range;
}

/** Printed text that embeds the result (OCR bleed) is not a usable interval. */
export function isNoisyRangeText(text: string | undefined, value?: number): boolean {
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

type RangeRow = Pick<ElementOrganAnalysis, "referenceText" | "printedRange" | "measuredValue">;

/**
 * The range the verdict used: the analyzer's referenceText first (the range behind the High or
 * Low badge), so the scale never says "Within the range" next to "Low"; the lab's clean print
 * when the analyzer sent none.
 */
export function gaugeRangeText(a: RangeRow): string | undefined {
  const ref = a.referenceText;
  const printed = a.printedRange;
  if (ref && !isNoisyRangeText(ref, a.measuredValue) && parseRange(ref)) return ref;
  if (printed && !isNoisyRangeText(printed, a.measuredValue) && parseRange(printed)) return printed;
  if (ref && parseRange(ref)) return ref;
  if (printed && parseRange(printed)) return printed;
  return ref || printed || undefined;
}

/** The range shown where no scale is drawn (and in the In range list): the same choice. */
export function displayRangeText(a: RangeRow): string | undefined {
  return gaugeRangeText(a);
}

/** True when two range texts give the same limits ("7 - 56" and "7-56 U/L" are one range). */
export function sameRange(a: string | undefined, b: string | undefined): boolean {
  const x = parseRange(a);
  const y = parseRange(b);
  if (!x || !y) return (a ?? "").trim() === (b ?? "").trim();
  return x.kind === y.kind && x.low === y.low && x.high === y.high;
}

/** Names a range by where it came from: the lab's own print, or the standard range. */
export function rangeName(a: Pick<ElementOrganAnalysis, "printedRange">, text: string | undefined): string {
  if (!text || !a.printedRange) return STANDARD_RANGE;
  return text === a.printedRange || sameRange(text, a.printedRange) ? LAB_RANGE : STANDARD_RANGE;
}

/** Units are comparable only when the value's unit matches the range's unit family. */
export function unitsComparable(a: RangeRow & Pick<ElementOrganAnalysis, "measuredUnit">): boolean {
  const unit = (a.measuredUnit ?? "").toLowerCase();
  const refText = (gaugeRangeText(a) ?? "").toLowerCase();
  const valIsPercent = unit.includes("%");
  const refIsPercent = refText.includes("%");
  if (unit && refText && refIsPercent !== valIsPercent) return false;
  return true;
}

/* ── numbers and units ───────────────────────────────────────────────────── */
/** A unit shown in place of the report's short form (eGFR printed as "mL" or "mL/min"). */
export const DISPLAY_UNIT: Record<string, { from: RegExp; to: string }> = {
  egfr: { from: /^(ml|ml\s*\/\s*min)(\s*\/\s*1\.73\s*m(2|²))?$/i, to: "mL/min/1.73 m²" }
};

/** The word a unitless test's distance takes ("0.2 pH units above the range"). */
export const UNIT_WORD: Record<string, string> = {
  "semen-ph": "pH units",
  "urine-ph": "pH units",
  ph: "pH units"
};

export function displayUnit(a: Pick<ElementOrganAnalysis, "elementKey" | "measuredUnit">): string {
  const unit = (a.measuredUnit ?? "").trim();
  const rule = DISPLAY_UNIT[a.elementKey];
  return rule && rule.from.test(unit) ? rule.to : unit;
}

/** A number as the report wrote it (floating-point noise removed, never rounded). */
export function formatNum(n: number): string {
  return String(Number(n.toPrecision(12)));
}

export function formatWithUnit(n: number | string, unit?: string): string {
  const num = typeof n === "number" ? formatNum(n) : n;
  const u = (unit ?? "").trim();
  if (!u) return num;
  if (u === "%") return `${num}%`;
  return `${num} ${u}`;
}

/** The value with its shown unit; a finding with no number shows the lab's printed words (findingText), else "Not available". */
export function formatValue(a: Pick<ElementOrganAnalysis, "elementKey" | "measuredValue" | "measuredUnit">, finding?: string): string {
  if (a.measuredValue === undefined) return finding?.trim() || "Not available";
  return formatWithUnit(a.measuredValue, displayUnit(a));
}

/**
 * The words the lab printed for a result with no number (a urine dipstick "Positive 1+"), from
 * the report's lab catalog; undefined for a numeric result or when the lab printed nothing.
 */
export function findingText(
  a: Pick<ElementOrganAnalysis, "elementKey" | "measuredValue">,
  labCatalog?: readonly LabCatalogRow[] | null
): string | undefined {
  if (a.measuredValue !== undefined || !labCatalog) return undefined;
  // A finding's value is NaN in the analyzer and null once it is JSON: never a finite number.
  const row = labCatalog.find((r) => r.elementKey === a.elementKey && !Number.isFinite(r.value) && r.valueRaw?.trim());
  return row?.valueRaw.trim();
}

/** Band words that read as a diagnosis beside one value ("Diabetes", "Severe"): left out on this page. */
const DIAGNOSIS_BAND = /diabet|severe|indeterminate|defici|sufficien|impaired|myocardial|toxicity/i;

/** The band shown beside the body system: never a repeat of the badge ("High" next to "High") and never a diagnosis word. */
export function bandLabel(band: string | undefined, badge: string): string | null {
  const b = band?.trim();
  if (!b || /^normal$/i.test(b)) return null;
  if (b.toLowerCase().startsWith(badge.trim().toLowerCase())) return null;
  return DIAGNOSIS_BAND.test(b) ? null : b;
}

const decimals = (s: string) => (s.includes(".") ? s.split(".")[1].length : 0);

/** The distance between two numbers, to the decimals the report used (8.0 and 7.8 give 0.2). */
export function formatDiff(a: number, b: number): string {
  const places = Math.min(6, Math.max(decimals(formatNum(a)), decimals(formatNum(b))));
  return formatNum(Number(Math.abs(a - b).toFixed(places)));
}

/** A tick label under the scale, written like the value and the range above it (review 2026-10-24: one number format per card). */
export function tickLabel(n: number): string {
  return formatNum(n);
}

/* ── the range scale (DESIGN 6.2) ────────────────────────────────────────── */
export type MarkerScale = {
  value: number;
  unit: string;
  kind: RangeKind;
  rangeText: string;
  /** "Your lab's range" or "Standard range". */
  rangeLabel: string;
  /** The range in words, with the value's unit ("7.2 to 7.8", "At least 16 million/ml"). */
  bandLabel: string;
  /** Percent of the rail. */
  position: number;
  bandStart: number;
  bandEnd: number;
  /** The range's ends: short ticks under the rail, labelled with the number only. */
  ticks: Array<{ at: number; label: string; side: "start" | "end" }>;
  /** The exact distance, with its unit ("0.2 pH units above the range"). */
  gapText: string;
  gapSide: "below" | "above" | "inside";
  /** Set when the value is more than one span (or more than the limit itself) away: drawn at the edge with an arrow. */
  clamped: "below" | "above" | null;
  styleVars: Record<string, string>;
};

const clampPct = (n: number) => Math.max(4, Math.min(96, n));

/**
 * Band-centred positions. Between L and H the band is 25 to 75 of the rail and a value outside
 * sits 8 to 21 points past the nearer end (at the edge with an arrow when it is more than one
 * span away). "At least L" puts the limit at 40 with the good side right; "up to H" puts it at
 * 60 with the good side left. So the end labels are 50 points apart or alone, and "You" is never
 * on a range end.
 */
export function buildMarkerScale(a: ElementOrganAnalysis): MarkerScale | null {
  const rangeText = gaugeRangeText(a);
  const range = parseRange(rangeText);
  const value = a.measuredValue;
  if (!rangeText || !range || value === undefined || !Number.isFinite(value) || !unitsComparable(a)) return null;
  const unit = displayUnit(a);
  const word = !unit ? UNIT_WORD[a.elementKey] : undefined;
  const dist = (x: number, y: number) => (word ? `${formatDiff(x, y)} ${word}` : formatWithUnit(formatDiff(x, y), unit));

  let position: number;
  let bandStart: number;
  let bandEnd: number;
  let gapSide: MarkerScale["gapSide"] = "inside";
  let gapText: string;
  let d = 0;
  const ticks: MarkerScale["ticks"] = [];

  if (range.kind === "between" && range.low != null && range.high != null) {
    const L = range.low;
    const H = range.high;
    const span = H - L;
    bandStart = 25;
    bandEnd = 75;
    ticks.push({ at: 25, label: tickLabel(L), side: "start" }, { at: 75, label: tickLabel(H), side: "end" });
    const aboveEdge = range.exclusive ? value >= H : value > H;
    if (value < L) {
      d = (L - value) / span;
      position = 25 - (8 + 13 * Math.min(d, 1));
      gapSide = "below";
      gapText = `${dist(L, value)} below the range`;
    } else if (aboveEdge) {
      d = (value - H) / span;
      position = 75 + 8 + 13 * Math.min(d, 1);
      gapSide = "above";
      gapText = value === H ? "At the upper limit, which is just outside the range" : `${dist(value, H)} above the range`;
    } else {
      position = 25 + (50 * (value - L)) / span;
      gapText = "Within the range";
    }
  } else if (range.kind === "atLeast" && range.low != null) {
    const L = range.low;
    const base = Math.abs(L) || 1;
    bandStart = 40;
    bandEnd = 100;
    ticks.push({ at: 40, label: tickLabel(L), side: "start" });
    const belowEdge = range.exclusive ? value <= L : value < L;
    if (belowEdge) {
      d = (L - value) / base;
      position = 40 - (8 + 28 * Math.min(d, 1));
      gapSide = "below";
      gapText = value === L ? "At the lower limit, which is just outside the range" : `${dist(L, value)} below the lower limit`;
    } else {
      position = 40 + 56 * Math.min((value - L) / base, 1);
      gapText = range.exclusive ? "Above the lower limit" : "At or above the lower limit";
    }
  } else if (range.kind === "atMost" && range.high != null) {
    const H = range.high;
    const base = Math.abs(H) || 1;
    bandStart = 0;
    bandEnd = 60;
    ticks.push({ at: 60, label: tickLabel(H), side: "end" });
    const aboveEdge = range.exclusive ? value >= H : value > H;
    if (aboveEdge) {
      d = (value - H) / base;
      position = 60 + 8 + 28 * Math.min(d, 1);
      gapSide = "above";
      gapText = value === H ? "At the upper limit, which is just outside the range" : `${dist(value, H)} above the upper limit`;
    } else {
      position = H > 0 ? Math.max(4, (60 * value) / H) : 30;
      gapText = range.exclusive ? "Below the upper limit" : "At or below the upper limit";
    }
  } else {
    return null;
  }

  position = clampPct(position);
  const clamped: MarkerScale["clamped"] = d > 1 ? (gapSide === "below" ? "below" : "above") : null;
  const nearTick = gapSide === "above" ? (ticks.find((t) => t.side === "end") ?? ticks[0]) : (ticks.find((t) => t.side === "start") ?? ticks[0]);
  const gapLeft = gapSide === "inside" ? position : Math.min(position, nearTick.at);
  const gapWidth = gapSide === "inside" ? 0 : Math.abs(nearTick.at - position);

  const lowText = range.lowText ?? (range.low != null ? formatNum(range.low) : "");
  const highText = range.highText ?? (range.high != null ? formatNum(range.high) : "");
  const bandLabel =
    range.kind === "between"
      ? `${lowText} to ${range.exclusive ? "under " : ""}${formatWithUnit(highText, unit)}`
      : range.kind === "atLeast"
        ? `${range.exclusive ? "Above" : "At least"} ${formatWithUnit(lowText, unit)}`
        : `${range.exclusive ? "Below" : "Up to"} ${formatWithUnit(highText, unit)}`;

  return {
    value,
    unit,
    kind: range.kind,
    rangeText,
    rangeLabel: rangeName(a, rangeText),
    bandLabel,
    position,
    bandStart,
    bandEnd,
    ticks,
    gapText,
    gapSide,
    clamped,
    styleVars: {
      "--marker-position": String(position),
      "--range-start": String(bandStart),
      "--range-end": String(bandEnd),
      "--gap-left": String(gapLeft),
      "--gap-width": String(gapWidth)
    }
  };
}

/* ── the rows that do not need attention (DESIGN 6.1, 6.3) ───────────────── */
export type NormalsSplit = {
  /** Judged in range, inside the lab's print too. */
  inRange: ElementOrganAnalysis[];
  /** No range to judge by, with the reason. */
  notJudged: ElementOrganAnalysis[];
  /** Judged in range by the standard range, but outside the range the lab printed (D13). */
  outsidePrinted: ElementOrganAnalysis[];
};

function dedupeByKey(rows: readonly ElementOrganAnalysis[]): ElementOrganAnalysis[] {
  const out: ElementOrganAnalysis[] = [];
  for (const a of rows) {
    if (!a.elementKey) continue;
    const i = out.findIndex((b) => b.elementKey === a.elementKey);
    if (i < 0) out.push(a);
    else if (out[i].measuredValue === undefined && a.measuredValue !== undefined) out[i] = a;
  }
  return out;
}

/** True when the value lies outside the range the lab printed (units comparable, print readable). */
export function outsideLabPrint(a: ElementOrganAnalysis): boolean {
  const printed = a.printedRange;
  const v = a.measuredValue;
  if (!printed || v === undefined || isNoisyRangeText(printed, v)) return false;
  const r = parseRange(printed);
  if (!r) return false;
  const unit = (a.measuredUnit ?? "").toLowerCase();
  if (unit && unit.includes("%") !== printed.toLowerCase().includes("%")) return false;
  if (r.low != null && (r.kind === "atLeast" && r.exclusive ? v <= r.low : v < r.low)) return true;
  if (r.high != null && (r.exclusive ? v >= r.high : v > r.high)) return true;
  return false;
}

export function splitNormals(normals: readonly ElementOrganAnalysis[]): NormalsSplit {
  const split: NormalsSplit = { inRange: [], notJudged: [], outsidePrinted: [] };
  for (const a of dedupeByKey(normals)) {
    if (a.status === "informational") split.notJudged.push(a);
    else if (a.status === "normal" && outsideLabPrint(a)) split.outsidePrinted.push(a);
    else split.inRange.push(a);
  }
  const byName = (x: ElementOrganAnalysis, y: ElementOrganAnalysis) => x.elementName.localeCompare(y.elementName);
  split.inRange.sort(byName);
  split.notJudged.sort(byName);
  split.outsidePrinted.sort(byName);
  return split;
}

/* ── the groups of results that need attention (DESIGN 6.1) ──────────────── */
export type Urgency = "routine" | "soon" | "urgent";
const URGENCY_RANK: Record<Urgency, number> = { routine: 0, soon: 1, urgent: 2 };

/** Decision D7: iron studies, B12 and folate show in the Blood group on this page only. */
export const NUTRITION_GROUP: Record<string, string> = {
  ferritin: "blood",
  "iron-serum": "blood",
  tibc: "blood",
  uibc: "blood",
  "transferrin-saturation": "blood",
  "vitamin-b12": "blood",
  folate: "blood"
};

/** The name of a D7 group, as the analyzer names that panel (src/report/organPanels.ts), when no result of its own is in it. */
const NUTRITION_GROUP_NAME: Record<string, string> = { blood: "Blood & Bone Marrow" };

export const URGENT_DOCTOR_LINE = "This result needs a doctor's review today.";
export const SOON_DOCTOR_LINE = "Show this result to your doctor soon.";

/**
 * The one doctor message of a result (DESIGN section 3, step 15): the entry's own line with its
 * urgency raised to the analyzer's; with no line of its own, a plain line when the analyzer says
 * urgent (or soon, unless the result is usually not a concern). Never two.
 */
export function doctorFor(fix: ResolvedElementFix | null, analyzerUrgency: Urgency | undefined): DoctorLine | null {
  if (!fix || fix.informational) return null;
  const urgency: Urgency = analyzerUrgency ?? "routine";
  const notConcern = fix.help?.level === "not-a-concern";
  if (fix.doctor && (!notConcern || urgency === "urgent")) {
    const own: Urgency = fix.doctor.urgency ?? "routine";
    return { text: fix.doctor.text, urgency: URGENCY_RANK[urgency] > URGENCY_RANK[own] ? urgency : own };
  }
  if (urgency === "urgent") return { text: URGENT_DOCTOR_LINE, urgency: "urgent" };
  if (urgency === "soon" && !notConcern) return { text: SOON_DOCTOR_LINE, urgency: "soon" };
  return null;
}

export type NutritionResult = {
  analysis: ElementOrganAnalysis;
  /** The result's own answer: the same call (and context) every food page makes. */
  fix: ResolvedElementFix | null;
  doctor: DoctorLine | null;
  urgency: Urgency;
  /** Position in the report, for a stable sort. */
  order: number;
};

export type NutritionGroup = {
  slug: string;
  name: string;
  /** "reproductive system", for "Everyday foods for your ...". */
  systemName: string;
  results: NutritionResult[];
  /** The body system's foods, limits and results: buildOrganPlan, as every surface builds it. */
  plan: NutritionEntry;
  /** The results' shared notes, each once (the semen 3-month note). */
  notes: string[];
  /** True when decision D7 moved a result into this group. */
  regrouped: boolean;
};

export type NutritionPage = {
  ctx: NutritionContext;
  groups: NutritionGroup[];
  /** Shown once per report (pregnancy, warfarin), never per result. */
  reportNotes: string[];
  normals: NormalsSplit;
};

const toRow = (a: ElementOrganAnalysis): NutritionContextRow => ({
  elementKey: a.elementKey,
  elementName: a.elementName,
  status: a.status,
  ...(a.measuredValue !== undefined ? { measuredValue: a.measuredValue } : {})
});

/**
 * The page's model: the report context built once from every row read, the results that need
 * attention grouped by body system (deduped by test, D7 regrouping), each with its own answer and
 * one doctor line, and each group's foods from buildOrganPlan. Results sort by urgency, then by
 * how much diet can help (a lot first), then report order; groups by their most urgent result,
 * then by count.
 */
export function buildNutritionGroups(
  needs: readonly ElementOrganAnalysis[],
  normals: readonly ElementOrganAnalysis[],
  patient?: ReportPatient | null,
  opts: { vegOnly?: boolean } = {}
): NutritionPage {
  const ctx = nutritionContextFor([...needs, ...normals].map(toRow), patient);
  const bySlug = new Map<string, { slug: string; name?: string; rows: Array<{ a: ElementOrganAnalysis; order: number }>; regrouped: boolean }>();
  const unique = dedupeByKey(needs);
  unique.forEach((a, order) => {
    const own = a.organSlug || "general";
    const slug = NUTRITION_GROUP[a.elementKey] ?? own;
    const group = bySlug.get(slug) ?? { slug, rows: [], regrouped: false };
    if (slug === own && !group.name && a.organName) group.name = a.organName;
    if (slug !== own) group.regrouped = true;
    group.rows.push({ a, order });
    bySlug.set(slug, group);
  });

  const groups: NutritionGroup[] = [...bySlug.values()].map((g) => {
    const results: NutritionResult[] = g.rows.map(({ a, order }) => {
      const fix = nutritionForElement(a.elementKey, a.status, patient, { ctx, vegOnly: opts.vegOnly });
      const urgency: Urgency = a.urgency ?? "routine";
      return { analysis: a, fix, doctor: doctorFor(fix, urgency), urgency, order };
    });
    results.sort(
      (x, y) =>
        URGENCY_RANK[y.urgency] - URGENCY_RANK[x.urgency] ||
        (x.fix?.help ? HELP_LEVEL_RANK[x.fix.help.level] : 9) - (y.fix?.help ? HELP_LEVEL_RANK[y.fix.help.level] : 9) ||
        x.order - y.order
    );
    const plan = buildOrganPlan(results.map((r) => toRow(r.analysis)), g.slug, patient, { ctx, vegOnly: opts.vegOnly });
    const notes: string[] = [];
    for (const r of results) {
      const shared = r.fix?.sharedNote;
      if (shared && !notes.includes(shared)) notes.push(shared);
    }
    const fallbackName = ORGAN_NAME[g.slug] ?? g.slug;
    return {
      slug: g.slug,
      // A group made only of results moved here by D7 takes the body system's own name, not a moved result's organ.
      name: g.name ?? (g.regrouped ? (NUTRITION_GROUP_NAME[g.slug] ?? fallbackName) : (results[0]?.analysis.organName ?? fallbackName)),
      systemName: ORGAN_SYSTEM_NAME[g.slug] ?? fallbackName.toLowerCase(),
      results,
      plan,
      notes,
      regrouped: g.regrouped
    };
  });

  const topUrgency = (g: NutritionGroup) => Math.max(...g.results.map((r) => URGENCY_RANK[r.urgency]));
  const firstOrder = (g: NutritionGroup) => Math.min(...g.results.map((r) => r.order));
  groups.sort((x, y) => topUrgency(y) - topUrgency(x) || y.results.length - x.results.length || firstOrder(x) - firstOrder(y));

  return { ctx, groups, reportNotes: reportNutritionNotes(ctx), normals: splitNormals(normals) };
}

/* ── meal plans (DESIGN 6.3) ─────────────────────────────────────────────── */
export type MealSlot = "Breakfast" | "Lunch" | "Snack" | "Dinner";

/** A food's place in a plan; items written before roles existed get one from their group. */
export function mealRoleOf(f: FoodItem): FoodRole {
  if (f.role) return f.role;
  if (f.group === "herb") return "habit";
  if (f.group === "drink") return "drink";
  return "main";
}

const isHerbal = (f: FoodItem) => Boolean(f.tags?.includes("herbal")) || HERBAL_PREPARATION.test(f.name) || /\bjuice\b/i.test(f.name);

/** Only real foods fill a meal slot: never a drink, a habit, a first-aid step, a herbal preparation or a juice. */
export function isMealFood(f: FoodItem): boolean {
  const role = mealRoleOf(f);
  return (role === "main" || role === "breakfast" || role === "snack") && f.group !== "herb" && f.group !== "drink" && !isHerbal(f);
}

export type MealPlanDay = { day: number; meals: Array<{ slot: MealSlot; food: FoodItem }> };

export type MealPlan = {
  /** False when fewer than 3 meal foods exist (after the top-up): the page then says so plainly. */
  enough: boolean;
  mealFoodCount: number;
  days: MealPlanDay[];
  /** Drinks and habits, shown once under the plan as "Every day". */
  everyDay: FoodItem[];
  /** Distinct foods used across the plan. */
  distinct: number;
  /** Everyday foods of the body system were added to reach 3 meal foods. */
  toppedUp: boolean;
  /** True only with 7 or more distinct foods: only then does the page say "rotated for variety". */
  rotated: boolean;
  /** The slots the plan uses (Snack only when snack foods exist). */
  slots: MealSlot[];
};

/**
 * A plan of `days` days from a result's foods: breakfast from breakfast foods (else mains), lunch
 * and dinner from mains, a snack only when snack foods exist; never the same food twice in a day
 * when the pool allows. Drinks and habits are listed once as "Every day". With fewer than 3 meal
 * foods it tops up from `topUp` (the body system's everyday foods, already passed through the
 * report's limits).
 */
export function buildMealPlan(foods: readonly FoodItem[], days: number, opts: { topUp?: readonly FoodItem[] } = {}): MealPlan {
  const seen = new Set<string>();
  const meal: FoodItem[] = [];
  const everyDay: FoodItem[] = [];
  for (const f of foods) {
    const id = f.id || f.name;
    if (seen.has(id)) continue;
    seen.add(id);
    if (isMealFood(f)) meal.push(f);
    else if ((mealRoleOf(f) === "drink" || mealRoleOf(f) === "habit") && !isHerbal(f)) everyDay.push(f);
  }
  let toppedUp = false;
  for (const f of opts.topUp ?? []) {
    if (meal.length >= 3) break;
    const id = f.id || f.name;
    if (seen.has(id) || !isMealFood(f) || mealRoleOf(f) === "snack") continue;
    seen.add(id);
    meal.push(f);
    toppedUp = true;
  }
  const mains = meal.filter((f) => mealRoleOf(f) === "main");
  const breakfasts = meal.filter((f) => mealRoleOf(f) === "breakfast");
  const snacks = meal.filter((f) => mealRoleOf(f) === "snack");
  const slots: MealSlot[] = snacks.length ? ["Breakfast", "Lunch", "Snack", "Dinner"] : ["Breakfast", "Lunch", "Dinner"];
  const enough = meal.length >= 3 && mains.length + breakfasts.length > 0;
  if (!enough) return { enough, mealFoodCount: meal.length, days: [], everyDay, distinct: 0, toppedUp, rotated: false, slots };

  const pools: Record<MealSlot, FoodItem[]> = {
    Breakfast: breakfasts.length ? breakfasts : mains,
    Lunch: mains.length ? mains : breakfasts,
    Snack: snacks,
    Dinner: mains.length ? mains : breakfasts
  };
  // Lunch and dinner share one cursor, so they walk the mains together and differ within a day.
  const cursors: Record<"Breakfast" | "Main" | "Snack", number> = { Breakfast: 0, Main: 0, Snack: 0 };
  const cursorOf = (slot: MealSlot) => (slot === "Lunch" || slot === "Dinner" ? "Main" : slot);
  const used = new Set<string>();
  const out: MealPlanDay[] = [];
  for (let day = 1; day <= days; day++) {
    const today = new Set<string>();
    const meals: MealPlanDay["meals"] = [];
    for (const slot of slots) {
      const pool = pools[slot];
      const key = cursorOf(slot);
      let pick = pool[cursors[key] % pool.length];
      for (let k = 0; k < pool.length; k++) {
        const candidate = pool[(cursors[key] + k) % pool.length];
        if (!today.has(candidate.id || candidate.name)) {
          pick = candidate;
          cursors[key] = cursors[key] + k + 1;
          break;
        }
        if (k === pool.length - 1) cursors[key] += 1;
      }
      today.add(pick.id || pick.name);
      used.add(pick.id || pick.name);
      meals.push({ slot, food: pick });
    }
    out.push({ day, meals });
  }
  return { enough, mealFoodCount: meal.length, days: out, everyDay, distinct: used.size, toppedUp, rotated: used.size >= 7, slots };
}

/* ── classical passages (DESIGN 6.1) ─────────────────────────────────────── */
/** Words that say nothing about a food: a passage never matches through them. */
export const PASSAGE_STOP_WORDS: ReadonlySet<string> = new Set([
  "with", "high", "rich", "good", "seed", "seeds",
  "most", "meals", "meal", "every", "small", "handful", "through", "plain", "regular", "cooked", "portions", "steady",
  "amount", "week", "your", "doctor", "advises", "water", "foods", "food", "fresh", "large", "amounts", "many", "kinds",
  "place", "without", "sugar", "usual", "home", "made", "day", "days", "least", "each", "when", "feel", "part", "same",
  "other", "plenty", "eaten", "from", "well", "only", "also", "like", "such", "more", "less", "some", "into", "than"
]);

/** The single words a food is searched by: its searchTerms, else the useful words of its name. */
export function passageTerms(food: FoodItem): string[] {
  const role = mealRoleOf(food);
  if (role === "habit" || role === "action") return [];
  if (food.searchTerms?.length) return food.searchTerms.map((t) => t.toLowerCase()).filter((t) => t.length >= 3);
  return food.name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 4 && !PASSAGE_STOP_WORDS.has(w));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Classical passages that name the food itself (never through a generic word, never for a habit or a first-aid step). */
export function matchPassages<P extends { quote: string }>(food: FoodItem, pool: readonly P[]): P[] {
  const terms = passageTerms(food).filter((t) => !PASSAGE_STOP_WORDS.has(t));
  if (!terms.length) return [];
  const patterns = terms.map((t) => new RegExp(`\\b${escapeRe(t)}`, "i"));
  return pool.filter((p) => patterns.some((re) => re.test(p.quote)));
}
