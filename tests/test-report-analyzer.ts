/**
 * Report Analyzer Test Suite
 *
 * Run: npx tsx tests/test-report-analyzer.ts   (or npm run test:report-analyzer)
 *
 * Part 1. The 15 synthetic reports in data/test-reports/{severe,minor,average}
 *   and the real-layout sample in data/test-reports/samples, through
 *   analyzeReportText (the analysis the report page shows). Each case states:
 *   - its exact top finding: slug, plus tier "risk" (a guideline risk range,
 *     such as ADA prediabetes) or kind "lab-defined" (anaemia, thyroid: no
 *     disease page, no care plan) when it has one, and neither when it has none;
 *   - every finding it lists, each with exactly that tier and kind, and nothing
 *     else;
 *   - organReport.organsWithData (organs that carry a measured value; the old
 *     check counted Object.keys(organReport), which is always 4);
 *   - how many lab rows map to a known marker.
 *   The three reports whose top finding has no care plan are also run through
 *   analyzeReportTextAsync, which must say why no plan is shown.
 *
 * Part 2. Edge cases on short adult reports: an empty report, a report with no
 *   abnormal value, units the parser does not know, values exactly at a
 *   reference limit, conflicting values, negated diagnoses, a normal
 *   hs-troponin.
 *
 * Part 3. Open defects: the clinically right answer for behaviour that is wrong
 *   today. Each prints OPEN with what happens now, or NOW PASSES once it is
 *   fixed (then set its fixedIn: it is checked like an edge case and fails the
 *   run if it comes back). Open ones do not fail the run unless
 *   REPORT_OPEN_STRICT=1, so they stay visible without blocking unrelated work.
 *
 * Every report here prints an adult's age and sex, so the children's rules (age
 * bands, paediatric ranges) change no expectation in this file.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeReportText, analyzeReportTextAsync, parsePatient } from "../src/report/analyzeReport.js";
import type { DiseaseHit } from "../src/report/detectDiseasesFromText.js";
import { interpretRow, toSimpleStatus } from "../src/report/interpretLab.js";
import { indexElementsByKey } from "../src/report/organPanels.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";

const ROOT = join(import.meta.dirname ?? process.cwd(), "..");
const REPORTS_DIR = join(ROOT, "data", "test-reports");

// ── Findings ───────────────────────────────────────────────────────────────

type Finding = { slug: string; tier?: "risk"; kind?: "lab-defined" };

const LAB_DEFINED: Finding["kind"] = "lab-defined";
const RISK: Finding["tier"] = "risk";

function describe(f: Finding | null | undefined): string {
  if (!f) return "none";
  return f.slug + (f.tier ? ` (tier ${f.tier})` : "") + (f.kind ? ` (${f.kind})` : "");
}

/** Same slug, and exactly the same tier and kind (an absent one must be absent). */
function sameFinding(hit: DiseaseHit | null | undefined, f: Finding): boolean {
  return !!hit && hit.slug === f.slug && hit.tier === f.tier && hit.kind === f.kind;
}

// ── Part 1: the reports ────────────────────────────────────────────────────

type ReportCase = {
  file: string;
  category: "severe" | "minor" | "average" | "sample";
  /** The exact top finding. Left out only when the report states no ranking to check. */
  primary?: Finding;
  /** Every other finding the report must list. Nothing beyond primary and these may appear. */
  listed: Finding[];
  /** organReport.organsWithData */
  organs: number;
  /** Lab rows mapped to a known marker (labCatalog rows with an elementKey). */
  mappedLabs: number;
  /** The top finding has no care plan, and the async analysis must say why. */
  noCarePlan?: boolean;
  description: string;
};

