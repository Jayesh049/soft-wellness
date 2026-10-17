/**
 * Value-based disease inference — derives likely conditions from the actual lab
 * VALUES (not just keywords). This is what makes "any report" analysis accurate:
 * a high HbA1c flags diabetes even if the word "diabetes" never appears.
 *
 * Thresholds are grounded in standard guidelines (educational, not diagnosis):
 *   - Diabetes / prediabetes: ADA Standards of Care 2024 (HbA1c ≥6.5% / 5.7–6.4%;
 *     FPG ≥126 / 100–125 mg/dL; 2-h PG ≥200).
 *   - Kidney: KDIGO 2012 GFR categories (G3a to G5 graded by severity).
 *   - Lipids/cardiovascular: NCEP ATP III / AHA (LDL, total chol, TG, low HDL).
 *   - Troponin: Fourth Universal Definition of MI (2018), ESC 2020 NSTE-ACS.
 *   - Liver: standard LFT upper limits.
 *   - Anaemia: WHO 2024 haemoglobin cut-offs by age, sex and pregnancy.
 *   - Thyroid: ATA/AACE 2012, ATA 2016.
 *   - Children: the lab's printed range first (it is set for the child's age);
 *     adult-only rules (lipids as heart disease, fixed liver and kidney limits,
 *     newborn bilirubin as liver disease) are not applied to them.
 * The caller keeps only registry slugs plus the lab-defined report conditions
 * (anemia, thyroid; REPORT_CONDITIONS in detectDiseasesFromText.ts).
 */

import type { LabCatalogRow } from "./buildLabCatalog.js";
import { ageBandOf, ageInDays, interpretRow, isChildBand, valueInKbUnit, type Patient } from "./interpretLab.js";
import { indexElementsByKey, type OrganElement } from "./organPanels.js";
import { referenceForKey } from "./referenceRanges.js";

/**
 * `confirmed` means the value meets the diagnostic criterion for the condition.
 * `riskRange` means it meets a guideline's definition of a risk range (ADA
 * prediabetes); it is shown labelled as a risk range, never as the disease.
 * `atRisk` means it sits in a hidden watch band (borderline LDL, eGFR 60 to 89,
 * a lone out-of-range TSH): it is never shown as a finding on its own. Calling a
 * prediabetic HbA1c "diabetes" was the single largest source of false
 * positives, so the tiers are kept apart.
 */
export type LabSignalTier = "confirmed" | "riskRange" | "atRisk";

export type LabDiseaseSignal = {
  slug: string;
  tier: LabSignalTier;
  /** 0..1 confidence from the value's deviation. */
  score: number;
  /** Human-readable, e.g. "HbA1c 9.2% ≥ 6.5% (diabetes range, ADA)". */
  evidence: string[];
};

/** Generic troponin limit when the lab prints none: 40 ng/L (0.04 ng/mL), the earlier fixed cut-off. */
const TROPONIN_LIMIT_NG_PER_L = 40;

/**
 * How many times the troponin value is above its upper limit. The lab's own
 * printed limit is a same-unit ratio, so the unit cannot be misread; without
 * one the value is converted to ng/L (pg/mL is ng/L, ng/mL is 1000 ng/L, and no
 * unit means the element's own ng/mL). An unknown unit gives no answer.
 */
function troponinVsLimit(row: LabCatalogRow): { times: number; limit: string } | undefined {
  const printed = (bound: number) => `the lab's upper limit ${bound}${row.unit ? ` ${row.unit}` : ""}`;
  const u = (row.unit ?? "").toLowerCase().replace(/\s+/g, "");
  const toNgPerL = /^(pg\/ml|ng\/l)$/.test(u) ? 1 : /^(ng\/ml|[µμu]g\/l)$/.test(u) ? 1000 : undefined;
  const generic = (factor: number) => ({ times: (row.value * factor) / TROPONIN_LIMIT_NG_PER_L, limit: "a generic 40 ng/L (0.04 ng/mL) limit" });

  // The 99th-percentile limit is one-sided (0 up to it), so a printed "< 26.2"
  // or "0 - 14" names the limit itself.
  if (row.refHigh !== undefined && row.refHigh > 0 && (row.refLow === undefined || row.refLow === 0)) {
    return { times: row.value / row.refHigh, limit: printed(row.refHigh) };
  }
  if (row.refHigh !== undefined && row.refLow !== undefined && row.refLow > 0) {
    // A printed interval above 0 is either a normal range ("3 - 14") or an
    // interpretive band ("Indeterminate 0.04 - 0.40", which starts at the
    // limit). Above its top is raised under both readings; below its bottom is
    // raised under neither. Inside it the two disagree, so the value is read
    // against the generic limit, and only when its unit is printed: the row
    // parser drops "ng/L", and reading such a row as ng/mL would be 1000x off.
    if (row.value > row.refHigh) return { times: row.value / row.refHigh, limit: printed(row.refHigh) };
    if (row.value <= row.refLow) return { times: 0, limit: printed(row.refHigh) };
    return toNgPerL === undefined ? undefined : generic(toNgPerL);
  }
  // Nothing printed: convert to ng/L; no unit means the element's own ng/mL.
  if (!u) return generic(1000);
  return toNgPerL === undefined ? undefined : generic(toNgPerL);
}

