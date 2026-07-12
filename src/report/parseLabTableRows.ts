/**
 * Parse lab-result table rows from lab-report PDF text across many vendor
 * layouts. The key robustness step is separating the printed REFERENCE RANGE
 * from the RESULT VALUE so the value is read correctly regardless of column
 * order (value-before-range, range-before-value, or value on the next line).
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

// Broad set of common lab units so reports from many vendors parse.
const UNITS =
  "g/dl|mg/dl|u/l|iu/l|iu/ml|u/ml|meq/l|mmol/l|µmol/l|umol/l|pmol/l|%|mg/l|ng/ml|ng/dl|pg/ml|μg/dl|µg/dl|ug/dl|mcg/dl|miu/ml|miu/l|µiu/ml|uiu/ml|10\\^3/µl|10\\^3/ul|10\\^6/µl|10\\^9/l|10\\^12/l|10\\^3|10\\^6|10\\^9|10\\^12|/µl|/ul|million/ejaculate|million/ml|mill/ml|mil/ml|million|lakhs/cumm|million/cumm|/cumm|cells/cu\\.mm|cells/µl|cu\\.mm|mm/hr|ratio|fl|pg|/hpf|ml";
const UNIT_RE = new RegExp(`(${UNITS})`, "i");

// A two-sided printed range: "13.0 - 17.0", "70 to 99", "(13-17)". Captured with
// its index so the exact substring can be excised before reading the value.
const RANGE2_RE = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:-|–|—|to)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
// A result value: an optional "<" then a number.
// Guard against matching the leading "10" inside unit exponents like "10^3/µL".
const VALUE_NUM_RE = /<?\s?([0-9][0-9,]*(?:\.[0-9]+)?)(?!\^)/g;
const VALUE_ONLY_LINE_RE = /^<?\s?([0-9][0-9,]*(?:\.[0-9]+)?)\s*$/;

function findValueMatch(text: string, preferLast = false): RegExpExecArray | null {
  const matches = [...text.matchAll(VALUE_NUM_RE)];
  if (!matches.length) return null;
  const m = preferLast ? matches[matches.length - 1]! : matches[0]!;
  return [m[0], m[1]!] as unknown as RegExpExecArray;
}
// Split "<name> <whitespace> <value>" — the value lead-in is a digit or "<digit"
// (NOT "(digit", so test names containing "(25-OH)" etc. stay in the name).
const NAME_SPLIT_RE = /^(.{2,80}?)\s+(?=<?\s?[0-9])/;
// A line that is essentially just a value (used for value-on-next-line layouts).
const LONE_VALUE_RE = new RegExp(`^<?\\s?[0-9][0-9,]*(?:\\.[0-9]+)?\\s*(?:${UNITS})?\\s*$`, "i");

const SKIP_NAME =
  /(?:^--$|^okh[0-9]+$|health\s*0[0-9]|book more tests|your health journey|page\s+\d|patient\s*(?:id|name)|sample\s*id|doctor summary|men health checkup|age\s*\/\s*sex|referred by|reference range|vitamins?\s*&\s*minerals\s*0[0-9]|complete blood count\s*0[0-9]|lipid profile\s*0[0-9]|kidney health\s*0[0-9]|diabetes profile\s*0[0-9]|iron studies\s*0[0-9]|inflammatory markers\s*0[0-9]|liver health\s*0[0-9]|urine routine\s*0[0-9]|thyroid profile\s*0[0-9]|calcium and bone health\s*0[0-9])/i;

const SKIP_SUBSTR =
  /crystal|oxalate monohydrate|oxalate dihydrate|triple phosphate|amorphous|casts\b|epithelial|bacteria|yeast|mucus|nitrite|urobilinogen|ketone|protein\s*qualitative|appearance\b|colour\b|color\b|methodology|comment:|therefore|converts vitamin|hydroxylation|circadian variation|secreted in a dual|storage form of/i;

function normalizeName(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .replace(/\s*\([^)]*$/, "")
    .replace(/[:\-–(\s]+$/, "")
    .trim();
}

function isValueOnlyNextLine(nextLine?: string): boolean {
  return Boolean(nextLine && VALUE_ONLY_LINE_RE.test(nextLine.trim()));
}

function parseValue(valueStr: string): { value: number; valueRaw: string } | null {
  const raw = valueStr.trim();
  const numStr = (raw.startsWith("<") ? raw.slice(1) : raw).replace(/,/g, "").trim();
  const value = Number(numStr);
  if (!Number.isFinite(value)) return null;
  return { value, valueRaw: raw };
}

/** Try to parse one logical row from `remainder` (text after the test name). */
function parseRemainder(remainder: string, nextLine?: string): {
  value: number; valueRaw: string; unit?: string;
  refLow?: number; refHigh?: number; refText?: string; consumedNext: boolean;
} | null {
  const ref = parseReferenceRange(remainder);
  // Excise a two-sided range so it can't be misread as the value.
  const rm = RANGE2_RE.exec(remainder);
  const leftover = rm ? remainder.slice(0, rm.index) + " " + remainder.slice(rm.index + rm[0].length) : remainder;

  let valueSource = leftover;
  let consumedNext = false;
  let vm: RegExpExecArray | null = null;

  // Layout F: "Name (lo-hi unit)" on one line, numeric result on the next.
  if (isValueOnlyNextLine(nextLine) && (ref || rm)) {
    valueSource = nextLine!.trim();
    vm = findValueMatch(valueSource);
    consumedNext = true;
  } else {
    // Layout E puts the printed range before the unit/value; most other layouts
    // put the result first (A/B/C/D). Only prefer the last number when the
    // two-sided range token starts near the front of the remainder.
    const rangeAtStart = rm !== null && rm.index <= 6;
    vm = findValueMatch(leftover.trim(), rangeAtStart);
    if (!vm && nextLine && LONE_VALUE_RE.test(nextLine.trim())) {
      valueSource = nextLine.trim();
      vm = findValueMatch(valueSource);
      consumedNext = true;
    }
  }
  if (!vm) return null;

  const parsed = parseValue(vm[0]);
  if (!parsed) return null;

  // Unit: look in the value's own line first, else the remainder.
  const unit = (UNIT_RE.exec(valueSource)?.[1] ?? UNIT_RE.exec(remainder)?.[1])?.trim();

  return {
    value: parsed.value,
    valueRaw: parsed.valueRaw,
    unit,
    refLow: ref?.low,
    refHigh: ref?.high,
    refText: ref?.text,
    consumedNext
  };
}

