/**
 * Reference-range KB checks:
 *  1. every range + variant carries a source (provenance is mandatory)
 *  2. no duplicate keys
 *  3. bands tile the line (no gaps/overlaps at boundaries)
 *  4. report.pdf's own values classify to the band a clinician expects
 */
import {
  REFERENCE_RANGES,
  referenceForKey,
  resolveBands,
  classifyValue,
  type RefStatus
} from "../src/report/referenceRanges.js";

let failures = 0;
function check(name: string, cond: boolean, detail = "") {
  if (!cond) {
    failures++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  } else {
    console.log(`  ✓ ${name}`);
  }
}

// 1 + 2 — provenance + unique keys
const keys = new Set<string>();
for (const r of REFERENCE_RANGES) {
  check(`source: ${r.key}`, !!r.source?.org, "missing source.org");
  check(`unique: ${r.key}`, !keys.has(r.key), "duplicate key");
  keys.add(r.key);
  for (const v of r.variants ?? []) {
    check(`variant source: ${r.key}`, !!v.source?.org, "variant missing source");
  }
  // 3 — bands ordered & contiguous
  const bs = r.bands;
  for (let i = 1; i < bs.length; i++) {
    const prevMax = bs[i - 1]!.max;
    const curMin = bs[i]!.min;
    check(`contiguous: ${r.key}[${i}]`, prevMax !== undefined && curMin !== undefined && prevMax === curMin, `${prevMax} vs ${curMin}`);
  }
}

// 4 — report.pdf values → expected band status
const cases: Array<[string, number, RefStatus, string?]> = [
  ["hemoglobin", 12.3, "low"],            // 13.0-17.0 → low
  ["mcv", 81.4, "low"],                    // 83-101 → low
  ["mch", 26.8, "low"],                    // 27-32 → low
  ["rdw-cv", 16.4, "high"],                // 11.5-14 → high
  ["hba1c", 5.2, "normal"],                // ≤5.6 → normal
  ["fasting-glucose", 88, "normal"],       // 70-99 → normal
  ["ldl", 104, "borderline", "Above desirable"],
  ["total-cholesterol", 181, "normal"],    // <200 → desirable
  ["triglycerides", 111, "normal"],        // <150 → normal
  ["hdl", 55, "normal"],                   // ≥40 → protective
  ["albumin", 4.84, "high"],               // 3.2-4.8 → high
  ["vitamin-d", 4.2, "low", "Deficiency"],
  ["vitamin-b12", 207, "low"],             // 211-911 → low
  ["folate", 8.81, "normal"],              // ≥5.38 → normal
  ["creatinine", 0.77, "normal"],
  ["uric-acid", 6.2, "normal"],
  ["sodium", 136, "normal"],
  ["testosterone", 742.09, "normal"],
  ["tsh", 2.954, "normal"],
  ["iron-serum", 65, "normal"],
  ["urine-pus-cells", 10.8, "high"]        // ≤5 → high
];

for (const [key, value, expected, expectLabel] of cases) {
  const r = referenceForKey(key);
  if (!r) {
    check(`case ${key}`, false, "no range");
    continue;
  }
  const { bands } = resolveBands(r, { sex: "M", age: 25 });
  const band = classifyValue(value, bands);
  check(
    `classify ${key}=${value} → ${expected}`,
    band?.status === expected && (!expectLabel || band?.label === expectLabel),
    `got ${band?.status} (${band?.label})`
  );
}

// 5. No impossible band: a range that starts at 0 (ESR 0 to 10, AST 0 to 34)
// used to get a "Low" band below 0, which the reference library showed as
// "Low: below 0". No band may end at or below 0 with nothing under it.
const belowZero = (bands: Array<{ min?: number; max?: number }>) => bands.some((b) => b.min === undefined && b.max !== undefined && b.max <= 0);
for (const r of REFERENCE_RANGES) {
  check(`no band below 0: ${r.key}`, !belowZero(r.bands), JSON.stringify(r.bands[0]));
  for (const v of r.variants ?? []) check(`no band below 0: ${r.key} variant`, !belowZero(v.bands), JSON.stringify(v.bands[0]));
}
for (const [key, value, expected] of [
  ["esr", 0, "normal"],
  ["esr", 10, "normal"],
  ["esr", 25, "high"],
  ["ast", 0, "normal"],
  ["basophils", 0, "normal"],
  ["crp", 5, "high"]
] as const) {
  const band = classifyValue(value, referenceForKey(key)!.bands);
  check(`a zero-based range still grades: ${key}=${value} → ${expected}`, band?.status === expected, `got ${band?.status}`);
}

console.log(`\nreference-range KB: ${REFERENCE_RANGES.length} elements`);
console.log(failures === 0 ? "REFERENCE-RANGE TESTS PASS" : `REFERENCE-RANGE TESTS FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
