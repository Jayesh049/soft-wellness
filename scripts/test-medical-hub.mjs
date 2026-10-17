/**
 * End-to-end automation for the Medical Hub against the live backend.
 *
 * Covers (all against http://127.0.0.1:3333 by default):
 *   - GET /api/health
 *   - GET /api/diseases  (every slug in src/diseases/registry.ts, categories, inputSpec, evaluation)
 *   - POST /api/diseases/:slug/predict for every disease
 *       * imaging: a served model answers 200 with the evaluated artifact hash;
 *         a model that is not served (withdrawn, no artifact, no held-out
 *         evaluation, leakage or duplicate verdict, or no sidecar) answers 503
 *         model_unavailable with its reason and no number.
 *         Nothing ever answers with a substitute score.
 *       * the counts and the expected served set are read from the registry and
 *         data/imaging-test/metrics-summary.json, never typed in here.
 *       * 6 clinical rules + 2 signal/questionnaire rules (high-risk exercises),
 *         and a missing required input answers 400 invalid_input.
 *   - GET /api/diseases/:slug/care-plan (synthetic care plan structure)
 *   - POST /api/report/analyze with pdfText, csvText, and an in-script generated text PDF
 *   - GET /api/rag/catalog ; POST /api/rag/ask ; POST /api/rag/ask-bank
 *   - GET /api/ayurveda/yoga?disease=...
 *   - A table of which imaging models are served
 *
 * Fixtures (PNG image + text PDF) are generated in-process — no external binaries.
 *
 * Usage:
 *   BASE_URL=http://127.0.0.1:3333 node scripts/test-medical-hub.mjs
 *   RAG_BANK_SLUG=qb_001 node scripts/test-medical-hub.mjs   # which indexed bank slug to query
 *   IMAGING_EXPECT_SERVED=1 node scripts/test-medical-hub.mjs # the sidecar is up: servable models must answer 200
 *   REQUIRE_SEEDED=1 node scripts/test-medical-hub.mjs        # the question bank and Ayurveda corpus must be indexed
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Every disease in src/diseases/registry.ts as { slug, category }, read from the source text. */
function registryDiseases() {
  const text = readFileSync(join(ROOT, "src", "diseases", "registry.ts"), "utf8");
  const re = /slug:\s*"([a-z0-9-]+)",\s*name:\s*"[^"]*",\s*category:\s*"(imaging|clinical|signal)"/g;
  return [...text.matchAll(re)].map((m) => ({ slug: m[1], category: m[2] }));
}

/**
 * The specialties a disease's care plan may list (src/care/organSpecialties.ts:
 * the slug's organ, then that organ's specialties), read from the source text.
 */
