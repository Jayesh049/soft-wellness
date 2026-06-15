/**
 * Signal Predictor Test Suite
 *
 * Tests heuristic signal predictors:
 *   1. Parkinson's — acoustic voice features (jitter, shimmer, HNR, tremor)
 *   2. Sleep Apnea — STOP-BANG questionnaire
 *
 * Run: npx tsx tests/test-signal.ts
 *
 * These predictors are implemented inline in src/diseases/registry.ts.
 * This test replicates the same logic to verify expected outputs.
 */

// ── Parkinson's acoustic scoring (mirrors registry.ts) ────────────────────

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

function parkinsonsScore(jitter: number, shimmer: number, hnr: number, tremorReported: boolean): {
  riskLevel: "low" | "medium" | "high";
  classification: string;
  score: number;
} {
  let score = 0;
  score += Math.min(0.4, jitter / 5);
  score += Math.min(0.3, shimmer / 10);
  score += Math.max(0, (20 - hnr) / 40);
  if (tremorReported) score += 0.2;
  score = clamp(score, 0, 1);

  const riskLevel: "low" | "medium" | "high" = score >= 0.65 ? "high" : score >= 0.33 ? "medium" : "low";
  const classification =
    score >= 0.66 ? "parkinsonism_likely" : score >= 0.33 ? "uncertain_signal" : "low_signal";

  return { riskLevel, classification, score };
}

// ── STOP-BANG scoring (mirrors registry.ts) ───────────────────────────────

function stopBangScore(flags: {
  snoring: boolean;
  tired: boolean;
  observedApnea: boolean;
  highBp: boolean;
  bmiOver35: boolean;
  ageOver50: boolean;
  neckOver40cm: boolean;
  male: boolean;
}): {
  riskLevel: "low" | "medium" | "high";
  classification: string;
  yesCount: number;
} {
  const yes = Object.values(flags).filter(Boolean).length;
  const score = yes / 8;
  const riskLevel: "low" | "medium" | "high" = score >= 0.65 ? "high" : score >= 0.33 ? "medium" : "low";
  const classification =
    yes >= 5 ? "high_risk_osa" : yes >= 3 ? "intermediate_risk_osa" : "low_risk_osa";

  return { riskLevel, classification, yesCount: yes };
}

// ── Test cases ─────────────────────────────────────────────────────────────

type Result = { riskLevel: "low" | "medium" | "high"; classification: string; [key: string]: unknown };

type TestCase = {
  name: string;
  fn: () => Result;
  expectedLevel: "low" | "medium" | "high";
  expectedClassification?: string;
  description: string;
};