const REPORTS: ReportCase[] = [
  // SEVERE
  {
    file: "severe/severe-diabetes.txt",
    category: "severe",
    primary: { slug: "diabetes" },
    listed: [{ slug: "kidney-disease" }, { slug: "heart-disease" }, { slug: "anemia", kind: LAB_DEFINED }, { slug: "liver-disease" }],
    organs: 5,
    mappedLabs: 20,
    description: "Severe T2DM: HbA1c 12.4%, creatinine 3.2, eGFR 18 (KDIGO G4), Hb 9.2, dyslipidaemia, ALT 78"
  },
  {
    file: "severe/severe-kidney-failure.txt",
    category: "severe",
    primary: { slug: "kidney-disease" },
    listed: [{ slug: "diabetes" }, { slug: "anemia", kind: LAB_DEFINED }],
    organs: 5,
    mappedLabs: 21,
    description: "ESRD: eGFR 6, creatinine 8.6, K+ 6.8; HbA1c 9.2%; renal anaemia"
  },
  {
    file: "severe/severe-liver-cirrhosis.txt",
    category: "severe",
    primary: { slug: "liver-disease" },
    listed: [{ slug: "anemia", kind: LAB_DEFINED }],
    organs: 4,
    mappedLabs: 19,
    description: "Decompensated cirrhosis: bilirubin 14.8, INR 2.9, albumin 1.8"
  },
  {
    file: "severe/severe-heart-disease.txt",
    category: "severe",
    primary: { slug: "heart-disease" },
    listed: [{ slug: "diabetes" }, { slug: "kidney-disease" }, { slug: "anemia", kind: LAB_DEFINED }],
    organs: 5,
    mappedLabs: 19,
    description: "Acute STEMI: troponin 18,400, LDL 214, BNP 2,840; HbA1c 8.4%; eGFR 38"
  },
  {
    // The ranking between the stated stroke risk and the diagnostic HbA1c is an
    // open scoring decision, so only the list is checked here.
    file: "severe/severe-stroke-risk.txt",
    category: "severe",
    listed: [
      { slug: "diabetes" },
      { slug: "kidney-disease" },
      { slug: "stroke" },
      { slug: "thyroid", kind: LAB_DEFINED },
      { slug: "heart-disease" }
    ],
    organs: 7,
    mappedLabs: 22,
    description: "Very high stroke risk: CHA2DS2-VASc 6, prior TIA, AF; HbA1c 9.8%, eGFR 36, TSH 8.4 with FT4 0.6"
  },

  // MINOR
  {
    file: "minor/minor-prediabetes.txt",
    category: "minor",
    primary: { slug: "diabetes", tier: RISK },
    listed: [{ slug: "heart-disease" }],
    organs: 6,
    mappedLabs: 17,
    noCarePlan: true,
    description: "Prediabetes, an ADA risk range and not diabetes: HbA1c 6.1%, FBG 108; borderline lipids"
  },
  {
    file: "minor/minor-stage1-hypertension.txt",
    category: "minor",
    primary: { slug: "hypertension" },
    listed: [],
    organs: 5,
    mappedLabs: 15,
    description: "Stage 1 hypertension: BP 137/87, no end-organ damage"
  },
  {
    file: "minor/minor-mild-anemia.txt",
    category: "minor",
    primary: { slug: "anemia", kind: LAB_DEFINED },
    listed: [],
    organs: 6,
    mappedLabs: 18,
    noCarePlan: true,
    description: "Iron-deficiency anaemia, WHO moderate: Hb 10.2 (woman), ferritin 6.8, MCV 68"
  },
  {
    file: "minor/minor-elevated-ldl.txt",
    category: "minor",
    primary: { slug: "heart-disease" },
    listed: [],
    organs: 7,
    mappedLabs: 15,
    description: "Elevated LDL 162, borderline ASCVD risk 8.2%"
  },
  {
    file: "minor/minor-thyroid.txt",
    category: "minor",
    primary: { slug: "thyroid", kind: LAB_DEFINED },
    listed: [{ slug: "anemia", kind: LAB_DEFINED }],
    organs: 6,
    mappedLabs: 15,
    noCarePlan: true,
    description: "Subclinical hypothyroidism: TSH 6.8, anti-TPO 112; Hb 11.8 (woman) is WHO mild anaemia"
  },

  // AVERAGE
  {
    file: "average/average-controlled-diabetes.txt",
    category: "average",
    primary: { slug: "diabetes" },
    listed: [{ slug: "kidney-disease" }, { slug: "diabetic-retinopathy" }, { slug: "anemia", kind: LAB_DEFINED }, { slug: "heart-disease" }],
    organs: 5,
    mappedLabs: 18,
    description: "Controlled T2DM: HbA1c 7.4%, CKD G3a (eGFR 54), early retinopathy"
  },
  {
    file: "average/average-ckd-stage2.txt",
    category: "average",
    primary: { slug: "kidney-disease" },
    listed: [{ slug: "diabetes" }, { slug: "anemia", kind: LAB_DEFINED }],
    organs: 5,
    mappedLabs: 18,
    description: "CKD stage 3b: eGFR 44, microalbuminuria 184 mg; HbA1c 7.8% (the file keeps its old name)"
  },
  {
    file: "average/average-nafld.txt",
    category: "average",
    primary: { slug: "liver-disease" },
    listed: [{ slug: "diabetes" }, { slug: "heart-disease" }],
    organs: 5,
    mappedLabs: 20,
    description: "NAFLD grade 2: ALT 82, HOMA-IR 8.9; T2DM (HbA1c 6.8%, FBG 128)"
  },
  {
    file: "average/average-hypertension.txt",
    category: "average",
    primary: { slug: "hypertension" },
    listed: [{ slug: "kidney-disease" }, { slug: "diabetes", tier: RISK }, { slug: "heart-disease" }],
    organs: 5,
    mappedLabs: 15,
    description: "Stage 2 hypertension: BP 152/94, LVH, microalbuminuria, eGFR 58; prediabetes (HbA1c 6.0%)"
  },
  {
    file: "average/average-tb-recovery.txt",
    category: "average",
    primary: { slug: "tuberculosis" },
    listed: [{ slug: "anemia", kind: LAB_DEFINED }],
    organs: 6,
    mappedLabs: 17,
    description: "TB recovery month 5: AFB negative, ESR improving"
  },

  // SAMPLE (the layout of a real Indian lab report; de-identified)
  {
    // No diagnosis is printed, so no ranking is pinned. A clinician reads:
    // LDL 165, HDL 38, TG 210 (dyslipidaemia); ALT 78 and AST 64 under 3 times
    // the limit; HbA1c 6.4 and FPG 118, which ADA calls prediabetes, a risk
    // range and never diabetes; Hb 11.2 in a 32-year-old man, WHO mild anaemia.
    // Nothing else: no kidney, thyroid or other finding.
    file: "samples/cbc-lipid-lft-diabetes.txt",
    category: "sample",
    listed: [
      { slug: "heart-disease" },
      { slug: "liver-disease" },
      { slug: "diabetes", tier: RISK },
      { slug: "anemia", kind: LAB_DEFINED }
    ],
    organs: 4,
    mappedLabs: 12,
    description: "Man 32: dyslipidaemia, raised ALT and AST, prediabetes (HbA1c 6.4, FPG 118), Hb 11.2"
  }
];

