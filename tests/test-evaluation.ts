/**
 * What the API says about each model must match what was measured.
 *
 * - The serving gate: a model answers only when it is measured, not withdrawn,
 *   its shortcut-leakage verdict is ok or bytes-signal and its duplicate check
 *   passed with no byte-identical image across train and test. Checked on
 *   fixture summaries, so it does not depend on the live file's current values.
 * - A model that is not served carries NO measured number anywhere in the
 *   evaluation the API returns: only its status, reason code and reason text.
 * - On the live summary: imaging numbers come from data/imaging-test/<slug>/metrics.json
 *   via the generated summary, and the summary's artifact and torch-meta.json
 *   hashes equal the files on disk (the served model is the evaluated model).
 * - A row without the artifact, torch-meta.json and hold-out hashes on record is
 *   never served, whatever its servable flag says.
 * - Rule-based diseases report implementation tests, never an accuracy.
 * Run:  npx tsx tests/test-evaluation.ts
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NOT_SERVED_TEXT,
  evaluateSummaryRow,
  imagingEvaluation,
  imagingSummaryPath,
  isImagingModelServable,
  overrideImagingSummaryForTests,
  unavailableReason,
  wilsonInterval,
  type NotServedReason,
  type SummaryRow
} from "../src/diseases/evaluation.js";
import { listDiseases } from "../src/diseases/registry.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

/** Every key that names a measured number; none may appear for a model that is not served. */
const NUMBER_KEYS = [
  "accuracy",
  "ci95",
  "n",
  "samples",
  "precision",
  "recall",
  "auroc",
  "aurocCi95",
  "metadataOnlyAccuracy",
  "sensitivity",
  "sensitivityCi95",
  "specificity",
  "specificityCi95",
  "brier",
  "ece",
  "confusion"
];

/** All keys in a JSON value, at any depth. */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, into));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      into.add(k);
      keysOf(v, into);
    }
  }
  return into;
}

/** True when a JSON value holds a number anywhere. */
function holdsNumber(value: unknown): boolean {
  if (typeof value === "number") return true;
  if (Array.isArray(value)) return value.some(holdsNumber);
  if (value && typeof value === "object") return Object.values(value).some(holdsNumber);
  return false;
}

function noNumbers(label: string, value: unknown) {
  const json = JSON.parse(JSON.stringify(value)) as unknown;
  const leaked = NUMBER_KEYS.filter((k) => keysOf(json).has(k));
  check(leaked.length === 0, `${label}: the JSON has no measured-number keys${leaked.length ? ` (found ${leaked.join(", ")})` : ""}`);
  check(!holdsNumber(json), `${label}: the JSON holds no number at all`);
}

/**
 * SHA-256 of torch-meta.json as ml/scripts/imaging_metrics.py meta_sha256 computes it:
 * CRLF is read as LF, so a Windows checkout hashes the same as Linux.
 */
function metaSha256(file: string): string {
  const lf = Buffer.from(readFileSync(file).toString("latin1").replace(/\r\n/g, "\n"), "latin1");
  return createHash("sha256").update(lf).digest("hex");
}

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

/** A row the gate must serve: measured, clean leakage, clean duplicates. */
function servableRow(over: Partial<SummaryRow> = {}): SummaryRow {
  return {
    status: "measured",
    model: "torchscript:resnet18",
    samples: 200,
    accuracy: 0.85,
    ci95: [0.7946, 0.8925],
    precision: 0.86,
    recall: 0.84,
    auroc: 0.912,
    aurocCi95: [0.871, 0.948],
    sensitivity: 0.84,
    sensitivityCi95: [0.756, 0.899],
    specificity: 0.86,
    specificityCi95: [0.778, 0.913],
    brier: 0.11,
    ece: 0.04,
    threshold: 0.5,
    metadataOnlyAccuracy: 0.55,
    leakage: "ok",
    servable: true,
    notServedReason: null,
    duplicates: { verdict: "ok", exactCrossSplit: 0, crossRate: 0.01, baseRate: 0.01 },
    artifactSha256: SHA_A,
    metaSha256: SHA_B,
    testManifestSha256: SHA_A,
    evaluatedAt: "2026-10-07T00:00:00+00:00",
    dataset: "example/dataset",
    note: null,
    ...over
  };
}

