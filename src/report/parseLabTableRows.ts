/**
 * Parse lab-result table rows from Indian lab PDF text (Tata 1mg / NRL style).
 * Filters out section headers, narrative sentences, and urine crystal rows.
 */

export type LabTableRow = {
  testName: string;
  /** Numeric value used for organ status (upper bound if value was "<x"). */
  value: number;
  /** Original token, e.g. "12.3" or "<4.20". */
  valueRaw: string;
  unit?: string;
  rawLine: string;
};

const UNITS =
  "g/dl|mg/dl|g/dL|mg/dL|u/l|U/L|mEq/L|meq/l|mmol/l|%|mg/L|ng/ml|ng/mL|pg/ml|μg/dL|ug/dL|μg/dl|10\\^3|10\\^6|/μL|/µL|mm/hr|ratio|iu/l|mIU/L|pg/mL|fL|pg|cells/cu\\.mm|cu\\.mm";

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

    seen.set(key, {
      testName,
      value: parsed.value,
      valueRaw: parsed.valueRaw,
      unit: unit || undefined,
      rawLine: trimmed.slice(0, 140)
    });
  }

  return [...seen.values()];
}
