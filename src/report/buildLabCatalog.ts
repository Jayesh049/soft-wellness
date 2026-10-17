import { indexElementsByAlias } from "./organPanels.js";
import { parseLabTableRows } from "./parseLabTableRows.js";
import { scoreRowAgainstIndex } from "./matchLabRowToElement.js";
import { getReportLexiconNameMap } from "./reportLexicon.js";

export type LabCatalogRow = {
  testName: string;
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
};

/** A row whose printed range has at least one bound. */
const hasPrintedRange = (r: { refLow?: number; refHigh?: number }) => r.refLow !== undefined || r.refHigh !== undefined;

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
  const signals = [
    "semen", "sperm", "ejaculate", "androlog", "seminal", "azoospermia",
    "oligozoospermia", "asthenozoospermia", "teratozoospermia", "motility",
    "who 2020", "who 2021", "morphology (% normal)"
  ];
  let hits = 0;
  for (const s of signals) if (t.includes(s)) hits++;
  return hits >= 2;
}

export function buildLabCatalog(text: string): LabCatalogRow[] {
  const index = indexElementsByAlias();
  const lexicon = getReportLexiconNameMap();
  const rows = parseLabTableRows(text);
  const semenContext = isSemenAnalysisContext(text);
  const seen = new Set<string>();
  const out: LabCatalogRow[] = [];

  type ScoredRow = LabCatalogRow & { _score: number };
  const passthrough: LabCatalogRow[] = []; // rows that matched no element
  // One row per elementKey decides the verdict, so a biomarker listed twice
  // (summary + detailed panel) is never counted twice and never surfaces a
  // mis-attached derived value. The best match score wins; between equally good
  // matches the row with a printed reference range wins, as the one the lab set
  // out in full; then document order. A second printing with a different value
  // is kept as well (see `duplicateOf`), never silently dropped.
  const bestByKey = new Map<string, ScoredRow>();
  const others: ScoredRow[] = [];
  const better = (a: ScoredRow, b: ScoredRow): boolean =>
    a._score !== b._score ? a._score > b._score : hasPrintedRange(a) && !hasPrintedRange(b);

  for (const row of rows) {
    const key = `${row.testName.toLowerCase()}|${row.valueRaw}|${row.unit ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const match = scoreRowAgainstIndex(row.testName, index, row.unit, lexicon, semenContext, row.refLow);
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
    const scored: ScoredRow = { ...catalogRow, _score: score };
    if (!prev || better(scored, prev)) {
      if (prev) others.push(prev);
      bestByKey.set(el.key, scored);
    } else {
      others.push(scored);
    }
  }

  for (const r of bestByKey.values()) {
    const { _score, ...clean } = r;
    void _score;
    out.push(clean);
  }
  // A second printing of the same test (same name, same unit) with a different
  // value is kept, without an element key, so the reader still sees it. The
  // same value adds nothing, and a row that is another test or a sentence that
  // merely names this one ("Optimize glycemic control to get HbA1c 3 %") is
  // left out as before.
  for (const r of others) {
    const kept = bestByKey.get(r.elementKey!)!;
    if (r.value === kept.value || !sameTest(r, kept)) continue;
    const { _score, elementKey, ...rest } = r;
    void _score;
    out.push({ ...rest, elementName: undefined, duplicateOf: elementKey });
  }
  out.push(...passthrough);

  return out.sort((a, b) => a.testName.localeCompare(b.testName));
}