const WITHDRAWN_REASON = "Its training labels were wrong: label 0 in the source data means Mild Demented, but it was used as the healthy class, so non-demented scans were trained as disease.";

/** Fixture rows for every gate path. A blocked row keeps its measured fields, as the contract says. */
const FIXTURES: Record<string, { row: SummaryRow | undefined; code: NotServedReason | null; why: string }> = {
  served: { row: servableRow(), code: null, why: "measured, leakage ok, duplicates ok" },
  "served-bytes-signal": { row: servableRow({ leakage: "bytes-signal" }), code: null, why: "bytes-signal is allowed" },
  withdrawn: {
    row: servableRow({ status: "withdrawn", servable: false, notServedReason: "withdrawn", withdrawn: { reason: WITHDRAWN_REASON, since: "2026-10-07" } }),
    code: "withdrawn",
    why: "withdrawn in the config"
  },
  "withdrawn-but-marked-servable": {
    row: servableRow({ withdrawn: { reason: WITHDRAWN_REASON, since: "2026-10-07" } }),
    code: "withdrawn",
    why: "a withdrawn object blocks the row even when the summary says servable"
  },
  "duplicates-leaking": {
    row: servableRow({ servable: false, notServedReason: "duplicates", duplicates: { verdict: "leaking", exactCrossSplit: 11, crossRate: 0.2, baseRate: 0.01 } }),
    code: "duplicates",
    why: "11 byte-identical images across the split"
  },
  "duplicates-exact-but-marked-servable": {
    row: servableRow({ duplicates: { verdict: "ok", exactCrossSplit: 3, crossRate: 0.01, baseRate: 0.01 } }),
    code: "duplicates",
    why: "any exact cross-split image blocks the row even with verdict ok"
  },
  "duplicates-not-run": {
    row: servableRow({ duplicates: undefined }),
    code: "not-evaluated",
    why: "no duplicate check on record (an old summary)"
  },
  "duplicates-inconclusive": {
    row: servableRow({ duplicates: { verdict: "inconclusive", exactCrossSplit: 0, crossRate: null, baseRate: null } }),
    code: "not-evaluated",
    why: "an inconclusive duplicate check is not a pass"
  },
  "meta-hash-stale": {
    row: servableRow({ status: "stale", servable: false, notServedReason: "stale", metaSha256: "c".repeat(64) }),
    code: "stale",
    why: "torch-meta.json changed after the evaluation"
  },
  "leakage-suspect": { row: servableRow({ leakage: "suspect", servable: false, notServedReason: "leakage" }), code: "leakage", why: "metadata separates the classes" },
  "leakage-invalid-but-marked-servable": { row: servableRow({ leakage: "invalid" }), code: "leakage", why: "an invalid verdict blocks even a servable flag" },
  "leakage-unknown": { row: servableRow({ leakage: undefined }), code: "not-evaluated", why: "an unknown leakage verdict is not served (it used to be)" },
  "leakage-garbage": { row: servableRow({ leakage: "fine" }), code: "not-evaluated", why: "an unrecognised leakage verdict is not served" },
  "artifact-hash-missing-but-marked-servable": {
    row: servableRow({ artifactSha256: null }),
    code: "stale",
    why: "no artifact hash on record, so the served file cannot be bound to the evaluation"
  },
  "meta-hash-missing-but-marked-servable": {
    row: servableRow({ metaSha256: null }),
    code: "stale",
    why: "no torch-meta.json hash on record"
  },
  "manifest-hash-missing-but-marked-servable": {
    row: servableRow({ testManifestSha256: undefined }),
    code: "stale",
    why: "no hold-out manifest hash on record"
  },
  "meta-hash-not-hex": { row: servableRow({ metaSha256: "abc123" }), code: "stale", why: "a hash that is not 64 hex characters is not a hash" },
  "not-evaluated": { row: { status: "measured", dataset: "example/dataset", artifactSha256: SHA_A }, code: "not-evaluated", why: "measured status but no numbers" },
  "summary-says-no": { row: servableRow({ servable: false, notServedReason: "not-evaluated" }), code: "not-evaluated", why: "the summary refuses it" },
  "no-model": { row: { status: "no-model", dataset: "example/dataset", note: "No transfer-learned model artifact exists." }, code: "no-model", why: "no artifact" },
  "no-row": { row: undefined, code: "no-model", why: "no summary row" }
};