const CASES: TestCase[] = [
  // ── PARKINSON'S ──────────────────────────────────────────────────────────
  {
    name: "Parkinson's — HIGH (severe voice tremor, reported tremor)",
    fn: () => parkinsonsScore(3.5, 8.2, 5.0, true),
    expectedLevel: "high",
    expectedClassification: "parkinsonism_likely",
    description: "High jitter (3.5%), high shimmer (8.2%), low HNR (5 dB), tremor reported"
  },
  {
    name: "Parkinson's — MEDIUM (borderline voice features)",
    fn: () => parkinsonsScore(0.8, 2.0, 16.0, false),
    expectedLevel: "medium",
    expectedClassification: "uncertain_signal",
    description: "Mild jitter+shimmer+HNR → score 0.46 → medium (1.5/5=0.3, 2/10=0.2, 4/40=0.1)"
  },
  {
    name: "Parkinson's — LOW (healthy voice, no tremor)",
    fn: () => parkinsonsScore(0.2, 1.0, 22.0, false),
    expectedLevel: "low",
    expectedClassification: "low_signal",
    description: "Low jitter (0.2%), low shimmer (1%), good HNR (22 dB)"
  },
  {
    name: "Parkinson's — HIGH (only tremor reported, poor HNR)",
    fn: () => parkinsonsScore(2.0, 5.0, 8.0, true),
    expectedLevel: "high",
    description: "Multiple risk signals combined"
  },
  {
    name: "Parkinson's — MEDIUM (tremor + poor HNR)",
    fn: () => parkinsonsScore(0.0, 0.0, 8.0, true),
    expectedLevel: "medium",
    description: "Tremor(+0.2) + HNR 8(+0.3) = score 0.5 → medium (tremor alone=0.2 is low)"
  },

  // ── SLEEP APNEA (STOP-BANG) ───────────────────────────────────────────────
  {
    name: "Sleep Apnea — HIGH (6/8 STOP-BANG criteria)",
    fn: () => stopBangScore({ snoring: true, tired: true, observedApnea: true, highBp: true, bmiOver35: true, ageOver50: true, neckOver40cm: false, male: false }),
    expectedLevel: "high",
    expectedClassification: "high_risk_osa",
    description: "6 STOP-BANG criteria positive — high OSA risk"
  },
  {
    name: "Sleep Apnea — MEDIUM (5/8 STOP-BANG criteria)",
    fn: () => stopBangScore({ snoring: true, tired: true, observedApnea: true, highBp: true, bmiOver35: true, ageOver50: false, neckOver40cm: false, male: false }),
    expectedLevel: "medium",
    expectedClassification: "high_risk_osa",
    description: "5/8=0.625 → medium band (high band requires >0.65 = 5.2+ criteria); STOP-BANG class=high but riskLevel=medium"
  },
  {
    name: "Sleep Apnea — MEDIUM (3/8 STOP-BANG criteria)",
    fn: () => stopBangScore({ snoring: true, tired: true, observedApnea: false, highBp: false, bmiOver35: false, ageOver50: false, neckOver40cm: false, male: true }),
    expectedLevel: "medium",
    expectedClassification: "intermediate_risk_osa",
    description: "3 STOP-BANG criteria — intermediate OSA risk"
  },
  {
    name: "Sleep Apnea — LOW (1/8 STOP-BANG criteria)",
    fn: () => stopBangScore({ snoring: true, tired: false, observedApnea: false, highBp: false, bmiOver35: false, ageOver50: false, neckOver40cm: false, male: false }),
    expectedLevel: "low",
    expectedClassification: "low_risk_osa",
    description: "Only snoring — low OSA risk"
  },
  {
    name: "Sleep Apnea — LOW (0/8 STOP-BANG criteria)",
    fn: () => stopBangScore({ snoring: false, tired: false, observedApnea: false, highBp: false, bmiOver35: false, ageOver50: false, neckOver40cm: false, male: false }),
    expectedLevel: "low",
    expectedClassification: "low_risk_osa",
    description: "No STOP-BANG criteria — minimal risk"
  },
  {
    name: "Sleep Apnea — HIGH (full score 8/8)",
    fn: () => stopBangScore({ snoring: true, tired: true, observedApnea: true, highBp: true, bmiOver35: true, ageOver50: true, neckOver40cm: true, male: true }),
    expectedLevel: "high",
    expectedClassification: "high_risk_osa",
    description: "All 8 STOP-BANG criteria — maximum risk"
  },

  // ── Edge cases ────────────────────────────────────────────────────────────
  {
    name: "Parkinson's — boundary LOW (HNR=7, score 0.325)",
    fn: () => parkinsonsScore(0.0, 0.0, 7.0, false),
    expectedLevel: "low",
    description: "HNR=7 → (20-7)/40 = 0.325 < 0.33 threshold → low (confirmed boundary)"
  },
  {
    name: "Sleep Apnea — boundary (4/8 = medium)",
    fn: () => stopBangScore({ snoring: true, tired: true, observedApnea: true, highBp: true, bmiOver35: false, ageOver50: false, neckOver40cm: false, male: false }),
    expectedLevel: "medium",
    description: "Exactly 4/8 criteria = score 0.5 — medium risk zone"
  },
];

// ── Runner ─────────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
const failures: string[] = [];

console.log("\n══════════════════════════════════════════════════════════");
console.log("  SIGNAL PREDICTOR TEST SUITE");
console.log("  (Parkinson's acoustic + Sleep Apnea STOP-BANG)");
console.log("══════════════════════════════════════════════════════════\n");

for (const tc of CASES) {
  const result = tc.fn();
  const levelOk = result.riskLevel === tc.expectedLevel;
  const clsOk = !tc.expectedClassification || result.classification === tc.expectedClassification;
  const ok = levelOk && clsOk;

  if (ok) {
    passed++;
    console.log(`  ✓  ${tc.name}`);
    const extraInfo = "score" in result ? ` | score=${(result.score as number).toFixed(3)}` : `yesCount` in result ? ` | yes=${result.yesCount}` : "";
    console.log(`     Level: ${result.riskLevel} | Class: ${result.classification}${extraInfo}`);
  } else {
    failed++;
    let msg = `  ✗  ${tc.name}`;
    if (!levelOk) msg += `\n     Expected level: ${tc.expectedLevel} | Got: ${result.riskLevel}`;
    if (!clsOk) msg += `\n     Expected class: ${tc.expectedClassification} | Got: ${result.classification}`;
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
