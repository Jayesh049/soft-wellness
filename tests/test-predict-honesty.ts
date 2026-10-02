/**
 * "No model, no answer" and "no invented inputs".
 *
 * - An imaging disease with no served model raises ModelUnavailableError; the
 *   old brightness/contrast stub must never come back.
 * - A rule that is missing an input it needs raises ValidationError instead of
 *   assuming a value.
 * Run:  npx tsx tests/test-predict-honesty.ts
 */
import { ModelUnavailableError, ValidationError } from "../src/diseases/errors.js";
import { imagingBands } from "../src/diseases/predictors/predictImaging.js";
import { listDiseases, runDiseasePipeline } from "../src/diseases/registry.js";
import { calculateClinicalRisk } from "../src/diseases/riskCalculator.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

async function rejectsWith<T extends Error>(run: () => Promise<unknown>, type: new (...args: never[]) => T): Promise<T | null> {
  try {
    await run();
    return null;
  } catch (e) {
    return e instanceof type ? e : null;
  }
}

// A 1x1 white PNG: enough to get past the input check.
const TINY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

console.log("imaging: no model, no answer");
delete process.env.IMAGING_ML_URL;
delete process.env.IMAGING_SERVE_UNVALIDATED;
for (const d of listDiseases().filter((x) => x.category === "imaging")) {
  const err = await rejectsWith(() => runDiseasePipeline(d.slug, { imageBase64: TINY_PNG, imageMimeType: "image/png" }), ModelUnavailableError);
  check(err !== null, `${d.slug}: without a sidecar the prediction is unavailable (${err?.message.slice(0, 60) ?? "returned a result!"})`);
  const missing = await rejectsWith(() => runDiseasePipeline(d.slug, {}), ValidationError);
  check(missing !== null, `${d.slug}: no image is a validation error, not a guess`);
}

console.log("\nrules: missing inputs are errors, not defaults");
const cases: Array<[string, Record<string, string | number | boolean>, string]> = [
  ["diabetes", { age: 40, bmi: 24 }, "neither glucose nor HbA1c"],
  ["heart-disease", { age: 60, sex: "male", hdl: 45, systolicBp: 130 }, "no total cholesterol"],
  ["heart-disease", { age: 60, totalCholesterol: 200, hdl: 45, systolicBp: 130 }, "no sex"],
  ["kidney-disease", { creatinine: 1.4 }, "creatinine without age and sex, and no eGFR"],
  ["liver-disease", { ast: 50 }, "no ALT"],
  ["hypertension", { systolic: 150 }, "no diastolic"],
  ["stroke", { age: 70, afib: true }, "no sex"],
  ["parkinsons", { jitter: 1.0, shimmer: 2.0 }, "no HNR"],
  ["heart-disease", { age: 60, sex: "male", totalCholesterol: 200, hdl: -5, systolicBp: 130 }, "negative HDL (would be NaN)"],
  ["heart-disease", { age: 60, sex: "male", totalCholesterol: 200, hdl: 0, systolicBp: 130 }, "zero HDL (would be 100% risk)"],
  ["kidney-disease", { creatinine: 0, age: 60, sex: "male" }, "zero creatinine"]
];
for (const [slug, form, why] of cases) {
  const err = await rejectsWith(() => runDiseasePipeline(slug, { form }), ValidationError);
  check(err !== null, `${slug}: ${why} -> ${err?.message ?? "scored anyway!"}`);
}