console.log("gate: which fixture rows are served");
for (const [name, f] of Object.entries(FIXTURES)) {
  const e = evaluateSummaryRow(f.row);
  if (f.code === null) {
    check(e.kind === "held-out", `${name}: served (${f.why})`);
  } else {
    check(e.kind === "not-served" && e.notServedReason === f.code, `${name}: not served, code ${f.code} (${f.why}) -> ${e.kind}${e.kind === "not-served" ? `/${e.notServedReason}` : ""}`);
  }
}

console.log("\ngate: a served row carries its numbers, including AUROC and its interval");
{
  const e = evaluateSummaryRow(servableRow());
  if (e.kind !== "held-out") check(false, "the servable fixture is served");
  else {
    check(e.accuracy === 0.85 && e.n === 200, "accuracy and n come from the row");
    check(e.ci95[0] === 0.7946 && e.ci95[1] === 0.8925, "ci95 comes from the row");
    check(e.auroc === 0.912 && e.aurocCi95?.[0] === 0.871 && e.aurocCi95?.[1] === 0.948, "AUROC and its bootstrap interval come from the row");
    check(e.sensitivity === 0.84 && e.specificity === 0.86 && e.sensitivityCi95 !== null && e.specificityCi95 !== null, "sensitivity and specificity with their intervals");
    check(e.brier === 0.11 && e.ece === 0.04 && e.threshold === 0.5, "Brier, ECE and threshold");
    check(e.artifactSha256 === SHA_A && e.metaSha256 === SHA_B, "the artifact and torch-meta hashes stay bound to the evaluation");
    check(e.notServedReason === null && e.servable === true, "servable with no reason code");
  }
  const noAuroc = evaluateSummaryRow(servableRow({ auroc: null, aurocCi95: null }));
  check(noAuroc.kind === "held-out" && noAuroc.auroc === null && noAuroc.aurocCi95 === null, "a row without AUROC reports null, not a made-up value");
}

console.log("\nno numbers: every not-served code returns status, code and text only");
const seenCodes = new Set<NotServedReason>();
for (const [name, f] of Object.entries(FIXTURES)) {
  if (f.code === null) continue;
  const e = evaluateSummaryRow(f.row);
  if (e.kind !== "not-served") continue;
  seenCodes.add(e.notServedReason);
  noNumbers(name, e);
  const text = NOT_SERVED_TEXT[e.notServedReason];
  check(e.reason.startsWith(text), `${name}: the reason is the contract text for ${e.notServedReason}`);
  check(!/\d+(\.\d+)?\s?%/.test(e.reason), `${name}: the reason quotes no percentage`);
}
for (const code of Object.keys(NOT_SERVED_TEXT) as NotServedReason[]) {
  check(seenCodes.has(code), `code ${code} is covered by a fixture`);
}
{
  const w = evaluateSummaryRow(FIXTURES.withdrawn!.row);
  check(
    w.kind === "not-served" && w.reason === `Not available while this model is retrained. ${WITHDRAWN_REASON}` && w.withdrawn?.since === "2026-10-07",
    "withdrawn: the text is the fixed sentence followed by the withdrawal reason, and the date is kept"
  );
  check(w.kind === "not-served" && w.status === "withdrawn" && w.hasModel, "withdrawn: status withdrawn, the model file still exists");
  const nm = evaluateSummaryRow(FIXTURES["no-model"]!.row);
  check(nm.kind === "not-served" && nm.reason === "No model yet." && !nm.hasModel && nm.dataset === "example/dataset", "no-model: 'No model yet.', no model file, dataset name kept");
}

