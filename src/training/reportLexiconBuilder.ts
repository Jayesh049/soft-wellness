import { indexElementsByAlias } from "../report/organPanels.js";
import { parseLabTableRows } from "../report/parseLabTableRows.js";
import { matchRowToElement } from "../report/matchLabRowToElement.js";

export type ReportLexiconEntry = {
  testName: string;
  testNameNorm: string;
  elementKey: string;
  organSlug: string;
  value: number;
  valueRaw: string;
  unit?: string;
};

export type ReportGroundTruthRow = ReportLexiconEntry & {
  rawLine: string;
  matched: boolean;
};

export type ReportLexiconModel = {
  version: 1;
  sourcePdf: string;
  trainedAt: string;
  pdfCharCount: number;
  totalParsedRows: number;
  matchedRows: number;
  entries: ReportLexiconEntry[];
  /** All clinically parsed rows from the PDF (matched or not). */
  allRows: ReportGroundTruthRow[];
};

export function buildReportLexiconFromPdfText(
  text: string,
  opts: { sourcePdf: string }
): ReportLexiconModel {
  const index = indexElementsByAlias();
  const parsed = parseLabTableRows(text);
  const seenNorm = new Set<string>();
  const entries: ReportLexiconEntry[] = [];
  const allRows: ReportGroundTruthRow[] = [];

  for (const row of parsed) {
    const testNameNorm = row.testName.toLowerCase().replace(/\s+/g, " ").trim();
    const el = matchRowToElement(row.testName, index, row.unit);

    const ground: ReportGroundTruthRow = {
      testName: row.testName,
      testNameNorm,
      elementKey: el?.key ?? "",
      organSlug: el?.organSlug ?? "",
      value: row.value,
      valueRaw: row.valueRaw,
      unit: row.unit,
      rawLine: row.rawLine,
      matched: Boolean(el)
    };
    allRows.push(ground);

    if (!el || seenNorm.has(testNameNorm)) continue;
    seenNorm.add(testNameNorm);
    entries.push({
      testName: row.testName,
      testNameNorm,
      elementKey: el.key,
      organSlug: el.organSlug,
      value: row.value,
      valueRaw: row.valueRaw,
      unit: row.unit
    });
  }

  return {
    version: 1,
    sourcePdf: opts.sourcePdf,
    trainedAt: new Date().toISOString(),
    pdfCharCount: text.length,
    totalParsedRows: parsed.length,
    matchedRows: entries.length,
    entries,
    allRows
  };
}
