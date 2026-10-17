/**
 * Deterministic lab-value interpreter — the single source of truth for whether
 * a measured value is low / normal / high.
 *
 * Priority for the reference range:
 *   1. The lab report's OWN printed reference range (most accurate, method- and
 *      lab-specific) — parsed in parseLabTableRows.ts.
 *   2. Built-in standard ranges (organPanels.ts), sex/age-specific when known.
 *
 * Flagging convention follows standard lab practice: a value outside the
 * reference interval is flagged H (above) or L (below); a few high-stakes
 * markers also carry "critical" (panic-value) thresholds. Flags are educational
 * signals, not a diagnosis.
 */

import type { OrganElement, ReferenceVariant } from "./organPanels.js";
import {
  referenceForKey,
  resolveBands,
  classifyValue,
  normalText as bandsNormalText,
  type RefBand,
  type RefSource
} from "./referenceRanges.js";

export type LabStatus =
  | "low"
  | "normal"
  | "high"
  | "critical-low"
  | "critical-high"
  | "unknown";

/**
 * Age band: newborn under 28 days, infant under 1 year, toddler 1 to under 3,
 * child 3 to under 10, adolescent 10 to under 18, adult 18 and over.
 * No band when the age is unknown. Mirrored in frontend/lib/types.ts.
 */
export type AgeBand = "newborn" | "infant" | "toddler" | "child" | "adolescent" | "adult";

/** The patient as read from the report header (OrganReport.patient). Mirrored as ReportPatient in frontend/lib/types.ts. */
export type Patient = {
  sex?: "M" | "F";
  /** Age in years; fractional for a child. */
  age?: number;
  /** Age in whole days, when months, days or a date of birth were printed. */
  ageDays?: number;
  ageBand?: AgeBand;
  /** The age exactly as printed. */
  ageText?: string;
  /** "printed" age, "dob" with the report date, or "dob-analysis-date" when no report date was printed. */
  ageSource?: "printed" | "dob" | "dob-analysis-date";
  /** True only when the report states a pregnancy (never from a "pregnancy test" line). */
  pregnant?: boolean;
  trimester?: 1 | 2 | 3;
};

const DAYS_PER_YEAR = 365.25;

/**
 * The age band for a patient, from `ageBand` when the parser set it, else from
 * the age in days or years. Undefined when the age is unknown: the caller then
 * uses adult ranges and says so, never a guessed band.
 */
export function ageBandOf(patient?: Pick<Patient, "age" | "ageDays" | "ageBand">): AgeBand | undefined {
  if (patient?.ageBand) return patient.ageBand;
  const days = patient?.ageDays ?? (patient?.age === undefined ? undefined : patient.age * DAYS_PER_YEAR);
  if (days === undefined || !Number.isFinite(days) || days < 0) return undefined;
  if (days < 28) return "newborn";
  const years = days / DAYS_PER_YEAR;
  if (years < 1) return "infant";
  if (years < 3) return "toddler";
  if (years < 10) return "child";
  if (years < 18) return "adolescent";
  return "adult";
}

/** True for every band under 18 years. An unknown age is not a child: adult logic runs, with a note. */
export function isChildBand(band: AgeBand | undefined): boolean {
  return band !== undefined && band !== "adult";
}

/** Age in days when it can be told (printed days, months or a date of birth, else the age in years). */
export function ageInDays(patient?: Pick<Patient, "age" | "ageDays">): number | undefined {
  if (patient?.ageDays !== undefined) return patient.ageDays;
  return patient?.age === undefined ? undefined : patient.age * DAYS_PER_YEAR;
}

export type InterpretedRange = {
  low?: number;
  high?: number;
  text: string;
  /** "trained" = our sourced KB (verdict authority); "printed"/"builtin" = fallbacks. */
  source: "trained" | "printed" | "builtin" | "none";
};