function specialtiesForSlug(slug) {
  const text = readFileSync(join(ROOT, "src", "care", "organSpecialties.ts"), "utf8");
  const organ = text.match(new RegExp(`(?:"${slug}"|\\b${slug})\\s*:\\s*"([a-z]+)"`))?.[1];
  const list = organ ? text.match(new RegExp(`\\b${organ}:\\s*\\[([^\\]]*)\\]`))?.[1] : undefined;
  return list ? [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
}

/** Same rule as specialtyOk in src/care/queryDoctorRag.ts. */
const specialtyMatches = (specialty, allowed) =>
  allowed.some((a) => specialty.toLowerCase().includes(a.toLowerCase()) || a.toLowerCase().includes(specialty.toLowerCase()));

/** The rows of data/imaging-test/metrics-summary.json (the file the API reads). */
function summaryRows() {
  return JSON.parse(readFileSync(join(ROOT, "data", "imaging-test", "metrics-summary.json"), "utf8")).diseases ?? {};
}

const NUMBER_KEYS = ["accuracy", "ci95", "n", "samples", "precision", "recall", "auroc", "aurocCi95", "metadataOnlyAccuracy", "sensitivity", "specificity", "brier", "ece"];

const baseRaw = process.env.BASE_URL ?? "http://127.0.0.1:3333";
const base = baseRaw.endsWith("/") ? baseRaw.slice(0, -1) : baseRaw;
const RAG_BANK_SLUG = process.env.RAG_BANK_SLUG ?? "qb_001";
// Without a sidecar every imaging prediction is 503. With IMAGING_EXPECT_SERVED=1
// the servable models must answer, which proves the sidecar serves the evaluated file.
const EXPECT_SERVED = process.env.IMAGING_EXPECT_SERVED === "1";
// The RAG bank and the Ayurveda corpus are trained data, not code. On a fresh
// database they are absent; those checks are skipped (and said so) unless
// REQUIRE_SEEDED=1 makes their absence a failure.
const REQUIRE_SEEDED = process.env.REQUIRE_SEEDED === "1";
let skipped = 0;

let passed = 0;
let failed = 0;
const failures = [];

function ok(name) {
  passed += 1;
  console.log(`  PASS  ${name}`);
}
function bad(name, detail) {
  failed += 1;
  failures.push({ name, detail });
  console.log(`  FAIL  ${name} -> ${detail}`);
}
function assert(name, cond, detail = "condition was false") {
  if (cond) ok(name);
  else bad(name, detail);
}
function skip(name, why) {
  if (REQUIRE_SEEDED) {
    bad(name, `REQUIRE_SEEDED=1 but ${why}`);
    return;
  }
  skipped += 1;
  console.log(`  SKIP  ${name} -> ${why}`);
}

async function callApi(method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
const getApi = (p) => callApi("GET", p);
const postApi = (p, body) => callApi("POST", p, body ?? {});

// --------------------------------------------------------------------------
// Fixture: minimal valid PNG (RGB) generated with zlib — no external binary.
// --------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
/** Build a valid sizexsize RGB PNG; pixelFn(x,y) -> [r,g,b]. */
function makePng(size, pixelFn) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(size * (1 + size * 3));
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixelFn(x, y);
      raw[o++] = r & 0xff;
      raw[o++] = g & 0xff;
      raw[o++] = b & 0xff;
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}
const pngBright = makePng(96, (x, y) => {
  const v = 180 + ((x ^ y) % 60);
  return [v, v - 20, v - 40];
}).toString("base64");

// --------------------------------------------------------------------------
// Fixture: minimal valid single-page text PDF (searchable) — no external binary.
// --------------------------------------------------------------------------
function makeTextPdf(lines) {
  const esc = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  let content = "BT /F1 12 Tf 72 740 Td 16 TL\n";
  lines.forEach((ln, i) => {
    content += `(${esc(ln)}) Tj` + (i < lines.length - 1 ? " T*\n" : "\n");
  });
  content += "ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((off) => {
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, "latin1").toString("base64");
}

// --------------------------------------------------------------------------
// Helpers to read prediction markers
// --------------------------------------------------------------------------
function signalVal(detection, label) {
  const s = (detection?.signals ?? []).find((x) => x.label === label);
  return s ? s.value : undefined;
}

async function predict(slug, payload) {
  return postApi(`/api/diseases/${slug}/predict`, payload);
}

function assertPredictionShape(slug, data) {
  const d = data.detection;
  assert(`${slug}: returns detection.classification`, !!d?.classification, JSON.stringify(data).slice(0, 200));
  assert(`${slug}: riskLevel is low|medium|high`, ["low", "medium", "high"].includes(d?.riskLevel), String(d?.riskLevel));
  assert(`${slug}: resolution.steps non-empty`, Array.isArray(data.resolution?.steps) && data.resolution.steps.length > 0, JSON.stringify(data.resolution));
  assert(`${slug}: solution attached`, !!data.solution, "no solution");
  assert(`${slug}: no stub or fallback markers in the rationale`, !/stub|fallback|synthetic/i.test(String(d?.rationale ?? "")), String(d?.rationale).slice(0, 160));
}