console.log("\nthe API surface: /api/diseases and the predict gate read the same summary");
{
  overrideImagingSummaryForTests({
    diseases: {
      alzheimers: FIXTURES.withdrawn!.row!,
      "skin-cancer": servableRow(),
      "lung-cancer": FIXTURES["duplicates-leaking"]!.row!,
      pneumonia: FIXTURES["leakage-suspect"]!.row!,
      glaucoma: FIXTURES["meta-hash-stale"]!.row!,
      "brain-tumor": FIXTURES["no-model"]!.row!
    }
  });
  const list = listDiseases();
  const bySlug = new Map(list.map((d) => [d.slug, d]));
  for (const slug of ["alzheimers", "lung-cancer", "pneumonia", "glaucoma", "brain-tumor", "covid-19"]) {
    const d = bySlug.get(slug)!;
    check(d.accuracy === null && d.evaluation.kind === "not-served", `${slug}: /api/diseases reports no accuracy (${d.evaluation.kind === "not-served" ? d.evaluation.notServedReason : d.evaluation.kind})`);
    noNumbers(`${slug} in /api/diseases`, d.evaluation);
    check(!isImagingModelServable(slug), `${slug}: the predict gate refuses it`);
  }
  const skin = bySlug.get("skin-cancer")!;
  check(skin.evaluation.kind === "held-out" && skin.accuracy === 0.85, "skin-cancer: a servable row is reported with its accuracy");
  check(isImagingModelServable("skin-cancer"), "skin-cancer: the predict gate serves it");
  check(unavailableReason("alzheimers") === `Not available while this model is retrained. ${WITHDRAWN_REASON}`, "alzheimers: the 503 reason is the withdrawn text with its reason");
  check(unavailableReason("lung-cancer") === NOT_SERVED_TEXT.duplicates, "lung-cancer: the 503 reason is the duplicates text");

  const before = process.env.IMAGING_SERVE_UNVALIDATED;
  process.env.IMAGING_SERVE_UNVALIDATED = "1";
  check(!isImagingModelServable("alzheimers"), "the research override never serves a withdrawn model");
  check(isImagingModelServable("pneumonia"), "the research override still serves a leakage-blocked model (research use only)");
  if (before === undefined) delete process.env.IMAGING_SERVE_UNVALIDATED;
  else process.env.IMAGING_SERVE_UNVALIDATED = before;
  overrideImagingSummaryForTests(null);
}

