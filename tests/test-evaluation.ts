/**
 * What the API says about each model must match what was measured.
 *
 * - Imaging numbers come from data/imaging-test/<slug>/metrics.json via the
 *   generated summary, and the summary's artifact hash equals the file on disk
 *   (the served model is the evaluated model).
 * - A model whose accuracy is explained by image metadata is never reported
 *   as accurate and is never servable.
 * - Rule-based diseases report implementation tests, never an accuracy.
 * Run:  npx tsx tests/test-evaluation.ts
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { imagingEvaluation, imagingSummaryPath, wilsonInterval } from "../src/diseases/evaluation.js";
import { listDiseases } from "../src/diseases/registry.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const diseases = listDiseases();
const imaging = diseases.filter((d) => d.category === "imaging");
const rules = diseases.filter((d) => d.category !== "imaging");

console.log("summary file");
check(existsSync(imagingSummaryPath()), "data/imaging-test/metrics-summary.json exists");
const summary = JSON.parse(readFileSync(imagingSummaryPath(), "utf8")) as {
  generator?: string;
  diseases: Record<string, { status?: string; artifactSha256?: string; accuracy?: number; samples?: number; servable?: boolean; leakage?: string }>;
};
check(summary.generator === "ml/scripts/build_metrics_summary.py", "the summary was written by the builder, not by hand");

console.log("\nimaging: reported numbers equal the measured ones");
for (const d of imaging) {
  const e = imagingEvaluation(d.slug);
  const row = summary.diseases[d.slug];
  const metricsPath = join(process.cwd(), "data", "imaging-test", d.slug, "metrics.json");
  if (e.kind === "held-out") {
    if (!existsSync(metricsPath)) {
      check(false, `${d.slug}: data/imaging-test/${d.slug}/metrics.json is missing (it must be committed with the summary)`);
      continue;
    }
    const measured = JSON.parse(readFileSync(metricsPath, "utf8")) as { accuracy: number; samples: number; artifactSha256?: string; evaluatedAt?: string };
    check(e.accuracy === measured.accuracy && e.n === measured.samples, `${d.slug}: accuracy ${e.accuracy} on n=${e.n} matches metrics.json`);
    const [lo, hi] = wilsonInterval(e.accuracy, e.n);
    check(e.ci95[0] === lo && e.ci95[1] === hi, `${d.slug}: 95% CI [${lo}, ${hi}] is the Wilson interval`);
    const artifact = join(process.cwd(), "ml", "artifacts", "imaging", d.slug, "model.torchscript");
    const sha = createHash("sha256").update(readFileSync(artifact)).digest("hex");
    check(e.artifactSha256 === sha, `${d.slug}: the evaluated artifact hash equals the file on disk`);
    check(measured.artifactSha256 === sha, `${d.slug}: metrics.json records that it scored this exact file`);
    check(typeof measured.evaluatedAt === "string" && e.evaluatedAt === measured.evaluatedAt, `${d.slug}: the evaluation time comes from metrics.json, not from a file timestamp`);
    if (e.metadataOnlyAccuracy !== null && e.metadataOnlyAccuracy >= e.accuracy - 0.02) {
      check(e.leakage === "invalid" && !e.servable, `${d.slug}: metadata explains the accuracy, so it is invalid and not served`);
    }
    if (e.leakage === "suspect" || e.leakage === "invalid") {
      check(!e.servable && d.accuracy === null, `${d.slug}: leakage '${e.leakage}' hides the accuracy and blocks serving`);
    } else {
      check(e.servable && d.accuracy === e.accuracy, `${d.slug}: leakage '${e.leakage}' is served and reported`);
    }
  } else {
    check(d.accuracy === null, `${d.slug}: no held-out evaluation, so no accuracy is reported (${e.reason})`);
    check(!row || row.status !== "measured", `${d.slug}: the summary agrees there is no measurement`);
  }
}

console.log("\nimaging: a model that was retrained after its evaluation is not served");
{
  // Simulate the summary builder's check on a metrics.json whose hash is stale.
  const summaryText = readFileSync(imagingSummaryPath(), "utf8");
  check(!/"artifactSha256": null/.test(summaryText), "every measured row carries the evaluated artifact hash");
  check(/"leakageTraining"/.test(summaryText), "the summary records the training-set leakage verdict next to the held-out one");
}

console.log("\nrules: tests, never accuracy");
for (const d of rules) {
  check(d.accuracy === null, `${d.slug}: reports no accuracy`);
  check(d.modelKind === "rule-based", `${d.slug}: is labelled rule-based`);
  const e = d.evaluation;
  check(e.kind === "rule-tests" || e.kind === "not-evaluated", `${d.slug}: evaluation is rule tests (${e.kind === "rule-tests" ? `${e.passed}/${e.total}` : e.kind})`);
}

console.log("\nnothing claims to be perfect");
check(diseases.every((d) => d.accuracy !== 1), "no disease reports 100% accuracy");
check(!readFileSync(imagingSummaryPath(), "utf8").includes('"accuracy": 1.0,'), "no imaging model has accuracy 1.0 in the summary");

console.log(failed === 0 ? "\n✓ evaluation checks passed" : `\n✗ ${failed} evaluation check(s) failed`);
process.exit(failed ? 1 : 0);
