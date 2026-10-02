/**
 * Per-disease accuracy report for the DETERMINISTIC pipelines (clinical + signal + lab).
 * Run:  npx tsx scripts/eval-disease-accuracy.ts   (or: npm run eval:disease)
 *
 * Writes src/diseases/models/clinical-fidelity-meta.json for the Disease Categories sidebar.
 *
 * Clinical + signal paths are deterministic formula/rule fidelity on labeled fixtures.
 * Imaging ML accuracy is measured separately by ml/scripts/eval_imaging.py (never 100%).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeReportText } from "../src/report/analyzeReport.js";
import { calculateClinicalRisk } from "../src/diseases/riskCalculator.js";
import { getDiseaseBySlug } from "../src/diseases/registry.js";

type Level = "low" | "medium" | "high";
const RANK: Record<Level, number> = { low: 0, medium: 1, high: 2 };

const reportCases: Array<{ name: string; slug: string; minLevel: Level; text: string }> = [
  {
    name: "Liver — high ALT/AST",
    slug: "liver-disease",
    minLevel: "medium",
    text: "LIVER FUNCTION TEST\nALT (SGPT) 130 U/L 7 - 56\nAST (SGOT) 165 U/L 8 - 48\nTotal Bilirubin 2.4 mg/dL 0.1 - 1.2"
  },
  {
    name: "Diabetes — HbA1c 8.2%",
    slug: "diabetes",
    minLevel: "high",
    text: "DIABETES PROFILE\nHbA1c 8.2 % < 5.7\nFasting Glucose 168 mg/dL 70 - 99"
  },
  {
    name: "Kidney — high creatinine / low eGFR",
    slug: "kidney-disease",
    minLevel: "medium",
    text: "KIDNEY FUNCTION TEST\nSerum Creatinine 2.6 mg/dL 0.6 - 1.3\neGFR 34 mL/min 90 - 120\nUrea 58 mg/dL 7 - 20"
  },
  {
    name: "Heart — high LDL, low HDL, high TG",
    slug: "heart-disease",
    minLevel: "medium",
    text: "LIPID PROFILE\nLDL Cholesterol 192 mg/dL < 100\nHDL Cholesterol 28 mg/dL > 40\nTriglycerides 265 mg/dL < 150\nTotal Cholesterol 268 mg/dL < 200"
  }
];

const formCases: Array<{
  name: string;
  slug: string;
  form: Record<string, unknown>;
  expectClass?: string;
  expectLevel?: Level;
}> = [
  {
    name: "Hypertension — 185/120",
    slug: "hypertension",
    form: { systolic: 185, diastolic: 120 },
    expectClass: "hypertensive_crisis",
    expectLevel: "high"
  },
  {
    name: "Hypertension — 118/75",
    slug: "hypertension",
    form: { systolic: 118, diastolic: 75 },
    expectClass: "normal_bp",
    expectLevel: "low"
  },
  {
    name: "Diabetes — HbA1c 7.4",
    slug: "diabetes",
    form: { hba1c: 7.4 },
    expectClass: "diabetes_likely",
    expectLevel: "high"
  },
  {
    name: "Kidney — eGFR 40",
    slug: "kidney-disease",
    form: { egfr: 40 },
    expectClass: "ckd_likely",
    expectLevel: "high"
  },
  {
    name: "Stroke — age 80 + AFib",
    slug: "stroke",
    form: { age: 80, sex: "male", afib: true, hypertension: true, diabetic: true },
    expectLevel: "high"
  },
  {
    name: "Liver — ALT130/AST160",
    slug: "liver-disease",
    form: { alt: 130, ast: 160, bilirubin: 2.5, albumin: 3.0 },
    expectLevel: "high"
  },
  {
    name: "Liver — ALT 200 (3.6x ULN) with a low fibrosis score",
    slug: "liver-disease",
    form: { alt: 200, ast: 60, age: 30, bmi: 22, platelets: 300, albumin: 4.5 },
    expectClass: "liver_disease_likely",
    expectLevel: "high"
  },
  {
    name: "Heart — 66M, TC 280, HDL 30, SBP 170, smoker, diabetic",
    slug: "heart-disease",
    form: { age: 66, sex: "male", totalCholesterol: 280, hdl: 30, systolicBp: 170, smoker: true, diabetic: true },
    expectClass: "heart_disease_likely",
    expectLevel: "high"
  },
  {
    name: "Heart — 35F, TC 170, HDL 65, SBP 110",
    slug: "heart-disease",
    form: { age: 35, sex: "female", totalCholesterol: 170, hdl: 65, systolicBp: 110 },
    expectClass: "low_cardiac_risk",
    expectLevel: "low"
  },
  {
    name: "Stroke — 60M smoker with hypertension (smoking not scored)",
    slug: "stroke",
    form: { age: 60, sex: "male", smoker: true, hypertension: true },
    expectClass: "low_stroke_risk",
    expectLevel: "low"
  }
];

/** Signal diseases use registry heuristics (not calculateClinicalRisk). */
const signalCases: Array<{
  name: string;
  slug: string;
  form: Record<string, unknown>;
  expectClass?: string;
  expectLevel?: Level;
}> = [
  {
    name: "Parkinson's — high jitter/shimmer + tremor",
    slug: "parkinsons",
    form: { jitter: 5, shimmer: 10, hnr: 5, tremorReported: true },
    expectClass: "parkinsonism_likely",
    expectLevel: "high"
  },
  {
    name: "Parkinson's — normal voice features",
    slug: "parkinsons",
    form: { jitter: 0.1, shimmer: 0.2, hnr: 25, tremorReported: false },
    expectClass: "low_signal",
    expectLevel: "low"
  },
  {
    name: "Sleep apnea — STOP-BANG 6/8",
    slug: "sleep-apnea",
    form: {
      snoring: true,
      tired: true,
      observedApnea: true,
      highBp: true,
      bmiOver35: true,
      ageOver50: true,
      neckOver40cm: false,
      male: false
    },
    expectClass: "high_risk_osa",
    expectLevel: "high"
  },
  {
    name: "Sleep apnea — STOP-BANG 0/8",
    slug: "sleep-apnea",
    form: {
      snoring: false,
      tired: false,
      observedApnea: false,
      highBp: false,
      bmiOver35: false,
      ageOver50: false,
      neckOver40cm: false,
      male: false
    },
    expectClass: "low_risk_osa",
    expectLevel: "low"
  }
];