/**
 * Haemoglobin in g/dL from a g/dL, gm% or g/L row; undefined for any other unit,
 * so no anaemia call is made on a unit we cannot read. A value above 30 cannot
 * be g/dL, so it is read as g/L even when the unit is missing. The row parser
 * reads "gm%" (grams per 100 mL, which is g/dL) as "%"; the matcher binds such
 * a row only when it is named plain haemoglobin, and a "%" value above 25 is a
 * haemoglobin fraction, not a concentration.
 */
function haemoglobinGPerDl(row: LabCatalogRow): number | undefined {
  const u = (row.unit ?? "").toLowerCase().replace(/\s+/g, "");
  if (u === "g/l") return row.value / 10;
  if (/^(g|gm|gms)?%$/.test(u)) return row.value <= 25 ? row.value : undefined;
  if (!u || /^(g|gm|gms)\/dl$/.test(u)) return row.value > 30 ? row.value / 10 : row.value;
  return undefined;
}

/**
 * HbA1c as an NGSP percentage. Labs that report IFCC units print mmol/mol,
 * which the row parser drops; a value above 20 cannot be a percentage, so it
 * is converted with the IFCC-NGSP master equation (NGSP = 0.0915 x IFCC + 2.15).
 */
export function hba1cPercent(row: LabCatalogRow): { percent: number; reading: string } {
  const ifcc = /mmol\/mol/i.test(row.unit ?? "") || row.value > 20;
  if (!ifcc) return { percent: row.value, reading: `HbA1c ${row.value}%` };
  const percent = Math.round((0.0915 * row.value + 2.15) * 10) / 10;
  return { percent, reading: `HbA1c ${row.value} mmol/mol (${percent}% NGSP)` };
}

/** True when two unit spellings mean the same unit (TSH's mIU/L is µIU/mL). */
function sameUnit(a: string | undefined, b: string): boolean {
  const norm = (u: string) =>
    u.toLowerCase().replace(/\s+/g, "").replace(/[µμ]/g, "u").replace(/^miu\/l$/, "uiu/ml");
  return a !== undefined && norm(a) === norm(b);
}

/**
 * High/Low for a thyroid row. Its intervals are assay-specific (ATA/AACE 2012),
 * so a printed bound decides its own side, in the row's own unit. A side with
 * no printed bound falls back to the built-in band only when the row is in the
 * band's unit; otherwise that side gives no flag.
 */
function thyroidFlag(row: LabCatalogRow, el: OrganElement | undefined, patient?: Patient): "H" | "L" | "" {
  if (row.refHigh !== undefined && row.value > row.refHigh) return "H";
  if (row.refLow !== undefined && row.value < row.refLow) return "L";
  const band = row.elementKey ? referenceForKey(row.elementKey) : undefined;
  if (!el || !band || !sameUnit(row.unit, band.unit)) return "";
  const flag = interpretRow(row, el, patient).flag;
  if (flag === "H" && row.refHigh !== undefined) return "";
  if (flag === "L" && row.refLow !== undefined) return "";
  return flag;
}

/** Anaemia scores by WHO severity grade, in clinical order. */
const ANAEMIA_SCORE = { mild: 0.45, moderate: 0.55, severe: 0.65 } as const;

