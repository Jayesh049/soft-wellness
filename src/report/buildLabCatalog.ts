import { indexElementsByAlias } from "./organPanels.js";
import { parseLabTableRows } from "./parseLabTableRows.js";
import { matchRowToElement } from "./matchLabRowToElement.js";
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

export function buildLabCatalog(text: string): LabCatalogRow[] {
  const index = indexElementsByAlias();
  const lexicon = getReportLexiconNameMap();
  const rows = parseLabTableRows(text);
  const seen = new Set<string>();
  const out: LabCatalogRow[] = [];

  for (const row of rows) {
    const key = `${row.testName.toLowerCase()}|${row.valueRaw}|${row.unit ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const el = matchRowToElement(row.testName, index, row.unit, lexicon);
    out.push({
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
    });
  }

  return out.sort((a, b) => a.testName.localeCompare(b.testName));
}
