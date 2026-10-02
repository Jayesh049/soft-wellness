/**
 * Exactness tests for the deterministic clinical/lab disease logic.
 * Run:  npx tsx tests/test-disease-accuracy.ts
 *
 * These assert the validated formulas (ADA, CKD-EPI/KDIGO, NAFLD-FS, ACC/AHA,
 * CHA2DS2-VASc) return the published risk band for known inputs, and that a
 * parsed lab report feeds the same formulas (report → clinical bridge).
 * Imaging ML accuracy is measured separately (ml/scripts/eval_imaging.py) — it
 * is not, and cannot be, 100%.
 */

import { calculateClinicalRisk } from "../src/diseases/riskCalculator.js";
import { clinicalRiskGaps, clinicalRisksFromLabs } from "../src/report/labsToClinicalForm.js";
import { buildLabCatalog } from "../src/report/buildLabCatalog.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg);
    failed++;
  }
}

console.log("\n1) clinical formulas → published bands");

let r = calculateClinicalRisk("hypertension", { systolic: 185, diastolic: 120 });
check(r.classification === "hypertensive_crisis" && r.riskLevel === "high", `BP 185/120 → crisis/high (got ${r.classification}/${r.riskLevel})`);

r = calculateClinicalRisk("hypertension", { systolic: 118, diastolic: 75 });
check(r.classification === "normal_bp" && r.riskLevel === "low", `BP 118/75 → normal/low (got ${r.classification}/${r.riskLevel})`);

r = calculateClinicalRisk("kidney-disease", { egfr: 40 });
check(r.classification === "ckd_likely" && r.riskLevel === "high", `eGFR 40 → CKD/high (got ${r.classification}/${r.riskLevel})`);

r = calculateClinicalRisk("kidney-disease", { egfr: 95 });
check(r.classification === "normal_kidney_function", `eGFR 95 → normal (got ${r.classification})`);

r = calculateClinicalRisk("liver-disease", { alt: 130, ast: 160, bilirubin: 2.5, albumin: 3.0, age: 55 });
check(r.riskLevel === "high", `LFT ALT130/AST160/bili2.5 → high (got ${r.riskLevel})`);

r = calculateClinicalRisk("diabetes", { glucose: 160, hba1c: 8.0 });
check(r.riskLevel === "high" && r.classification === "diabetes_likely", `HbA1c 8.0% → diabetes/high (got ${r.classification}/${r.riskLevel})`);

r = calculateClinicalRisk("diabetes", { hba1c: 6.0 });
check(r.riskLevel === "medium" && r.classification === "prediabetes_risk", `HbA1c 6.0% → prediabetes/medium (got ${r.classification}/${r.riskLevel})`);

r = calculateClinicalRisk("diabetes", { glucose: 90, hba1c: 5.2 });
check(r.riskLevel === "low", `HbA1c 5.2% → normal/low (got ${r.riskLevel})`);

r = calculateClinicalRisk("stroke", { age: 80, sex: "male", afib: true, hypertension: true, diabetic: true });
check(r.riskLevel === "high", `CHA2DS2-VASc (age80+afib+htn+dm) → high (got ${r.riskLevel})`);

r = calculateClinicalRisk("heart-disease", { age: 66, sex: "male", totalCholesterol: 280, hdl: 30, systolicBp: 170, smoker: true, diabetic: true });
check(r.riskLevel !== "low", `Framingham high-risk profile → not low (got ${r.riskLevel})`);

console.log("\n2) report → clinical bridge (PDF labs auto-run the formula)");
const text = [
  "LIVER FUNCTION TEST",
  "ALT (SGPT) 130 U/L 7 - 56",
  "AST (SGOT) 160 U/L 8 - 48",
  "Total Bilirubin 2.5 mg/dL 0.1 - 1.2",
  "LIPID PROFILE",
  "LDL Cholesterol 185 mg/dL < 100",
  "HDL Cholesterol 30 mg/dL > 40"
].join("\n");
const catalog = buildLabCatalog(text);
const risks = clinicalRisksFromLabs(catalog);
const liver = risks.find((x) => x.slug === "liver-disease");
// No age, BMI, platelets or albumin in this report, so the fibrosis score is not
// computed; the enzyme band still flags it (not low) and says what was missing.
check(!!liver && liver.riskLevel !== "low", `labs → liver-disease formula flagged (got ${liver?.riskLevel ?? "none"})`);
check(!!liver && liver.rationale.includes("fibrosis score needs"), "labs → liver rationale says the fibrosis score was not computed");
// Lipids alone cannot feed Framingham (it needs age, sex and blood pressure):
// the formula is skipped and reported as a gap, never scored on assumed values.
check(!risks.some((x) => x.slug === "heart-disease"), "labs → heart-disease is not scored without age, sex and blood pressure");
const gaps = clinicalRiskGaps(catalog);
check(gaps.some((g) => g.slug === "heart-disease" && /required/.test(g.reason)), `labs → heart-disease gap is explained (${gaps.map((g) => g.reason).join("; ")})`);

console.log("");
if (failed > 0) {
  console.error(`✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("✓ all disease-accuracy checks passed");
