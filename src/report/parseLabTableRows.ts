/**
 * Parse lab-result table rows from Indian lab PDF text (Tata 1mg / NRL style).
 * Filters out section headers, narrative sentences, and urine crystal rows.
 */

import { parseReferenceRange } from "./parseReferenceRange.js";

export type LabTableRow = {
  testName: string;
  /** Numeric value used for organ status (upper bound if value was "<x"). */
  value: number;
  /** Original token, e.g. "12.3" or "<4.20". */
  valueRaw: string;
  unit?: string;
  /** Lower bound of the lab's OWN printed reference range, if present. */
  refLow?: number;
  /** Upper bound of the lab's OWN printed reference range, if present. */
  refHigh?: number;
  /** Printed reference range text, e.g. "13.0-17.0". */
  refText?: string;
  /** Flag printed by the lab itself ("H" | "L"), if present. */
  printedFlag?: "H" | "L";
  rawLine: string;
};

// Broad set of common lab units (case-insensitive via the ROW_RE "i" flag) so
// reports from many vendors/formats parse, not just one lab style.
const UNITS =
  "g/dl|mg/dl|g/dL|mg/dL|u/l|U/L|iu/l|IU/L|iu/ml|IU/mL|U/mL|mEq/L|meq/l|mmol/l|mmol/L|µmol/L|umol/l|pmol/l|%|mg/L|ng/ml|ng/mL|ng/dl|pg/ml|pg/mL|μg/dL|µg/dL|ug/dL|μg/dl|mcg/dL|mcg/dl|10\\^3|10\\^6|10\\^9|10\\^12|/μL|/µL|/uL|million/cumm|lakhs/cumm|/cumm|cells/cu\\.mm|cells/µL|cu\\.mm|mm/hr|ratio|miu/l|mIU/L|µIU/mL|uIU/mL|fL|fl|pg|/hpf";

const ROW_RE = new RegExp(
  `^(.{2,72}?)[\\s\\t]+([0-9]+(?:\\.[0-9]+)?|<[0-9.]+)\\s*(${UNITS})?\\b`,
  "i"
);

/** Section headers / marketing lines that look like "Name 06" without a real unit. */
const SKIP_NAME =
  /(?:^--$|^okh[0-9]+$|health\s*0[0-9]|book more tests|your health journey|page\s+\d|patient id|doctor summary|men health checkup|vitamins?\s*&\s*minerals\s*0[0-9]|complete blood count\s*0[0-9]|lipid profile\s*0[0-9]|kidney health\s*0[0-9]|diabetes profile\s*0[0-9]|iron studies\s*0[0-9]|inflammatory markers\s*0[0-9]|liver health\s*0[0-9]|urine routine\s*0[0-9]|thyroid profile\s*0[0-9]|calcium and bone health\s*0[0-9])/i;

const SKIP_SUBSTR =
  /crystal|oxalate monohydrate|oxalate dihydrate|triple phosphate|amorphous|casts\b|epithelial|bacteria|yeast|mucus|nitrite|urobilinogen|ketone|protein\s*qualitative|appearance\b|colour\b|color\b|methodology|comment:|therefore|converts vitamin|hydroxylation|circadian variation|secreted in a dual|storage form of/i;

function normalizeName(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function parseValue(valueStr: string): { value: number; valueRaw: string } | null {
  const raw = valueStr.trim();
  let numStr = raw;
  if (raw.startsWith("<")) numStr = raw.slice(1);
  const value = Number(numStr);
  if (!Number.isFinite(value)) return null;
  return { value, valueRaw: raw };
}

export function parseLabTableRows(text: string): LabTableRow[] {
  const seen = new Map<string, LabTableRow>();

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length < 4) continue;

    const m = ROW_RE.exec(trimmed);
    if (!m) continue;

    const testName = normalizeName(m[1]!);
    const parsed = parseValue(m[2]!);
    if (!parsed) continue;

    const unit = m[3]?.trim();
    const nameLower = testName.toLowerCase();

    if (SKIP_NAME.test(nameLower)) continue;
    if (SKIP_SUBSTR.test(nameLower)) continue;
    if (testName.length > 70) continue;
    if (!unit && parsed.value >= 1 && parsed.value <= 31 && /health|profile|studies|routine/i.test(testName)) {
      continue;
    }

    const key = `${nameLower}|${parsed.valueRaw}|${(unit ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;

    // Everything after the value/unit on the line may carry the lab's own
    // printed reference range (e.g. "13.0-17.0") and/or a printed H/L flag.
    const remainder = trimmed.slice(m[0].length).trim();
    const ref = parseReferenceRange(remainder);
    let printedFlag: "H" | "L" | undefined;
    if (/\bhigh\b|↑|(?:^|\s)h(?:\s|\*|$)/i.test(remainder)) printedFlag = "H";
    else if (/\blow\b|↓|(?:^|\s)l(?:\s|\*|$)/i.test(remainder)) printedFlag = "L";

    seen.set(key, {
      testName,
      value: parsed.value,
      valueRaw: parsed.valueRaw,
      unit: unit || undefined,
      refLow: ref?.low,
      refHigh: ref?.high,
      refText: ref?.text,
      printedFlag,
      rawLine: trimmed.slice(0, 140)
    });
  }

  return [...seen.values()];
}