export type Interpretation = {
  status: LabStatus;
  flag: "H" | "L" | "";
  range: InterpretedRange;
  /** Graded band the value fell in (e.g. "Above desirable"), when the trained KB has one. */
  band?: { label: string; status: RefBand["status"] };
  /** Where the trained range came from — shown to the user for cross-checking. */
  rangeSource?: RefSource;
  /** The range the lab printed on the report (kept for display even when the trained KB decides the verdict). */
  printedRange?: { low?: number; high?: number; text: string };
};

/**
 * Is the printed range text unusable for display? True when it swallowed the
 * result value, carries table-border/OCR debris, or is simply too long to be a
 * reference interval.
 */
export function rangeTextIsNoisy(text: string, value: number): boolean {
  if (!text) return false;
  if (/[|_]|—\s*_|\bL\b\s*—/.test(text)) return true; // table borders / OCR debris
  if (text.length > 34) return true;
  // The result value appearing inside its own "range" means the columns merged.
  const valueToken = new RegExp(`(?:^|[^0-9.])${String(value).replace(".", "\\.")}(?![0-9])`);
  const bounds = text.match(/[0-9]+(?:\.[0-9]+)?/g) ?? [];
  return valueToken.test(text) && bounds.length > 1;
}

/** Render a reference interval from parsed bounds: "≥ 39 million/ejaculate". */
export function formatRange(low?: number, high?: number, unit?: string): string {
  // "%" reads as part of the number ("42%"), other units are spaced ("39 million").
  const u = !unit ? "" : unit === "%" ? "%" : ` ${unit}`;
  if (low !== undefined && high !== undefined) return `${low} – ${high}${u}`;
  if (low !== undefined) return `≥ ${low}${u}`;
  if (high !== undefined) return `≤ ${high}${u}`;
  return "—";
}

/**
 * Critical ("panic") thresholds for a few high-stakes markers. Educational
 * approximations of common clinical critical-value conventions.
 */
const CRITICAL: Record<string, { low?: number; high?: number }> = {
  potassium: { low: 2.5, high: 6.5 }, // mEq/L
  sodium: { low: 120, high: 160 }, // mEq/L
  "fasting-glucose": { low: 40, high: 400 }, // mg/dL
  hemoglobin: { low: 7 }, // g/dL
  platelets: { low: 20000, high: 1000000 }, // /µL
  calcium: { low: 6.5, high: 13 }, // mg/dL
  troponin: { high: 0.04 } // ng/mL — any elevation warrants attention
};

/**
 * Thresholds above are written in each element's own `unit` (organPanels).
 * The value they are compared against may have been converted into a
 * different unit first — the trained KB stores platelets as 10³/µL while the
 * table says /µL — so rebase the threshold into the same space. Without this,
 * a normal platelet count of 240 ×10³/µL tripped the 20000 /µL "critical low".
 */
function criticalIn(
  el: { key: string; unit: string } | undefined,
  targetUnit: string
): { low?: number; high?: number } | undefined {
  const crit = el ? CRITICAL[el.key] : undefined;
  if (!crit) return undefined;
  return {
    low: crit.low === undefined ? undefined : valueInKbUnit(crit.low, el!.unit, targetUnit, el!.key),
    high: crit.high === undefined ? undefined : valueInKbUnit(crit.high, el!.unit, targetUnit, el!.key)
  };
}

/**
 * Troponin limits are assay-specific (the 99th percentile of each assay, Fourth
 * Universal Definition of MI 2018), and labs print them in ng/mL, ng/L or pg/mL,
 * a 1000-fold spread. So the lab's own printed limit decides, in the row's own
 * unit, as in inferDiseasesFromLabs.ts (troponinVsLimit).
 */
const ASSAY_SPECIFIC = new Set(["troponin", "troponin-t"]);

/** False for a marker printed in units 1000-fold apart (troponin), whose unit must never be assumed when the report does not print it. */
export function unitMayBeAssumed(key: string): boolean {
  return !ASSAY_SPECIFIC.has(key);
}