/** Build a row from a candidate (name, remainder). Returns the row + whether the
 *  next line was consumed as the value, or null if it isn't a valid lab row. */
function buildRow(
  name: string,
  remainder: string,
  nextLine: string | undefined,
  rawLine: string
): { row: LabTableRow; consumedNext: boolean } | null {
  const nameNorm = normalizeName(name);
  const nameLower = nameNorm.toLowerCase();
  if (nameNorm.length < 2 || nameNorm.length > 70) return null;
  if (!/[a-z]/i.test(nameNorm)) return null; // a real test name has letters
  if (SKIP_NAME.test(nameLower) || SKIP_SUBSTR.test(nameLower)) return null;

  const r = parseRemainder(remainder, nextLine);
  if (!r) return null;

  // Require some lab-ish signal so headers ("Age/Sex: 45") don't count.
  const hasRange = r.refLow !== undefined || r.refHigh !== undefined;
  if (!r.unit && !hasRange) return null;

  let printedFlag: "H" | "L" | undefined;
  if (/\bhigh\b|↑|(?:\s|^)h(?:\s|\*|$)/i.test(remainder)) printedFlag = "H";
  else if (/\blow\b|↓|(?:\s|^)l(?:\s|\*|$)/i.test(remainder)) printedFlag = "L";

  return {
    row: {
      testName: nameNorm,
      value: r.value,
      valueRaw: r.valueRaw,
      unit: r.unit || undefined,
      refLow: r.refLow,
      refHigh: r.refHigh,
      refText: r.refText,
      printedFlag,
      rawLine: rawLine.slice(0, 140)
    },
    consumedNext: r.consumedNext
  };
}

export function parseLabTableRows(text: string): LabTableRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const seen = new Map<string, LabTableRow>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.length < 4) continue;
    // Many lab tests have names that start with digits (e.g. "25-Hydroxy Vitamin D"),
    // so we gate on "contains letters anywhere" instead of first character.
    if (!/[A-Za-z]/.test(line) && line[0] !== "(") continue; // rows start with a name
    const nextLine = lines[i + 1];

    // 1. Strict: "<name>  <value> <unit> <range>" (value lead-in is a digit/"<").
    let built: ReturnType<typeof buildRow> = null;
    const split = NAME_SPLIT_RE.exec(line);
    if (split) built = buildRow(split[1]!, line.slice(split[0].length), nextLine, line);
    // Value-on-next-line layouts (like the generator's F) often put a
    // reference range + unit on the current line and the numeric value on
    // the next line. A strict parse may accidentally treat the leading "10"
    // from "10^3/µL" as the result value, so we detect that situation:
    // if we see a two-sided range in this line and the next line looks like a
    // lone numeric value, force fallback parsing.
    if (
      built &&
      !built.consumedNext &&
      isValueOnlyNextLine(nextLine) &&
      RANGE2_RE.test(line)
    ) {
      built = null;
    }

    // 1b. "Name (lo-hi unit)" + value on next line (layout F).
    if (!built) {
      const paren = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(line);
      if (paren && isValueOnlyNextLine(nextLine)) {
        built = buildRow(paren[1]!, paren[2]!, nextLine, line);
      }
    }

    // 2. Fallback: the line carries a printed RANGE but the value is elsewhere
    //    (range-before-value on the same line, or value on the next line). Split
    //    the name off *before* the range and let buildRow find the value.
    if (!built) {
      const rm = RANGE2_RE.exec(line);
      if (rm && rm.index > 1 && /[a-z]/i.test(line.slice(0, rm.index))) {
        built = buildRow(line.slice(0, rm.index), line.slice(rm.index), nextLine, line);
      } else if (!/[0-9]/.test(line)) {
        // 3. Pure name line — value on the next line.
        built = buildRow(line, "", nextLine, line);
      }
    }

    if (!built) continue;
    if (built.consumedNext) i++; // next line was the value — don't re-parse it

    const row = built.row;
    const key = `${row.testName.toLowerCase()}|${row.valueRaw}|${(row.unit ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.set(key, row);
  }

  return [...seen.values()];
}
