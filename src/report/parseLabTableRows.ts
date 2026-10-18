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

// Broad set of common lab units so reports from many vendors parse. The
// microgram spellings of µg/L come before g/L, or "g/L" would be read inside
// "µg/L"; ng/L (hs-troponin), mmol/mol (IFCC HbA1c) and g/L (haemoglobin,
// albumin) are kept so the value is converted, not read in the wrong unit.
const UNITS =
  "g/dl|µg/l|μg/l|ug/l|mcg/l|g/l|mg/dl|u/l|iu/l|iu/ml|u/ml|meq/l|mmol/mol|mmol/l|µmol/l|umol/l|pmol/l|%|mg/l|ng/ml|ng/dl|ng/l|pg/ml|μg/dl|µg/dl|ug/dl|mcg/dl|miu/ml|miu/l|µiu/ml|uiu/ml|10\\^3/µl|10\\^3/ul|10\\^6/µl|10\\^9/l|10\\^12/l|10\\^3|10\\^6|10\\^9|10\\^12|m/µl|m/ul|mill/µl|mill/ul|million/µl|million/ul|/µl|/ul|million/ejaculate|million/ml|mill/ml|mil/ml|million|lakhs?/c(?:u\\.?)?mm|lacs?/c(?:u\\.?)?mm|million/cumm|/cumm|cells/cu\\.mm|cells/µl|cu\\.mm|mm/hr|ratio|fl|pg|/hpf|ml";

/** The unit spellings the row parser reads, shared with the free-text scan (extractMeasurements.ts). */
export const LAB_UNITS = UNITS;
const UNIT_RE = new RegExp(`(${UNITS})`, "i");

// A two-sided printed range: "13.0 - 17.0", "70 to 99", "(13-17)". Captured with
// its index so the exact substring can be excised before reading the value.
const RANGE2_RE = /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(?:-|–|—|to)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
// A one-sided printed limit: "< 200", "<=5.7", "≥ 40", "up to 5.7".
const RANGE1_RE =
  /(?:<=?|≤|>=?|≥|up\s*to|less\s*than|greater\s*than|below|above)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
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
// The comparator belongs to the range, not the name, so "HDL Cholesterol > 40"
// splits after "Cholesterol" instead of leaving a dangling ">" in the test name.
const NAME_SPLIT_RE = /^(.{2,80}?)\s+(?=[<>≤≥]?=?\s?[0-9])/;
// A line that is essentially just a value (used for value-on-next-line layouts).
const LONE_VALUE_RE = new RegExp(`^<?\\s?[0-9][0-9,]*(?:\\.[0-9]+)?\\s*(?:${UNITS})?\\s*$`, "i");

const SKIP_NAME =
  /(?:^--$|^okh[0-9]+$|health\s*0[0-9]|book more tests|your health journey|page\s+\d|patient\s*(?:id|name)|sample\s*id|doctor summary|men health checkup|age\s*\/\s*sex|referred by|reference range|vitamins?\s*&\s*minerals\s*0[0-9]|complete blood count\s*0[0-9]|lipid profile\s*0[0-9]|kidney health\s*0[0-9]|diabetes profile\s*0[0-9]|iron studies\s*0[0-9]|inflammatory markers\s*0[0-9]|liver health\s*0[0-9]|urine routine\s*0[0-9]|thyroid profile\s*0[0-9]|calcium and bone health\s*0[0-9])/i;

const SKIP_SUBSTR =
  /crystal|oxalate monohydrate|oxalate dihydrate|triple phosphate|amorphous|casts\b|epithelial|bacteria|yeast|mucus|nitrite|urobilinogen|ketone|protein\s*qualitative|appearance\b|colour\b|color\b|methodology|comment:|therefore|converts vitamin|hydroxylation|circadian variation|diurnal variation|secreted in a dual|storage form of/i;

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
  // Excise the printed range so it can't be misread as the value. Plenty of
  // analytes have a one-sided limit ("Cholesterol < 200", "HDL > 40"), and
  // ignoring those made the bound itself get reported as the result.
  const rm = RANGE2_RE.exec(remainder) ?? RANGE1_RE.exec(remainder);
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
    // range token starts near the front of the remainder.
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

/**
 * Letterhead, footer and heading lines that contain digits and therefore parse
 * as a "result" unless rejected. Real cases seen on a scanned semen report:
 *   "Hospital Secor 119,Noida- 201305, UP. India 4919953777448 ..."
 *      → testName "Hospital Secor", value 119, range 119–201305
 *   "Reference values: 1.4ml to 5.5ml"
 *      → testName "Reference values", value 1.4 (the range read as a result)
 * Both then compete with genuine rows for an element match.
 */