/**
 * WHO 2024 haemoglobin cut-offs (g/dL) for anaemia and its grades, by age,
 * sex and pregnancy (WHO, Guideline on haemoglobin cutoffs to define anaemia
 * in individuals and populations, 2024). `below` is the anaemia cut-off; a
 * value under `moderateBelow` is moderate and under `severeBelow` severe.
 */
type HbCutoff = { below: number; moderateBelow: number; severeBelow: number; who: string };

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
function anaemiaCutoff(patient: Patient | undefined, hbLowerLimit: number | undefined): HbCutoff | undefined {
  if (patient?.pregnant && patient.sex !== "M") {
    return patient.trimester ? HB_PREGNANCY[patient.trimester] : HB_PREGNANCY_TRIMESTER_UNKNOWN;
  }
  const days = ageInDays(patient);
  if (days === undefined) {
    if (hbLowerLimit !== undefined && hbLowerLimit < 12) return undefined;
  } else {
    const years = days / 365.25;
    if (days < 182) return undefined;
    if (years < 2) return HB_6_TO_23_MONTHS;
    if (years < 5) return HB_24_TO_59_MONTHS;
    if (years < 12) return HB_5_TO_11_YEARS;
    if (years < 15) return HB_12_TO_14_YEARS;
  }
  return patient?.sex === "M" ? HB_MAN : patient?.sex === "F" ? HB_WOMAN : HB_SEX_UNKNOWN;
}

/** True when the lab printed a range for the row and the value sits inside it. */
function insidePrinted(row: LabCatalogRow | undefined): boolean {
  if (!row || (row.refLow === undefined && row.refHigh === undefined)) return false;
  return (row.refLow === undefined || row.value >= row.refLow) && (row.refHigh === undefined || row.value <= row.refHigh);
}

/** True when the lab printed an upper limit for the row and the value is above it. */
function abovePrinted(row: LabCatalogRow | undefined): boolean {
  return row?.refHigh !== undefined && row.value > row.refHigh;
}

