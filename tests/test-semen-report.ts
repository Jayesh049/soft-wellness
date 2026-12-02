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
import { inferReproductiveFindings } from "../src/report/inferReproductiveFindings.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";
import { analyzeReportText } from "../src/report/analyzeReport.js";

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

process.stdout.write("\nMacroscopy values are paired with their labels\n");
// The scan prints "Liquefaction Time: ~~ pH: Abstinence (Day):" over "30 min 7.5 3 Days",
// and "Volume:" over a "Reference values" line and "30 min 3.8ml".
const volume = byKey.get("semen-volume");
check("semen volume 3.8 mL captured", volume?.measuredValue === 3.8 && /^ml$/i.test(volume?.measuredUnit ?? ""), `got ${volume?.measuredValue} ${volume?.measuredUnit}`);
check("semen volume is within the printed 1.4 to 5.5 mL", volume?.status === "normal", `got ${volume?.status}`);
const ph = byKey.get("semen-ph");
check("semen pH 7.5 captured", ph?.measuredValue === 7.5, `got ${ph?.measuredValue}`);
check("semen pH 7.5 is normal", ph?.status === "normal", `got ${ph?.status}`);
check("no row is named after the '30 min' time column", !rows.some((r) => /^\d+\s*min/i.test(r.testName)), rows.map((r) => r.testName).join(", "));
const liquefaction = rows.find((r) => r.testName === "Liquefaction Time");
check("liquefaction time 30 min read", liquefaction?.value === 30 && liquefaction?.unit === "min", `got ${liquefaction?.value} ${liquefaction?.unit}`);
const abstinence = rows.find((r) => r.testName === "Abstinence");
check("abstinence 3 days read", abstinence?.value === 3 && abstinence?.unit === "days", `got ${abstinence?.value} ${abstinence?.unit}`);

process.stdout.write("\nMorphology is never invented\n");
// The scan lost the morphology number ("Morphology (% Normal) | Hd ] >4% (Normal forms)");
// the printed limit 4 must not become the result.
check("no morphology value is reported", !byKey.has("sperm-morphology"), `got ${byKey.get("sperm-morphology")?.measuredValue}`);
const findings = inferReproductiveFindings(buildLabCatalog(text), text);
const fkeys = new Set(findings.map((f) => f.key));
const unread = findings.find((f) => f.key === "morphology-unread");
check("an info item says morphology could not be read", unread?.severity === "info" && /could not be read/i.test(unread.detail), JSON.stringify(unread));

process.stdout.write("\nNamed findings match the andrologist's comment\n");
const oligo = findings.find((f) => f.key === "oligozoospermia");
check("Severe Oligozoospermia (concentration 4 million/mL)", oligo?.label === "Severe Oligozoospermia", `got ${oligo?.label}`);
check("Asthenozoospermia", fkeys.has("asthenozoospermia"));
const terato = findings.find((f) => f.key === "teratozoospermia");
check("Teratozoospermia, as stated in the report", terato?.detail === "Stated in the report.", `got ${terato?.detail}`);
check("Pyospermia", findings.some((f) => /pyospermia/i.test(f.label)));
check("OAT from two measured parts and one stated part", fkeys.has("oat"));
check("no hypospermia at 3.8 mL", !fkeys.has("hypospermia"));

process.stdout.write("\nA semen analysis is recognised as a medical report\n");
const notes = analyzeReportText(text).notes;
check("no 'may not be a medical report' warning", !notes.some((n) => /may not be a medical report/i.test(n)), notes.join(" | "));

process.stdout.write("\nThe fixture is de-identified\n");
const dates = text.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) ?? [];
check("the only date is the placeholder 01/01/2026", dates.length > 0 && dates.every((d) => d === "01/01/2026"), dates.join(", "));
check("patient, partner and physician names are placeholders", /\[PATIENT NAME\]/.test(text) && /\[PARTNER NAME\]/.test(text) && /\[PHYSICIAN\]/.test(text));