const JUNK_LINE_RE =
  /\b(?:reference\s+(?:value|range|interval)s?|normal\s+range|hospital|clinic|centre|center|pvt\.?\s*ltd|reg\.?\s*office|cin\s*:|gstin|address|village|sector|secor|floor|road|street|pin\s*code|phone|tel\.?|fax|email|e-?mail|www\.|http|@[a-z]|india|delhi|noida|mumbai|report\s+(?:generated|printed)|page\s+\d+\s+of)\b/i;

/** A "range" spanning orders of magnitude is an address/ID, not a lab interval. */
function rangeIsImplausible(low?: number, high?: number): boolean {
  if (low === undefined || high === undefined) return false;
  if (low <= 0) return false;
  return high / low > 1000;
}

/**
 * Scanned tables lose the space between a number and the exponent-style unit that
 * follows it, so `>150 10^3/µL` arrives as `>15010^3/µL` and the bound reads as
 * 15010. Same glue corrupts the result itself in the "value column lost" layouts
 * (`7.210^3/µL` → 7.21). Re-insert the boundary before anything else parses.
 */
function unglueExponentUnits(line: string): string {
  return line
    .replace(/(\d)(10\^\d+\s*\/)/g, "$1 $2")
    .replace(/(\d)(10\^(?:3|6|9|12)\b)/g, "$1 $2")
    .replace(/(\d)(x\s*10\^?\d+)/gi, "$1 $2");
}

/**
 * Semen macroscopy prints a row of labels with the values on a line below, so
 * each value has to be paired with its label. On the scanned report
 * (data/report-gold/semen-ocr-scanned.txt):
 *   "Liquefaction Time: ~~ pH: Abstinence (Day):"  then  "30 min 7.5 3 Days"
 *   "... Volume:"  then  "Reference values: 1.4ml to 5.5ml"  then  "30 min 3.8ml"
 * Read line by line, the volume became a row named "30 min" and pH was lost.
 * Values are paired by unit, which survives OCR noise between the columns:
 * minutes for liquefaction, days for abstinence, mL for volume, and for pH the
 * one bare number on the pH scale. pH is read only beside liquefaction or
 * abstinence, which only a semen report prints, because urine reports print
 * pH too. A value that cannot be paired is left out, never guessed.
 */
const LIQUEFACTION_LABEL_RE = /\bliquefaction(?:\s+time)?\b[^:]*:/i;
const ABSTINENCE_LABEL_RE = /\babstinence\b[^:]*:/i;
const PH_LABEL_RE = /\bph\s*:/i;
const VOLUME_LABEL_RE = /\bvolume\s*:\s*$/i;
const REFERENCE_LINE_RE = /^reference\s+(?:values?|ranges?|intervals?)\b\s*:?\s*/i;
const CLOCK_TIME_RE = /\b\d{1,2}[:.]\d{2}\s*(?:am|pm)\b/gi;
const VALUE_CELL_RE = /([0-9]+(?:\.[0-9]+)?)\s*(min(?:ute)?s?|days?|ml)?(?!\w|\.\d)/gi;

type ValueCell = { value: number; raw: string; unit?: string };

function valueCells(line: string): ValueCell[] {
  const cells: ValueCell[] = [];
  for (const m of line.replace(CLOCK_TIME_RE, " ").matchAll(VALUE_CELL_RE)) {
    const value = Number(m[1]);
    if (Number.isFinite(value)) cells.push({ value, raw: m[1]!, unit: m[2]?.toLowerCase() });
  }
  return cells;
}

/** Index of the next non-blank line after `from`, within `maxAhead` lines. */
function nextFilledLine(lines: string[], from: number, maxAhead: number): number {
  for (let j = from + 1; j <= from + maxAhead && j < lines.length; j++) {
    if (lines[j]!.length > 0) return j;
  }
  return -1;
}