console.log("\ntask wording: a model promoted from its rebuilt dataset is shown under its precise task");
{
  const TASK = {
    name: "Benign vs malignant breast lesion (ultrasound)",
    task: "biopsy-proven malignant vs benign breast lesion on an ultrasound image",
    dataset: "BUS-BRA on Zenodo (doi 10.5281/zenodo.8231412)",
    datasetUrl: "https://doi.org/10.5281/zenodo.8231412",
    licence: "CC BY 4.0",
    splitLevel: "case",
    splitNote: null,
    modelCard: "docs/model-cards/breast-cancer.md",
    positiveLabel: "malignant_lesion_likely",
    negativeLabel: "benign_lesion_likely"
  };
  const served = evaluateSummaryRow(servableRow({ task: TASK, dataset: TASK.dataset }));
  check(served.kind === "held-out" && served.task?.name === TASK.name && served.task.splitLevel === "case", "a served row carries its task wording");
  const blocked = evaluateSummaryRow(servableRow({ task: TASK, servable: false, notServedReason: "stale", status: "stale" }));
  check(blocked.kind === "not-served" && blocked.task?.task === TASK.task, "a blocked row keeps its task wording");
  noNumbers("blocked row with a task", blocked);
  check(evaluateSummaryRow(servableRow()).task === null, "a row without a task keeps the old wording (task null)");
  check(evaluateSummaryRow(servableRow({ task: { ...TASK, name: "" } })).task === null, "a task without a name is ignored, not half shown");
  check(evaluateSummaryRow(servableRow({ task: { ...TASK, licence: 4 as unknown as string } })).task?.licence === null, "a non-text field is dropped");

  overrideImagingSummaryForTests({
    diseases: {
      "breast-cancer": servableRow({ task: TASK, dataset: TASK.dataset }),
      "skin-cancer": servableRow(),
      "bone-fracture": FIXTURES.withdrawn!.row!
    }
  });
  const bySlug = new Map(listDiseases().map((d) => [d.slug, d]));
  const breast = bySlug.get("breast-cancer")!;
  check(breast.name === TASK.name, `breast-cancer: the page title is the approved task name (${breast.name})`);
  check(
    breast.description.startsWith("Biopsy-proven malignant vs benign breast lesion on an ultrasound image.") &&
      breast.description.includes("BUS-BRA") &&
      breast.description.includes("split by case"),
    "breast-cancer: the description gives the precise task, the dataset and the split level"
  );
  check(breast.modelNotes.includes("CC BY 4.0") && breast.modelNotes.includes("docs/model-cards/breast-cancer.md"), "breast-cancer: the notes give the licence and the model card");
  check(!/\u2014/.test(breast.description + breast.modelNotes), "breast-cancer: no em dash in the wording");
  const skin = bySlug.get("skin-cancer")!;
  check(skin.name === "Skin lesion (dermatology image)" && skin.description === "Classify a dermatology image as benign vs likely malignant.", "skin-cancer: not promoted, so the old wording stays");
  check(bySlug.get("bone-fracture")!.name === "Bone fracture (X-ray)", "bone-fracture: withdrawn and not promoted, old wording");
  overrideImagingSummaryForTests(null);
}

// ---------------------------------------------------------------------------
// The live summary on disk. Its values change when the pipeline is re-run, so
// these checks are relations (numbers equal metrics.json, hashes equal files),
// never literals.
// ---------------------------------------------------------------------------
const diseases = listDiseases();
const imaging = diseases.filter((d) => d.category === "imaging");
const rules = diseases.filter((d) => d.category !== "imaging");

console.log("\nsummary file");
check(existsSync(imagingSummaryPath()), "data/imaging-test/metrics-summary.json exists");
const summaryText = readFileSync(imagingSummaryPath(), "utf8");
const summary = JSON.parse(summaryText) as { generator?: string; diseases: Record<string, SummaryRow> };
check(summary.generator === "ml/scripts/build_metrics_summary.py", "the summary was written by the builder, not by hand");