/** The sample's Lab Results a clinician accepts, by marker (low, normal or high). */
const SAMPLE_LAB_RESULTS: Record<string, "low" | "normal" | "high"> = {
  hemoglobin: "low",
  platelets: "normal",
  "total-cholesterol": "high",
  ldl: "high",
  hdl: "low",
  triglycerides: "high",
  alt: "high",
  ast: "high",
  bilirubin: "normal",
  hba1c: "high",
  "fasting-glucose": "high",
  // 7500 cells/cu.mm in 4000 - 11000: "cells/cu.mm" is per microlitre (fixed in Phase 5b).
  wbc: "normal"
};

let passed = 0;
let failed = 0;
const failures: string[] = [];

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + " ".repeat(n - s.length);
}

const ELEMENTS = indexElementsByKey();

/** Lab Results status (interpretRow, the single source of truth) folded to low, normal or high. */
function labStatus(text: string, key: string): string {
  const row = analyzeReportText(text).labCatalog.find((r) => r.elementKey === key);
  if (!row) return "not read";
  return toSimpleStatus(interpretRow(row, ELEMENTS.get(key), parsePatient(text)).status);
}

/** Body Map status of one marker (organReport element). */
function bodyMapStatus(text: string, key: string): string {
  for (const organ of analyzeReportText(text).organReport.organs) {
    const el = organ.elements.find((e) => e.key === key && e.status !== "not-found");
    if (el) return el.status;
  }
  return "not read";
}

/** "What it means" status of one marker (the deterministic medical analysis). */
function explainedStatus(text: string, key: string): string {
  const a = analyzeReportText(text);
  return analyzeElementsDeterministic(a.labCatalog, parsePatient(text)).find((e) => e.elementKey === key)?.status ?? "not read";
}

console.log("\n==========================================================");
console.log("  REPORT ANALYZER TEST SUITE: 15 SYNTHETIC REPORTS + SAMPLE");
console.log("==========================================================\n");

let categoryBanner = "";

for (const tc of REPORTS) {
  const cat = tc.category.toUpperCase();
  if (cat !== categoryBanner) {
    categoryBanner = cat;
    console.log(`  --- ${cat} REPORTS ---`);
  }

  let reportText: string;
  try {
    reportText = readFileSync(join(REPORTS_DIR, tc.file), "utf-8");
  } catch {
    console.log(`  ✗  [MISSING FILE] ${tc.file}`);
    failed++;
    failures.push(`${tc.file}: file not found`);
    continue;
  }

  let analysis: ReturnType<typeof analyzeReportText>;
  try {
    analysis = analyzeReportText(reportText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`  ✗  ${tc.file}\n     ERROR: ${msg}`);
    failed++;
    failures.push(`${tc.file}: ${msg}`);
    continue;
  }

  const problems: string[] = [];
  const hits = analysis.detectedDiseases;

  // The exact top finding, tier and kind included.
  if (tc.primary && !sameFinding(analysis.primaryDisease, tc.primary)) {
    problems.push(`primary should be ${describe(tc.primary)}, got ${describe(analysis.primaryDisease)}`);
  }
  if (analysis.primaryDisease !== (hits[0] ?? null)) problems.push("primaryDisease is not the first listed finding");

  // Every expected finding, exactly, and nothing else.
  const expected = [...(tc.primary ? [tc.primary] : []), ...tc.listed];
  for (const f of expected) {
    const hit = hits.find((h) => h.slug === f.slug);
    if (!hit) problems.push(`missing finding ${describe(f)}`);
    else if (!sameFinding(hit, f)) problems.push(`finding ${f.slug} should be ${describe(f)}, got ${describe(hit)}`);
  }
  for (const h of hits) {
    if (!expected.some((f) => f.slug === h.slug)) problems.push(`unexpected finding ${describe(h)} (score ${h.score})`);
  }

  // Organs that carry a measured value, and mapped lab rows.
  const organs = analysis.organReport.organsWithData;
  if (organs < tc.organs) problems.push(`expected at least ${tc.organs} organs with data, got ${organs}`);
  const mapped = analysis.labCatalog.filter((r) => r.elementKey).length;
  if (mapped < tc.mappedLabs) problems.push(`expected at least ${tc.mappedLabs} mapped lab rows, got ${mapped}`);

  // No care plan for a lab-defined or risk-range top finding, and the note says why.
  if (tc.noCarePlan) {
    const full = await analyzeReportTextAsync(reportText);
    if (full.carePlan !== null) problems.push(`expected no care plan, got one for ${full.carePlan?.diseaseSlug ?? "?"}`);
    if (!full.notes.some((n) => n.includes("No care plan is shown"))) problems.push("missing the 'No care plan is shown' note");
  }

  // The sample's Lab Results, marker by marker, and the Body Map agreeing with them.
  if (tc.category === "sample") {
    for (const [key, want] of Object.entries(SAMPLE_LAB_RESULTS)) {
      const lab = labStatus(reportText, key);
      if (lab !== want) problems.push(`Lab Results ${key}: should be ${want}, got ${lab}`);
      const map = bodyMapStatus(reportText, key);
      if (map !== want) problems.push(`Body Map ${key}: should be ${want}, got ${map}`);
    }
  }

  const ok = problems.length === 0;
  const name = tc.file.split("/")[1] ?? tc.file;
  if (ok) {
    passed++;
    const primaryStr = `primary=${describe(analysis.primaryDisease)}`;
    console.log(`  ✓  ${pad(name, 36)} | ${primaryStr} | findings=${hits.length} | organs=${organs} | labs=${mapped}/${analysis.labCatalog.length}`);
  } else {
    failed++;
    console.log(`  ✗  ${tc.file}`);
    problems.forEach((p) => console.log(`     !  ${p}`));
    failures.push(`${tc.file}: ${problems.join("; ")}`);
  }
  console.log(`     ${tc.description}`);
  console.log();
}