process.stdout.write("\nEdge cases\n");
const pairRows = (t: string) => parseLabTableRows(t);
// Urine reports print pH too: without liquefaction or abstinence on the label row, no semen pH.
const urine = "Urine Routine\nColour: Appearance: pH:\nPale yellow Clear 6.0\nSpecific Gravity 1.015 1.005 - 1.030";
check("a urine pH label row gives no semen pH", !buildLabCatalog(urine).some((r) => r.elementKey === "semen-ph"));
check("a urine pH label row gives no pH row", !pairRows(urine).some((r) => r.testName === "pH"));
const misread = "Liquefaction Time: pH: Abstinence (Day):\n30 min 75 3 Days";
check("an off-scale pH (75, OCR lost the point) is not reported", !pairRows(misread).some((r) => r.testName === "pH"));
check("liquefaction and abstinence still read beside a misread pH", pairRows(misread).filter((r) => r.testName !== "pH").length === 2);
const twoBare = "Liquefaction Time: pH: Abstinence (Day):\n30 min 7.5 6";
check("two possible pH numbers: neither is chosen", !pairRows(twoBare).some((r) => r.testName === "pH"));
const clock = "Collection Time: Liquefaction Time: pH:\n10:30am 30 min 7.4";
const clockRows = pairRows(clock);
check("a clock time is not read as a value", clockRows.find((r) => r.testName === "pH")?.value === 7.4 && clockRows.find((r) => r.testName === "Liquefaction Time")?.value === 30, JSON.stringify(clockRows.map((r) => [r.testName, r.value])));
const noVolume = "Volume:\nReference values: 1.4ml to 5.5ml\n30 min";
check("a volume label without an mL number gives no volume", !pairRows(noVolume).some((r) => r.testName === "Volume"));
const spaced = "Volume:\n3.8 mL.";
check("a volume printed '3.8 mL.' is read", pairRows(spaced).find((r) => r.testName === "Volume")?.value === 3.8);
const readable = text.replace("Morphology (% Normal) | Hd ] >4% (Normal forms)", "Morphology (% Normal) 3 % >4% (Normal forms)");
const readableFindings = inferReproductiveFindings(buildLabCatalog(readable), readable);
check("a readable morphology of 3% is used and not marked unread", buildLabCatalog(readable).some((r) => r.elementKey === "sperm-morphology" && r.value === 3) && !readableFindings.some((f) => f.key === "morphology-unread"));
const female = "AMH 2.1 ng/mL 1.0 - 4.0\nHistory: oligomenorrhoea. Past teratoma excised.";
const femaleFindings = inferReproductiveFindings(buildLabCatalog(female), female);
check("'oligomenorrhoea' and 'teratoma' are not semen findings", !femaleFindings.some((f) => /zoospermia|oat/i.test(f.key)), femaleFindings.map((f) => f.key).join(", "));
const pcos = "LH 14.2 mIU/mL 2.4 - 12.6\nImpression: PCOS with oligo/anovulation; oligo-ovulation noted.";
const pcosFindings = inferReproductiveFindings(buildLabCatalog(pcos), pcos);
check("'oligo' on a non-semen report is not oligozoospermia", !pcosFindings.some((f) => f.key === "oligozoospermia"), pcosFindings.map((f) => f.key).join(", "));
const fullWord = "Impression: Oligozoospermia.";
check("the full word is read on any report", inferReproductiveFindings([], fullWord).some((f) => f.key === "oligozoospermia"));
const cbc = `${text}\nRBC Morphology: Normocytic normochromic`;
check("an RBC morphology line alone does not make morphology readable", inferReproductiveFindings(buildLabCatalog(cbc), cbc).some((f) => f.key === "morphology-unread"));
const bloodOnly = "Haemoglobin 13.5 g/dL 13.0 - 17.0\nRBC Morphology: Normocytic normochromic";
check("a blood count with RBC morphology gets no semen morphology note", !inferReproductiveFindings(buildLabCatalog(bloodOnly), bloodOnly).some((f) => f.key === "morphology-unread"));

