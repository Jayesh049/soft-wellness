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
// A sperm concentration is printed "million/ml", "million/ ml" or "x10^6/mL":
// all one unit, read as million/mL (canonicalUnit), never as a bare "10^6".
const UNITS =
  "g/dl|µg/l|μg/l|ug/l|mcg/l|g/l|mg/dl|mg/24\\s*h(?:rs?|ours?)?|mg/g|mg/mmol|u/l|iu/l|iu/ml|u/ml|meq/l|mmol/mol|mmol/l|µmol/l|umol/l|nmol/l|pmol/l|%|mg/l|ng/ml|ng/dl|ng/l|pg/ml|μg/dl|µg/dl|ug/dl|mcg/dl|miu/ml|miu/l|µiu/ml|uiu/ml|10\\^3/µl|10\\^3/ul|10\\^6/µl|10\\^9/l|10\\^12/l|(?:x\\s*)?10\\^6\\s*/\\s*ml|10\\^3|10\\^6|10\\^9|10\\^12|m/µl|m/ul|mill/µl|mill/ul|million/µl|million/ul|/µl|/ul|million/ejaculate|million\\s*/\\s*ml|mill/ml|mil/ml|million|lakhs?/c(?:u\\.?)?mm|lacs?/c(?:u\\.?)?mm|million/cumm|/cumm|cells/cu\\.mm|cells/µl|cu\\.mm|mm/hr|ratio|fl|pg|/hpf|ml";

/** One spelling for the per-millilitre sperm units: "Million/ml", "million/ ml", "x10^6/mL" and "10^6/ml" are all million/mL. */
function canonicalUnit(unit: string | undefined): string | undefined {
  if (!unit) return unit;
  if (/^(?:(?:x\s*)?10\^6|million|mill|mil)\s*\/\s*ml$/i.test(unit.trim())) return "million/mL";
  return unit;
}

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

// Urine epithelial cells, bacteria and nitrite are read now (organPanels.ts urine keys).
const SKIP_SUBSTR =
  /crystal|oxalate monohydrate|oxalate dihydrate|triple phosphate|amorphous|casts\b|yeast|mucus|urobilinogen|ketone|protein\s*qualitative|appearance\b|colour\b|color\b|methodology|comment:|therefore|converts vitamin|hydroxylation|circadian variation|diurnal variation|secreted in a dual|storage form of/i;

/** pH and specific gravity have no unit by nature: such a row is kept without a printed range when the value is plausible. */
function isUnitlessByNature(name: string, value: number): boolean {
  if (/\bph\b/i.test(name)) return value >= 3 && value <= 10;
  if (/specific gravity|\bsp\.?\s*gr/i.test(name)) return value >= 0.99 && value <= 1.06;
  return false;
}

/**
 * A urine finding printed without a number: a dipstick grade ("Positive",
 * "Positive 3+", "Trace", "2+", "++") or a microscopy word ("Plenty",
 * "Numerous"). The normal words ("Negative", "Nil", "Absent") are matched too,
 * so such a line is passed over instead of being misread. "Occasional", "Few"
 * and "Rare" are not findings here: they are within a normal sample.
 */
const FINDING_RE =
  /^(.{2,60}?)\s*(?::|\t|\s{2,})\s*(positive(?:\s*\(?\s*(?:[1-4]\s*\+|\+{1,4})\s*\)?)?|present|detected|trace|[1-4]\s*\+(?!\s*[0-9])|\+{1,4}|plenty|numerous|many|loaded|full\s+field|field\s+full|negative|nil|absent|not\s+detected|none\s+seen|none)(?![a-z0-9])(.*)$/i;
const NORMAL_FINDING_RE = /^(?:negative|nil|absent|not\s+detected|none\s+seen|none)$/i;
/** The printed normal of a qualitative row: "Normal: Negative", "Ref: Nil", "(Negative)", or a count range "Normal: 0-5 /hpf". */
const FINDING_REF_RE = /(?:normal|ref(?:erence)?(?:\s+(?:range|interval|value))?|bio\.?\s*ref\.?(?:\s+interval)?)\s*[:-]?\s*(negative|nil|absent|not\s+detected|[0-9]+\s*(?:-|–|—|to)\s*[0-9]+(?:\s*\/\s*[hl]pf)?)/i;

/**
 * A urine finding with no number, as a row whose value is NaN (no number is
 * made up) and whose valueRaw is the finding as printed. Undefined for a line
 * that is not such a finding; null for a normal finding or one whose printed
 * normal is not "negative", which is passed over.
 */
