/**
 * "No model, no answer" and "no invented inputs".
 *
 * - An imaging disease with no served model raises ModelUnavailableError; the
 *   old brightness/contrast stub must never come back.
 * - A withdrawn model answers 503 model_unavailable with its withdrawal reason,
 *   even under the research override, and the sidecar is never called.
 * - A summary rebuilt while the sidecar runs decides the answer: a model withdrawn
 *   or re-evaluated with another file during the call answers 503, not 200.
 * - A rule that is missing an input it needs raises ValidationError instead of
 *   assuming a value.
 * Run:  npx tsx tests/test-predict-honesty.ts
 */
import { ModelUnavailableError, ValidationError, isClientFacingError } from "../src/diseases/errors.js";
import { overrideImagingSummaryForTests } from "../src/diseases/evaluation.js";
import { imagingBands, missedShare } from "../src/diseases/predictors/predictImaging.js";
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

console.log("\nimaging: a withdrawn model answers 503 model_unavailable with its reason");
{
  const reason = "Most of its training labels were inverted: in Hemg/bone-fracture-detection label 0 means fractured, but it was used as no fracture.";
  const measured = {
    status: "withdrawn",
    model: "torchscript:resnet18",
    samples: 200,
    accuracy: 0.9,
    ci95: [0.85, 0.93] as [number, number],
    leakage: "ok",
    servable: false,
    notServedReason: "withdrawn",
    withdrawn: { reason, since: "2026-10-07" },
    duplicates: { verdict: "ok", exactCrossSplit: 0, crossRate: 0, baseRate: 0 },
    artifactSha256: "a".repeat(64)
  };
  overrideImagingSummaryForTests({ diseases: { "bone-fracture": measured } });
  // A sidecar that would answer: the gate must refuse before it is ever called.
  process.env.IMAGING_ML_URL = "http://127.0.0.1:9";
  let sidecarCalled = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    sidecarCalled = true;
    return new Response(JSON.stringify({ ok: true, positiveProbability: 0.9, threshold: 0.5, modelSha256: "a".repeat(64) }), { status: 200 });
  }) as typeof fetch;
  try {
    for (const override of [undefined, "1"]) {
      if (override) process.env.IMAGING_SERVE_UNVALIDATED = override;
      else delete process.env.IMAGING_SERVE_UNVALIDATED;
      const err = await rejectsWith(() => runDiseasePipeline("bone-fracture", { imageBase64: TINY_PNG, imageMimeType: "image/png" }), ModelUnavailableError);
      const label = override ? "with the research override" : "without the override";
      check(err !== null && isClientFacingError(err) && err.status === 503 && err.code === "model_unavailable", `bone-fracture ${label}: 503 model_unavailable`);
      check(err?.message === `Not available while this model is retrained. ${reason}`, `bone-fracture ${label}: the error is the withdrawn text with its reason (${err?.message.slice(0, 50) ?? "none"})`);
      check(!/\d+(\.\d+)?\s?%/.test(err?.message ?? ""), `bone-fracture ${label}: the error quotes no accuracy`);
    }
    check(!sidecarCalled, "the sidecar is never called for a withdrawn model");

    // The research override serves a leakage-blocked model only from the evaluated file,
    // and its answer quotes no held-out number.
    process.env.IMAGING_SERVE_UNVALIDATED = "1";
    overrideImagingSummaryForTests({ diseases: { "bone-fracture": { ...measured, status: "measured", withdrawn: null, notServedReason: "leakage", leakage: "suspect" } } });
    const ok = await runDiseasePipeline("bone-fracture", { imageBase64: TINY_PNG, imageMimeType: "image/png" }).catch((e: unknown) => e);
    check(sidecarCalled && !(ok instanceof Error), `research override: a leakage-blocked model answers from the evaluated file (${ok instanceof Error ? ok.message : "answered"})`);
    const rationale = ok instanceof Error ? "" : (ok as Awaited<ReturnType<typeof runDiseasePipeline>>).detection.rationale;
    check(!/\d+(\.\d+)?\s?%/.test(rationale) && /research override/.test(rationale), "research override: the rationale names the override and quotes no accuracy");
    overrideImagingSummaryForTests({ diseases: { "bone-fracture": { ...measured, status: "measured", withdrawn: null, notServedReason: "leakage", leakage: "suspect", artifactSha256: "b".repeat(64) } } });
    const swapped = await rejectsWith(() => runDiseasePipeline("bone-fracture", { imageBase64: TINY_PNG, imageMimeType: "image/png" }), ModelUnavailableError);
    check(swapped !== null && /not the one that was evaluated/.test(swapped.message), "research override: a file that is not the evaluated one is refused (hash binding)");

    // The summary can be rebuilt while the sidecar runs. The answer follows the
    // summary as it stands when the answer comes back, not the one read before the call.
    delete process.env.IMAGING_SERVE_UNVALIDATED;
    const served = {
      ...measured,
      status: "measured",
      withdrawn: null,
      notServedReason: null,
      servable: true,
      metaSha256: "c".repeat(64),
      testManifestSha256: "d".repeat(64)
    };
    let swapTo: typeof served | typeof measured | null = null;
    globalThis.fetch = (async () => {
      sidecarCalled = true;
      if (swapTo) overrideImagingSummaryForTests({ diseases: { "bone-fracture": swapTo } });
      return new Response(JSON.stringify({ ok: true, positiveProbability: 0.9, threshold: 0.5, modelSha256: "a".repeat(64) }), { status: 200 });
    }) as typeof fetch;
    const predict = () => runDiseasePipeline("bone-fracture", { imageBase64: TINY_PNG, imageMimeType: "image/png" });

    overrideImagingSummaryForTests({ diseases: { "bone-fracture": served } });
    const plain = await predict().catch((e: unknown) => e);
    const plainRationale = plain instanceof Error ? "" : (plain as Awaited<ReturnType<typeof runDiseasePipeline>>).detection.rationale;
    check(/Held-out accuracy 90\.0% on 200 images/.test(plainRationale), `a served model answers and quotes its held-out accuracy (${plain instanceof Error ? plain.message : "answered"})`);
    const plainAnswer = plain instanceof Error ? null : (plain as Awaited<ReturnType<typeof runDiseasePipeline>>);
    check(plainAnswer?.disease.name === "Bone fracture (X-ray)" && plainAnswer.detection.classification === "fracture_detected", "a model that was not promoted answers in its old words");

    // A model promoted from its rebuilt dataset answers in the words of its own task.
    const task = {
      name: "Children's wrist fracture (X-ray)",
      task: "paediatric wrist fracture on a radiograph",
      dataset: "GRAZPEDWRI-DX on figshare",
      splitLevel: "patient",
      positiveLabel: "fracture_likely",
      negativeLabel: "no_fracture_found"
    };
    overrideImagingSummaryForTests({ diseases: { "bone-fracture": { ...served, task } } });
    const promoted = await predict().catch((e: unknown) => e);
    const answer = promoted instanceof Error ? null : (promoted as Awaited<ReturnType<typeof runDiseasePipeline>>);
    check(
      answer?.disease.name === task.name && answer.detection.classification === "fracture_likely",
      `a promoted model answers under its task title with its own answer names (${answer?.disease.name ?? (promoted as Error).message})`
    );
    check(
      answer?.detection.rationale.startsWith("Paediatric wrist fracture on a radiograph. Dataset: GRAZPEDWRI-DX on figshare.") === true &&
        /Held-out accuracy 90\.0% on 200 images/.test(answer.detection.rationale),
      "a promoted model's rationale states its precise task and dataset, then its held-out numbers"
    );

    // The score is not a calibrated probability: it is returned as a score with its
    // threshold, the signal says so, and the rationale gives the held-out sensitivity
    // in words next to the calibration error.
    overrideImagingSummaryForTests({
      diseases: { "bone-fracture": { ...served, task, sensitivity: 0.8, sensitivityCi95: [0.72, 0.86] as [number, number], ece: 0.1314 } }
    });
    const scored = await predict().catch((e: unknown) => e);
    const det = scored instanceof Error ? null : (scored as Awaited<ReturnType<typeof runDiseasePipeline>>).detection;
    check(
      det?.score?.value === 0.9 && det.score.threshold === 0.5 && det.score.calibrated === false,
      `an imaging answer carries its raw score and threshold, marked not calibrated (${JSON.stringify(det?.score ?? null)})`
    );
    check(
      det !== null && det.signals.some((s) => s.label === "Model score (not a probability)" && s.value === 0.9) && !det.signals.some((s) => /probability$/i.test(s.label)),
      "the score signal is labelled as a model score, not a probability"
    );
    check(
      det?.rationale.includes('Held-out sensitivity 80.0% (95% CI 72.0% to 86.0%): about 1 in 5 held-out images that should have been "fracture likely" got "no fracture found".') === true,
      `the rationale states the held-out sensitivity and the miss rate in words (${det ? "answered" : "no answer"})`
    );
    check(
      det?.rationale.includes("not a calibrated probability (held-out expected calibration error 0.131).") === true,
      "the rationale says the score is not a calibrated probability, with the held-out calibration error"
    );
    check(
      missedShare(0.8033) === "about 1 in 5" && missedShare(0.9688) === "about 1 in 32" && missedShare(0.3) === "most" && missedShare(1) === null && missedShare(null) === null,
      "missedShare: 1 minus sensitivity in words"
    );

    swapTo = measured;
    overrideImagingSummaryForTests({ diseases: { "bone-fracture": served } });
    const raced = await rejectsWith(predict, ModelUnavailableError);
    check(
      raced !== null && raced.message === `Not available while this model is retrained. ${reason}`,
      `withdrawn while the sidecar ran: 503 with the withdrawn reason, not an answer under a research override that is not set (${raced?.message.slice(0, 50) ?? "answered!"})`
    );

    swapTo = { ...served, artifactSha256: "e".repeat(64) };
    overrideImagingSummaryForTests({ diseases: { "bone-fracture": served } });
    const reEvaluated = await rejectsWith(predict, ModelUnavailableError);
    check(
      reEvaluated !== null && /not the one that was evaluated/.test(reEvaluated.message),
      "re-evaluated with another file while the sidecar ran: refused, so the old file's answer never quotes the new numbers"
    );
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.IMAGING_ML_URL;
    delete process.env.IMAGING_SERVE_UNVALIDATED;
    overrideImagingSummaryForTests(null);
  }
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
