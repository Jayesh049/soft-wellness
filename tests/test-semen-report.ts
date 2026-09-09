/**
 * Gold-fixture regression test — a real, OCR-scanned semen analysis.
 *   npm run test:semen
 *
 * Why this fixture exists: the synthetic corpus (data/report-corpus, 10k cases)
 * scores 100% on semen extraction, yet this real report failed badly, because
 * every synthetic case is clean machine-generated text. A scanned report brings
 * problems the generator never produced:
 *
 *   "Sperm Concentration( Million/mi) 4.0 Million/ml L — __>16 million/ml"
 *   "Total Sperm Count (Million) 15.2 million | >39%/ejaculate"
 *   "Total Motility (PR-NP) 34% | 8 >42%"
 *   "Hospital Secor 119,Noida- 201305, UP. India ..."
 *
 * i.e. table borders leaking into cells, the result value merged into the
 * reference column, a wrong unit ("%" where "million" belongs), and a footer
 * address that parses as a lab row with a 119–201305 "range".
 *
 * The fixture is the real OCR output with patient/partner/physician names and
 * the UHID replaced — the broken table layout is preserved exactly, since that
 * is what is under test.
 *
 * Ground truth is the report's own printed values, and the andrologist's
 * comment on it ("Severe oligo, Astheno, Teratozoospermia") is what the graded
 * bands are checked against.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseLabTableRows } from "../src/report/parseLabTableRows.js";
import { buildLabCatalog } from "../src/report/buildLabCatalog.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";

const text = readFileSync(join(process.cwd(), "data", "report-gold", "semen-ocr-scanned.txt"), "utf-8");

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    process.stdout.write(`  ✓ ${name}\n`);
  } else {
    fail++;
    process.stdout.write(`  ✗ ${name}${detail ? ` — ${detail}` : ""}\n`);
  }
}

const rows = parseLabTableRows(text);
const analysis = analyzeElementsDeterministic(buildLabCatalog(text), {});
const byKey = new Map(analysis.map((a) => [a.elementKey, a]));

process.stdout.write("\nJunk rows must not become lab results\n");
check(
  "the footer address is not a lab row",
  !rows.some((r) => /hospital|secor|noida/i.test(r.testName)),
  rows.filter((r) => /hospital|secor|noida/i.test(r.testName)).map((r) => r.testName).join(", ")
);
check(
  "the 'Reference values:' heading is not a lab row",
  !rows.some((r) => /reference value/i.test(r.testName))
);
check("no row carries an implausible range (>1000x span)", !rows.some((r) => r.refLow && r.refHigh && r.refHigh / r.refLow > 1000));

process.stdout.write("\nEvery printed marker is recognised\n");
const expected: Array<[string, number, string]> = [
  ["sperm-concentration", 4, "Million/ml"],
  ["total-sperm-count", 15.2, "million"],
  ["total-motility", 34, "%"],
  ["progressive-motility", 9, "%"],
  ["non-motile", 66, "%"]
];
for (const [key, value, unit] of expected) {
  const a = byKey.get(key);
  check(`${key} recognised`, Boolean(a), "not matched to any element");
  if (a) {
    check(`${key} value = ${value}`, a.measuredValue === value, `got ${a.measuredValue}`);
    check(`${key} unit ≈ ${unit}`, (a.measuredUnit ?? "").toLowerCase() === unit.toLowerCase(), `got ${a.measuredUnit}`);
  }
}

process.stdout.write("\nStatus correctness\n");
// The bug this replaces: Non-Motile Sperm was badged "Out Of Range" (and counted
// as an issue) purely because it has no reference range at all.
const nonMotile = byKey.get("non-motile");
check("Non-Motile Sperm is informational, not abnormal", nonMotile?.status === "informational", `got ${nonMotile?.status}`);
const issues = analysis.filter((a) => a.status === "low" || a.status === "high" || a.status === "abnormal");
check("exactly 4 real issues (not 4 with a bogus one included)", issues.length === 4, `got ${issues.length}: ${issues.map((a) => a.elementName).join(", ")}`);
check("all four issues are 'low' (semen params are higher-is-better)", issues.every((a) => a.status === "low"));

process.stdout.write("\nGraded bands match the andrologist's own comment\n");
// Report comment: "Severe oligo, Astheno, Teratozoospermia".
check("Sperm Concentration 4 → Severe (severe oligozoospermia)", byKey.get("sperm-concentration")?.band === "Severe", `got ${byKey.get("sperm-concentration")?.band}`);
check("Progressive Motility 9% → Severe (severe asthenozoospermia)", byKey.get("progressive-motility")?.band === "Severe", `got ${byKey.get("progressive-motility")?.band}`);
check("Total Motility 34% → Low (not Severe)", byKey.get("total-motility")?.band === "Low", `got ${byKey.get("total-motility")?.band}`);
check("Total Sperm Count 15.2 → Low", byKey.get("total-sperm-count")?.band === "Low", `got ${byKey.get("total-sperm-count")?.band}`);

process.stdout.write("\nReference range shown to the user is clean\n");
for (const key of ["sperm-concentration", "total-sperm-count", "total-motility", "progressive-motility"]) {
  const t = byKey.get(key)?.referenceText ?? "";
  check(`${key}: range has no OCR debris`, !/[|_]/.test(t), `got "${t}"`);
  check(`${key}: range is not the measured value`, !t.startsWith(String(byKey.get(key)?.measuredValue)), `got "${t}"`);
}
check(
  "Total Sperm Count range uses 'million', not the OCR's '%'",
  /million/i.test(byKey.get("total-sperm-count")?.referenceText ?? "") &&
    !/%/.test(byKey.get("total-sperm-count")?.referenceText ?? ""),
  `got "${byKey.get("total-sperm-count")?.referenceText}"`
);

process.stdout.write("\nVerdicts are sourced\n");
check(
  "every flagged semen marker cites WHO",
  issues.every((a) => /who/i.test(a.rangeSource?.org ?? "")),
  issues.map((a) => `${a.elementKey}=${a.rangeSource?.org ?? "none"}`).join(", ")
);

process.stdout.write(`\n${fail === 0 ? "ALL PASS" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
