/**
 * The plain-English word swaps in src/api/simplePatientExplain.ts must never
 * change a medical meaning.
 *   npx tsx tests/test-simple-patient-explain.ts
 *
 * The module is not used by any route today; this keeps it safe if it is wired
 * up again. Swapping "malignant" for "cancer" turned "malignant hypertension"
 * into a cancer, "benign" for "not cancer" garbled "benign prostatic
 * hyperplasia", "infarction" for "heart attack" turned a stroke ("cerebral
 * infarction") into a heart attack, and "tomography" for "CT scan" renamed PET
 * and OCT scans.
 */
import { buildSimplePatientPlain } from "../src/api/simplePatientExplain.js";
import type { DynamicWebRagResult } from "../src/rag/dynamicWebRag.js";

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    process.stdout.write(`  ✓ ${name}\n`);
  } else {
    fail++;
    process.stdout.write(`  ✗ ${name}${detail ? `: ${detail}` : ""}\n`);
  }
}

function explain(content: string): string {
  const rag: DynamicWebRagResult = {
    slug: "test",
    question: "test",
    embeddingProvider: "local",
    webSource: "wikipedia",
    indexedChunks: 1,
    refreshed: false,
    topMatches: [{ id: "1", score: 1, content, meta: null, createdAt: "2026-01-01T00:00:00.000Z" }],
    answerPreview: content
  };
  return buildSimplePatientPlain({ rag, requestedLanguage: "en", hasPdfExcerpt: false, hasImageAttachment: false });
}

process.stdout.write("\nWords whose plain form changes the meaning stay as written\n");
const kept: Array<[string, RegExp]> = [
  ["Malignant hypertension is a medical emergency.", /malignant high blood pressure/i],
  ["Benign prostatic hyperplasia is common in older men.", /benign prostatic hyperplasia/i],
  ["A neoplasm was found.", /a neoplasm was found/i],
  ["No sign of malignancy.", /no sign of malignancy/i],
  ["Cerebral infarction was seen on the scan.", /cerebral infarction/i],
  ["Positron emission tomography was normal.", /positron emission tomography/i]
];
for (const [input, expected] of kept) {
  const out = explain(input);
  check(`"${input}" keeps its meaning`, expected.test(out), out.split("\n").find((l) => l.includes("Point 1")) ?? "");
  check(`"${input}" never says "cancer" or "heart attack"`, !/\bcancer\b|heart attack|not cancer|ct scan/i.test(out));
}

process.stdout.write("\nSwaps that keep the meaning still apply\n");
const swapped: Array<[string, RegExp]> = [
  ["Hypertension and edema were noted.", /high blood pressure and swelling/i],
  ["Dyspnea on exertion.", /shortness of breath on exertion/i],
  ["The radiograph was clear.", /the X-ray was clear/i]
];
for (const [input, expected] of swapped) {
  const out = explain(input);
  check(`"${input}" is simplified`, expected.test(out), out.split("\n").find((l) => l.includes("Point 1")) ?? "");
}

process.stdout.write(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