// Invariants over every report: anaemia and thyroid are lab-defined, nothing
// else is; only the ADA diabetes risk range carries a tier.
{
  const problems: string[] = [];
  for (const tc of REPORTS) {
    const text = readFileSync(join(REPORTS_DIR, tc.file), "utf-8");
    for (const h of analyzeReportText(text).detectedDiseases) {
      const labDefined = h.slug === "anemia" || h.slug === "thyroid";
      if (labDefined !== (h.kind === "lab-defined")) problems.push(`${tc.file}: ${describe(h)}`);
      if (h.tier !== undefined && !(h.slug === "diabetes" && h.tier === "risk")) problems.push(`${tc.file}: ${describe(h)}`);
    }
  }
  if (problems.length) {
    failed++;
    failures.push(`kind and tier invariants: ${problems.join("; ")}`);
    console.log(`  ✗  kind and tier invariants\n${problems.map((p) => `     !  ${p}`).join("\n")}\n`);
  } else {
    passed++;
    console.log("  ✓  kind and tier invariants: anaemia and thyroid lab-defined, only diabetes carries tier risk\n");
  }
}

// ── Part 2: edge cases ─────────────────────────────────────────────────────

const M = "Age/Sex: 45 Years / Male\n";
const F = "Age/Sex: 45 Years / Female\n";

const hitsOf = (text: string) => analyzeReportText(text).detectedDiseases;
const hitOf = (text: string, slug: string) => hitsOf(text).find((h) => h.slug === slug);