console.log("\nimaging (live): reported numbers equal the measured ones, blocked models show none");
for (const d of imaging) {
  const e = imagingEvaluation(d.slug);
  const row = summary.diseases[d.slug];
  if (row?.task && typeof row.task.name === "string") {
    check(d.name === row.task.name, `${d.slug}: promoted from its rebuilt dataset, so the page shows its task title (${d.name})`);
  }
  const metricsPath = join(process.cwd(), "data", "imaging-test", d.slug, "metrics.json");
  if (e.kind === "held-out") {
    if (!existsSync(metricsPath)) {
      check(false, `${d.slug}: data/imaging-test/${d.slug}/metrics.json is missing (it must be committed with the summary)`);
      continue;
    }
    const measured = JSON.parse(readFileSync(metricsPath, "utf8")) as {
      accuracy: number;
      samples: number;
      artifactSha256?: string;
      metaSha256?: string;
      testManifestSha256?: string;
      evaluatedAt?: string;
      confusion?: { tn: number; fp: number; fn: number; tp: number };
    };
    check(e.accuracy === measured.accuracy && e.n === measured.samples, `${d.slug}: accuracy ${e.accuracy} on n=${e.n} matches metrics.json`);
    // The interval comes from the exact counts when they are on record, not from the rounded accuracy.
    const correct = measured.confusion ? measured.confusion.tp + measured.confusion.tn : null;
    const [lo, hi] = wilsonInterval(correct !== null ? correct / e.n : e.accuracy, e.n);
    check(Math.abs(e.ci95[0] - lo) <= 1e-4 && Math.abs(e.ci95[1] - hi) <= 1e-4, `${d.slug}: 95% CI [${e.ci95[0]}, ${e.ci95[1]}] is the Wilson interval [${lo}, ${hi}]`);
    const artifact = join(process.cwd(), "ml", "artifacts", "imaging", d.slug, "model.torchscript");
    const sha = createHash("sha256").update(readFileSync(artifact)).digest("hex");
    check(e.artifactSha256 === sha, `${d.slug}: the evaluated artifact hash equals the file on disk`);
    check(measured.artifactSha256 === sha, `${d.slug}: metrics.json records that it scored this exact file`);
    // torch-meta.json carries the threshold and preprocessing: it is bound like the artifact.
    const metaFile = join(process.cwd(), "ml", "artifacts", "imaging", d.slug, "torch-meta.json");
    const metaSha = existsSync(metaFile) ? metaSha256(metaFile) : null;
    check(metaSha !== null && e.metaSha256 === metaSha, `${d.slug}: the evaluated torch-meta.json hash equals the file on disk`);
    check(metaSha !== null && measured.metaSha256 === metaSha, `${d.slug}: metrics.json records that it used this exact torch-meta.json`);
    check(
      typeof e.testManifestSha256 === "string" && /^[0-9a-f]{64}$/.test(e.testManifestSha256) && measured.testManifestSha256 === e.testManifestSha256,
      `${d.slug}: the hold-out manifest hash is on record and equals metrics.json's`
    );
    check(typeof measured.evaluatedAt === "string" && e.evaluatedAt === measured.evaluatedAt, `${d.slug}: the evaluation time comes from metrics.json, not from a file timestamp`);
    if (e.metadataOnlyAccuracy !== null) {
      check(e.metadataOnlyAccuracy < e.accuracy - 0.02, `${d.slug}: served, so metadata alone does not explain its accuracy`);
    }
    check(e.leakage === "ok" || e.leakage === "bytes-signal", `${d.slug}: served with leakage '${e.leakage}'`);
    check(e.duplicates.verdict === "ok" && e.duplicates.exactCrossSplit === 0, `${d.slug}: served with a clean duplicate check`);
    check(row?.withdrawn == null, `${d.slug}: served, so not withdrawn`);
    check(d.accuracy === e.accuracy, `${d.slug}: /api/diseases reports the served accuracy`);
  } else {
    check(d.accuracy === null, `${d.slug}: not served (${e.notServedReason}), so no accuracy is reported`);
    noNumbers(`${d.slug} (live)`, d.evaluation);
    if (row?.withdrawn) check(e.notServedReason === "withdrawn", `${d.slug}: withdrawn in the summary, withdrawn here`);
  }
}
{
  const withModel = Object.entries(summary.diseases).filter(([, r]) => r.status !== "no-model");
  const missing = withModel.filter(([, r]) => typeof r.artifactSha256 !== "string" || !/^[0-9a-f]{64}$/.test(r.artifactSha256)).map(([s]) => s);
  check(missing.length === 0, `every row with a model carries its artifact hash${missing.length ? ` (missing: ${missing.join(", ")})` : ""}`);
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
check(!summaryText.includes('"accuracy": 1.0,'), "no imaging model has accuracy 1.0 in the summary");

console.log(failed === 0 ? "\n✓ evaluation checks passed" : `\n✗ ${failed} evaluation check(s) failed`);
// Exit after one turn of the event loop. Every check above is synchronous, and on
// Windows tsx is still connecting its IPC pipes at this point: calling process.exit
// before those connects finish left node running after the last line whenever stdout
// was a pipe (seen 2026-10-07; one deferred turn fixed it in every run).
process.exitCode = failed ? 1 : 0;
setImmediate(() => process.exit(failed ? 1 : 0));