export function inferDiseasesFromLabs(
  rows: LabCatalogRow[],
  patient?: Patient
): LabDiseaseSignal[] {
  const rowByKey = new Map<string, LabCatalogRow>();
  for (const r of rows) {
    if (r.elementKey && Number.isFinite(r.value)) rowByKey.set(r.elementKey, r);
  }
  const elements = indexElementsByKey();
  // The rules below are written in each element's own unit (mg/dL for glucose,
  // lipids, creatinine, urea and bilirubin), so an SI value is converted first:
  // creatinine 88 umol/L is 1.0 mg/dL, not 88.
  const get = (key: string): number | undefined => {
    const r = rowByKey.get(key);
    if (!r) return undefined;
    const el = elements.get(key);
    return el ? valueInKbUnit(r.value, r.unit, el.unit, key) : r.value;
  };
  /** "Creatinine 88 umol/L (1.0 mg/dL)" when converted, else "Creatinine 1.0 mg/dL". */
  const reading = (key: string, label: string, unit: string): string => {
    const r = rowByKey.get(key)!;
    const v = get(key)!;
    if (v === r.value) return `${label} ${r.value} ${unit}`;
    return `${label} ${r.value} ${r.unit} (${Math.round(v * 100) / 100} ${unit})`;
  };

  const band = ageBandOf(patient);
  const child = isChildBand(band);
  const days = ageInDays(patient);
  const underHalfYear = days !== undefined && days < 182;
  /** A child's value inside the lab's printed range never raises a call: that range is set for the child's age. */
  const childInside = (key: string) => child && insidePrinted(rowByKey.get(key));

  const signals = new Map<string, LabDiseaseSignal>();
  const keyOf = (slug: string, tier: LabSignalTier) => `${tier}:${slug}`;
  const add = (slug: string, tier: LabSignalTier, score: number, ev: string) => {
    const k = keyOf(slug, tier);
    const cur = signals.get(k);
    if (!cur) signals.set(k, { slug, tier, score, evidence: [ev] });
    else {
      cur.score = Math.min(0.95, Math.max(cur.score, score));
      cur.evidence.push(ev);
    }
  };

  // ── Diabetes (ADA 2024; the same criteria apply to children and adolescents) ──
  // HbA1c is not used under 6 months (fetal haemoglobin), and a newborn's or
  // young infant's glucose has its own norms, so neither is read before 6 months.
  const hba1cRow = rowByKey.get("hba1c");
  if (hba1cRow && !underHalfYear && !childInside("hba1c")) {
    const { percent, reading: a1c } = hba1cPercent(hba1cRow);
    if (percent >= 6.5) add("diabetes", "confirmed", 0.85, `${a1c} ≥ 6.5% (diabetes range, ADA)`);
    else if (percent >= 5.7) add("diabetes", "riskRange", 0.45, `${a1c} in 5.7 to 6.4% (prediabetes, ADA)`);
  }
  const fg = get("fasting-glucose");
  if (fg !== undefined && !underHalfYear && !childInside("fasting-glucose")) {
    const r = reading("fasting-glucose", "Fasting glucose", "mg/dL");
    if (fg >= 126) add("diabetes", "confirmed", 0.8, `${r} ≥ 126 (diabetes, ADA)`);
    else if (fg >= 100) add("diabetes", "riskRange", 0.4, `${r} in 100 to 125 (impaired fasting glucose, ADA)`);
  }
  const ppg = get("post-prandial-glucose");
  if (ppg !== undefined && ppg >= 200 && !underHalfYear && !childInside("post-prandial-glucose")) {
    add("diabetes", "confirmed", 0.7, `${reading("post-prandial-glucose", "Post-prandial glucose", "mg/dL")} ≥ 200 (diabetes range)`);
  }

  // ── Heart disease / dyslipidemia (ATP III / AHA) ──
  // These are adult cut-offs. A child's lipids are a watch band at most: a
  // child's raised LDL calls for a family and paediatric review, not a heart
  // disease label.
  const lipidTier = (tier: LabSignalTier): LabSignalTier => (child ? "atRisk" : tier);
  const ldl = get("ldl");
  if (ldl !== undefined && !childInside("ldl")) {
    const r = reading("ldl", "LDL", "mg/dL");
    if (ldl >= 160) add("heart-disease", lipidTier("confirmed"), 0.55, `${r} high (≥ 160)`);
    else if (ldl >= 130) add("heart-disease", "atRisk", 0.35, `${r} borderline-high (130 to 159)`);
  }
  const tc = get("total-cholesterol");
  if (tc !== undefined && tc >= 240 && !childInside("total-cholesterol")) {
    add("heart-disease", lipidTier("confirmed"), 0.5, `${reading("total-cholesterol", "Total cholesterol", "mg/dL")} high (≥ 240)`);
  }
  const tg = get("triglycerides");
  if (tg !== undefined && tg >= 200 && !childInside("triglycerides")) {
    add("heart-disease", lipidTier("confirmed"), 0.4, `${reading("triglycerides", "Triglycerides", "mg/dL")} high (≥ 200)`);
  }
  const hdl = get("hdl");
  if (hdl !== undefined && !childInside("hdl")) {
    const lowHdl = patient?.sex === "F" ? 50 : 40;
    if (hdl < lowHdl) add("heart-disease", lipidTier("confirmed"), 0.4, `${reading("hdl", "HDL", "mg/dL")} low (< ${lowHdl})`);
  }
  // Troponin above its 99th-percentile upper limit is myocardial injury (Fourth
  // Universal Definition of MI, 2018); 5 times the limit or more is the ESC 2020
  // NSTE-ACS rule-in level for acute MI. At or below the limit is no finding,
  // so a normal high-sensitivity value in pg/mL is not heart disease.
  const tropRow = rowByKey.get("troponin");
  const trop = tropRow ? troponinVsLimit(tropRow) : undefined;
  if (tropRow && trop && trop.times > 1) {
    const r = `Troponin ${tropRow.value}${tropRow.unit ? ` ${tropRow.unit}` : ""} is ${trop.times.toFixed(1)}x ${trop.limit}`;
    if (trop.times >= 5) add("heart-disease", "confirmed", 0.95, `${r} (5x or more: acute MI range, ESC 2020)`);
    else add("heart-disease", "confirmed", 0.85, `${r} (myocardial injury, Fourth Universal Definition of MI)`);
  }

  // ── Kidney disease (KDIGO 2012 GFR categories) ──
  // Graded by category, more severe scoring higher. KDIGO defines CKD by a GFR
  // below 60 lasting over 3 months, which one report cannot show, so G3a to G4
  // score below a diagnostic HbA1c (0.85); G5 is kidney failure whatever its
  // duration, so it scores 0.95. G2 alone is not CKD, so 60 to 89 is a watch band.
  // A GFR under 2 years of age is low by nature while the kidneys mature, so the
  // categories are not applied before then (KDIGO 2012 applies them from age 2).
  const egfr = get("egfr");
  if (egfr !== undefined && !(days !== undefined && days < 2 * 365.25) && !childInside("egfr")) {
    if (egfr < 15) add("kidney-disease", "confirmed", 0.95, `eGFR ${egfr} mL/min < 15 (KDIGO G5, kidney failure)`);
    else if (egfr < 30) add("kidney-disease", "confirmed", 0.8, `eGFR ${egfr} mL/min in 15 to 29 (KDIGO G4, severely decreased)`);
    else if (egfr < 45) add("kidney-disease", "confirmed", 0.75, `eGFR ${egfr} mL/min in 30 to 44 (KDIGO G3b, moderately to severely decreased)`);
    else if (egfr < 60) add("kidney-disease", "confirmed", 0.7, `eGFR ${egfr} mL/min in 45 to 59 (KDIGO G3a, mildly to moderately decreased)`);
    else if (egfr < 90) add("kidney-disease", "atRisk", 0.3, `eGFR ${egfr} mL/min in 60 to 89 (KDIGO G2, mildly decreased)`);
  }
  // A child's creatinine, urea and liver enzymes change with age and size, so
  // they count only above the lab's printed upper limit, and not at all when no
  // range is printed. Adults keep the fixed adult limits.
  const creat = get("creatinine");
  if (creat !== undefined) {
    if (child) {
      if (abovePrinted(rowByKey.get("creatinine"))) {
        add("kidney-disease", "confirmed", 0.5, `${reading("creatinine", "Creatinine", "mg/dL")} above the lab's printed limit for the child's age`);
      }
    } else {
      const hi = patient?.sex === "F" ? 1.04 : 1.35;
      if (creat > hi) add("kidney-disease", "confirmed", 0.5, `${reading("creatinine", "Creatinine", "mg/dL")} elevated (> ${hi})`);
    }
  }
  // Urea/BUN in mg/dL: the adult reference interval runs to roughly 50, so the
  // old `> 20` rule fired on nearly every normal report.
  const urea = get("urea");
  if (urea !== undefined && (child ? abovePrinted(rowByKey.get("urea")) : urea > 50)) {
    add("kidney-disease", "atRisk", 0.3, `${reading("urea", "Urea/BUN", "mg/dL")} above reference${child ? "" : " (> 50)"}`);
  }

  // ── Liver disease (LFT) ──
  const enzyme = (key: string, adultAbove: (v: number) => boolean): boolean => {
    const v = get(key);
    if (v === undefined) return false;
    return child ? abovePrinted(rowByKey.get(key)) : adultAbove(v);
  };
  if (enzyme("alt", (v) => v > 56)) add("liver-disease", "confirmed", 0.5, `ALT ${get("alt")} U/L elevated (${child ? "above the lab's printed limit" : "> 56"})`);
  if (enzyme("ast", (v) => v >= 48)) add("liver-disease", "confirmed", 0.45, `AST ${get("ast")} U/L elevated (${child ? "above the lab's printed limit" : "≥ 48"})`);
  if (enzyme("ggt", (v) => v > 48)) add("liver-disease", "confirmed", 0.35, `GGT ${get("ggt")} U/L elevated (${child ? "above the lab's printed limit" : "> 48"})`);
  // A newborn's or infant's bilirubin is judged by a paediatrician against the
  // baby's age in hours (physiological jaundice), never as liver disease here.
  const bili = get("bilirubin");
  const babyBilirubin = band === "newborn" || band === "infant";
  if (bili !== undefined && bili > 1.2 && !babyBilirubin && !childInside("bilirubin")) {
    add("liver-disease", "confirmed", 0.4, `${reading("bilirubin", "Total bilirubin", "mg/dL")} elevated (> 1.2)`);
  }

  // ── Anaemia (WHO 2024 haemoglobin cut-offs by age, sex and pregnancy) ──
  // Ferritin and MCV only add evidence. Under 6 months WHO sets no cut-off, so
  // no call is made. With the age unknown, a printed lower limit below 12.0 marks
  // a child's or a pregnancy interval, so the adult cut-off is not applied. A
  // child's value inside the lab's printed range is not called either.
  const hbRow = rowByKey.get("hemoglobin");
  const hb = hbRow ? haemoglobinGPerDl(hbRow) : undefined;
  const hbLowerLimit = hbRow?.refLow === undefined ? undefined : haemoglobinGPerDl({ ...hbRow, value: hbRow.refLow });
  const cutoff = anaemiaCutoff(patient, hbLowerLimit);
  const belowChildPrinted = !child || hbLowerLimit === undefined || (hb !== undefined && hb < hbLowerLimit);
  if (hb !== undefined && cutoff && hb < cutoff.below && belowChildPrinted) {
    const grade = hb < cutoff.severeBelow ? "severe" : hb < cutoff.moderateBelow ? "moderate" : "mild";
    const score = ANAEMIA_SCORE[grade];
    add("anemia", "confirmed", score, `Haemoglobin ${hb} g/dL < ${cutoff.below} (${grade} anaemia, WHO 2024, ${cutoff.who})`);
    const ferritin = get("ferritin");
    // WHO 2020: ferritin below 12 ng/mL under 5 years, below 15 from 5 years.
    const ferritinCut = days !== undefined && days < 5 * 365.25 ? 12 : 15;
    if (ferritin !== undefined && ferritin < ferritinCut) {
      add("anemia", "confirmed", score, `Ferritin ${ferritin} ng/mL < ${ferritinCut} (iron deficiency, WHO 2020)`);
    }
    // A child's normal MCV is lower than an adult's, so for a child only the
    // lab's printed lower limit can call it microcytic.
    const mcvRow = rowByKey.get("mcv");
    const mcv = get("mcv");
    const mcvLow = child ? mcvRow?.refLow : 80;
    if (mcv !== undefined && mcvLow !== undefined && mcv < mcvLow) add("anemia", "confirmed", score, `MCV ${mcv} fL < ${mcvLow} (microcytic)`);
  }

  // ── Thyroid (ATA/AACE 2012 hypothyroidism, ATA 2016 hyperthyroidism) ──
  // TSH and thyroid hormone intervals are assay-specific, so High/Low comes from
  // the lab's own printed interval, which is in the row's own unit. Only a row
  // with nothing printed is read against the built-in band, and only when it is
  // in the band's unit; otherwise there is no flag. A lone mildly abnormal TSH is
  // a watch band: the guideline says repeat it with FT4. A child's thyroid row
  // with nothing printed gets no flag (interpretRow), since a newborn's TSH runs
  // far above an adult's.
  const tshRow = rowByKey.get("tsh");
  if (tshRow) {
    const flagOf = (key: string): "H" | "L" | "" | undefined => {
      const r = rowByKey.get(key);
      return r ? thyroidFlag(r, elements.get(key), patient) : undefined;
    };
    const tsh = flagOf("tsh");
    const t4 = flagOf("free-t4") ?? flagOf("t4");
    const t3 = flagOf("free-t3") ?? flagOf("t3");
    const v = tshRow.value;
    if (tsh === "H") {
      if (t4 === "L") add("thyroid", "confirmed", 0.7, `TSH ${v} high with low T4 (overt hypothyroidism, ATA/AACE 2012)`);
      else if (v > 10) add("thyroid", "confirmed", 0.6, `TSH ${v} above 10 (subclinical hypothyroidism at the ATA/AACE treatment threshold)`);
      else if (flagOf("anti-tpo") === "H") add("thyroid", "confirmed", 0.55, `TSH ${v} high with raised anti-TPO (subclinical autoimmune hypothyroidism, ATA/AACE 2012)`);
      else add("thyroid", "atRisk", 0.4, `TSH ${v} above range (repeat with FT4, ATA/AACE 2012)`);
    } else if (tsh === "L") {
      if (t4 === "H" || t3 === "H") add("thyroid", "confirmed", 0.7, `TSH ${v} low with high T4 or T3 (overt hyperthyroidism, ATA 2016)`);
      else add("thyroid", "atRisk", 0.4, `TSH ${v} below range (repeat with FT4 and FT3, ATA 2016)`);
    }
  }

  return [...signals.values()].sort((a, b) => b.score - a.score);
}