/**
 * Markers whose guideline cut-offs are the same for children from 6 months of
 * age as for adults (ADA Standards of Care: the diabetes criteria apply to
 * youth). Every other marker has age-specific intervals, so for a child it is
 * judged only against the lab's printed range.
 */
const AGE_INDEPENDENT_FROM_6_MONTHS = new Set(["hba1c", "fasting-glucose", "post-prandial-glucose", "estimated-average-glucose"]);
const HALF_YEAR_DAYS = 182;

/** Shown for a child's value when the report prints no range for it. */
export const NO_CHILD_RANGE_TEXT = "No children's range printed on the report";

export type LabRowLike = {
  value: number;
  unit?: string;
  refLow?: number;
  refHigh?: number;
  refText?: string;
};

/**
 * Cell-count units, expressed as a multiple of "per µL".
 *
 * Labs print CBC counts either absolutely (8200 /µL, 240000 /cumm) or scaled
 * (8.2 ×10³/µL, 4.9 million/µL), and the trained KB stores the scaled form.
 * Without this, a perfectly normal WBC of 8200 /µL was compared against a
 * 4–10 ×10³/µL range and reported "high" — a false abnormal on both Lab
 * Results and the Body Map.
 */
function countScale(u: string): number | undefined {
  if (/^(cells)?\/?(µl|ul|cmm|cumm|mm3|mm\^3)$/.test(u)) return 1;
  if (/^(10\^?3|10³|k|thou|thousand)\/?(µl|ul|cmm|cumm)$/.test(u)) return 1e3;
  if (/^(10\^?6|10⁶|million|mill|mio)\/?(µl|ul|cmm|cumm)$/.test(u)) return 1e6;
  return undefined;
}

/**
 * Mass-per-volume units as a multiple of ng/mL. pg/mL and ng/L are the same
 * unit, so a high-sensitivity troponin of 10 pg/mL is 0.01 ng/mL.
 */
const MASS_IN_NG_PER_ML: Record<string, number> = {
  "pg/ml": 1e-3,
  "ng/l": 1e-3,
  "ng/dl": 1e-2,
  "ng/ml": 1,
  "µg/l": 1,
  "µg/dl": 10,
  "µg/ml": 1e3,
  "mg/l": 1e3,
  "mg/dl": 1e4
};

/**
 * Molar mass (g/mol, so mg per mmol) of the analytes labs also print in SI
 * units. mmol/L times molar mass / 10 is mg/dL; umol/L divides by 1000 more.
 * Creatinine 88 umol/L is 1.0 mg/dL; fasting glucose 5.2 mmol/L is 94 mg/dL.
 */
const MOLAR_MASS: Record<string, number> = {
  "fasting-glucose": 180.16,
  "post-prandial-glucose": 180.16,
  "estimated-average-glucose": 180.16,
  creatinine: 113.12,
  "total-cholesterol": 386.65,
  ldl: 386.65,
  hdl: 386.65,
  vldl: 386.65,
  "non-hdl-cholesterol": 386.65,
  triglycerides: 885.7,
  urea: 60.06,
  bun: 28.01,
  bilirubin: 584.66,
  "direct-bilirubin": 584.66,
  "indirect-bilirubin": 584.66,
  "uric-acid": 168.11,
  calcium: 40.08
};

/** Lower case, no spaces, one spelling of the micro sign ("ug", "mcg", "umol" and Greek mu all become the micro sign). */
function normUnit(u: string): string {
  return u
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/μ/g, "µ")
    .replace(/^(?:mcg|ug)(?=\/)/, "µg")
    .replace(/^(?:mcmol|umol)(?=\/)/, "µmol");
}

/**
 * Convert a measured value into the trained KB's unit when needed: cell-count
 * scales, mass units (ng/mL and ng/dL, pg/mL and ng/L, ug/mL and ug/dL, mg/L
 * and mg/dL) and, when the analyte `key` is given, SI molar units (mmol/L and
 * umol/L into mg/dL). A pair it cannot convert leaves the value as it is.
 */
