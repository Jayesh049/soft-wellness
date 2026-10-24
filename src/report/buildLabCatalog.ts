import { indexElementsByAlias, indexElementsByKey, type IndexedElement } from "./organPanels.js";
import { parseLabTableRows } from "./parseLabTableRows.js";
import { scoreRowAgainstIndex, urineKeyForFinding, type ReportContext } from "./matchLabRowToElement.js";
import { getReportLexiconNameMap } from "./reportLexicon.js";
import { valueInKbUnit } from "./interpretLab.js";

export type LabCatalogRow = {
  testName: string;
  /**
   * NaN for a urine finding printed without a number ("Positive", "Trace",
   * "2+", "Plenty"): it is out of the printed normal (negative), and no number
   * is made up for it. `valueRaw` holds the finding as printed. Sent as null in JSON.
   */
  value: number;
  valueRaw: string;
  unit?: string;
  organSlug?: string;
  organName?: string;
  elementKey?: string;
  elementName?: string;
  /** Lab's OWN printed reference range (preferred over built-in when present). */
  refLow?: number;
  refHigh?: number;
  refText?: string;
  /** Flag printed by the lab itself. */
  printedFlag?: "H" | "L";
  /**
   * Set on a second printing of a test with a different value: the element key
   * of the row that is used for the verdict. This row keeps its organ and its
   * value so nothing is dropped, but carries no element key, so no rule or view
   * counts the test twice.
   */
  duplicateOf?: string;
  /**
   * Set on the row used for the verdict when the same test is printed more
   * than once with different values and neither printing is the fuller one
   * (both with a printed range and unit, or both without). Both are shown;
   * the Body Map shows the value furthest outside its range, and no disease
   * rule reads this test on its own (inferDiseasesFromLabs.ts).
   */
  duplicateConflict?: true;
};

/** A row whose printed range has at least one bound. */
const hasPrintedRange = (r: { refLow?: number; refHigh?: number }) => r.refLow !== undefined || r.refHigh !== undefined;

/** A printing with both a printed range and a unit: the one the lab set out in full. */
const isFullPrinting = (r: { refLow?: number; refHigh?: number; unit?: string }) => hasPrintedRange(r) && Boolean(r.unit?.trim());

/**
 * How far a value sits outside its range, as a share of the limit it crossed
 * (0 inside): the printed range when there is one, else the element's built-in
 * range in its own unit. Used only to choose between two printings of one test,
 * so the order they are printed in never decides.
 */
function outsideShare(row: LabCatalogRow, el: IndexedElement): number {
  const printed = hasPrintedRange(row);
  const value = printed ? row.value : valueInKbUnit(row.value, row.unit, el.unit, el.key);
  const low = printed ? row.refLow : el.normalLow;
  const high = printed ? row.refHigh : el.normalHigh;
  if (high !== undefined && value > high) return (value - high) / Math.max(Math.abs(high), 1e-9);
  if (low !== undefined && value < low) return (low - value) / Math.max(Math.abs(low), 1e-9);
  return 0;
}

