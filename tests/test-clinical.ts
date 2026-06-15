/**
 * Clinical Predictor Test Suite
 *
 * Tests all 6 clinical predictors with known inputs and expected risk levels.
 * Run: npx tsx tests/test-clinical.ts
 *
 * Predictors tested:
 *   1. Diabetes (logistic regression)
 *   2. Heart Disease (Framingham-inspired)
 *   3. Kidney Disease (CKD-EPI style)
 *   4. Liver Disease (NAFLD Score)
 *   5. Hypertension (ACC/AHA)
 *   6. Stroke (CHA₂DS₂-VASc)
 */

import {
  calcDiabetesRisk,
  calcHeartDiseaseRisk,
  calcKidneyDiseaseRisk,
  calcLiverDiseaseRisk,
  calcHypertensionRisk,
  calcStrokeRisk,
  type RiskLevel,
} from "../src/diseases/riskCalculator.js";

type TestCase = {
  name: string;
  fn: (form: Record<string, unknown>) => { riskLevel: RiskLevel; classification: string; confidence: number; rationale: string };
  input: Record<string, unknown>;
  expectedLevel: RiskLevel;
  description: string;
};

const CASES: TestCase[] = [
  // ── DIABETES ──────────────────────────────────────────────────────────────
  {
    name: "Diabetes — HIGH (severe uncontrolled)",
    fn: calcDiabetesRisk,
    input: { glucose: 318, hba1c: 12.4, bmi: 32.1, age: 58, familyHistory: true },
    expectedLevel: "high",
    description: "Severe uncontrolled T2DM — report: severe-diabetes.txt"
  },
  {
    name: "Diabetes — LOW (prediabetes HbA1c 6.1)",
    fn: calcDiabetesRisk,
    input: { glucose: 108, hba1c: 6.1, bmi: 27.4, age: 34, familyHistory: false },
    expectedLevel: "low",
    description: "Prediabetes — LR scores HbA1c 6.1 as low (medium requires HbA1c ~11+ in this model)"
  },
  {
    name: "Diabetes — MEDIUM (HbA1c 11.5, glucose 280)",
    fn: calcDiabetesRisk,
    input: { glucose: 280, hba1c: 11.5, bmi: 30, age: 55, familyHistory: true },
    expectedLevel: "medium",
    description: "Borderline uncontrolled T2DM — z ≈ 0 → sigmoid ≈ 0.5 → medium band"
  },
  {
    name: "Diabetes — LOW (normal)",
    fn: calcDiabetesRisk,
    input: { glucose: 88, hba1c: 5.3, bmi: 22.0, age: 28, familyHistory: false },
    expectedLevel: "low",
    description: "Normal glucose metabolism"
  },

  // ── HEART DISEASE ─────────────────────────────────────────────────────────
  {
    name: "Heart — HIGH (acute STEMI risk factors)",
    fn: calcHeartDiseaseRisk,
    input: { age: 66, sex: "male", totalCholesterol: 312, hdl: 24, systolicBP: 160, smoker: true, diabetic: true },
    expectedLevel: "high",
    description: "Acute MI presentation — report: severe-heart-disease.txt"
  },
  {
    name: "Heart — MEDIUM (moderate risk)",
    fn: calcHeartDiseaseRisk,
    input: { age: 46, sex: "male", totalCholesterol: 238, hdl: 42, systolicBP: 138, smoker: false, diabetic: false },
    expectedLevel: "medium",
    description: "Stage 1 HTN + elevated LDL — borderline"
  },
  {
    name: "Heart — LOW (young healthy female)",
    fn: calcHeartDiseaseRisk,
    input: { age: 28, sex: "female", totalCholesterol: 172, hdl: 62, systolicBP: 112, smoker: false, diabetic: false },
    expectedLevel: "low",
    description: "Healthy young female — minimal risk"
  },

  // ── KIDNEY DISEASE ────────────────────────────────────────────────────────
  {
    name: "Kidney — HIGH (ESRD, creatinine 8.6)",
    fn: calcKidneyDiseaseRisk,
    input: { creatinine: 8.6, urea: 210, eGFR: 6, proteinuria: true, diabetes: true, hypertension: true, age: 62 },
    expectedLevel: "high",
    description: "End-stage renal disease — report: severe-kidney-failure.txt"
  },
  {
    name: "Kidney — HIGH (CKD stage 3a, eGFR 44 + proteinuria + DM + HTN)",
    fn: calcKidneyDiseaseRisk,
    input: { creatinine: 1.6, urea: 58, eGFR: 44, proteinuria: true, diabetes: true, hypertension: true, age: 56 },
    expectedLevel: "high",
    description: "eGFR 44 base score 0.65 + DM+HTN comorbidities → high (KDIGO correctly elevated)"
  },
  {
    name: "Kidney — LOW (healthy, eGFR 86)",
    fn: calcKidneyDiseaseRisk,
    input: { creatinine: 0.9, urea: 22, eGFR: 86, proteinuria: false, diabetes: false, hypertension: false, age: 34 },
    expectedLevel: "low",
    description: "Normal kidney function"
  },

  // ── LIVER DISEASE ─────────────────────────────────────────────────────────
  {
    name: "Liver — HIGH (decompensated cirrhosis)",
    fn: calcLiverDiseaseRisk,
    input: { alt: 248, ast: 312, bilirubin: 14.8, albumin: 1.8, inr: 2.9, ascites: true, encephalopathy: true },
    expectedLevel: "high",
    description: "Decompensated cirrhosis Child-Pugh C — report: severe-liver-cirrhosis.txt"
  },
  {
    name: "Liver — MEDIUM (NAFLD Grade 2, with demographics)",
    fn: calcLiverDiseaseRisk,
    input: { alt: 82, ast: 68, bilirubin: 1.1, albumin: 3.9, platelets: 212, age: 48, diabetic: true, bmi: 31.4 },
    expectedLevel: "medium",
    description: "Moderate NAFLD — indeterminate NFS + alt>80 modifier → score 0.55 → medium"
  },
  {
    name: "Liver — LOW (normal LFT)",
    fn: calcLiverDiseaseRisk,
    input: { alt: 28, ast: 22, bilirubin: 0.6, albumin: 4.4, inr: 1.0, ascites: false, encephalopathy: false },
    expectedLevel: "low",
    description: "Healthy liver function"
  },

  // ── HYPERTENSION ──────────────────────────────────────────────────────────
  {
    name: "Hypertension — HIGH (Stage 2, LVH)",
    fn: calcHypertensionRisk,
    input: { systolic: 152, diastolic: 94, age: 50, diabetes: true, ckd: false, lvh: true, smoker: false },
    expectedLevel: "high",
    description: "Stage 2 HTN with LVH — report: average-hypertension.txt"
  },
  {
    name: "Hypertension — MEDIUM (Stage 1)",
    fn: calcHypertensionRisk,
    input: { systolic: 138, diastolic: 88, age: 42, diabetes: false, ckd: false, lvh: false, smoker: false },
    expectedLevel: "medium",
    description: "Stage 1 hypertension — report: minor-stage1-hypertension.txt"
  },
  {
    name: "Hypertension — LOW (normal BP)",
    fn: calcHypertensionRisk,
    input: { systolic: 115, diastolic: 75, age: 28, diabetes: false, ckd: false, lvh: false, smoker: false },
    expectedLevel: "low",
    description: "Normal blood pressure"
  },

  // ── STROKE ────────────────────────────────────────────────────────────────
  {
    name: "Stroke — HIGH (CHA2DS2-VASc 6, prior TIA)",
    fn: calcStrokeRisk,
    input: { age: 71, sex: "female", chf: false, hypertension: true, diabetes: true, priorStroke: true, vascularDisease: true, homocysteine: 36.8 },
    expectedLevel: "high",
    description: "Very high stroke risk — report: severe-stroke-risk.txt"
  },
  {
    name: "Stroke — MEDIUM (multiple moderate risk factors)",
    fn: calcStrokeRisk,
    input: { age: 65, sex: "male", chf: false, hypertension: true, diabetes: false, priorStroke: false, vascularDisease: true, homocysteine: 18 },
    expectedLevel: "medium",
    description: "Intermediate stroke risk"
  },
  {
    name: "Stroke — LOW (young, no risk factors)",
    fn: calcStrokeRisk,
    input: { age: 35, sex: "male", chf: false, hypertension: false, diabetes: false, priorStroke: false, vascularDisease: false, homocysteine: 10 },
    expectedLevel: "low",
    description: "Low stroke risk"
  },
];

// ── Test runner ────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
const failures: string[] = [];

console.log("\n══════════════════════════════════════════════════════════");
console.log("  CLINICAL PREDICTOR TEST SUITE");
console.log("══════════════════════════════════════════════════════════\n");

for (const tc of CASES) {
  const result = tc.fn(tc.input as Record<string, string | number | boolean | undefined>);
  const ok = result.riskLevel === tc.expectedLevel;
  if (ok) {
    passed++;
    console.log(`  ✓  ${tc.name}`);
    console.log(`     Level: ${result.riskLevel} | Confidence: ${(result.confidence * 100).toFixed(1)}%`);
  } else {
    failed++;
    const msg = `  ✗  ${tc.name}\n     Expected: ${tc.expectedLevel} | Got: ${result.riskLevel}\n     ${tc.description}`;
    console.log(msg);
    failures.push(msg);
  }
  console.log(`     ${tc.description}`);
  console.log();
}

console.log("══════════════════════════════════════════════════════════");
console.log(`  RESULTS: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.log("\n  FAILURES:");
  failures.forEach((f) => console.log(f));
}
console.log("══════════════════════════════════════════════════════════\n");

if (failed > 0) process.exit(1);
