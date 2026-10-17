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
 *   - Anaemia: WHO 2024 haemoglobin cut-offs. Thyroid: ATA/AACE 2012, ATA 2016.
 * The caller keeps only registry slugs plus the lab-defined report conditions
 * (anemia, thyroid; REPORT_CONDITIONS in detectDiseasesFromText.ts).
 */

import type { LabCatalogRow } from "./buildLabCatalog.js";
import { interpretRow, type Patient } from "./interpretLab.js";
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

export function inferDiseasesFromLabs(
  rows: LabCatalogRow[],
  patient?: Patient
): LabDiseaseSignal[] {
  const byKey = new Map<string, number>();
  const rowByKey = new Map<string, LabCatalogRow>();
  for (const r of rows) {
    if (r.elementKey && Number.isFinite(r.value)) {
      byKey.set(r.elementKey, r.value);
      rowByKey.set(r.elementKey, r);
    }
  }
  const get = (key: string): number | undefined => byKey.get(key);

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

  // ── Diabetes (ADA 2024) ──
  const hba1cRow = rowByKey.get("hba1c");
  if (hba1cRow) {
    const { percent, reading } = hba1cPercent(hba1cRow);
    if (percent >= 6.5) add("diabetes", "confirmed", 0.85, `${reading} ≥ 6.5% (diabetes range, ADA)`);
    else if (percent >= 5.7) add("diabetes", "riskRange", 0.45, `${reading} in 5.7 to 6.4% (prediabetes, ADA)`);
  }
  const fg = get("fasting-glucose");
  if (fg !== undefined) {
    if (fg >= 126) add("diabetes", "confirmed", 0.8, `Fasting glucose ${fg} mg/dL ≥ 126 (diabetes, ADA)`);
    else if (fg >= 100) add("diabetes", "riskRange", 0.4, `Fasting glucose ${fg} mg/dL in 100 to 125 (impaired fasting glucose, ADA)`);
  }
  const ppg = get("post-prandial-glucose");
  if (ppg !== undefined && ppg >= 200) add("diabetes", "confirmed", 0.7, `Post-prandial glucose ${ppg} mg/dL ≥ 200 (diabetes range)`);

  // ── Heart disease / dyslipidemia (ATP III / AHA) ──
  const ldl = get("ldl");
  if (ldl !== undefined) {
    if (ldl >= 160) add("heart-disease", "confirmed", 0.55, `LDL ${ldl} mg/dL high (≥ 160)`);
    else if (ldl >= 130) add("heart-disease", "atRisk", 0.35, `LDL ${ldl} mg/dL borderline-high (130–159)`);
  }
  const tc = get("total-cholesterol");
  if (tc !== undefined && tc >= 240) add("heart-disease", "confirmed", 0.5, `Total cholesterol ${tc} mg/dL high (≥ 240)`);
  const tg = get("triglycerides");
  if (tg !== undefined && tg >= 200) add("heart-disease", "confirmed", 0.4, `Triglycerides ${tg} mg/dL high (≥ 200)`);
  const hdl = get("hdl");
  if (hdl !== undefined) {
    const lowHdl = patient?.sex === "F" ? 50 : 40;
    if (hdl < lowHdl) add("heart-disease", "confirmed", 0.4, `HDL ${hdl} mg/dL low (< ${lowHdl})`);
  }
  // Troponin above its 99th-percentile upper limit is myocardial injury (Fourth
  // Universal Definition of MI, 2018); 5 times the limit or more is the ESC 2020
  // NSTE-ACS rule-in level for acute MI. At or below the limit is no finding,
  // so a normal high-sensitivity value in pg/mL is not heart disease.
  const tropRow = rowByKey.get("troponin");
  const trop = tropRow ? troponinVsLimit(tropRow) : undefined;
  if (tropRow && trop && trop.times > 1) {
    const reading = `Troponin ${tropRow.value}${tropRow.unit ? ` ${tropRow.unit}` : ""} is ${trop.times.toFixed(1)}x ${trop.limit}`;
    if (trop.times >= 5) add("heart-disease", "confirmed", 0.95, `${reading} (5x or more: acute MI range, ESC 2020)`);
    else add("heart-disease", "confirmed", 0.85, `${reading} (myocardial injury, Fourth Universal Definition of MI)`);
  }

  // ── Kidney disease (KDIGO 2012 GFR categories) ──
  // Graded by category, more severe scoring higher. KDIGO defines CKD by a GFR
  // below 60 lasting over 3 months, which one report cannot show, so G3a to G4
  // score below a diagnostic HbA1c (0.85); G5 is kidney failure whatever its
  // duration, so it scores 0.95. G2 alone is not CKD, so 60 to 89 is a watch band.
  const egfr = get("egfr");
  if (egfr !== undefined) {
    if (egfr < 15) add("kidney-disease", "confirmed", 0.95, `eGFR ${egfr} mL/min < 15 (KDIGO G5, kidney failure)`);
    else if (egfr < 30) add("kidney-disease", "confirmed", 0.8, `eGFR ${egfr} mL/min in 15 to 29 (KDIGO G4, severely decreased)`);
    else if (egfr < 45) add("kidney-disease", "confirmed", 0.75, `eGFR ${egfr} mL/min in 30 to 44 (KDIGO G3b, moderately to severely decreased)`);
    else if (egfr < 60) add("kidney-disease", "confirmed", 0.7, `eGFR ${egfr} mL/min in 45 to 59 (KDIGO G3a, mildly to moderately decreased)`);
    else if (egfr < 90) add("kidney-disease", "atRisk", 0.3, `eGFR ${egfr} mL/min in 60 to 89 (KDIGO G2, mildly decreased)`);
  }
  const creat = get("creatinine");
  if (creat !== undefined) {
    const hi = patient?.sex === "F" ? 1.04 : 1.35;
    if (creat > hi) add("kidney-disease", "confirmed", 0.5, `Creatinine ${creat} mg/dL elevated (> ${hi})`);
  }
  // Urea/BUN in mg/dL: the adult reference interval runs to roughly 50, so the
  // old `> 20` rule fired on nearly every normal report.
  const urea = get("urea");
  if (urea !== undefined && urea > 50) add("kidney-disease", "atRisk", 0.3, `Urea/BUN ${urea} mg/dL above reference (> 50)`);

  // ── Liver disease (LFT) ──
  const alt = get("alt");
  if (alt !== undefined && alt > 56) add("liver-disease", "confirmed", 0.5, `ALT ${alt} U/L elevated (> 56)`);
  const ast = get("ast");
  if (ast !== undefined && ast >= 48) add("liver-disease", "confirmed", 0.45, `AST ${ast} U/L elevated (≥ 48)`);
  const ggt = get("ggt");
  if (ggt !== undefined && ggt > 48) add("liver-disease", "confirmed", 0.35, `GGT ${ggt} U/L elevated (> 48)`);
  const bili = get("bilirubin");
  if (bili !== undefined && bili > 1.2) add("liver-disease", "confirmed", 0.4, `Total bilirubin ${bili} mg/dL elevated (> 1.2)`);

  // ── Anaemia (WHO 2024 haemoglobin cut-offs, age 15 and over, not pregnant) ──
  // Below 13.0 g/dL in men and 12.0 in women; with sex unknown the lower cut-off,
  // 12.0, so no call rests on a guess. Grades: moderate below 11.0, severe below
  // 8.0. Ferritin and MCV only add evidence. Pregnancy is not parsed, and
  // under-15s get no call because their cut-offs differ by age. With the age
  // unknown, a printed lower limit below 12.0 marks a child's or a pregnancy
  // interval, so the adult cut-off is not applied either.
  const hbRow = rowByKey.get("hemoglobin");
  const hb = hbRow ? haemoglobinGPerDl(hbRow) : undefined;
  const hbLowerLimit = hbRow?.refLow === undefined ? undefined : haemoglobinGPerDl({ ...hbRow, value: hbRow.refLow });
  const adult =
    patient?.age === undefined ? hbLowerLimit === undefined || hbLowerLimit >= 12 : patient.age >= 15;
  if (hb !== undefined && adult) {
    const cut = patient?.sex === "M" ? 13 : 12;
    if (hb < cut) {
      const grade = hb < 8 ? "severe" : hb < 11 ? "moderate" : "mild";
      const score = ANAEMIA_SCORE[grade];
      const who = patient?.sex === "M" ? "adult man" : patient?.sex === "F" ? "adult woman" : "sex unknown, female cut-off";
      add("anemia", "confirmed", score, `Haemoglobin ${hb} g/dL < ${cut} (${grade} anaemia, WHO 2024, ${who})`);
      const ferritin = get("ferritin");
      if (ferritin !== undefined && ferritin < 15) add("anemia", "confirmed", score, `Ferritin ${ferritin} ng/mL < 15 (iron deficiency, WHO 2020)`);
      const mcv = get("mcv");
      if (mcv !== undefined && mcv < 80) add("anemia", "confirmed", score, `MCV ${mcv} fL < 80 (microcytic)`);
    }
  }

  // ── Thyroid (ATA/AACE 2012 hypothyroidism, ATA 2016 hyperthyroidism) ──
  // TSH and thyroid hormone intervals are assay-specific, so High/Low comes from
  // the lab's own printed interval, which is in the row's own unit. Only a row
  // with nothing printed is read against the built-in band, and only when it is
  // in the band's unit; otherwise there is no flag. A lone mildly abnormal TSH is
  // a watch band: the guideline says repeat it with FT4.
  const tshRow = rowByKey.get("tsh");
  if (tshRow) {
    const elements = indexElementsByKey();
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