/** A test name without bracketed parts, case or punctuation: "HbA1c (Glycated Hemoglobin)" is "hba1c". */
const bareName = (name: string) => name.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Two rows are the same test printed twice: the same name (brackets aside) and
 * the same unit, and the second reads as a table row, not a sentence (a long
 * "range" text is a doctor's note such as "TSH >6 with symptoms ...").
 */
function sameTest(a: LabCatalogRow, b: LabCatalogRow): boolean {
  const unit = (u?: string) => (u ?? "").toLowerCase().replace(/\s+/g, "");
  if (unit(a.unit) !== unit(b.unit) || (a.refText ?? "").length > 80) return false;
  const x = bareName(a.testName);
  const y = bareName(b.testName);
  return x.length > 0 && x === y;
}

/** True when the report is a semen analysis — enables generic semen-row names. */
function isSemenAnalysisContext(text: string): boolean {
  const t = text.toLowerCase();
  // The heading alone says what the report is.
  if (/\b(?:semen|seminal fluid) analysis\b/.test(t)) return true;
  const signals = [
    "semen", "sperm", "ejaculate", "androlog", "seminal", "azoospermia",
    "oligozoospermia", "asthenozoospermia", "teratozoospermia", "motility",
    "who 2020", "who 2021", "morphology (% normal)"
  ];
  let hits = 0;
  for (const s of signals) if (t.includes(s)) hits++;
  return hits >= 2;
}

/** A urine routine (physical, chemical or microscopic examination of urine): a bare "pH" row is the urine pH. */
function isUrineContext(text: string): boolean {
  const t = text.toLowerCase();
  return /\burin(?:e|alysis)\b/.test(t) && /routine|microscop|dipstick|specific gravity|pus cells?|chemical exam|physical exam|deposits/.test(t);
}

/** An arterial blood gas: a bare "pH" row is the blood pH. */
function isBloodGasContext(text: string): boolean {
  const t = text.toLowerCase();
  return /arterial blood gas|\babg\b/.test(t) || (/\bp(?:a)?co2\b/.test(t) && /\bp(?:a)?o2\b/.test(t));
}

/** A stool examination: its pus cells and red cells per field are not urine results. */
function isStoolContext(text: string): boolean {
  return /\bstool\b|\bf(?:a)?ecal\b|\bf(?:a)?eces\b/i.test(text);
}

/**
 * Which kind of report the text is, so the lab table and the free-text scan
 * (extractMeasurements.ts) read the generic row names the same way.
 */
export function reportKindOf(text: string): { semen: boolean; context: ReportContext } {
  return {
    semen: isSemenAnalysisContext(text),
    context: { urine: isUrineContext(text), bloodGas: isBloodGasContext(text), stool: isStoolContext(text) }
  };
}

/**
 * The urine test of a finding printed without a number, or undefined. It is a
 * urine result when its name says urine or the report is a urine routine;
 * nitrite and leukocyte esterase are urine tests wherever they are printed. A
 * semen or stool report's "Pus cells: Plenty", or "C-Reactive Protein:
 * Positive" on a blood report, is not.
 */
function findingKeyOf(testName: string, semen: boolean, context: ReportContext): string | undefined {
  const key = urineKeyForFinding(testName);
  if (!key || /urin/i.test(testName)) return key;
  if (semen || (context.stool && !context.urine)) return undefined;
  return context.urine || key === "urine-nitrite" || key === "urine-leukocyte-esterase" ? key : undefined;
}

/** The same printed result: the same number, or for a finding with no number ("Positive") the same words. */
const sameValue = (a: LabCatalogRow, b: LabCatalogRow) =>
  Number.isNaN(a.value) && Number.isNaN(b.value) ? a.valueRaw.toLowerCase() === b.valueRaw.toLowerCase() : a.value === b.value;

export function buildLabCatalog(text: string): LabCatalogRow[] {
  const index = indexElementsByAlias();
  const byKey = indexElementsByKey();
  const lexicon = getReportLexiconNameMap();
  const rows = parseLabTableRows(text);
  const { semen: semenContext, context } = reportKindOf(text);
  const seen = new Set<string>();
  const out: LabCatalogRow[] = [];

  type ScoredRow = LabCatalogRow & { _score: number; _outside: number };
  const passthrough: LabCatalogRow[] = []; // rows that matched no element
  // One row per elementKey decides the verdict, so a biomarker listed twice
  // (summary + detailed panel) is never counted twice and never surfaces a
  // mis-attached derived value. The best match score wins; between equally good
  // matches the printing with a printed range and unit wins, as the one the lab
  // set out in full. Between two printings of the same test that are equally
  // full, the value further outside its range is shown (then the higher value),
  // so the order they are printed in never decides, and the test is marked
  // `duplicateConflict`; other equal rows keep document order. A second
  // printing with a different value is kept as well (see `duplicateOf`), never
  // silently dropped.
  const bestByKey = new Map<string, ScoredRow>();
  const others: ScoredRow[] = [];
  const better = (a: ScoredRow, b: ScoredRow): boolean => {
    if (a._score !== b._score) return a._score > b._score;
    if (isFullPrinting(a) !== isFullPrinting(b)) return isFullPrinting(a);
    if (hasPrintedRange(a) !== hasPrintedRange(b)) return hasPrintedRange(a);
    if (!sameTest(a, b)) return false;
    return a._outside !== b._outside ? a._outside > b._outside : a.value > b.value;
  };

  for (const row of rows) {
    const key = `${row.testName.toLowerCase()}|${row.valueRaw}|${row.unit ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    // A finding printed without a number ("Nitrite: Positive") is a urine test,
    // matched by its name; a numeric row goes through the alias index.
    const findingKey = Number.isNaN(row.value) ? findingKeyOf(row.testName, semenContext, context) : undefined;
    const match = Number.isNaN(row.value)
      ? findingKey && byKey.get(findingKey)
        ? { element: byKey.get(findingKey)!, matchedAlias: row.testName, score: 900 }
        : null
      : scoreRowAgainstIndex(row.testName, index, row.unit, lexicon, semenContext, row.refLow, context);
    const el = match?.element;
    const catalogRow: LabCatalogRow = {
      testName: row.testName,
      value: row.value,
      valueRaw: row.valueRaw,
      unit: row.unit,
      organSlug: el?.organSlug,
      organName: el?.organName,
      elementKey: el?.key,
      elementName: el?.name,
      refLow: row.refLow,
      refHigh: row.refHigh,
      refText: row.refText,
      printedFlag: row.printedFlag
    };
    if (!el) {
      passthrough.push(catalogRow);
      continue;
    }
    const prev = bestByKey.get(el.key);
    let score = match!.score;
    // Prefer a row whose unit family matches the organ-panel unit (ng/dL vs %).
    if (row.unit && el.unit) {
      const ru = row.unit.toLowerCase();
      const eu = el.unit.toLowerCase();
      if (ru.includes("%") === eu.includes("%")) score += 50;
      if (/ng\/?\s*d?l/.test(ru) && /ng\/?\s*d?l/.test(eu)) score += 40;
    }
    // Prefer rows that actually look like the biomarker name (not prose).
    if (new RegExp(`\\b${el.key.replace(/-/g, "[- ]?")}\\b`, "i").test(row.testName) ||
        el.aliases.some((a) => a.length > 3 && row.testName.toLowerCase().includes(a))) {
      score += 20;
    }
    const scored: ScoredRow = { ...catalogRow, _score: score, _outside: outsideShare(catalogRow, el) };
    if (!prev || better(scored, prev)) {
      if (prev) others.push(prev);
      bestByKey.set(el.key, scored);
    } else {
      others.push(scored);
    }
  }

  // A second printing of the same test (same name, same unit) with a different
  // value is kept, without an element key, so the reader still sees it. The
  // same value adds nothing, and a row that is another test or a sentence that
  // merely names this one ("Optimize glycemic control to get HbA1c 3 %") is
  // left out as before. When neither printing is the fuller one, the test is
  // marked as a conflict on the row used for the verdict.
  const secondPrintings = others.filter((r) => {
    const kept = bestByKey.get(r.elementKey!)!;
    return !sameValue(r, kept) && sameTest(r, kept);
  });
  const conflicting = new Set(
    secondPrintings.filter((r) => isFullPrinting(r) === isFullPrinting(bestByKey.get(r.elementKey!)!)).map((r) => r.elementKey!)
  );
  for (const [key, r] of bestByKey) {
    const { _score, _outside, ...clean } = r;
    void _score;
    void _outside;
    out.push(conflicting.has(key) ? { ...clean, duplicateConflict: true } : clean);
  }
  for (const r of secondPrintings) {
    const { _score, _outside, elementKey, ...rest } = r;
    void _score;
    void _outside;
    out.push({ ...rest, elementName: undefined, duplicateOf: elementKey });
  }
  out.push(...passthrough);

  return out.sort((a, b) => a.testName.localeCompare(b.testName));
}
