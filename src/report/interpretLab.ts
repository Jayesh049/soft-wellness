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
  /** A urine finding printed without a number ("Positive", "Trace", "2+") where the normal is negative: out of range, with no direction. */
  | "abnormal"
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

/**
 * The first day of each band, the age used when only the band is known (a
 * report that prints "0 Y"): the youngest age in the band is the safer side,
 * so every rule that waits for an age (6 months for HbA1c, glucose and the WHO
 * anaemia cut-offs, 2 years for eGFR) waits. Mirrors BAND_FLOOR_MONTHS in
 * frontend/lib/nutrition-kb.ts.
 */
const BAND_FLOOR_DAYS: Record<AgeBand, number> = {
  newborn: 0,
  infant: 28,
  toddler: 366,
  child: 1096,
  adolescent: 3653,
  adult: 6575
};

/** Age in days when it can be told (printed days, months or a date of birth, else the age in years, else the band's first day). */
export function ageInDays(patient?: Pick<Patient, "age" | "ageDays" | "ageBand">): number | undefined {
  if (patient?.ageDays !== undefined) return patient.ageDays;
  if (patient?.age !== undefined) return patient.age * DAYS_PER_YEAR;
  return patient?.ageBand ? BAND_FLOOR_DAYS[patient.ageBand] : undefined;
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
  /**
   * The library's standard range, set when the lab's printed range decided a
   * value the standard range calls normal (D13: the printed range wins and the
   * standard range is shown second).
   */
  standardRange?: { low?: number; high?: number; text: string };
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
 * A threshold that cannot be converted into the target unit is dropped, never
 * compared raw: a child's fasting glucose of 5.0 mmol/L was set against the
 * 40 mg/dL panic value and shown "critical-low".
 */
function criticalIn(
  el: { key: string; unit: string } | undefined,
  targetUnit: string
): { low?: number; high?: number } | undefined {
  const crit = el ? CRITICAL[el.key] : undefined;
  if (!crit) return undefined;
  return {
    low: crit.low === undefined ? undefined : convertUnit(crit.low, el!.unit, targetUnit, el!.key),
    high: crit.high === undefined ? undefined : convertUnit(crit.high, el!.unit, targetUnit, el!.key)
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

/**
 * Enzyme activities whose reference interval depends on the lab's method
 * (assay, temperature, pyridoxal phosphate), so the lab's own printed upper
 * limit decides, inclusive of the limit (CLSI EP28): ALT 56 in a printed
 * 7 - 56 is in range, though the trained KB's Tata interval ends at 49.
 * D-dimer, CK-MB and the prothrombin time are here for the same reason:
 * D-dimer cut-offs depend on the assay and its units (FEU or DDU), CK-MB is
 * printed as a mass (ng/mL) or an activity (U/L), which cannot be converted into
 * each other, and the seconds of a prothrombin time depend on the lab's reagent.
 */
const METHOD_DEPENDENT = new Set(["alt", "ast", "alp", "ggt", "ldh", "ck-total", "amylase", "lipase", "d-dimer", "ck-mb", "pt"]);

/**
 * A printed range that names pregnancy ("11.0-14.0 g/dL (pregnancy)", "0.3-3.0
 * (third trimester)") is set for the pregnancy, so it decides the badge both
 * ways (D11): a pregnancy WBC of 12,500 in 6,000-16,000 is normal, a TSH of 3.6
 * above a third-trimester 3.0 is high.
 */
function isPregnancyRange(row: LabRowLike, patient?: Patient): boolean {
  if (patient?.sex === "M" || !row.refText) return false;
  if (row.refLow === undefined && row.refHigh === undefined) return false;
  return /\b(?:pregnan\w*|trimester|antenatal|gestation\w*)\b/i.test(row.refText) && !/\b(?:non|not)[\s-]?pregnan/i.test(row.refText);
}

/**
 * True when the lab's printed bounds sit near the library's normal band in the
 * row's unit (each within a factor of 3), so a printed range read from the
 * wrong column, or in another unit, never overrides the library (D13).
 */
function printedRangeIsPlausible(row: LabRowLike, normal: { min?: number; max?: number } | undefined, kbUnit: string, key: string): boolean {
  if (!normal) return false;
  const near = (printed: number | undefined, kb: number | undefined): boolean | undefined => {
    if (printed === undefined || kb === undefined || kb <= 0 || printed <= 0) return undefined;
    const inRowUnit = convertUnit(kb, kbUnit, row.unit ?? kbUnit, key);
    if (inRowUnit === undefined || inRowUnit <= 0) return false;
    const ratio = printed / inRowUnit;
    return ratio >= 1 / 3 && ratio <= 3;
  };
  const checks = [near(row.refLow, normal.min), near(row.refHigh, normal.max)].filter((c) => c !== undefined);
  return checks.length > 0 && checks.every(Boolean);
}

/** Shown for a child's value when the report prints no range for it. */
export const NO_CHILD_RANGE_TEXT = "No children's range printed on the report";

/** Why a child's value with no printed range is not marked high or low (Lab Results, the Body Map and the Overview count). */
export const CHILD_NOT_JUDGED = "could not be judged for a child without the lab's own range";

/** Why a value printed with no unit and no range is not marked high or low, on every surface. */
export const NO_UNIT_NOR_RANGE_TEXT = "No unit or range printed with the value";

/** Elements that have no unit by nature (pH, ratios): a value printed without a unit is still read. */
const UNITLESS_UNITS = new Set(["", "ratio"]);

/**
 * WHO 2024 haemoglobin cut-offs (g/dL) for anaemia and its grades, by age,
 * sex and pregnancy (WHO, Guideline on haemoglobin cutoffs to define anaemia
 * in individuals and populations, 2024). `below` is the anaemia cut-off; a
 * value under `moderateBelow` is moderate and under `severeBelow` severe.
 * Used by the anaemia rule (inferDiseasesFromLabs.ts) and, for a child whose
 * report prints no range, by the Lab Results verdict below.
 */
export type HbCutoff = { below: number; moderateBelow: number; severeBelow: number; who: string };

const HB_6_TO_23_MONTHS: HbCutoff = { below: 10.5, moderateBelow: 9.5, severeBelow: 7, who: "child 6 to 23 months" };
const HB_24_TO_59_MONTHS: HbCutoff = { below: 11, moderateBelow: 10, severeBelow: 7, who: "child 24 to 59 months" };
const HB_5_TO_11_YEARS: HbCutoff = { below: 11.5, moderateBelow: 11, severeBelow: 8, who: "child 5 to 11 years" };
const HB_12_TO_14_YEARS: HbCutoff = { below: 12, moderateBelow: 11, severeBelow: 8, who: "adolescent 12 to 14 years" };
const HB_MAN: HbCutoff = { below: 13, moderateBelow: 11, severeBelow: 8, who: "adult man" };
const HB_WOMAN: HbCutoff = { below: 12, moderateBelow: 11, severeBelow: 8, who: "adult woman" };
const HB_SEX_UNKNOWN: HbCutoff = { ...HB_WOMAN, who: "sex unknown, female cut-off" };
const HB_PREGNANCY: Record<1 | 2 | 3, HbCutoff> = {
  1: { below: 11, moderateBelow: 10, severeBelow: 7, who: "pregnancy, first trimester" },
  2: { below: 10.5, moderateBelow: 9.5, severeBelow: 7, who: "pregnancy, second trimester" },
  3: { below: 11, moderateBelow: 10, severeBelow: 7, who: "pregnancy, third trimester" }
};
const HB_PREGNANCY_TRIMESTER_UNKNOWN: HbCutoff = { ...HB_PREGNANCY[1], who: "pregnancy, trimester not stated" };

/**
 * The WHO cut-off that applies, or undefined when none may be applied: under 6
 * months (WHO sets none), or with the age unknown and a printed lower limit
 * under 12.0, which marks a child's or a pregnancy interval.
 */
export function anaemiaCutoff(patient: Patient | undefined, hbLowerLimit: number | undefined): HbCutoff | undefined {
  if (patient?.pregnant && patient.sex !== "M") {
    return patient.trimester ? HB_PREGNANCY[patient.trimester] : HB_PREGNANCY_TRIMESTER_UNKNOWN;
  }
  const days = ageInDays(patient);
  if (days === undefined) {
    if (hbLowerLimit !== undefined && hbLowerLimit < 12) return undefined;
  } else {
    const years = days / DAYS_PER_YEAR;
    if (days < 182) return undefined;
    if (years < 2) return HB_6_TO_23_MONTHS;
    if (years < 5) return HB_24_TO_59_MONTHS;
    if (years < 12) return HB_5_TO_11_YEARS;
    if (years < 15) return HB_12_TO_14_YEARS;
  }
  return patient?.sex === "M" ? HB_MAN : patient?.sex === "F" ? HB_WOMAN : HB_SEX_UNKNOWN;
}

/** The highest child's haemoglobin (g/dL) called normal by the WHO cut-off when no range is printed (see interpretRow). */
const CHILD_HB_NORMAL_CEILING = 17;

/** Haemoglobin per mmol/L of haem: 16,114 g/mol, so 6.0 mmol/L is 9.7 g/dL. */
export const HB_G_DL_PER_MMOL_L = 1.6114;

/**
 * Haemoglobin in g/dL from a g/dL, gm%, g/L or mmol/L value; undefined for any
 * other unit, so no anaemia call is made on a unit we cannot read. A value above
 * 30 cannot be g/dL, so it is read as g/L even when the unit is missing. The row
 * parser reads "gm%" (grams per 100 mL, which is g/dL) as "%"; the matcher binds
 * such a row only when it is named plain haemoglobin, and a "%" value above 25
 * is a haemoglobin fraction, not a concentration.
 */
export function haemoglobinGPerDl(value: number, unit: string | undefined): number | undefined {
  const u = (unit ?? "").toLowerCase().replace(/\s+/g, "");
  if (u === "g/l") return value / 10;
  if (u === "mmol/l") return Math.round(value * HB_G_DL_PER_MMOL_L * 10) / 10;
  if (/^(g|gm|gms)?%$/.test(u)) return value <= 25 ? value : undefined;
  if (!u || /^(g|gm|gms)\/dl$/.test(u)) return value > 30 ? value / 10 : value;
  return undefined;
}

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
 * Results and the Body Map. "cells/cu.mm" (7500 in the demo sample) is per
 * microlitre too, and Indian labs print platelets in lakhs (100,000) per cumm.
 */
function countScale(u: string): number | undefined {
  if (/^(cells)?\/?(µl|ul|cmm|cumm|cu\.?mm|mm3|mm\^3)$/.test(u)) return 1;
  if (/^(10\^?3|10³|k|thou|thousand)\/?(µl|ul|cmm|cumm|cu\.?mm)$/.test(u)) return 1e3;
  if (/^(lakhs?|lacs?)\/?(µl|ul|cmm|cumm|cu\.?mm)$/.test(u)) return 1e5;
  // "M/µL" is how many labs print a red cell count (4.8 M/µL is 4.8 million per µL).
  if (/^(10\^?6|10⁶|million|mill|mio|m)\/?(µl|ul|cmm|cumm|cu\.?mm)$/.test(u)) return 1e6;
  return undefined;
}

/**
 * Mass-per-volume units as a multiple of ng/mL. pg/mL and ng/L are the same
 * unit, so a high-sensitivity troponin of 10 pg/mL is 0.01 ng/mL; g/L is a
 * tenth of g/dL, so haemoglobin 92 g/L is 9.2 g/dL.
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
  "mg/dl": 1e4,
  "g/l": 1e6,
  "g/dl": 1e7
};

/**
 * International units per volume that are the same quantity under two names:
 * 1 µIU/mL is 1 mIU/L (TSH, insulin) and 1 mIU/mL is 1 IU/L (FSH, LH). A TSH of
 * 6.8 mIU/L stood next to a range written in µIU/mL, as if 1000 times apart.
 */
const SAME_IU: string[][] = [
  ["µiu/ml", "uiu/ml", "miu/l"],
  ["miu/ml", "iu/l"]
];

/** Monovalent ions, for which one mmol/L is one mEq/L. */
const MONOVALENT = new Set(["sodium", "potassium", "chloride", "bicarbonate"]);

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
  calcium: 40.08,
  magnesium: 24.305
};

/**
 * The kind of quantity a unit measures. Two units of different kinds that
 * convertUnit cannot bridge (vitamin B6 in nmol/L against a library range in
 * µg/L, CK-MB in U/L against ng/mL) cannot be compared at all.
 */
function unitKind(u: string): "count" | "mass" | "molar" | "activity" | "percent" | "ratio" | undefined {
  if (!u) return undefined;
  if (countScale(u) !== undefined) return "count";
  if (MASS_IN_NG_PER_ML[u] !== undefined) return "mass";
  if (/^(?:m|µ|n|p)mol\/l$/.test(u)) return "molar";
  if (/^(?:µ|m)?i?u\/(?:ml|l)$/.test(u)) return "activity";
  if (u === "%") return "percent";
  if (u === "ratio") return "ratio";
  return undefined;
}

/** True when the row's unit and the library's are both known, of different kinds, and not convertible. */
function unitsIncompatible(rowUnit: string | undefined, kbUnit: string, key: string): boolean {
  const m = normUnit(rowUnit ?? "");
  const k = normUnit(kbUnit);
  const mk = unitKind(m);
  const kk = unitKind(k);
  return mk !== undefined && kk !== undefined && mk !== kk && convertUnit(1, rowUnit, kbUnit, key) === undefined;
}

/** Lower case, no spaces, one spelling of the micro sign ("ug", "mcg", "umol" and Greek mu all become the micro sign). */
function normUnit(u: string): string {
  return u
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/μ/g, "µ")
    .replace(/^(?:mcg|ug)(?=\/)/, "µg")
    .replace(/^(?:mcmol|umol)(?=\/)/, "µmol");
}

/** HbA1c in NGSP % from IFCC mmol/mol (IFCC-NGSP master equation: NGSP = 0.0915 x IFCC + 2.15). Not rounded: 47 mmol/mol is 6.45 %, under the 6.5 % cut-off. */
export function ngspFromIfcc(mmolPerMol: number): number {
  return 0.0915 * mmolPerMol + 2.15;
}

/**
 * Convert a value from one unit into another: cell-count scales (per µL,
 * x10^3, lakhs, millions), mass units (ng/mL and ng/dL, pg/mL and ng/L, ug/mL
 * and ug/dL, mg/L and mg/dL, g/L and g/dL) and, when the analyte `key` is
 * given, SI molar units both ways (mmol/L and umol/L to and from mg/dL),
 * haemoglobin in mmol/L, HbA1c in IFCC mmol/mol, and mEq/L as mmol/L for a
 * monovalent ion. A missing unit on either side means "the same unit".
 * Undefined when both units are known, differ, and cannot be converted.
 */
export function convertUnit(
  value: number,
  measuredUnit: string | undefined,
  kbUnit: string,
  key?: string
): number | undefined {
  // PDF text (pdfjs) spells the micro sign U+00B5 as Greek mu U+03BC; normUnit
  // folds it back so "/μL" counts are rescaled like "/µL" instead of compared raw.
  const m = normUnit(measuredUnit ?? "");
  const k = normUnit(kbUnit);
  if (!m || !k || m === k) return value;
  if (SAME_IU.some((g) => g.includes(m) && g.includes(k))) return value;

  const mCount = countScale(m);
  const kCount = countScale(k);
  if (mCount !== undefined && kCount !== undefined) return (value * mCount) / kCount;

  const mMass = MASS_IN_NG_PER_ML[m];
  const kMass = MASS_IN_NG_PER_ML[k];
  if (mMass !== undefined && kMass !== undefined) return (value * mMass) / kMass;

  const molar = key ? MOLAR_MASS[key] : undefined;
  if (molar !== undefined) {
    if (k === "mg/dl" && m === "mmol/l") return (value * molar) / 10;
    if (k === "mg/dl" && m === "µmol/l") return (value * molar) / 10_000;
    // A panic value written in mg/dL, set against a row printed in SI units.
    if (m === "mg/dl" && k === "mmol/l") return (value * 10) / molar;
    if (m === "mg/dl" && k === "µmol/l") return (value * 10_000) / molar;
  }
  if (key === "hemoglobin") {
    const gramPercent = (u: string) => /^(g|gm|gms)?%$/.test(u);
    if ((gramPercent(m) && k === "g/dl") || (m === "g/dl" && gramPercent(k))) return value;
    if (m === "mmol/l" && k === "g/dl") return value * HB_G_DL_PER_MMOL_L;
    if (m === "g/dl" && k === "mmol/l") return value / HB_G_DL_PER_MMOL_L;
  }
  if (key === "hba1c" && m === "mmol/mol" && k === "%") return ngspFromIfcc(value);
  if (key === "hba1c" && m === "%" && k === "mmol/mol") return (value - 2.15) / 0.0915;
  if (key && MONOVALENT.has(key) && /^(mmol|meq)\/l$/.test(m) && /^(mmol|meq)\/l$/.test(k)) return value;
  return undefined;
}

/**
 * Convert a measured value into the trained KB's unit when needed (see
 * convertUnit). A pair it cannot convert leaves the value as it is.
 */
export function valueInKbUnit(
  value: number,
  measuredUnit: string | undefined,
  kbUnit: string,
  key?: string
): number {
  return convertUnit(value, measuredUnit, kbUnit, key) ?? value;
}

/**
 * The library's normal range, written in the unit the report printed the value
 * in. The verdict already converts the value (valueInKbUnit), but the range was
 * shown in the library's unit, so a WBC of 7500 cells/cu.mm stood next to a
 * range of 4 to 10 x10^3/µL and the Lab results gauge placed it far off the
 * scale. Now the range reads 4000 to 10000 cells/cu.mm. The library's own text
 * is kept when the row has no unit, the units match, or a limit cannot be
 * converted.
 */
export function normalTextInRowUnit(bands: RefBand[], kbUnit: string, rowUnit: string | undefined, key?: string): string {
  const normal = bands.find((b) => b.status === "normal");
  const unit = rowUnit?.trim();
  if (!normal || !unit || normUnit(unit) === normUnit(kbUnit)) return bandsNormalText(bands, kbUnit);
  const inRowUnit = (limit: number | undefined) => {
    if (limit === undefined) return undefined;
    const v = convertUnit(limit, kbUnit, unit, key);
    // Three significant figures: 61.88 umol/L reads 61.9, 4000 stays 4000.
    return v === undefined ? null : Number(v.toPrecision(3));
  };
  const min = inRowUnit(normal.min);
  const max = inRowUnit(normal.max);
  if (min === null || max === null) return bandsNormalText(bands, kbUnit);
  return bandsNormalText([{ ...normal, min, max }], unit);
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
 *   "no-unit": a value printed with neither a unit nor a range, so no verdict on any surface;
 *   "default": the adult logic (trained KB first, then printed, then built-in).
 */
function rangeAuthority(row: LabRowLike, el: OrganElement | undefined, patient?: Patient): "printed" | "child-none" | "unread" | "no-unit" | "default" {
  const hasPrinted = row.refLow !== undefined || row.refHigh !== undefined;
  if (!hasPrinted && !row.unit?.trim() && el && !UNITLESS_UNITS.has(el.unit.trim().toLowerCase())) return "no-unit";
  if (el && ASSAY_SPECIFIC.has(el.key) && hasPrinted) {
    // A printed interval above 0 is a normal range ("3 - 14") or an interpretive
    // band ("0.04 - 0.40"). Above its top, or at or below its bottom, both
    // readings agree; inside it only a printed unit can say which applies.
    const inside =
      row.refLow !== undefined && row.refLow > 0 && row.refHigh !== undefined && row.value > row.refLow && row.value <= row.refHigh;
    if (!inside) return "printed";
    return row.unit ? "default" : "unread";
  }
  if (isPregnancyRange(row, patient)) return "printed";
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

  // A urine finding with no number (see LabCatalogRow.value): the parser reads
  // one only when it is present where the normal is negative, so it is out of
  // range, with the printed normal (or the test's own, "Negative") as the range.
  if (Number.isNaN(row.value)) {
    const text = row.refText?.trim() || el?.normalText || "Negative";
    return { status: "abnormal", flag: "", range: { low: row.refLow, high: row.refHigh, text, source: row.refText ? "printed" : "builtin" }, printedRange };
  }

  const authority = rangeAuthority(row, el, patient);

  if (authority === "unread") {
    const text = row.refText && !rangeTextIsNoisy(row.refText, row.value) ? row.refText : formatRange(row.refLow, row.refHigh);
    return { status: "unknown", flag: "", range: { text: `${text} (unit not printed)`, source: "none" }, printedRange };
  }

  if (authority === "no-unit") {
    return { status: "unknown", flag: "", range: { text: NO_UNIT_NOR_RANGE_TEXT, source: "none" }, printedRange };
  }

  if (authority === "child-none") {
    // A child's intervals change with age and the report printed none, so no
    // adult range is applied. Haemoglobin from 6 months is graded by the WHO
    // 2024 cut-off for the child's age; a panic value still raises a flag, in
    // the value's own unit; troponin has no age-free panic value (a newborn's
    // runs higher). Anything else is shown as not judged, never as normal.
    let status: LabStatus = "unknown";
    let range: InterpretedRange = { text: NO_CHILD_RANGE_TEXT, source: "none" };
    const who = el?.key === "hemoglobin" ? anaemiaCutoff(patient, undefined) : undefined;
    const hb = who ? haemoglobinGPerDl(row.value, row.unit) : undefined;
    // WHO sets only the anaemia cut-off. Above it the value is normal up to
    // 17 g/dL, the top of the adult man's range, which no healthy child's value
    // exceeds after the newborn weeks; a higher value is left not judged rather
    // than called normal.
    if (who && hb !== undefined && hb <= CHILD_HB_NORMAL_CEILING) {
      status = hb < who.below ? "low" : "normal";
      range = { low: who.below, text: `≥ ${who.below} g/dL (WHO 2024 anemia cut-off, ${who.who})`, source: "builtin" };
    }
    if (el && !ASSAY_SPECIFIC.has(el.key)) {
      const crit = criticalIn(el, row.unit ?? el.unit);
      if (crit?.high !== undefined && row.value > crit.high) status = "critical-high";
      if (crit?.low !== undefined && row.value < crit.low) status = "critical-low";
    }
    return { status, flag: flagOf(status), range, printedRange };
  }

  // Trained KB is the verdict authority for adults (per design).
  const trained = authority === "default" && el ? referenceForKey(el.key) : undefined;

  // A value in a unit of another kind than the library's that cannot be
  // converted (testosterone or cortisol in nmol/L against ng/dL or µg/dL), with
  // no range printed beside it: no range can judge it, so it is shown and not
  // marked high or low, never set against a range in another unit.
  const libraryUnit = trained?.unit ?? el?.unit;
  if (el && libraryUnit && row.refLow === undefined && row.refHigh === undefined && unitsIncompatible(row.unit, libraryUnit, el.key)) {
    return { status: "unknown", flag: "", range: { text: "—", source: "none" }, printedRange };
  }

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
    // A blood count (red cells) is only the same test when the row is a count per
    // volume too: "2 /HPF" is a urine microscopy field, and its printed range must
    // not decide a blood red cell count, so the library keeps the verdict there.
    const notACount =
      countScale(normUnit(trained.unit)) !== undefined &&
      Boolean(row.unit?.trim()) &&
      countScale(normUnit(row.unit ?? "")) === undefined;
    // An enzyme's interval is the lab's method's own: its printed upper limit decides.
    const methodLimitPrinted = METHOD_DEPENDENT.has(trained.key) && row.refHigh != null;
    // A value in a unit that cannot be set against the library's (vitamin B6 in
    // nmol/L against µg/L) is judged by the lab's own printed range, in its own unit.
    const otherKindPrinted = (row.refLow != null || row.refHigh != null) && unitsIncompatible(row.unit, trained.unit, trained.key);
    if ((needsSex && hasFullPrintedBounds && !notACount) || methodLimitPrinted || otherKindPrinted) {
      // fall through to printed-range path below
    } else {
      const { bands, source } = resolveBands(trained, patient);
      const value = valueInKbUnit(row.value, row.unit, trained.unit, trained.key);
      const band = classifyValue(value, bands);
      if (band) {
        let status = bandToStatus(band, bands);
        // D13: the lab's printed range wins for an adult too. A value outside it
        // needs attention even when the library's standard range calls it
        // normal (uric acid 6.8 above a printed 2.5 - 6.2); the standard range is
        // kept as the second range. The printed range never clears a flag the
        // library raised, and is used only when it is plausible (printedRangeIsPlausible).
        // A printed limit counts only on a side where the library's normal range
        // has one, and never from a graded legend: in "Desirable <200, Borderline
        // 200-239" the 200 is where borderline starts, so a cholesterol of 180 is
        // not low. The lab's own flag ("[BORDERLINE]") is not a legend.
        const normalBand = bands.find((b) => b.status === "normal");
        const legend = /borderline|optimal|desirable|prediabet|insufficien|deficien|\brisk\b|target|therapeutic/i.test(
          (row.refText ?? "").replace(/\[[^\]]*\]/g, " ")
        );
        const abovePrinted = row.refHigh !== undefined && normalBand?.max !== undefined && row.value > row.refHigh;
        const belowPrinted = row.refLow !== undefined && normalBand?.min !== undefined && normalBand.min > 0 && row.value < row.refLow;
        if (status === "normal" && !legend && (abovePrinted || belowPrinted) && printedRangeIsPlausible(row, normalBand, trained.unit, trained.key)) {
          const printedStatus: LabStatus = abovePrinted ? "high" : "low";
          const text =
            row.refText && !rangeTextIsNoisy(row.refText, row.value) ? row.refText : formatRange(row.refLow, row.refHigh, row.unit ?? el?.unit);
          return {
            status: printedStatus,
            flag: flagOf(printedStatus),
            range: { low: row.refLow, high: row.refHigh, text, source: "printed" },
            standardRange: { low: normalBand?.min, high: normalBand?.max, text: normalTextInRowUnit(bands, trained.unit, row.unit, trained.key) },
            printedRange
          };
        }
        const crit = criticalIn(el, trained.unit);
        if (crit) {
          if (crit.high !== undefined && value > crit.high) status = "critical-high";
          if (crit.low !== undefined && value < crit.low) status = "critical-low";
        }
        return {
          status,
          flag: flagOf(status),
          range: { text: normalTextInRowUnit(bands, trained.unit, row.unit, trained.key), source: "trained" },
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
    status === "critical-high" ||
    status === "abnormal"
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
    case "abnormal":
      return "abnormal";
    default:
      return "abnormal";
  }
}