function edge(cond: boolean, msg: string, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓  ${msg}`);
  } else {
    failed++;
    failures.push(`edge: ${msg}${detail ? ` (${detail})` : ""}`);
    console.log(`  ✗  ${msg}${detail ? `\n     !  ${detail}` : ""}`);
  }
}

const listOf = (text: string) => hitsOf(text).map((h) => describe(h)).join(", ") || "none";

console.log("==========================================================");
console.log("  EDGE CASES (adult reports)");
console.log("==========================================================\n");

console.log("  --- An empty report ---");
for (const [label, text] of [["empty text", ""], ["only whitespace", "   \n\t\n  "]] as const) {
  const a = analyzeReportText(text);
  edge(
    a.detectedDiseases.length === 0 && a.primaryDisease === null && a.labCatalog.length === 0,
    `${label}: no finding, no primary, no lab row`,
    listOf(text)
  );
  edge(a.organReport.organsWithData === 0 && a.reproductiveFindings.length === 0, `${label}: no organ with data, no fertility finding`);
  edge(a.notes.some((n) => /text/i.test(n) && /scan/i.test(n)), `${label}: a note says no text was read and suggests the scan`, a.notes.join(" | "));
  const full = await analyzeReportTextAsync(text);
  edge(full.carePlan === null && full.primaryDisease === null, `${label}: the async analysis gives no care plan and no primary`);
}

console.log("\n  --- A report with no abnormal value ---");
const NORMAL_PANEL =
  M +
  [
    "COMPLETE BLOOD COUNT",
    "Hemoglobin 14.6 g/dL 13.0 - 17.0",
    "Total Leucocyte Count 7200 /cumm 4000 - 11000",
    "Platelet Count 260000 /cumm 150000 - 410000",
    "LIPID PROFILE",
    "Total Cholesterol 172 mg/dL < 200",
    "LDL Cholesterol 92 mg/dL < 100",
    "HDL Cholesterol 52 mg/dL > 40",
    "Triglycerides 118 mg/dL < 150",
    "LIVER FUNCTION TEST",
    "ALT (SGPT) 24 U/L 7 - 56",
    "AST (SGOT) 22 U/L 8 - 48",
    "Total Bilirubin 0.7 mg/dL 0.1 - 1.2",
    "KIDNEY FUNCTION",
    "Serum Creatinine 0.9 mg/dL 0.7 - 1.3",
    "eGFR 98 mL/min/1.73m2 > 90",
    "DIABETES PROFILE",
    "HbA1c 5.2 % < 5.7",
    "Fasting Glucose 88 mg/dL 70 - 99",
    "THYROID",
    "TSH 2.1 mIU/L 0.4 - 4.0"
  ].join("\n");
{
  const a = analyzeReportText(NORMAL_PANEL);
  const patient = parsePatient(NORMAL_PANEL);
  edge(a.detectedDiseases.length === 0 && a.primaryDisease === null, "15 normal values: no finding and no primary", listOf(NORMAL_PANEL));
  edge(a.labCatalog.length === 15 && a.labCatalog.every((r) => r.elementKey), "all 15 rows are read and mapped", `${a.labCatalog.filter((r) => r.elementKey).length} of ${a.labCatalog.length}`);
  const notNormalLab = a.labCatalog.filter((r) => toSimpleStatus(interpretRow(r, ELEMENTS.get(r.elementKey ?? ""), patient).status) !== "normal");
  edge(notNormalLab.length === 0, "Lab Results: every value normal", notNormalLab.map((r) => r.elementKey).join(", "));
  const notNormalMap = a.organReport.organs.flatMap((o) => o.elements.filter((e) => e.status !== "not-found" && e.status !== "normal").map((e) => `${e.key}=${e.status}`));
  edge(notNormalMap.length === 0, "Body Map: every measured value normal", notNormalMap.join(", "));
  edge(a.organReport.organsWithData === 6, "6 organs carry a value (liver, kidney, heart, pancreas, thyroid, blood)", `got ${a.organReport.organsWithData}`);
  const notNormalExplained = analyzeElementsDeterministic(a.labCatalog, patient).filter((e) => e.status !== "normal");
  edge(notNormalExplained.length === 0, "What-it-means: every value normal", notNormalExplained.map((e) => `${e.elementKey}=${e.status}`).join(", "));
}

console.log("\n  --- Units the parser does not know, or reads by conversion ---");
edge(hitOf(M + "Hemoglobin 92 g/L 130 - 170", "anemia")?.score === 0.55 && hitOf(M + "Hemoglobin 92 g/L 130 - 170", "anemia")?.kind === "lab-defined", "Hb 92 g/L (9.2 g/dL) is WHO moderate anaemia, lab-defined", listOf(M + "Hemoglobin 92 g/L 130 - 170"));
edge(labStatus(M + "Hemoglobin 92 g/L 130 - 170", "hemoglobin") === "low", "Hb 92 g/L is low on Lab Results");
edge(hitOf(M + "HbA1c 36 mmol/mol 20 - 42", "diabetes") === undefined, "HbA1c 36 mmol/mol (IFCC, 5.4 %) is not diabetes", listOf(M + "HbA1c 36 mmol/mol 20 - 42"));
edge(hitOf(M + "Fasting Glucose 5.2 mmol/L 3.9 - 5.5", "diabetes") === undefined, "fasting glucose 5.2 mmol/L (94 mg/dL) is not diabetes", listOf(M + "Fasting Glucose 5.2 mmol/L 3.9 - 5.5"));
edge(labStatus(M + "Serum Creatinine 88 umol/L 62 - 106", "creatinine") === "normal", "creatinine 88 umol/L in its printed 62 - 106 is normal on Lab Results");
{
  const t = M + "Hemoglobin 9.1 xyz";
  edge(hitsOf(t).length === 0, "Hb 9.1 with a unit nobody knows raises no finding", listOf(t));
  edge(!analyzeReportText(t).labCatalog.some((r) => r.elementKey === "hemoglobin"), "and Lab Results shows no haemoglobin row with a guessed unit");
}

console.log("\n  --- Values exactly at a reference limit ---");
const atLimit: Array<[string, string, Finding | null]> = [
  // ADA 2024: HbA1c 6.5 % and FPG 126 mg/dL diagnose diabetes; 5.7 to 6.4 % and 100 to 125 mg/dL are prediabetes.
  ["HbA1c 6.5 % 4.0 - 5.6", "diabetes", { slug: "diabetes" }],
  ["HbA1c 6.4 % 4.0 - 5.6", "diabetes", { slug: "diabetes", tier: RISK }],
  ["HbA1c 5.7 % 4.0 - 5.6", "diabetes", { slug: "diabetes", tier: RISK }],
  ["HbA1c 5.6 % 4.0 - 5.6", "diabetes", null],
  ["Fasting Glucose 126 mg/dL 70 - 99", "diabetes", { slug: "diabetes" }],
  ["Fasting Glucose 125 mg/dL 70 - 99", "diabetes", { slug: "diabetes", tier: RISK }],
  ["Fasting Glucose 100 mg/dL 70 - 99", "diabetes", { slug: "diabetes", tier: RISK }],
  ["Fasting Glucose 99 mg/dL 70 - 99", "diabetes", null],
  // WHO 2024 haemoglobin: anaemia below 13.0 g/dL in men, below 12.0 g/dL in non-pregnant women.
  ["Hemoglobin 13.0 g/dL", "anemia", null],
  ["Hemoglobin 12.9 g/dL", "anemia", { slug: "anemia", kind: LAB_DEFINED }],
  // KDIGO 2012: eGFR 60 is not CKD on its own; 59 is G3a; below 15 is G5 (kidney failure).
  ["eGFR 60 mL/min/1.73m2 > 60", "kidney-disease", null],
  ["eGFR 59 mL/min/1.73m2 > 60", "kidney-disease", { slug: "kidney-disease" }],
  // Troponin exactly at its printed 99th-percentile limit is not myocardial injury.
  ["Troponin I (hs): 26.2 pg/mL Normal: <26.2 pg/mL", "heart-disease", null]
];
for (const [line, slug, want] of atLimit) {
  const hit = hitOf(M + line, slug);
  edge(want ? sameFinding(hit, want) : hit === undefined, `${line} (man): ${want ? describe(want) : `no ${slug} finding`}`, `got ${describe(hit)}`);
}
for (const [line, want] of [["Hemoglobin 12.0 g/dL 12.0 - 15.5", null], ["Hemoglobin 11.9 g/dL 12.0 - 15.5", { slug: "anemia", kind: LAB_DEFINED }]] as const) {
  const hit = hitOf(F + line, "anemia");
  edge(want ? sameFinding(hit, want) : hit === undefined, `${line} (woman): ${want ? describe(want) : "no anemia finding"}`, `got ${describe(hit)}`);
}
{
  // Reference intervals include their limits; these five agree with the built-in ranges.
  const t = M + ["Hemoglobin 13.0 g/dL 13.0 - 17.0", "Platelet Count 150000 /cumm 150000 - 410000", "Fasting Glucose 99 mg/dL 70 - 99", "HbA1c 5.6 % 4.0 - 5.6", "TSH 4.0 mIU/L 0.4 - 4.0"].join("\n");
  edge(hitsOf(t).length === 0, "five values each on a printed limit: no finding", listOf(t));
  for (const key of ["hemoglobin", "platelets", "fasting-glucose", "hba1c", "tsh"]) {
    edge(labStatus(t, key) === "normal" && bodyMapStatus(t, key) === "normal", `${key} on its printed limit is normal on Lab Results and the Body Map`, `${labStatus(t, key)} / ${bodyMapStatus(t, key)}`);
  }
}

console.log("\n  --- Conflicting values ---");
{
  const t = M + "HbA1c 7.2 % 4.0 - 5.6\nImpression: No diabetes mellitus.";
  edge(sameFinding(hitOf(t, "diabetes"), { slug: "diabetes" }), "a diagnostic HbA1c 7.2 % is reported although the text says no diabetes", listOf(t));
}
{
  const t = M + "HbA1c 5.4 % 4.0 - 5.6\nImpression: Type 2 diabetes mellitus on metformin, well controlled.";
  edge(sameFinding(hitOf(t, "diabetes"), { slug: "diabetes" }), "a stated, well controlled diabetes stays diabetes with a normal HbA1c", listOf(t));
  edge(labStatus(t, "hba1c") === "normal", "and that HbA1c 5.4 % is normal on Lab Results");
}
{
  const t = M + "HbA1c 7.0 % 4.0 - 5.6\nImpression: Prediabetes.";
  edge(sameFinding(hitOf(t, "diabetes"), { slug: "diabetes" }), "a diagnostic HbA1c 7.0 % outranks a written 'prediabetes': no risk tier", listOf(t));
}
{
  const t = M + "Hemoglobin 14.6 g/dL [LOW] 13.0 - 17.0";
  edge(hitOf(t, "anemia") === undefined && labStatus(t, "hemoglobin") === "normal", "a printed LOW tag on Hb 14.6 (13.0 - 17.0) loses to the value: normal, no anaemia", `${listOf(t)}; ${labStatus(t, "hemoglobin")}`);
}

console.log("\n  --- Negated diagnoses ---");
{
  const t =
    M +
    "Hemoglobin 14.6 g/dL 13.0 - 17.0\nALT (SGPT) 24 U/L 7 - 56\neGFR 98 mL/min/1.73m2 > 90\nHbA1c 5.2 % < 5.7\n" +
    "IMPRESSION:\nNo evidence of cirrhosis.\nESRD ruled out.\nDenies diabetes mellitus.\nHepatic steatosis not seen.\nNo pneumonia.";
  edge(hitsOf(t).length === 0, "an impression that only negates (cirrhosis, ESRD, diabetes, steatosis, pneumonia) with normal labs: no finding", listOf(t));
}
{
  const t =
    M +
    "Hemoglobin 14.6 g/dL 13.0 - 17.0\nALT (SGPT) 24 U/L 7 - 56\nHbA1c 5.2 % < 5.7\n" +
    "IMPRESSION:\nEssential hypertension on amlodipine.\nNo evidence of cirrhosis.\nDiabetes mellitus ruled out.";
  const slugs = hitsOf(t).map((h) => h.slug);
  edge(slugs.length === 1 && slugs[0] === "hypertension", "the one affirmed diagnosis among negated ones is the only finding (hypertension)", listOf(t));
}

console.log("\n  --- A normal hs-troponin ---");
for (const line of ["Troponin I (hs): 10 pg/mL Normal: <26.2 pg/mL", "Troponin T (hs) 9 ng/L 3 - 14"]) {
  edge(hitOf(M + line, "heart-disease") === undefined, `${line}: no heart finding`, listOf(M + line));
}
edge(hitOf(M + "Troponin I (hs): 80 pg/mL Normal: <26.2 pg/mL", "heart-disease")?.score === 0.85, "Troponin I (hs) 80 pg/mL, three times its limit, is myocardial injury (0.85)");

// ── Part 3: open defects ───────────────────────────────────────────────────

type OpenDefect = {
  /** The clinically right behaviour. */
  expect: string;
  /** True once the analyzer does the right thing. */
  fixed: () => boolean;
  /** What it does today, for the printout. */
  now: () => string;
  /** Where the item comes from. */
  source: "listed for Phase 5b" | "found by this test" | "found in Phase 5";
  /** Set once fixed: the item is then checked like an edge case and fails the run if it comes back. */
  fixedIn?: "Phase 5b";
};

const statuses = (text: string, key: string) => `Lab Results ${labStatus(text, key)}, Body Map ${bodyMapStatus(text, key)}, what-it-means ${explainedStatus(text, key)}`;
const SAMPLE_TEXT = readFileSync(join(REPORTS_DIR, "samples/cbc-lipid-lft-diabetes.txt"), "utf-8");
const TROP_PG = M + "Troponin I (hs): 10 pg/mL Normal: <26.2 pg/mL";
const TROP_NG = M + "Troponin T (hs) 9 ng/L 3 - 14";
const CREAT_UMOL = M + "Serum Creatinine 88 umol/L 62 - 106";
const GLU_MMOL = M + "Fasting Glucose 5.2 mmol/L 3.9 - 5.5";
const GLU_MMOL_HIGH = M + "Fasting Glucose 8.1 mmol/L 3.9 - 5.5";
const A1C_IFCC = M + "HbA1c 36 mmol/mol 20 - 42";
const HB_GL = M + "Hemoglobin 92 g/L 130 - 170";
const HB_MMOL = M + "Hemoglobin 6.0 mmol/L 8.1 - 10.9";
const HB_XYZ = M + "Hemoglobin 9.1 xyz";
const AT_LIMIT_LFT = M + "ALT (SGPT) 56 U/L 7 - 56\nAST (SGOT) 48 U/L 8 - 48\nTotal Bilirubin 1.2 mg/dL 0.1 - 1.2";
const AT_LIMIT_CREAT = M + "Serum Creatinine 1.3 mg/dL 0.7 - 1.3";
const A1C_ORDER = ["HbA1c 5.4 % 4.0 - 5.6", "HbA1c 7.2 % 4.0 - 5.6"];
const allNormal = (text: string, key: string) =>
  labStatus(text, key) === "normal" && bodyMapStatus(text, key) === "normal" && explainedStatus(text, key) === "normal";

const OPEN: OpenDefect[] = [
  {
    expect: "a normal hs-troponin (10 pg/mL under 26.2; 9 ng/L in 3 - 14) is normal on Lab Results, the Body Map and what-it-means (valueInKbUnit has no pg/mL or ng/L step)",
    fixedIn: "Phase 5b",
    fixed: () => allNormal(TROP_PG, "troponin") && allNormal(TROP_NG, "troponin"),
    now: () => `pg/mL: ${statuses(TROP_PG, "troponin")}; ng/L: ${statuses(TROP_NG, "troponin")}`,
    source: "listed for Phase 5b"
  },
  {
    expect: "creatinine 88 umol/L (1.0 mg/dL) raises no kidney finding and is normal on the Body Map",
    fixedIn: "Phase 5b",
    fixed: () => hitOf(CREAT_UMOL, "kidney-disease") === undefined && bodyMapStatus(CREAT_UMOL, "creatinine") === "normal",
    now: () => `${listOf(CREAT_UMOL)}; ${statuses(CREAT_UMOL, "creatinine")}`,
    source: "listed for Phase 5b"
  },
  {
    expect: "fasting glucose 5.2 mmol/L (94 mg/dL) is normal everywhere",
    fixedIn: "Phase 5b",
    fixed: () => allNormal(GLU_MMOL, "fasting-glucose"),
    now: () => statuses(GLU_MMOL, "fasting-glucose"),
    source: "listed for Phase 5b"
  },
  {
    expect: "fasting glucose 8.1 mmol/L (146 mg/dL) is in the ADA diabetes range and high on Lab Results",
    fixedIn: "Phase 5b",
    fixed: () => sameFinding(hitOf(GLU_MMOL_HIGH, "diabetes"), { slug: "diabetes" }) && labStatus(GLU_MMOL_HIGH, "fasting-glucose") === "high",
    now: () => `${listOf(GLU_MMOL_HIGH)}; ${statuses(GLU_MMOL_HIGH, "fasting-glucose")}`,
    source: "found by this test"
  },
  {
    expect: "the same HbA1c printed twice (5.4 and 7.2) gives the same result in either order",
    fixedIn: "Phase 5b",
    fixed: () => listOf(M + A1C_ORDER.join("\n")) === listOf(M + [...A1C_ORDER].reverse().join("\n")),
    now: () => `5.4 then 7.2: ${listOf(M + A1C_ORDER.join("\n"))}; 7.2 then 5.4: ${listOf(M + [...A1C_ORDER].reverse().join("\n"))}`,
    source: "listed for Phase 5b"
  },
  {
    expect: "'Family history of kidney failure' is a relative's disease, not the patient's: no kidney finding",
    fixedIn: "Phase 5b",
    fixed: () => hitOf(M + "Hemoglobin 14.6 g/dL 13.0 - 17.0\nFamily history of kidney failure (father on haemodialysis).", "kidney-disease") === undefined,
    now: () => listOf(M + "Hemoglobin 14.6 g/dL 13.0 - 17.0\nFamily history of kidney failure (father on haemodialysis)."),
    source: "listed for Phase 5b"
  },
  {
    expect: "'Father had kidney failure on haemodialysis' is a relative's disease: no kidney finding",
    fixedIn: "Phase 5b",
    fixed: () => hitOf(M + "Father had kidney failure on haemodialysis.", "kidney-disease") === undefined,
    now: () => listOf(M + "Father had kidney failure on haemodialysis."),
    source: "found in Phase 5"
  },
  {
    expect: "'to rule out hypothyroidism' with a normal TSH is a question, not a diagnosis: no thyroid finding",
    fixedIn: "Phase 5b",
    fixed: () => hitOf(F + "TSH 2.1 mIU/L 0.4 - 4.0\nClinical details: to rule out hypothyroidism.", "thyroid") === undefined,
    now: () => listOf(F + "TSH 2.1 mIU/L 0.4 - 4.0\nClinical details: to rule out hypothyroidism."),
    source: "listed for Phase 5b"
  },
  {
    expect: "'r/o hypothyroidism' with a normal TSH: no thyroid finding",
    fixedIn: "Phase 5b",
    fixed: () => hitOf(F + "TSH 2.1 mIU/L 0.4 - 4.0\nClinical details: r/o hypothyroidism.", "thyroid") === undefined,
    now: () => listOf(F + "TSH 2.1 mIU/L 0.4 - 4.0\nClinical details: r/o hypothyroidism."),
    source: "listed for Phase 5b"
  },
  {
    expect: "hepatitis serology 'HBsAg: Non Reactive', 'Anti HCV: Non Reactive' is a negative test: no liver finding",
    fixedIn: "Phase 5b",
    fixed: () => hitOf(M + "HBsAg (Hepatitis B surface antigen): Non Reactive\nAnti HCV: Non Reactive", "liver-disease") === undefined,
    now: () => listOf(M + "HBsAg (Hepatitis B surface antigen): Non Reactive\nAnti HCV: Non Reactive"),
    source: "listed for Phase 5b"
  },
  {
    expect: "the sample's WBC 7500 cells/cu.mm in 4000 - 11000 is normal (the unit 'cells/cu.mm' is not recognised as per microlitre)",
    fixedIn: "Phase 5b",
    fixed: () => labStatus(SAMPLE_TEXT, "wbc") === "normal" && bodyMapStatus(SAMPLE_TEXT, "wbc") === "normal",
    now: () => statuses(SAMPLE_TEXT, "wbc"),
    source: "found by this test"
  },
  {
    expect: "Hb 92 g/L (9.2 g/dL) is low on the Body Map, as on Lab Results",
    fixedIn: "Phase 5b",
    fixed: () => bodyMapStatus(HB_GL, "hemoglobin") === "low",
    now: () => statuses(HB_GL, "hemoglobin"),
    source: "found by this test"
  },
  {
    expect: "HbA1c 36 mmol/mol (IFCC, 5.4 %) is normal on Lab Results and the Body Map",
    fixedIn: "Phase 5b",
    fixed: () => labStatus(A1C_IFCC, "hba1c") === "normal" && bodyMapStatus(A1C_IFCC, "hba1c") === "normal",
    now: () => statuses(A1C_IFCC, "hba1c"),
    source: "found by this test"
  },
  {
    expect: "Hb 6.0 mmol/L (9.7 g/dL) is WHO moderate anaemia, low and not critical on Lab Results",
    fixedIn: "Phase 5b",
    fixed: () => hitOf(HB_MMOL, "anemia") !== undefined && labStatus(HB_MMOL, "hemoglobin") === "low" && interpretRow(analyzeReportText(HB_MMOL).labCatalog[0]!, ELEMENTS.get("hemoglobin"), parsePatient(HB_MMOL)).status === "low",
    now: () => `${listOf(HB_MMOL)}; Lab Results ${analyzeReportText(HB_MMOL).labCatalog[0] ? interpretRow(analyzeReportText(HB_MMOL).labCatalog[0]!, ELEMENTS.get("hemoglobin"), parsePatient(HB_MMOL)).status : "not read"}`,
    source: "found by this test"
  },
  {
    expect: "Hb 9.1 with an unknown unit is not graded on the Body Map (Lab Results already drops it)",
    fixedIn: "Phase 5b",
    fixed: () => bodyMapStatus(HB_XYZ, "hemoglobin") === "not read",
    now: () => `Body Map ${bodyMapStatus(HB_XYZ, "hemoglobin")}`,
    source: "found by this test"
  },
  {
    expect: "ALT 56 (7 - 56), AST 48 (8 - 48) and bilirubin 1.2 (0.1 - 1.2), each on the lab's printed upper limit, are normal and raise no liver finding",
    fixedIn: "Phase 5b",
    fixed: () => hitsOf(AT_LIMIT_LFT).length === 0 && ["alt", "ast", "bilirubin"].every((k) => labStatus(AT_LIMIT_LFT, k) === "normal" && bodyMapStatus(AT_LIMIT_LFT, k) === "normal"),
    now: () => `${listOf(AT_LIMIT_LFT)}; ${["alt", "ast", "bilirubin"].map((k) => `${k}: Lab Results ${labStatus(AT_LIMIT_LFT, k)}, Body Map ${bodyMapStatus(AT_LIMIT_LFT, k)}`).join("; ")}`,
    source: "found in Phase 5"
  },
  {
    expect: "creatinine 1.3 on its printed upper limit (0.7 - 1.3) is normal on the Body Map, as on Lab Results",
    fixedIn: "Phase 5b",
    fixed: () => bodyMapStatus(AT_LIMIT_CREAT, "creatinine") === "normal",
    now: () => statuses(AT_LIMIT_CREAT, "creatinine"),
    source: "found in Phase 5"
  }
];

console.log("\n==========================================================");
console.log("  OPEN DEFECTS (the right answer; not counted unless REPORT_OPEN_STRICT=1)");
console.log("==========================================================\n");

const strict = process.env.REPORT_OPEN_STRICT === "1";
let stillOpen = 0;
let nowPass = 0;
for (const d of OPEN) {
  let ok = false;
  try {
    ok = d.fixed();
  } catch {
    ok = false;
  }
  if (d.fixedIn) {
    edge(ok, `fixed in ${d.fixedIn}: ${d.expect}`, ok ? "" : `now: ${d.now()}`);
    continue;
  }
  if (ok) {
    nowPass++;
    console.log(`  NOW PASSES  ${d.expect}\n              (set fixedIn on it, so it is checked from then on)`);
  } else {
    stillOpen++;
    console.log(`  OPEN        ${d.expect}\n              now: ${d.now()}\n              ${d.source}`);
    if (strict) {
      failed++;
      failures.push(`open defect: ${d.expect}`);
    }
  }
}

console.log("\n==========================================================");
console.log(`  RESULTS: ${passed} passed, ${failed} failed`);
console.log(`  OPEN DEFECTS: ${stillOpen} still open, ${nowPass} now pass${strict ? " (strict: open ones counted as failures)" : ""}`);

if (failed > 0) {
  console.log("\n  FAILURES SUMMARY:");
  failures.forEach((f) => console.log(`  ✗  ${f}`));
}

const cats = ["severe", "minor", "average", "sample"] as const;
console.log("\n  REPORTS BY CATEGORY:");
for (const cat of cats) {
  const catTests = REPORTS.filter((t) => t.category === cat);
  const catFailed = failures.filter((f) => catTests.some((t) => f.startsWith(t.file))).length;
  console.log(`    ${cat.padEnd(8)}: ${catTests.length - catFailed}/${catTests.length}`);
}
console.log("==========================================================\n");

process.exit(failed > 0 ? 1 : 0);