function assertUnavailable(slug, res) {
  assert(`${slug}: not served -> 503 model_unavailable with a reason`, res.status === 503 && res.data.code === "model_unavailable" && typeof res.data.error === "string" && res.data.error.length > 0, `${res.status} ${JSON.stringify(res.data).slice(0, 160)}`);
  assert(`${slug}: no detection comes with a 503`, res.data.detection === undefined, "a 503 carried a detection");
}

async function main() {
  console.log(`\n=== Medical Hub tests against ${base} (imaging sidecar expected: ${EXPECT_SERVED}) ===\n`);
  const servedTable = [];

  // --- Health + registry ----------------------------------------------------
  const health = await getApi("/api/health");
  assert("GET /api/health -> ok", health.status === 200 && health.data.ok === true, JSON.stringify(health.data));

  const diseasesRes = await getApi("/api/diseases");
  const diseases = diseasesRes.data.diseases ?? [];
  const registry = registryDiseases();
  const rows = summaryRows();
  assert(`GET /api/diseases -> the ${registry.length} registry diseases`, diseases.length === registry.length && registry.every((r) => diseases.some((d) => d.slug === r.slug)), `api=${diseases.length} registry=${registry.length}`);
  const cats = new Set(diseases.map((d) => d.category));
  assert("disease categories include imaging+clinical+signal", cats.has("imaging") && cats.has("clinical") && cats.has("signal"), [...cats].join(","));
  assert("each disease has inputSpec + modelKind + evaluation", diseases.every((d) => !!d.inputSpec && !!d.modelKind && !!d.evaluation?.kind), "missing inputSpec/modelKind/evaluation");
  assert("no disease claims 100% accuracy", diseases.every((d) => d.accuracy !== 1), JSON.stringify(diseases.filter((d) => d.accuracy === 1).map((d) => d.slug)));
  assert(
    "rule-based diseases report no accuracy",
    diseases.filter((d) => d.category !== "imaging").every((d) => d.accuracy === null && d.modelKind === "rule-based"),
    JSON.stringify(diseases.filter((d) => d.category !== "imaging" && d.accuracy !== null).map((d) => d.slug))
  );
  assert(
    "an accuracy is reported only for a served held-out model",
    diseases.every((d) => d.accuracy === null || (d.evaluation.kind === "held-out" && d.accuracy === d.evaluation.accuracy)),
    "accuracy without a served held-out evaluation"
  );

  // --- Imaging: served or 503, never a substitute score ----------------------
  const imaging = diseases.filter((d) => d.category === "imaging");
  const registryImaging = registry.filter((r) => r.category === "imaging").map((r) => r.slug).sort();
  assert(
    `${registryImaging.length} imaging diseases, one summary row each`,
    imaging.length === registryImaging.length && registryImaging.every((s) => s in rows),
    `api=${imaging.length} registry=${registryImaging.length} summary=${Object.keys(rows).length}`
  );
  const expectedServed = registryImaging.filter((s) => rows[s]?.status === "measured" && rows[s]?.servable === true && !rows[s]?.withdrawn);
  const apiServed = imaging.filter((d) => d.evaluation.kind === "held-out").map((d) => d.slug).sort();
  assert(
    `the API serves exactly the summary's servable set (${expectedServed.join(", ") || "none"})`,
    JSON.stringify(apiServed) === JSON.stringify(expectedServed),
    `api=${apiServed.join(",")} summary=${expectedServed.join(",")}`
  );
  for (const d of imaging.filter((x) => x.evaluation.kind === "not-served")) {
    const leaked = NUMBER_KEYS.filter((k) => k in d.evaluation);
    assert(`${d.slug}: not served (${d.evaluation.notServedReason}) and carries no number`, d.accuracy === null && leaked.length === 0, leaked.join(","));
    if (rows[d.slug]?.withdrawn) assert(`${d.slug}: withdrawn in the summary, withdrawn in the API`, d.evaluation.notServedReason === "withdrawn", d.evaluation.notServedReason);
  }
  for (const d of imaging) {
    const servable = d.evaluation.kind === "held-out";
    const res = await predict(d.slug, { imageBase64: pngBright, imageMimeType: "image/png" });
    if (!servable) {
      assertUnavailable(d.slug, res);
      assert(`${d.slug}: the 503 states the reason and no accuracy`, res.data.error === d.evaluation.reason && !/\d+(\.\d+)?\s?%/.test(String(res.data.error)), String(res.data.error).slice(0, 160));
      servedTable.push({ slug: d.slug, served: false, why: d.evaluation.reason });
      continue;
    }
    if (res.status === 200) {
      assertPredictionShape(d.slug, res.data);
      const artifact = String(signalVal(res.data.detection, "Model artifact") ?? "");
      assert(`${d.slug}: answer carries the evaluated artifact hash`, artifact === `sha256:${String(d.evaluation.artifactSha256).slice(0, 12)}`, `${artifact} vs ${d.evaluation.artifactSha256}`);
      assert(`${d.slug}: rationale quotes the held-out number with its interval`, /Held-out accuracy \d+\.\d% on \d+ images \(95% CI/.test(String(res.data.detection?.rationale)), String(res.data.detection?.rationale).slice(0, 160));
      servedTable.push({ slug: d.slug, served: true, why: `${(d.evaluation.accuracy * 100).toFixed(1)}% held-out, n=${d.evaluation.n}` });
    } else {
      assertUnavailable(d.slug, res);
      assert(`${d.slug}: servable model answered 503 only because no sidecar is reachable`, !EXPECT_SERVED, `IMAGING_EXPECT_SERVED=1 but ${res.data.error}`);
      servedTable.push({ slug: d.slug, served: false, why: `servable, but ${res.data.error}` });
    }
  }
  const noImage = await predict(imaging[0].slug, { form: {} });
  assert("imaging without an image -> 400 or 503, never a score", (noImage.status === 400 && noImage.data.code === "invalid_input") || noImage.status === 503, `${noImage.status} ${JSON.stringify(noImage.data).slice(0, 120)}`);

  // --- Clinical rules (high-risk inputs) -------------------------------------
  const diabetes = await predict("diabetes", { form: { age: 62, bmi: 34, fastingGlucose: 215, a1c: 9.2, familyHistory: true } });
  assertPredictionShape("diabetes", diabetes.data);
  assert("diabetes: ADA thresholds classify HbA1c 9.2 as diabetes", diabetes.data.detection?.classification === "diabetes_likely" && diabetes.data.detection?.riskLevel === "high", JSON.stringify(diabetes.data.detection?.classification));
  const diabetesA1cOnly = await predict("diabetes", { form: { a1c: 6.1 } });
  assert("diabetes: HbA1c alone is enough (prediabetes band)", diabetesA1cOnly.status === 200 && diabetesA1cOnly.data.detection?.classification === "prediabetes_risk", JSON.stringify(diabetesA1cOnly.data).slice(0, 160));
  const diabetesNoGlucose = await predict("diabetes", { form: { age: 40, bmi: 24 } });
  assert("diabetes: no glucose and no HbA1c -> 400 invalid_input", diabetesNoGlucose.status === 400 && diabetesNoGlucose.data.code === "invalid_input", `${diabetesNoGlucose.status} ${JSON.stringify(diabetesNoGlucose.data).slice(0, 120)}`);

  const heart = await predict("heart-disease", { form: { age: 67, sex: "male", totalCholesterol: 285, hdl: 31, systolicBp: 168, smoker: true, diabetic: true } });
  assertPredictionShape("heart-disease", heart.data);
  assert("heart-disease: Framingham 10-yr risk signal present", signalVal(heart.data.detection, "10-yr risk (Framingham)") !== undefined, JSON.stringify(heart.data.detection?.signals));
  assert("heart-disease: high-risk profile -> medium/high", ["medium", "high"].includes(heart.data.detection?.riskLevel), heart.data.detection?.riskLevel);
  const heartNoChol = await predict("heart-disease", { form: { age: 60, sex: "male", hdl: 45, systolicBp: 130 } });
  assert("heart-disease: missing cholesterol -> 400 naming the field", heartNoChol.status === 400 && /cholesterol/i.test(String(heartNoChol.data.error)), `${heartNoChol.status} ${JSON.stringify(heartNoChol.data).slice(0, 120)}`);
  const heartNegative = await predict("heart-disease", { form: { age: 60, sex: "male", totalCholesterol: 200, hdl: -5, systolicBp: 130 } });
  assert("heart-disease: negative HDL -> 400, not NaN", heartNegative.status === 400, `${heartNegative.status} ${JSON.stringify(heartNegative.data).slice(0, 120)}`);

  const kidney = await predict("kidney-disease", { form: { creatinine: 3.4, age: 64, sex: "male", uacr: 180 } });
  assertPredictionShape("kidney-disease", kidney.data);
  assert("kidney-disease: eGFR signal present", signalVal(kidney.data.detection, "eGFR (mL/min/1.73m²)") !== undefined, JSON.stringify(kidney.data.detection?.signals));
  assert("kidney-disease: high creatinine -> medium/high", ["medium", "high"].includes(kidney.data.detection?.riskLevel), kidney.data.detection?.riskLevel);
  const kidneyEgfr = await predict("kidney-disease", { form: { egfr: 22 } });
  assert("kidney-disease: directly-provided low eGFR -> high risk", kidneyEgfr.data.detection?.riskLevel === "high", `egfr=22 -> ${kidneyEgfr.data.detection?.riskLevel}`);
  const kidneyNoDemographics = await predict("kidney-disease", { form: { creatinine: 3.4 } });
  assert("kidney-disease: creatinine without age and sex -> 400", kidneyNoDemographics.status === 400 && kidneyNoDemographics.data.code === "invalid_input", `${kidneyNoDemographics.status}`);

  const liver = await predict("liver-disease", { form: { alt: 130, ast: 250, bilirubin: 3.2, albumin: 2.7 } });
  assertPredictionShape("liver-disease", liver.data);
  assert("liver-disease: without every fibrosis input the score is 'not computed'", signalVal(liver.data.detection, "NAFLD fibrosis score") === "not computed", JSON.stringify(liver.data.detection?.signals));
  assert("liver-disease: ALT 130 / AST 250 -> high", liver.data.detection?.riskLevel === "high", liver.data.detection?.riskLevel);
  const liverFull = await predict("liver-disease", { form: { alt: 150, ast: 60, age: 30, bmi: 22, platelets: 300, albumin: 4.5 } });
  assert("liver-disease: a low fibrosis score never makes ALT 150 'normal'", liverFull.data.detection?.classification !== "normal_liver_function", JSON.stringify(liverFull.data.detection?.classification));

  const stroke = await predict("stroke", { form: { age: 80, sex: "female", afib: true, hypertension: true, diabetes: true, priorStroke: true, smoker: true } });
  assertPredictionShape("stroke", stroke.data);
  assert("stroke: CHA₂DS₂-VASc signal present", signalVal(stroke.data.detection, "CHA₂DS₂-VASc score") !== undefined, JSON.stringify(stroke.data.detection?.signals));
  assert("stroke: severe risk-factor profile -> high", stroke.data.detection?.riskLevel === "high", stroke.data.detection?.riskLevel);
  assert("stroke: the published score is 8 of 9 for this profile (smoking not counted)", Number(signalVal(stroke.data.detection, "CHA₂DS₂-VASc score")) === 8, String(signalVal(stroke.data.detection, "CHA₂DS₂-VASc score")));
  const strokeLow = await predict("stroke", { form: { age: 40, sex: "male" } });
  assert("stroke: afib/diabetes inputs change the score (not ignored)", Number(signalVal(stroke.data.detection, "CHA₂DS₂-VASc score")) > Number(signalVal(strokeLow.data.detection, "CHA₂DS₂-VASc score")), `${signalVal(stroke.data.detection, "CHA₂DS₂-VASc score")} vs ${signalVal(strokeLow.data.detection, "CHA₂DS₂-VASc score")}`);
  const strokeNoSex = await predict("stroke", { form: { age: 70, afib: true } });
  assert("stroke: missing sex -> 400", strokeNoSex.status === 400 && strokeNoSex.data.code === "invalid_input", `${strokeNoSex.status}`);

  const htn = await predict("hypertension", { form: { systolic: 186, diastolic: 124, ageOver60: true } });
  assertPredictionShape("hypertension", htn.data);
  assert("hypertension: ACC/AHA stage signal present", signalVal(htn.data.detection, "ACC/AHA Stage") !== undefined, JSON.stringify(htn.data.detection?.signals));
  assert("hypertension: crisis BP -> high", htn.data.detection?.riskLevel === "high", htn.data.detection?.riskLevel);

  // --- Signal/questionnaire rules --------------------------------------------
  const parkinsons = await predict("parkinsons", { form: { jitter: 4, shimmer: 9, hnr: 7, tremorReported: true } });
  assertPredictionShape("parkinsons", parkinsons.data);
  assert("parkinsons: elevated acoustic signals -> medium/high", ["medium", "high"].includes(parkinsons.data.detection?.riskLevel), parkinsons.data.detection?.riskLevel);
  const parkinsonsNoHnr = await predict("parkinsons", { form: { jitter: 1, shimmer: 2 } });
  assert("parkinsons: missing HNR -> 400", parkinsonsNoHnr.status === 400, `${parkinsonsNoHnr.status}`);

  const apnea = await predict("sleep-apnea", { form: { snoring: true, tired: true, observedApnea: true, highBp: true, bmiOver35: true, ageOver50: true, neckOver40cm: true, male: true } });
  assertPredictionShape("sleep-apnea", apnea.data);
  assert("sleep-apnea: all STOP-BANG yes -> high", apnea.data.detection?.riskLevel === "high", apnea.data.detection?.riskLevel);

  const unknown = await predict("not-a-disease", { form: {} });
  assert("unknown slug -> 404 unknown_disease", unknown.status === 404 && unknown.data.code === "unknown_disease", `${unknown.status}`);

  // --- Care plans -----------------------------------------------------------
  // Only doctors whose specialty matches the condition are listed: 1 to 5 of
  // them, or none with a plain "no matching doctor" note. How many depends on
  // the doctor directory in the database, so the count itself is not fixed.
  for (const slug of ["diabetes", "tuberculosis", "brain-tumor"]) {
    const cp = await getApi(`/api/diseases/${slug}/care-plan`);
    assert(`${slug}: care-plan -> 200 synthetic`, cp.status === 200 && cp.data.synthetic === true, JSON.stringify(cp.data).slice(0, 160));
    const doctors = cp.data.topDoctors ?? [];
    const allowed = specialtiesForSlug(slug);
    const disclaimers = (cp.data.disclaimers ?? []).join(" | ");
    assert(`${slug}: the specialties for this condition are known`, allowed.length > 0, `none found for ${slug} in src/care/organSpecialties.ts`);
    assert(`${slug}: care-plan lists at most 5 doctors`, doctors.length <= 5, `count=${doctors.length}`);
    assert(
      `${slug}: every listed doctor's specialty matches the condition (${allowed.join(" or ")})`,
      doctors.every((d) => typeof d.specialty === "string" && specialtyMatches(d.specialty, allowed)),
      JSON.stringify(doctors.map((d) => d.specialty))
    );
    assert(
      `${slug}: 1 to 5 matching doctors, or a clear "no matching doctor" note (${doctors.length} listed)`,
      doctors.length === 5 ||
        (doctors.length === 0 && /No doctor in this app's list matches/.test(disclaimers)) ||
        (doctors.length > 0 && /fewer than five are shown/.test(disclaimers)),
      disclaimers.slice(0, 240)
    );
    assert(`${slug}: care-plan has exercises + affirmations`, (cp.data.exercises ?? []).length > 0 && (cp.data.affirmations ?? []).length > 0, "missing exercises/affirmations");
  }

  // --- Report analyzer ------------------------------------------------------
  const reportLines = [
    "DISCHARGE SUMMARY - Internal Medicine",
    "History: 62 year old with type 2 diabetes mellitus and hypertension.",
    "Labs: HbA1c 9.1 percent, fasting glucose 210 mg/dL. Blood pressure 150/95 mmHg.",
    "Impression: poorly controlled type 2 diabetes with hyperglycemia.",
    "Assessment: continue metformin, reinforce diet and exercise."
  ];
  const reportText = reportLines.join("\n");

  const rText = await postApi("/api/report/analyze", { pdfText: reportText });
  assert("report(pdfText): -> 200", rText.status === 200, JSON.stringify(rText.data).slice(0, 160));
  assert("report(pdfText): detects diseases", (rText.data.detectedDiseases ?? []).length > 0, JSON.stringify(rText.data.detectedDiseases));
  assert("report(pdfText): detects diabetes", (rText.data.detectedDiseases ?? []).some((d) => d.slug === "diabetes"), JSON.stringify(rText.data.detectedDiseases?.map((d) => d.slug)));
  assert("report(pdfText): primaryDisease + synthetic care plan", !!rText.data.primaryDisease && rText.data.carePlan?.synthetic === true, JSON.stringify(rText.data.primaryDisease));
  assert("report(pdfText): formula gaps are listed, never filled with assumed values", Array.isArray(rText.data.formulaGaps), "formulaGaps missing");

  const lipidOnly = await postApi("/api/report/analyze", {
    pdfText: "LIPID PROFILE\nLDL Cholesterol 192 mg/dL < 100\nHDL Cholesterol 28 mg/dL > 40\nTriglycerides 265 mg/dL < 150\nTotal Cholesterol 268 mg/dL < 200"
  });
  assert(
    "report(lipids only): Framingham is reported as a gap, not computed from assumed age/BP",
    lipidOnly.status === 200 && (lipidOnly.data.formulaGaps ?? []).some((g) => g.slug === "heart-disease") && (lipidOnly.data.notes ?? []).some((n) => /Framingham/.test(n)),
    JSON.stringify({ gaps: lipidOnly.data.formulaGaps, notes: lipidOnly.data.notes }).slice(0, 240)
  );

  const csvText =
    "test,value,unit\nHbA1c,9.1,%\nFasting glucose,210,mg/dL\nDiagnosis,type 2 diabetes mellitus,\nBlood pressure,150/95,mmHg\n";
  const rCsv = await postApi("/api/report/analyze", { csvText, filename: "labs.csv" });
  assert("report(csvText): -> 200 + detects diseases", rCsv.status === 200 && (rCsv.data.detectedDiseases ?? []).length > 0, JSON.stringify(rCsv.data.detectedDiseases));

  const pdfBase64 = makeTextPdf(reportLines);
  const rPdf = await postApi("/api/report/analyze", { pdfBase64, pdfFilename: "report.pdf" });
  assert("report(pdfBase64): -> 200", rPdf.status === 200, JSON.stringify(rPdf.data).slice(0, 200));
  assert("report(pdfBase64): extracted >=1 page", (rPdf.data.input?.pages ?? rPdf.data.extracted?.pages ?? 0) >= 1, JSON.stringify(rPdf.data.input ?? rPdf.data.extracted));
  assert("report(pdfBase64): detects diseases from extracted text", (rPdf.data.detectedDiseases ?? []).length > 0, JSON.stringify(rPdf.data.detectedDiseases?.map?.((d) => d.slug)));

  // --- RAG ------------------------------------------------------------------
  const catalog = await getApi("/api/rag/catalog");
  assert("rag catalog -> 200 object", catalog.status === 200 && typeof catalog.data === "object" && Object.keys(catalog.data).length > 0, JSON.stringify(catalog.data).slice(0, 120));

  const ask = await postApi("/api/rag/ask", { question: "What is type 2 diabetes mellitus and how is it managed?" });
  assert("rag ask -> 200", ask.status === 200, JSON.stringify(ask.data).slice(0, 160));
  assert("rag ask: indexed chunks > 0", (ask.data.indexedChunks ?? 0) > 0, `indexedChunks=${ask.data.indexedChunks}`);
  assert("rag ask: topMatches + answerPreview", (ask.data.topMatches ?? []).length > 0 && typeof ask.data.answerPreview === "string" && ask.data.answerPreview.length > 0, JSON.stringify({ tm: ask.data.topMatches?.length, ap: ask.data.answerPreview?.length }));

  const askBank = await postApi("/api/rag/ask-bank", { slug: RAG_BANK_SLUG });
  if (askBank.status === 404 && askBank.data.code === "unknown_bank_slug") {
    skip(`rag ask-bank (${RAG_BANK_SLUG})`, `the question bank is not indexed in this database (npm run db:train-bank)`);
  } else {
    assert(`rag ask-bank (${RAG_BANK_SLUG}) -> 200`, askBank.status === 200, JSON.stringify(askBank.data).slice(0, 160));
    assert(`rag ask-bank (${RAG_BANK_SLUG}): indexed chunks > 0`, (askBank.data.indexedChunks ?? 0) > 0, `indexedChunks=${askBank.data.indexedChunks}`);
    assert(`rag ask-bank (${RAG_BANK_SLUG}): topMatches present`, (askBank.data.topMatches ?? []).length > 0, `topMatches=${askBank.data.topMatches?.length}`);
  }

  // --- Ayurveda -------------------------------------------------------------
  // The yoga route grounds its answer in the Ayurveda corpus and writes it with the
  // free LLM. When no model answers (no key, LLM_DISABLED, quota, an empty corpus or
  // prose instead of JSON), suggestAyurvedaYogaWithFallback returns the curated
  // practices for the disease with fallback: true (FINDINGS BE-11). That reply has no
  // corpus citations to check, so the grounded checks are skipped and said so.
  const ayu = await getApi("/api/ayurveda/yoga?disease=diabetes");
  if (ayu.data.fallback === true) {
    skip("ayurveda yoga", `no model answered, so the route returned the curated practices (fallback: true, reason: ${ayu.data.reason ?? "not given"})`);
  } else if (
    ayu.data.ok !== true &&
    (ayu.data.code === "llm_unavailable" ||
      ayu.data.code === "llm_disabled" ||
      /Can't reach database server|no (Ayurveda|classical) corpus|not indexed|did not contain JSON|no (free )?LLM|API key|provider/i.test(String(ayu.data.error)))
  ) {
    skip("ayurveda yoga", `the Ayurveda corpus or LLM is unavailable: ${String(ayu.data.error).split("\n").filter((l) => /[a-z]/i.test(l)).pop()}`);
  } else {
    assert("ayurveda yoga -> 200 ok", ayu.status === 200 && ayu.data.ok === true, JSON.stringify(ayu.data).slice(0, 200));
    assert("ayurveda: asanas + pranayama returned", (ayu.data.result?.asanas ?? []).length > 0 && (ayu.data.result?.pranayama ?? []).length > 0, JSON.stringify({ a: ayu.data.result?.asanas?.length, p: ayu.data.result?.pranayama?.length }));
    assert("ayurveda: grounded citations returned", (ayu.data.result?.citations ?? []).length > 0, JSON.stringify(ayu.data.result?.citations?.length));
  }

  // --- Served imaging models ------------------------------------------------
  console.log("\n--- Imaging models ---");
  for (const row of servedTable) {
    console.log(`  ${row.served ? "SERVED " : "503    "}  ${row.slug.padEnd(22)} ${row.why}`);
  }

  console.log(`\n=== RESULT: ${passed} passed, ${failed} failed, ${skipped} skipped ===\n`);
  if (failed > 0) {
    console.log("Failures:");
    for (const f of failures) console.log(` - ${f.name}: ${f.detail}`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("Runner crashed:", e);
  process.exit(1);
});
