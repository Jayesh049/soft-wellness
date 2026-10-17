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
};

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
  // Keep the best-scoring row per elementKey (document order breaks ties), so a
  // biomarker listed twice (summary + detailed panel) never surfaces a
  // mis-attached derived value.
  const bestByKey = new Map<string, ScoredRow>();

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
    if (!prev || score > prev._score) {
      bestByKey.set(el.key, { ...catalogRow, _score: score });
    }
  }

  for (const r of bestByKey.values()) {
    const { _score, ...clean } = r;
    void _score;
    out.push(clean);
  }
  out.push(...passthrough);

  return out.sort((a, b) => a.testName.localeCompare(b.testName));
}