let total = 0;
let passed = 0;
// Per-disease counts cover only the rule implementation cases (form + signal).
// Report cases exercise the lab-report reader on top of the rule, so they are
// counted in the overall total but not in what the Trust Center shows as
// "implementation tests".
const byDisease = new Map<string, { pass: number; total: number }>();
function tally(slug: string, ok: boolean, kind: "rule" | "report" = "rule") {
  total++;
  if (ok) passed++;
  if (kind !== "rule") return;
  const d = byDisease.get(slug) ?? { pass: 0, total: 0 };
  d.total++;
  if (ok) d.pass++;
  byDisease.set(slug, d);
}

console.log("\nDeterministic disease accuracy\n" + "-".repeat(60));

for (const c of reportCases) {
  const res = analyzeReportText(c.text);
  const hit = res.detectedDiseases.find((h) => h.slug === c.slug);
  const ok = !!hit && RANK[(hit.riskLevel ?? "low") as Level] >= RANK[c.minLevel];
  tally(c.slug, ok, "report");
  console.log(
    `${ok ? "✓" : "✗"} [report] ${c.name} → ${hit ? `${c.slug}/${hit.riskLevel}` : "not detected"}`
  );
}

for (const c of formCases) {
  const r = calculateClinicalRisk(c.slug, c.form);
  const okClass = c.expectClass ? r.classification === c.expectClass : true;
  const okLevel = c.expectLevel ? r.riskLevel === c.expectLevel : true;
  const ok = okClass && okLevel;
  tally(c.slug, ok);
  console.log(`${ok ? "✓" : "✗"} [form]   ${c.name} → ${r.classification}/${r.riskLevel}`);
}

for (const c of signalCases) {
  const cfg = getDiseaseBySlug(c.slug);
  if (!cfg) {
    tally(c.slug, false);
    console.log(`✗ [signal] ${c.name} → missing disease config`);
    continue;
  }
  const raw = cfg.predict({ form: c.form });
  if (raw instanceof Promise) {
    tally(c.slug, false);
    console.log(`✗ [signal] ${c.name} → async predict not supported in fidelity eval`);
    continue;
  }
  const okClass = c.expectClass ? raw.classification === c.expectClass : true;
  const okLevel = c.expectLevel ? raw.riskLevel === c.expectLevel : true;
  const ok = okClass && okLevel;
  tally(c.slug, ok);
  console.log(`${ok ? "✓" : "✗"} [signal] ${c.name} → ${raw.classification}/${raw.riskLevel}`);
}

console.log("-".repeat(60));
console.log("Per-disease rule implementation tests (what the Trust Center reports):");
for (const [slug, d] of [...byDisease.entries()].sort()) {
  console.log(`  ${slug.padEnd(20)} ${d.pass}/${d.total}  ${((d.pass / d.total) * 100).toFixed(0)}%`);
}
console.log("-".repeat(60));
console.log(`Overall (deterministic): ${passed}/${total} = ${((passed / total) * 100).toFixed(1)}%`);
console.log("Imaging ML accuracy is measured separately (ml/scripts/eval_imaging.py) and is not 100%.\n");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.join(__dirname, "..", "src", "diseases", "models", "clinical-fidelity-meta.json");
const bySlug: Record<string, { accuracy: number; pass: number; total: number }> = {};
for (const [slug, d] of byDisease.entries()) {
  bySlug[slug] = {
    accuracy: d.total > 0 ? Number((d.pass / d.total).toFixed(4)) : 0,
    pass: d.pass,
    total: d.total
  };
}
const fidelity = {
  updatedAt: new Date().toISOString(),
  methodology: "rule implementation tests on labeled fixtures (form + signal cases; report cases are run but not counted here)",
  bySlug
};
fs.writeFileSync(outPath, JSON.stringify(fidelity, null, 2) + "\n", "utf8");
console.log(`Wrote ${outPath}`);

if (passed !== total) process.exit(1);