function parseFindingRow(line: string): LabTableRow | null | undefined {
  const m = FINDING_RE.exec(line);
  if (!m) return undefined;
  const name = normalizeName(m[1]!);
  if (!/[a-z]/i.test(name) || !isUrineFindingName(name)) return undefined;
  const finding = m[2]!.replace(/\s+/g, " ").trim();
  if (NORMAL_FINDING_RE.test(finding)) return null;
  const printedNormal = FINDING_REF_RE.exec(m[3] ?? "")?.[1]?.replace(/\s+/g, " ").trim();
  // A printed normal other than "negative" or a count ("Normal: Trace") cannot be judged here.
  if (!printedNormal && /\bnormal\s*[:-]/i.test(m[3] ?? "")) return null;
  const counted = printedNormal ? parseReferenceRange(printedNormal) : null;
  return {
    testName: name,
    value: Number.NaN,
    valueRaw: finding,
    // No unit: the finding is a word or a grade, so nothing is printed after it ("Positive", not "Positive /hpf").
    unit: "",
    refLow: counted?.low,
    refHigh: counted?.high,
    refText: printedNormal,
    rawLine: line.slice(0, 140)
  };
}

/** The urine tests read as findings: protein or albumin, glucose or sugar, nitrite, leukocyte esterase, and the microscopy counts. */
function isUrineFindingName(name: string): boolean {
  const n = name.toLowerCase();
  if (/ketone|bilirubin|urobilinogen|\bcasts?\b|crystal|\bblood\b(?!\s+cells?)|h(?:a)?emoglobin|appearance|colou?r|\bph\b|gravity/.test(n)) return false;
  return /nitrite|esterase|protein|albumin|glucose|sugar|\bpus\b|\bwbc\b|leu[ck]ocyte|white (?:blood )?cell|\brbc\b|red (?:blood )?cell|epithelial|bacteri/.test(n);
}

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

/**
 * The printed range of a row. When the lab labels its normal range and then
 * prints a second legend after a separator ("Normal: <30 mg/24hr | Microalb:
 * 30-300"), the labelled part decides: the first two-sided pair in the line was
 * the microalbuminuria band, so 184 mg/24hr read as in range. The text kept is
 * the whole remainder, as before.
 */
function parsePrintedRange(remainder: string): ReturnType<typeof parseReferenceRange> {
  const labelled = /\b(?:normal|ref(?:erence)?(?:\s+(?:range|interval))?)\s*[:-]\s*([^|;]*)[|;]/i.exec(remainder);
  const scoped = labelled ? parseReferenceRange(labelled[1]) : null;
  if (scoped) return { ...scoped, text: remainder.trim() };
  return parseReferenceRange(remainder);
}

/** Try to parse one logical row from `remainder` (text after the test name). */
function parseRemainder(remainder: string, nextLine?: string): {
  value: number; valueRaw: string; unit?: string;
  refLow?: number; refHigh?: number; refText?: string; consumedNext: boolean;
} | null {
  // Urine microscopy prints a count per field as a range ("25-30 /hpf"): that
  // range is the result, not the printed normal, which follows it ("Normal:
  // 0-5 /hpf"). The upper count is the value judged; the text keeps both ends.
  const counted = /^\s*([0-9]+)\s*(?:-|–|—|to)\s*([0-9]+)\s*(?:\/|per)\s*([hl]pf)\b/i.exec(remainder);
  if (counted) {
    const rest = remainder.slice(counted[0].length);
    const rm = RANGE2_RE.exec(rest) ?? RANGE1_RE.exec(rest);
    const ref = rm ? parseReferenceRange(rest.slice(rm.index)) : null;
    return {
      value: Number(counted[2]),
      valueRaw: `${counted[1]}-${counted[2]}`,
      unit: `/${counted[3]!.toLowerCase()}`,
      refLow: ref?.low,
      refHigh: ref?.high,
      refText: ref?.text,
      consumedNext: false
    };
  }
  const ref = parsePrintedRange(remainder);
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
  let unit = (UNIT_RE.exec(valueSource)?.[1] ?? UNIT_RE.exec(remainder)?.[1])?.trim();
  // "6.6 /ml >16 million/ml": the result's "/ml" is the per-millilitre count the range names.
  if (unit?.toLowerCase() === "ml" && /[0-9]\s*\/\s*ml\b/i.test(valueSource) && /(?:million|mill|mil|10\^6)\s*\/\s*ml\b/i.test(remainder)) {
    unit = "million/mL";
  }

  return {
    value: parsed.value,
    valueRaw: parsed.valueRaw,
    unit: canonicalUnit(unit),
    refLow: ref?.low,
    refHigh: ref?.high,
    refText: ref?.text,
    consumedNext
  };
}