export function valueInKbUnit(
  value: number,
  measuredUnit: string | undefined,
  kbUnit: string,
  key?: string
): number {
  // PDF text (pdfjs) spells the micro sign U+00B5 as Greek mu U+03BC; normUnit
  // folds it back so "/μL" counts are rescaled like "/µL" instead of compared raw.
  const m = normUnit(measuredUnit ?? "");
  const k = normUnit(kbUnit);
  if (!m || !k || m === k) return value;

  const mCount = countScale(m);
  const kCount = countScale(k);
  if (mCount !== undefined && kCount !== undefined && mCount !== kCount) {
    return (value * mCount) / kCount;
  }

  const mMass = MASS_IN_NG_PER_ML[m];
  const kMass = MASS_IN_NG_PER_ML[k];
  if (mMass !== undefined && kMass !== undefined) return (value * mMass) / kMass;

  const molar = key ? MOLAR_MASS[key] : undefined;
  if (molar !== undefined && k === "mg/dl") {
    if (m === "mmol/l") return (value * molar) / 10;
    if (m === "µmol/l") return (value * molar) / 10_000;
  }
  return value;
}

function pickVariant(
  el: { variants?: ReferenceVariant[] },
  patient?: Patient
): ReferenceVariant | undefined {
  if (!el.variants?.length) return undefined;
  if (!patient?.sex) return unionOfSexVariants(el.variants, patient);
  for (const v of el.variants) {
    if (v.sex && v.sex !== patient.sex) continue;
    if (v.ageMin !== undefined && (patient.age ?? -1) < v.ageMin) continue;
    if (v.ageMax !== undefined && (patient.age ?? Number.MAX_SAFE_INTEGER) > v.ageMax) continue;
    return v;
  }
  return undefined;
}

/**
 * With the sex not on the report, a marker whose range differs by sex is judged
 * against both: normal from the lower of the two low limits to the higher of the
 * two high limits, so a value is flagged only when it is out of range for a man
 * and for a woman alike. Guessing male (haemoglobin 13 to 17) called a woman's
 * normal 12.5 low. Mirrors resolveBands in referenceRanges.ts.
 */
function unionOfSexVariants(variants: ReferenceVariant[], patient?: Patient): ReferenceVariant | undefined {
  const m = pickVariant({ variants }, { ...patient, sex: "M" });
  const f = pickVariant({ variants }, { ...patient, sex: "F" });
  if (!m || !f) return undefined;
  const low = m.low === undefined || f.low === undefined ? undefined : Math.min(m.low, f.low);
  const high = m.high === undefined || f.high === undefined ? undefined : Math.max(m.high, f.high);
  return { low, high, text: `${m.text}; ${f.text} (sex not on the report, so both apply)` };
}

/** Which side of "normal" a graded band sits on, so borderline/critical map to a flag. */
function bandToStatus(band: RefBand, bands: RefBand[]): LabStatus {
  if (band.status === "normal") return "normal";
  const idx = bands.indexOf(band);
  const normalIdx = bands.findIndex((b) => b.status === "normal");
  const aboveNormal = normalIdx === -1 ? band.status === "high" : idx > normalIdx;
  if (band.status === "critical") return aboveNormal ? "critical-high" : "critical-low";
  // low / high / borderline
  return aboveNormal ? "high" : "low";
}

function flagOf(status: LabStatus): "H" | "L" | "" {
  if (status === "high" || status === "critical-high") return "H";
  if (status === "low" || status === "critical-low") return "L";
  return "";
}

/**
 * Which range decides the verdict for this row:
 *   "printed": the lab's own printed range (a child's age-specific range, or an assay-specific troponin limit);
 *   "child-none": a child's marker with no printed range, so no verdict unless a panic value is crossed;
 *   "unread": a troponin value inside a printed interval whose unit was not printed, so no verdict;
 *   "default": the adult logic (trained KB first, then printed, then built-in).
 */
