/**
 * Value-based disease inference — derives likely conditions from the actual lab
 * VALUES (not just keywords). This is what makes "any report" analysis accurate:
 * a high HbA1c flags diabetes even if the word "diabetes" never appears.
 *
 * Thresholds are grounded in standard guidelines (educational, not diagnosis):
 *   - Diabetes / prediabetes: ADA Standards of Care 2024 (HbA1c ≥6.5% / 5.7–6.4%;
 *     FPG ≥126 / 100–125 mg/dL; 2-h PG ≥200).
 *   - Kidney: KDIGO (eGFR <60 mL/min/1.73m²).
 *   - Lipids/cardiovascular: NCEP ATP III / AHA (LDL, total chol, TG, low HDL).
 *   - Liver: standard LFT upper limits.
 * Only slugs that exist in the disease registry are emitted (filtered by caller).
 */

import type { LabCatalogRow } from "./buildLabCatalog.js";
import type { Patient } from "./interpretLab.js";

/**
 * `confirmed` means the value meets the diagnostic criterion for the condition.
 * `atRisk` means it sits in a watch band (prediabetes, borderline LDL, mildly
 * reduced eGFR). Calling a prediabetic HbA1c "diabetes" was the single largest
 * source of false positives, so the two are kept apart and only `confirmed`
 * becomes a detected disease.
 */
export type LabSignalTier = "confirmed" | "atRisk";

export type LabDiseaseSignal = {
  slug: string;
  tier: LabSignalTier;
  /** 0..1 confidence from the value's deviation. */
  score: number;
  /** Human-readable, e.g. "HbA1c 9.2% ≥ 6.5% (diabetes range, ADA)". */
  evidence: string[];
};

export function inferDiseasesFromLabs(
  rows: LabCatalogRow[],
  patient?: Patient
): LabDiseaseSignal[] {
  const byKey = new Map<string, number>();
  for (const r of rows) {
    if (r.elementKey && Number.isFinite(r.value)) byKey.set(r.elementKey, r.value);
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
  const hba1c = get("hba1c");
  if (hba1c !== undefined) {
    if (hba1c >= 6.5) add("diabetes", "confirmed", 0.85, `HbA1c ${hba1c}% ≥ 6.5% (diabetes range, ADA)`);
    else if (hba1c >= 5.7) add("diabetes", "atRisk", 0.45, `HbA1c ${hba1c}% in 5.7–6.4% (prediabetes, ADA)`);
  }
  const fg = get("fasting-glucose");
  if (fg !== undefined) {
    if (fg >= 126) add("diabetes", "confirmed", 0.8, `Fasting glucose ${fg} mg/dL ≥ 126 (diabetes, ADA)`);
    else if (fg >= 100) add("diabetes", "atRisk", 0.4, `Fasting glucose ${fg} mg/dL in 100–125 (impaired fasting glucose, ADA)`);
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
  const trop = get("troponin");
  if (trop !== undefined && trop > 0.04) add("heart-disease", "confirmed", 0.85, `Troponin ${trop} ng/mL elevated (> 0.04) — cardiac injury marker`);

  // ── Kidney disease (KDIGO) ──
  const egfr = get("egfr");
  if (egfr !== undefined) {
    if (egfr < 60) add("kidney-disease", "confirmed", 0.7, `eGFR ${egfr} mL/min < 60 (reduced filtration, KDIGO)`);
    else if (egfr < 90) add("kidney-disease", "atRisk", 0.3, `eGFR ${egfr} mL/min in 60–89 (mildly reduced)`);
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

  return [...signals.values()].sort((a, b) => b.score - a.score);
}