function pairSemenLabelRow(lines: string[], i: number): { rows: LabTableRow[]; consumed: number[] } | null {
  const line = lines[i]!;
  if (/[0-9]/.test(line)) return null; // a label row carries no values
  const rows: LabTableRow[] = [];
  const consumed: number[] = [];

  const hasLiquefaction = LIQUEFACTION_LABEL_RE.test(line);
  const hasAbstinence = ABSTINENCE_LABEL_RE.test(line);
  if (hasLiquefaction || hasAbstinence) {
    const j = nextFilledLine(lines, i, 2);
    const cells = j >= 0 ? valueCells(lines[j]!) : [];
    const rawLine = j >= 0 ? lines[j]!.slice(0, 140) : "";
    const liquefaction = hasLiquefaction ? cells.find((c) => c.unit?.startsWith("min")) : undefined;
    if (liquefaction) {
      rows.push({ testName: "Liquefaction Time", value: liquefaction.value, valueRaw: liquefaction.raw, unit: "min", rawLine });
    }
    const bare = PH_LABEL_RE.test(line) ? cells.filter((c) => !c.unit && c.value >= 5 && c.value <= 10) : [];
    if (bare.length === 1) {
      rows.push({ testName: "pH", value: bare[0]!.value, valueRaw: bare[0]!.raw, rawLine });
    }
    const abstinence = hasAbstinence ? cells.find((c) => c.unit?.startsWith("day")) : undefined;
    if (abstinence) {
      rows.push({ testName: "Abstinence", value: abstinence.value, valueRaw: abstinence.raw, unit: "days", rawLine });
    }
    if (rows.length) consumed.push(j);
  }

  if (VOLUME_LABEL_RE.test(line)) {
    let ref: ReturnType<typeof parseReferenceRange> = null;
    let j = nextFilledLine(lines, i, 2);
    if (j >= 0 && REFERENCE_LINE_RE.test(lines[j]!)) {
      // The lab's own volume range sits between the label and the value.
      const refLine = lines[j]!.replace(REFERENCE_LINE_RE, "");
      if (/ml\b/i.test(refLine)) ref = parseReferenceRange(refLine);
      consumed.push(j);
      j = nextFilledLine(lines, j, 2);
    }
    const volume = j >= 0 ? valueCells(lines[j]!).filter((c) => c.unit === "ml").pop() : undefined;
    if (volume) {
      rows.push({
        testName: "Volume",
        value: volume.value,
        valueRaw: volume.raw,
        unit: "ml",
        refLow: ref?.low,
        refHigh: ref?.high,
        refText: ref?.text,
        rawLine: lines[j]!.slice(0, 140)
      });
      consumed.push(j);
    }
  }

  return rows.length ? { rows, consumed } : null;
}

export function parseLabTableRows(text: string): LabTableRow[] {
  const lines = text.split(/\r?\n/).map((l) => unglueExponentUnits(l.trim()));
  const seen = new Map<string, LabTableRow>();
  // Value lines already paired with a label row above them.
  const consumedLines = new Set<number>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (consumedLines.has(i)) continue;
    const paired = pairSemenLabelRow(lines, i);
    if (paired) {
      for (const row of paired.rows) {
        const key = `${row.testName.toLowerCase()}|${row.valueRaw}|${(row.unit ?? "").toLowerCase()}`;
        if (!seen.has(key)) seen.set(key, row);
      }
      for (const j of paired.consumed) consumedLines.add(j);
      continue;
    }
    if (line.length < 4) continue;
    if (JUNK_LINE_RE.test(line)) continue;
    // Many lab tests have names that start with digits (e.g. "25-Hydroxy Vitamin D"),
    // so we gate on "contains letters anywhere" instead of first character.
    if (!/[A-Za-z]/.test(line) && line[0] !== "(") continue; // rows start with a name
    const nextLine = lines[i + 1];

    let built: ReturnType<typeof buildRow> = null;

    // 0. "Name (range unit)" with the result on the following line. Checked
    //    first because the generic name split below would otherwise cut inside
    //    the parenthesis and report the printed limit as the result.
    const paren = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(line);
    if (paren && isValueOnlyNextLine(nextLine)) {
      built = buildRow(paren[1]!, paren[2]!, nextLine, line);
    }

    // 1. Strict: "<name>  <value> <unit> <range>" (value lead-in is a digit/"<").
    const split = built ? null : NAME_SPLIT_RE.exec(line);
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
      (RANGE2_RE.test(line) || RANGE1_RE.test(line))
    ) {
      built = null;
    }

    // 2. Fallback: the line carries a printed RANGE but the value is elsewhere
    //    (range-before-value on the same line, or value on the next line). Split
    //    the name off *before* the range and let buildRow find the value.
    if (!built) {
      const rm = RANGE2_RE.exec(line) ?? RANGE1_RE.exec(line);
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
    // A parsed "range" of 119–201305 is a postal address that slipped past the
    // line filter — keep the value but drop the bogus interval.
    if (rangeIsImplausible(row.refLow, row.refHigh)) {
      row.refLow = undefined;
      row.refHigh = undefined;
      row.refText = undefined;
    }
    const key = `${row.testName.toLowerCase()}|${row.valueRaw}|${(row.unit ?? "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.set(key, row);
  }

  return [...seen.values()];
}