/** A unit printed in the test name's brackets: "Sperm Concentration (Million/ml): 6.6". */
function unitInName(name: string): string | undefined {
  for (const m of name.matchAll(/\(([^()]*)\)/g)) {
    const inner = m[1]!.trim();
    const unit = new RegExp(`^(?:${UNITS})$`, "i").exec(inner)?.[0];
    if (unit) return canonicalUnit(unit);
  }
  return undefined;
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
  if (!r.unit) r.unit = unitInName(name);

  // Require some lab-ish signal so headers ("Age/Sex: 45") don't count. A pH or
  // specific gravity has no unit by nature, so its name is the signal.
  const hasRange = r.refLow !== undefined || r.refHigh !== undefined;
  if (!r.unit && !hasRange && !isUnitlessByNature(nameNorm, r.value)) return null;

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

/**
 * A printed range broken over two lines by the PDF's column width rejoined:
 * "Semen pH: 8.0 [HIGH] Normal: 7.2-" then "7.8". Read apart, the pH row had no
 * range (and pH has no unit), so the uploaded report lost its Semen pH 8.0 HIGH.
 */
function joinWrappedRanges(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const next = lines[i + 1];
    if (
      next !== undefined &&
      /[0-9]\s*(?:-|–|—|to)$/i.test(line) &&
      /[a-z]/i.test(line) &&
      next.length <= 30 &&
      /^[0-9][0-9,]*(?:\.[0-9]+)?(?:\s*[a-zµμ/%^0-9.]*)?$/i.test(next)
    ) {
      out.push(`${line}${next}`);
      i++;
      continue;
    }
    out.push(line);
  }
  return out;
}

/** Tumour antigens named by a number ("CA 19-9", "CA 125", "CA 15-3"): the number is the name, not the result. */
const CA_ANTIGEN_RE = /^(125|19\s*[-.]?\s*9|15\s*[-.]?\s*3|27\s*[-.]?\s*29|72\s*[-.]?\s*4|242)(?![0-9])\s*:?/;

/**
 * Split "<name> <value> ..." at the first number that starts the result, as
 * NAME_SPLIT_RE does, but keep a number that belongs to the name: inside its
 * brackets ("eGFR (CKD-EPI 2021): 29"), the year of an eGFR equation
 * ("eGFR CKD-EPI 2021: 29") or a tumour antigen's number ("CA 19-9: 45").
 * Before, "eGFR (CKD-EPI 2021): 29" was read as an eGFR of 2021.
 */
function splitNameAndRemainder(line: string): { name: string; remainder: string } | null {
  const split = NAME_SPLIT_RE.exec(line);
  if (!split) return null;
  let name = split[1]!;
  let remainder = line.slice(split[0].length);
  const opens = (name.match(/\(/g) ?? []).length;
  const closes = (name.match(/\)/g) ?? []).length;
  if (opens > closes) {
    const close = remainder.indexOf(")");
    if (close >= 0 && /[0-9]/.test(remainder.slice(close + 1))) {
      name = `${name} ${remainder.slice(0, close + 1)}`;
      remainder = remainder.slice(close + 1).replace(/^\s*:?\s*/, "");
    }
  } else if (/\b(?:ckd|epi|mdrd|cockcroft|schwartz)\b/i.test(name)) {
    const year = /^(?:19|20)[0-9]{2}\s*:?\s*/.exec(remainder);
    if (year && /[0-9]/.test(remainder.slice(year[0].length))) {
      name = `${name} ${year[0].replace(/:?\s*$/, "")}`;
      remainder = remainder.slice(year[0].length);
    }
  } else if (/^(?:ca|cancer antigen)$/i.test(name.trim())) {
    const antigen = CA_ANTIGEN_RE.exec(remainder);
    if (antigen && /[0-9]/.test(remainder.slice(antigen[0].length))) {
      name = `${name} ${antigen[1]}`;
      remainder = remainder.slice(antigen[0].length);
    }
  }
  return { name, remainder };
}

export function parseLabTableRows(text: string): LabTableRow[] {
  const lines = joinWrappedRanges(text.split(/\r?\n/).map((l) => unglueExponentUnits(l.trim())));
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

    // A urine finding printed without a number ("Nitrite: Positive", "Urine
    // Albumin: Positive 3+"); a normal one ("Negative") is passed over.
    const finding = parseFindingRow(line);
    if (finding === null) continue;
    if (finding) {
      const key = `${finding.testName.toLowerCase()}|${finding.valueRaw.toLowerCase()}|`;
      if (!seen.has(key)) seen.set(key, finding);
      continue;
    }

    let built: ReturnType<typeof buildRow> = null;

    // 0. "Name (range unit)" with the result on the following line. Checked
    //    first because the generic name split below would otherwise cut inside
    //    the parenthesis and report the printed limit as the result.
    const paren = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(line);
    if (paren && isValueOnlyNextLine(nextLine)) {
      built = buildRow(paren[1]!, paren[2]!, nextLine, line);
    }

    // 1. Strict: "<name>  <value> <unit> <range>" (value lead-in is a digit/"<").
    const split = built ? null : splitNameAndRemainder(line);
    if (split) built = buildRow(split.name, split.remainder, nextLine, line);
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
