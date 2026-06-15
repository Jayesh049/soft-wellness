/**
 * Report Analyzer Test Suite
 *
 * Tests the report analyzer with 15 synthetic lab reports:
 *   - 5 severe disease reports (diabetes, kidney failure, cirrhosis, heart disease, stroke)
 *   - 5 minor disease reports (prediabetes, stage1 HTN, mild anemia, elevated LDL, thyroid)
 *   - 5 average disease reports (controlled DM, CKD stage 2, NAFLD, moderate HTN, TB recovery)
 *
 * Run: npx tsx tests/test-report-analyzer.ts
 *
 * Each test verifies:
 *   - detectedDiseases contains at least 1 hit
 *   - primaryDisease is set
 *   - organReport has at least 1 organ
 *   - labCatalog has elements parsed
 *   - For severe: primaryDisease.severity is "high" or disease detected matches expected
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeReportText } from "../src/report/analyzeReport.js";

const ROOT = join(import.meta.dirname ?? process.cwd(), "..");
const REPORTS_DIR = join(ROOT, "data", "test-reports");

type TestReport = {
  file: string;
  category: "severe" | "minor" | "average";
  expectedPrimarySlug?: string;
  expectedDiseaseInList?: string;
  minOrganCount?: number;
  minLabElements?: number;
  description: string;
};

const TEST_REPORTS: TestReport[] = [
  // ── SEVERE ───────────────────────────────────────────────────────────────
  {
    file: "severe/severe-diabetes.txt",
    category: "severe",
    expectedPrimarySlug: "diabetes",
    minOrganCount: 3,
    minLabElements: 8,
    description: "Severe T2DM — HbA1c 12.4%, Creatinine 3.2, eGFR 18"
  },
  {
    file: "severe/severe-kidney-failure.txt",
    category: "severe",
    expectedPrimarySlug: "kidney-disease",
    minOrganCount: 2,
    minLabElements: 6,
    description: "ESRD — eGFR 6, Creatinine 8.6, K+ 6.8"
  },
  {
    file: "severe/severe-liver-cirrhosis.txt",
    category: "severe",
    expectedPrimarySlug: "liver-disease",
    minOrganCount: 2,
    minLabElements: 6,
    description: "Decompensated Cirrhosis — Bilirubin 14.8, INR 2.9, Albumin 1.8"
  },
  {
    file: "severe/severe-heart-disease.txt",
    category: "severe",
    expectedPrimarySlug: "heart-disease",
    minOrganCount: 2,
    minLabElements: 5,
    description: "Acute STEMI — Troponin 18,400, LDL 214, BNP 2,840"
  },
  {
    file: "severe/severe-stroke-risk.txt",
    category: "severe",
    expectedDiseaseInList: "stroke",
    minOrganCount: 2,
    minLabElements: 5,
    description: "Very high stroke risk — CHA2DS2-VASc 6, Homocysteine 36.8, prior TIA"
  },

  // ── MINOR ────────────────────────────────────────────────────────────────
  {
    file: "minor/minor-prediabetes.txt",
    category: "minor",
    expectedPrimarySlug: "diabetes",
    minOrganCount: 1,
    minLabElements: 3,
    description: "Prediabetes — HbA1c 6.1%, FBG 108"
  },
  {
    file: "minor/minor-stage1-hypertension.txt",
    category: "minor",
    expectedPrimarySlug: "hypertension",
    minOrganCount: 1,
    minLabElements: 3,
    description: "Stage 1 HTN — BP 137/87, no end-organ damage"
  },
  {
    file: "minor/minor-mild-anemia.txt",
    category: "minor",
    expectedDiseaseInList: "anemia",
    minOrganCount: 1,
    minLabElements: 4,
    description: "Mild IDA — Hb 10.2, Ferritin 6.8, MCV 68"
  },
  {
    file: "minor/minor-elevated-ldl.txt",
    category: "minor",
    expectedDiseaseInList: "heart",
    minOrganCount: 1,
    minLabElements: 3,
    description: "Elevated LDL 162 — borderline ASCVD risk 8.2%"
  },
  {
    file: "minor/minor-thyroid.txt",
    category: "minor",
    expectedDiseaseInList: "thyroid",
    minOrganCount: 1,
    minLabElements: 3,
    description: "Subclinical hypothyroidism — TSH 6.8, Anti-TPO 112"
  },

  // ── AVERAGE ──────────────────────────────────────────────────────────────
  {
    file: "average/average-controlled-diabetes.txt",
    category: "average",
    expectedPrimarySlug: "diabetes",
    minOrganCount: 2,
    minLabElements: 5,
    description: "Controlled T2DM — HbA1c 7.4%, CKD G2, early retinopathy"
  },
  {
    file: "average/average-ckd-stage2.txt",
    category: "average",
    expectedPrimarySlug: "kidney-disease",
    minOrganCount: 2,
    minLabElements: 5,
    description: "CKD Stage 3a — eGFR 44, microalbuminuria 184 mg"
  },
  {
    file: "average/average-nafld.txt",
    category: "average",
    expectedPrimarySlug: "liver-disease",
    minOrganCount: 2,
    minLabElements: 5,
    description: "NAFLD Grade 2 — ALT 82, HOMA-IR 8.9, metabolic syndrome"
  },
  {
    file: "average/average-hypertension.txt",
    category: "average",
    expectedPrimarySlug: "hypertension",
    minOrganCount: 2,
    minLabElements: 4,
    description: "Stage 2 HTN — BP 152/94, LVH, microalbuminuria"
  },
  {
    file: "average/average-tb-recovery.txt",
    category: "average",
    expectedPrimarySlug: "tuberculosis",
    minOrganCount: 1,
    minLabElements: 3,
    description: "TB recovery Month 5 — AFB negative, ESR improving"
  },
];

// ── Test runner ────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
const failures: string[] = [];

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + " ".repeat(n - s.length);
}

console.log("\n══════════════════════════════════════════════════════════");
console.log("  REPORT ANALYZER TEST SUITE — 15 SYNTHETIC REPORTS");
console.log("══════════════════════════════════════════════════════════\n");

let categoryBanner = "";

for (const tc of TEST_REPORTS) {
  const cat = tc.category.toUpperCase();
  if (cat !== categoryBanner) {
    categoryBanner = cat;
    console.log(`  ─── ${cat} REPORTS ──────────────────────────────────`);
  }

  let reportText: string;
  try {
    reportText = readFileSync(join(REPORTS_DIR, tc.file), "utf-8");
  } catch {
    console.log(`  ✗  [MISSING FILE] ${tc.file}`);
    failed++;
    failures.push(`File not found: ${tc.file}`);
    continue;
  }

  let analysis: Awaited<ReturnType<typeof analyzeReportText>>;
  try {
    analysis = await analyzeReportText(reportText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`  ✗  ${tc.file}\n     ERROR: ${msg}`);
    failed++;
    failures.push(`${tc.file}: ${msg}`);
    continue;
  }

  const testFailures: string[] = [];

  // Check: at least 1 disease detected
  if (!analysis.detectedDiseases || analysis.detectedDiseases.length === 0) {
    testFailures.push("No diseases detected");
  }

  // Check: primary disease set
  if (!analysis.primaryDisease) {
    testFailures.push("primaryDisease is null");
  }

  // Check: expected primary slug
  if (tc.expectedPrimarySlug && analysis.primaryDisease) {
    if (!analysis.primaryDisease.slug.includes(tc.expectedPrimarySlug) &&
        !analysis.primaryDisease.name.toLowerCase().includes(tc.expectedPrimarySlug.replace("-", " "))) {
      testFailures.push(`Expected primary slug to include "${tc.expectedPrimarySlug}", got "${analysis.primaryDisease.slug}"`);
    }
  }

  // Check: expected disease in list
  if (tc.expectedDiseaseInList) {
    const found = analysis.detectedDiseases.some(
      (d) => d.slug.includes(tc.expectedDiseaseInList!) || d.name.toLowerCase().includes(tc.expectedDiseaseInList!)
    );
    if (!found) {
      testFailures.push(`Expected "${tc.expectedDiseaseInList}" in detected diseases`);
    }
  }

  // Check: organ report
  const organCount = Object.keys(analysis.organReport ?? {}).length;
  if (tc.minOrganCount && organCount < tc.minOrganCount) {
    testFailures.push(`Expected ≥${tc.minOrganCount} organs, got ${organCount}`);
  }

  // Check: lab elements parsed
  const labCount = analysis.labCatalog?.length ?? 0;
  if (tc.minLabElements && labCount < tc.minLabElements) {
    testFailures.push(`Expected ≥${tc.minLabElements} lab elements, got ${labCount}`);
  }

  const ok = testFailures.length === 0;
  if (ok) {
    passed++;
    const diseaseStr = analysis.primaryDisease
      ? `primary=${analysis.primaryDisease.slug}`
      : `diseases=${analysis.detectedDiseases.length}`;
    console.log(`  ✓  ${pad(tc.file.split("/")[1] ?? tc.file, 36)} | ${diseaseStr} | organs=${organCount} | labs=${labCount}`);
  } else {
    failed++;
    console.log(`  ✗  ${tc.file}`);
    testFailures.forEach((f) => console.log(`     ⚠  ${f}`));
    failures.push(`${tc.file}: ${testFailures.join("; ")}`);
  }
  console.log(`     ${tc.description}`);
  console.log();
}

console.log("══════════════════════════════════════════════════════════");
console.log(`  RESULTS: ${passed} / ${TEST_REPORTS.length} passed, ${failed} failed`);

if (failed > 0) {
  console.log("\n  FAILURES SUMMARY:");
  failures.forEach((f) => console.log(`  ✗  ${f}`));
}

// Summary table by category
const cats = ["severe", "minor", "average"] as const;
console.log("\n  BY CATEGORY:");
for (const cat of cats) {
  const catTests = TEST_REPORTS.filter((t) => t.category === cat);
  const catFailed = failures.filter((f) => catTests.some((t) => f.startsWith(t.file))).length;
  const catPassed = catTests.length - catFailed;
  console.log(`    ${cat.padEnd(8)}: ${catPassed}/${catTests.length}`);
}

console.log("══════════════════════════════════════════════════════════\n");

if (failed > 0) process.exit(1);