console.log("\nrules: complete inputs still score as published");
{
  const r = calculateClinicalRisk("diabetes", { a1c: 6.1 });
  check(r.riskLevel === "medium" && r.classification === "prediabetes_risk", `HbA1c 6.1% alone -> prediabetes (${r.riskLevel})`);
}
{
  const r = calculateClinicalRisk("kidney-disease", { egfr: 40 });
  check(r.riskLevel === "medium" || r.riskLevel === "high", `a measured eGFR of 40 is enough on its own (${r.riskLevel})`);
}
{
  const r = calculateClinicalRisk("kidney-disease", { creatinine: 1.4, age: 60, sex: "female" });
  check(r.signals.some((s) => s.label.startsWith("eGFR")), "creatinine with age and sex estimates eGFR");
}
{
  const r = calculateClinicalRisk("liver-disease", { alt: 130, ast: 160 });
  check(r.rationale.includes("fibrosis score needs"), "liver without the fibrosis inputs says the score was not computed");
  const full = calculateClinicalRisk("liver-disease", { alt: 130, ast: 160, age: 55, bmi: 29, platelets: 150, albumin: 3.2 });
  check(full.rationale.includes("NAFLD Fibrosis Score"), "liver with every input computes the fibrosis score");
  // The fibrosis score estimates fibrosis, not enzyme elevation: a low score never
  // turns an ALT of several times the upper limit into "normal liver function".
  const young = calculateClinicalRisk("liver-disease", { alt: 150, ast: 60, age: 30, bmi: 22, platelets: 300, albumin: 4.5 });
  check(young.classification !== "normal_liver_function" && young.riskLevel !== "low", `ALT 150 (2.7x the upper limit) with a low fibrosis score is still elevated (${young.classification}/${young.riskLevel})`);
  const marked = calculateClinicalRisk("liver-disease", { alt: 200, ast: 60, age: 30, bmi: 22, platelets: 300, albumin: 4.5 });
  check(marked.classification === "liver_disease_likely" && marked.riskLevel === "high", `ALT 200 (3.6x the upper limit) is high whatever the fibrosis score says (${marked.classification}/${marked.riskLevel})`);
  const normal = calculateClinicalRisk("liver-disease", { alt: 28, ast: 22 });
  check(normal.classification === "normal_liver_function", "ALT 28 / AST 22 is normal liver function");
  const borderline = calculateClinicalRisk("liver-disease", { alt: 45, ast: 30 });
  check(borderline.classification === "normal_liver_function", "ALT 45 is inside the 56 U/L upper limit the report reader uses");
}
{
  const r = calculateClinicalRisk("stroke", { age: 80, sex: "female", afib: true, hypertension: true, diabetic: true });
  check(r.riskLevel === "high" && /score = \d+ of 9/.test(r.rationale), `stroke rationale states the published maximum (${r.rationale.slice(0, 40)})`);
  const smoker = calculateClinicalRisk("stroke", { age: 60, sex: "male", smoker: true, hypertension: true });
  check(smoker.riskLevel === "low" && smoker.signals.some((s) => s.label === "CHA₂DS₂-VASc score" && s.value === 1), "smoking is reported but is not part of the CHA₂DS₂-VASc score");
}
{
  const r = calculateClinicalRisk("kidney-disease", { egfr: 50, proteinuria: "true" });
  check(r.riskLevel === "high", "proteinuria given as a string counts like every other flag");
}
{
  const r = calculateClinicalRisk("hypertension", { systolic: 150, diastolic: 95 });
  check(r.classification === "stage_2_hypertension", "150/95 is stage 2 hypertension");
  const d = calculateClinicalRisk("hypertension", { systolic: 125, diastolic: 95 });
  check(d.classification === "stage_2_hypertension", "diastolic 95 alone is stage 2 hypertension");
}

console.log("\nimaging: risk band and confidence follow the model's own threshold");
{
  // Alzheimers is tuned to 0.17: a probability of 0.25 is a positive finding, not "low risk at 75% confidence".
  const a = imagingBands(0.25, 0.17);
  check(a.positive && a.riskLevel === "medium" && Math.abs(a.confidence - 0.25) < 1e-9, `p=0.25 at threshold 0.17 -> positive, medium, confidence 0.25 (${a.riskLevel}, ${a.confidence})`);
  // Skin cancer is tuned to 0.67: 0.60 is benign, so the band is low and the confidence is P(benign).
  const s = imagingBands(0.6, 0.67);
  check(!s.positive && s.riskLevel === "low" && Math.abs(s.confidence - 0.4) < 1e-9, `p=0.60 at threshold 0.67 -> negative, low, confidence 0.40 (${s.riskLevel}, ${s.confidence})`);
  const h = imagingBands(0.9, 0.5);
  check(h.positive && h.riskLevel === "high" && h.confidence === 0.9, "p=0.90 at threshold 0.5 -> positive, high");
  const m = imagingBands(0.7, 0.5);
  check(m.positive && m.riskLevel === "medium", "p=0.70 at threshold 0.5 -> positive, medium (below the midpoint to certainty)");
}

console.log(failed === 0 ? "\n✓ prediction honesty checks passed" : `\n✗ ${failed} prediction honesty check(s) failed`);
process.exit(failed ? 1 : 0);