function rangeAuthority(row: LabRowLike, el: OrganElement | undefined, patient?: Patient): "printed" | "child-none" | "unread" | "default" {
  const hasPrinted = row.refLow !== undefined || row.refHigh !== undefined;
  if (el && ASSAY_SPECIFIC.has(el.key) && hasPrinted) {
    // A printed interval above 0 is a normal range ("3 - 14") or an interpretive
    // band ("0.04 - 0.40"). Above its top, or at or below its bottom, both
    // readings agree; inside it only a printed unit can say which applies.
    const inside =
      row.refLow !== undefined && row.refLow > 0 && row.refHigh !== undefined && row.value > row.refLow && row.value <= row.refHigh;
    if (!inside) return "printed";
    return row.unit ? "default" : "unread";
  }
  if (!isChildBand(ageBandOf(patient))) return "default";
  if (hasPrinted) return "printed";
  const days = ageInDays(patient);
  if (el && AGE_INDEPENDENT_FROM_6_MONTHS.has(el.key) && days !== undefined && days >= HALF_YEAR_DAYS) return "default";
  return "child-none";
}

export function interpretRow(
  row: LabRowLike,
  el: OrganElement | undefined,
  patient?: Patient
): Interpretation {
  const printedRange =
    row.refLow !== undefined || row.refHigh !== undefined || row.refText
      ? { low: row.refLow, high: row.refHigh, text: row.refText ?? "—" }
      : undefined;
  const authority = rangeAuthority(row, el, patient);

  if (authority === "unread") {
    const text = row.refText && !rangeTextIsNoisy(row.refText, row.value) ? row.refText : formatRange(row.refLow, row.refHigh);
    return { status: "unknown", flag: "", range: { text: `${text} (unit not printed)`, source: "none" }, printedRange };
  }

  if (authority === "child-none") {
    // A child's intervals change with age and the report printed none, so no
    // adult range is applied. Only a panic value still raises a flag; troponin
    // has no age-free panic value (a newborn's runs higher).
    let status: LabStatus = "unknown";
    if (el && !ASSAY_SPECIFIC.has(el.key)) {
      const crit = criticalIn(el, el.unit);
      const value = valueInKbUnit(row.value, row.unit, el.unit, el.key);
      if (crit?.high !== undefined && value > crit.high) status = "critical-high";
      if (crit?.low !== undefined && value < crit.low) status = "critical-low";
    }
    return { status, flag: flagOf(status), range: { text: NO_CHILD_RANGE_TEXT, source: "none" }, printedRange };
  }

  // Trained KB is the verdict authority for adults (per design).
  const trained = authority === "default" && el ? referenceForKey(el.key) : undefined;
  if (trained) {
    // Sex-specific analytes (testosterone): the lab already prints the sex-
    // appropriate interval. Prefer that whenever bounds exist: avoids wrong
    // male-default / mis-tagged sex, and keeps Nutrition/Lab Results aligned
    // with what the report actually shows (e.g. 742 ng/dL in 240 to 871 = normal).
    const needsSex = Boolean(trained.variants?.some((v) => v.sex));
    // Only a COMPLETE printed interval can override the KB. Scanned reports
    // routinely emit a single bound ("> 12 g/dL"), and treating that as the whole
    // range made hemoglobin 16.88 in a female read Normal, because nothing could
    // ever exceed an absent upper bound.
    const hasFullPrintedBounds = row.refLow != null && row.refHigh != null;
    if (needsSex && hasFullPrintedBounds) {
      // fall through to printed-range path below
    } else {
      const { bands, source } = resolveBands(trained, patient);
      const value = valueInKbUnit(row.value, row.unit, trained.unit, trained.key);
      const band = classifyValue(value, bands);
      if (band) {
        let status = bandToStatus(band, bands);
        const crit = criticalIn(el, trained.unit);
        if (crit) {
          if (crit.high !== undefined && value > crit.high) status = "critical-high";
          if (crit.low !== undefined && value < crit.low) status = "critical-low";
        }
        return {
          status,
          flag: flagOf(status),
          range: { text: bandsNormalText(bands, trained.unit), source: "trained" },
          band: { label: band.label, status: band.status },
          rangeSource: source,
          printedRange
        };
      }
    }
  }

  // 1. Fall back to the lab's own printed reference range.
  let low = row.refLow;
  let high = row.refHigh;
  let text = row.refText ?? "";
  let source: InterpretedRange["source"] = "printed";

  // 2. Fall back to built-in standard ranges (sex/age-specific when known).
  if (low === undefined && high === undefined && el) {
    const variant = pickVariant(el, patient);
    low = variant?.low ?? el.normalLow;
    high = variant?.high ?? el.normalHigh;
    text = variant?.text ?? el.normalText;
    source = "builtin";
  }
  // A troponin below its printed range is not "low": only above the limit matters.
  if (el && ASSAY_SPECIFIC.has(el.key)) low = undefined;

  // On scanned reports the printed "range" column bleeds into the result column
  // and picks up OCR debris, e.g.
  //   "15.2 million | >39%/ejaculate"   (value + pipe + wrong unit)
  //   "34% | 8 >42%"                    (value + stray glyph)
  //   "4.0 Million/ml L — __>16 million/ml"
  // The parsed bounds are still right, so re-render the text from the bounds
  // instead of showing the debris to the user.
  if (source === "printed" && rangeTextIsNoisy(text, row.value)) {
    text = formatRange(low, high, row.unit ?? el?.unit);
  }

  if (low === undefined && high === undefined) {
    return { status: "unknown", flag: "", range: { text: text || "—", source: "none" }, printedRange };
  }

  // Builtin bounds live in the element's unit; printed bounds live in whatever
  // unit the report itself used, alongside the value. Only the former needs
  // the value converting (240000 /µL vs a 150000-450000 /µL builtin is fine,
  // but 240 ×10³/µL against the same bounds would read "low").
  const boundUnit = source === "builtin" && el ? el.unit : (row.unit ?? "");
  const value = source === "builtin" && el ? valueInKbUnit(row.value, row.unit, el.unit, el.key) : row.value;

  let status: LabStatus = "normal";
  let flag: "H" | "L" | "" = "";
  if (high !== undefined && value > high) {
    status = "high";
    flag = "H";
  } else if (low !== undefined && value < low) {
    status = "low";
    flag = "L";
  }

  // A troponin row without its unit cannot be set against a panic value in
  // ng/mL: "9" from a row printed "9 ng/L 3 - 14" is not 9 ng/mL.
  const unitUnknown = source === "printed" && !row.unit;
  const crit = el && ASSAY_SPECIFIC.has(el.key) && unitUnknown ? undefined : criticalIn(el, boundUnit);
  if (crit) {
    if (crit.high !== undefined && value > crit.high) status = "critical-high";
    if (crit.low !== undefined && value < crit.low) status = "critical-low";
  }

  return { status, flag, range: { low, high, text: text || "—", source }, printedRange };
}

export function isAbnormal(status: LabStatus): boolean {
  return (
    status === "low" ||
    status === "high" ||
    status === "critical-low" ||
    status === "critical-high"
  );
}

/**
 * Collapse the internal statuses to the ones the UI/medical-analysis type uses.
 *
 * "unknown" means *no reference range exists* for this marker — e.g. Non-Motile
 * Sperm and Non-Progressive Motility are reported for completeness and carry
 * `normalText: "Informational"` with no bounds. Mapping those to "abnormal"
 * made the UI badge them "Out Of Range" while the body text still read "this
 * marker is in a healthy range", and counted them as issues. They get their own
 * status so the UI can render them neutrally and exclude them from issue counts.
 */
export function toSimpleStatus(
  status: LabStatus
): "low" | "normal" | "high" | "abnormal" | "informational" {
  switch (status) {
    case "low":
    case "critical-low":
      return "low";
    case "high":
    case "critical-high":
      return "high";
    case "normal":
      return "normal";
    case "unknown":
      return "informational";
    default:
      return "abnormal";
  }
}