process.stdout.write("\nSemen layouts and units (track R)\n");
{
  const head = "SEMEN ANALYSIS (synthetic)\nAge: 31 Years  Sex: Male\n";
  const rowOf = (line: string, key: string) => buildLabCatalog(head + line).find((r) => r.elementKey === key);
  const statusOf = (line: string, key: string) => analyzeElementsDeterministic(buildLabCatalog(head + line), { sex: "M", age: 31 }).find((a) => a.elementKey === key);
  const perMl: Array<[string, number]> = [
    ["Sperm Concentration (Million/ml): 6.6", 6.6],
    ["Sperm Concentration 6.6 Million/ml >16", 6.6],
    ["Sperm Concentration 6.6 /ml >16 million/ml", 6.6],
    ["Sperm concentration: 6.6 x10^6/mL (>=16)", 6.6],
    ["Sperm Concentration 12 10^6/ml >16", 12]
  ];
  for (const [line, value] of perMl) {
    const r = rowOf(line, "sperm-concentration");
    check(`"${line}" is a concentration of ${value} million/mL`, r?.value === value && r.unit === "million/mL", JSON.stringify(r));
  }
  const count = rowOf("Sperm Count 6.6 million/ ml 16 - 200", "sperm-concentration");
  check("a sperm count per millilitre is the concentration, not the total count", count?.value === 6.6 && count.unit === "million/mL" && !rowOf("Sperm Count 6.6 million/ ml 16 - 200", "total-sperm-count"), JSON.stringify(count));
  check("a total sperm count in million stays the total count", rowOf("Total Sperm Count 18.5 million >39", "total-sperm-count")?.value === 18.5);
  check("'pH 8 7.2-7.8' in a semen analysis is the semen pH, high", statusOf("pH 8 7.2-7.8", "semen-ph")?.status === "high");
  check("'Semen pH: 8.0' with no range printed is still read", rowOf("Semen pH: 8.0", "semen-ph")?.value === 8);
  // The PDF of the user's layout wraps the printed range onto the next line.
  const wrapped = "Semen Volume: \t2.8 ml \t[NORMAL] \tNormal: 1.4-\n5.5 ml\nSemen pH: \t8.0 \t[HIGH] \tNormal: 7.2-\n7.8";
  const ph = statusOf(wrapped, "semen-ph");
  check("a range wrapped onto the next line is read: Semen pH 8.0 against 7.2-7.8 is high", ph?.status === "high" && ph.measuredValue === 8, JSON.stringify(ph));
  const vol = rowOf(wrapped, "semen-volume");
  check("and the semen volume keeps its printed 1.4-5.5", vol?.refLow === 1.4 && vol.refHigh === 5.5, JSON.stringify(vol));
  check("sperm vitality 49 % against 54 is a panel result, low", statusOf("Sperm Vitality: 49 % [LOW] Normal: >=54 %", "sperm-vitality")?.status === "low");
  check("a semen report's pus cells per field are not a urine result", !buildLabCatalog(head + "Pus Cells: 2-4 /hpf\nNon Motile: 38 %").some((r) => r.elementKey?.startsWith("urine-")));
}

process.stdout.write("\nOCR misreads of HbA1c\n");
for (const name of ["HbAlc", "HbA lc", "HbA1c"]) {
  const t = `${name} 6.1 % 4.0 - 5.6`;
  const hit = buildLabCatalog(t).find((r) => r.elementKey === "hba1c");
  check(`"${name}" is read as HbA1c`, hit?.value === 6.1, JSON.stringify(buildLabCatalog(t).map((r) => [r.testName, r.elementKey, r.value])));
  check(`"${name}" is not read as haemoglobin`, !buildLabCatalog(t).some((r) => r.elementKey === "hemoglobin"));
}

process.stdout.write(`\n${fail === 0 ? "ALL PASS" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
