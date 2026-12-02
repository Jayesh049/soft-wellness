/**
 * Units, repeated tests and wording that changed a verdict (no DB, no LLM).
 * Run:  npx tsx tests/test-report-units.ts
 *
 * Covers the defects left open after Phase 5:
 *   - creatinine in umol/L, glucose and lipids in mmol/L read as mg/dL;
 *   - a normal hs-troponin in pg/mL or ng/L shown "Elevated";
 *   - a test printed twice kept only one value, silently;
 *   - hepatitis serology "Non Reactive" read as liver disease;
 *   - "family history of", "rule out" and "r/o" counted as the patient's diagnosis;
 *   - unknown sex judged against the male range;
 *   - advice for the wrong direction ("Low:" lines for a high value).
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeReportText } from "../src/report/analyzeReport.js";
import { valueInKbUnit, convertUnit, interpretRow, NO_UNIT_NOR_RANGE_TEXT } from "../src/report/interpretLab.js";
import { detectDiseasesFromText } from "../src/report/detectDiseasesFromText.js";
import { indexElementsByKey } from "../src/report/organPanels.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";
import { classifyValue, referenceForKey, resolveBands } from "../src/report/referenceRanges.js";

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg, got === undefined ? "" : `(got ${JSON.stringify(got)})`);
    failed++;
  }
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const M = "Age/Sex: 52 Years / Male\n";
const els = indexElementsByKey();
const hits = (t: string) => analyzeReportText(t).detectedDiseases;
const hitOf = (t: string, slug: string) => hits(t).find((h) => h.slug === slug);
/** The organ report (Body Map) status of one element. */
const organStatus = (t: string, key: string) =>
  analyzeReportText(t).organReport.organs.flatMap((o) => o.elements).find((e) => e.key === key)?.status;
/** The Lab Results status of one element. */
const labStatus = (t: string, key: string) => {
  const a = analyzeReportText(t);
  return analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === key)?.status;
};

console.log("\n1) unit conversion");
check(Math.abs(valueInKbUnit(88, "umol/L", "mg/dL", "creatinine") - 0.995) < 0.01, "creatinine 88 umol/L is 1.0 mg/dL");
check(Math.abs(valueInKbUnit(88, "µmol/L", "mg/dL", "creatinine") - 0.995) < 0.01, "the micro sign spelling converts the same");
check(Math.abs(valueInKbUnit(5.2, "mmol/L", "mg/dL", "fasting-glucose") - 93.7) < 0.1, "glucose 5.2 mmol/L is 94 mg/dL");
check(Math.abs(valueInKbUnit(1.0, "mmol/L", "mg/dL", "hdl") - 38.7) < 0.1, "HDL 1.0 mmol/L is 39 mg/dL");
check(valueInKbUnit(10, "pg/mL", "ng/mL") === 0.01, "troponin 10 pg/mL is 0.01 ng/mL");
check(Math.abs(valueInKbUnit(9, "ng/L", "ng/mL") - 0.009) < 1e-12, "troponin 9 ng/L is 0.009 ng/mL");
check(valueInKbUnit(5.2, "mmol/L", "mg/dL") === 5.2, "a molar value is never converted without knowing the analyte");
check(valueInKbUnit(742, "ng/dL", "ng/dL") === 742 && valueInKbUnit(7.42, "ng/mL", "ng/dL", "testosterone") === 742, "the existing ng/mL to ng/dL step still holds");
check(valueInKbUnit(8200, "/uL", "10^3/µL") === 8.2, "the existing cell-count step still holds");

console.log("\n2) creatinine in umol/L");
check(hitOf(M + "Serum Creatinine 88 umol/L 62 - 106", "kidney-disease") === undefined, "normal creatinine 88 umol/L is no kidney finding");
check(organStatus(M + "Serum Creatinine 88 umol/L 62 - 106", "creatinine") === "normal", "and the Body Map shows it normal");
{
  const h = hitOf(M + "Serum Creatinine 300 umol/L 62 - 106", "kidney-disease");
  check(h !== undefined && h.evidence.some((e) => /300 umol\/L \(3\.39 mg\/dL\)/.test(e)), "creatinine 300 umol/L is 3.4 mg/dL and raised, with both units in the evidence", h?.evidence);
}

console.log("\n3) troponin in pg/mL and ng/L");
check(organStatus(M + "Troponin I (hs) 10 pg/mL < 26.2", "troponin") === "normal", "hs-troponin 10 pg/mL under its printed limit is normal on the Body Map");
check(labStatus(M + "Troponin I (hs) 10 pg/mL < 26.2", "troponin") === "normal", "and in Lab Results");
check(organStatus(M + "Troponin I (hs) 80 pg/mL < 26.2", "troponin") === "high", "80 pg/mL above the printed limit is high");
check(organStatus(M + "Troponin T (hs) 9 ng/L 3 - 14", "troponin") !== "high", "9 ng/L inside 3 - 14 (unit lost by the row parser) is never high");
check(organStatus(M + "Troponin T (hs) 25 ng/L 3 - 14", "troponin") === "high", "25 above 3 - 14 is high whatever the unit");
check(hitOf(M + "Troponin T (hs) 9 ng/L 3 - 14", "heart-disease") === undefined, "and no heart finding");
check(organStatus(M + "Troponin I 0.5 ng/mL", "troponin") === "high", "with no printed limit, 0.5 ng/mL is still high");

console.log("\n4) glucose and lipids in mmol/L");
check(organStatus(M + "Fasting Blood Sugar 5.2 mmol/L", "fasting-glucose") === "normal", "fasting glucose 5.2 mmol/L is normal, not low");
check(hitOf(M + "Fasting Blood Sugar 5.2 mmol/L", "diabetes") === undefined, "and no diabetes finding");
{
  const h = hitOf(M + "Fasting Blood Sugar 7.5 mmol/L", "diabetes");
  check(h?.score === 0.8 && h.evidence.some((e) => /7\.5 mmol\/L \(135\.12 mg\/dL\) ≥ 126/.test(e)), "7.5 mmol/L is 135 mg/dL: diabetes, ADA", h?.evidence);
}
check(hitOf(M + "HDL Cholesterol 1.2 mmol/L > 1.0", "heart-disease") === undefined, "HDL 1.2 mmol/L (46 mg/dL) is not low HDL");
check(hitOf(M + "HDL Cholesterol 0.8 mmol/L > 1.0", "heart-disease") !== undefined, "HDL 0.8 mmol/L (31 mg/dL) is low HDL");

console.log("\n5) a test printed twice: both kept, one used, said in a note");
for (const [order, text] of [
  ["range second", M + "HbA1c 5.4 %\nHbA1c 7.2 % 4.0 - 5.6"],
  ["range first", M + "HbA1c 7.2 % 4.0 - 5.6\nHbA1c 5.4 %"]
] as const) {
  const a = analyzeReportText(text);
  const used = a.labCatalog.find((r) => r.elementKey === "hba1c");
  const other = a.labCatalog.find((r) => r.duplicateOf === "hba1c");
  check(used?.value === 7.2, `${order}: the row with a printed range decides (7.2)`, used);
  check(other?.value === 5.4 && other.elementKey === undefined, `${order}: the other value is kept, without an element key`, other);
  check(a.detectedDiseases.some((h) => h.slug === "diabetes"), `${order}: the diabetes rule uses the same value`);
  const organ = a.organReport.organs.flatMap((o) => o.elements).find((e) => e.key === "hba1c");
  check(organ?.measuredValue === 7.2, `${order}: the Body Map shows the same value`, organ?.measuredValue);
  check(a.notes.some((n) => /HbA1c .*printed more than once.*5\.4.*7\.2|HbA1c .*printed more than once.*7\.2.*5\.4/.test(n)), `${order}: a note names both values`, a.notes);
}
{
  const a = analyzeReportText(M + "HbA1c 5.4 %\nHbA1c 5.4 %");
  check(a.labCatalog.filter((r) => /hba1c/i.test(r.testName)).length === 1 && !a.notes.some((n) => /more than once/.test(n)), "the same value printed twice is one row and no note");
}
{
  const a = analyzeReportText(M + "TSH (Thyroid Stimulating Hormone): 6.8 mIU/L Normal: 0.4 - 4.0 mIU/L\nTSH >6 with symptoms and elevated Anti-TPO: start treatment. Target TSH: 1 - 2.5 mIU/L.");
  check(!a.notes.some((n) => /more than once/.test(n)), "a sentence that names the test is not a second printing", a.notes);
}

console.log("\n6) hepatitis serology");
check(hitOf(M + "HBsAg (Hepatitis B surface antigen): Non Reactive\nAnti HCV (Hepatitis C antibody): Non Reactive", "liver-disease") === undefined, "non-reactive hepatitis tests are not liver disease");
check(hitOf(M + "Hepatitis B Surface Antigen (HBsAg)   Negative", "liver-disease") === undefined, "a negative hepatitis test is not liver disease");
check(hitOf(M + "Hepatitis C Antibody (Anti-HCV)", "liver-disease") === undefined, "a test name with no result is not liver disease");
check(hitOf(M + "HBsAg (Hepatitis B surface antigen): Reactive", "liver-disease") !== undefined, "a reactive HBsAg is hepatitis B");
check(hitOf(M + "Hepatitis B vaccine: 3 doses completed", "liver-disease") === undefined, "a hepatitis vaccine line is not liver disease");
check(hitOf(M + "Diagnosis: Chronic hepatitis B", "liver-disease") !== undefined, "a stated hepatitis diagnosis still counts");

console.log("\n7) negation: family history, rule out, r/o");
const kw = (t: string) => detectDiseasesFromText(t).map((h) => h.slug);
check(!kw("Family history of diabetes and hypertension.").includes("diabetes"), "family history of diabetes is not the patient's diabetes");
check(!kw("Family History: Diabetes mellitus, hypertension").includes("diabetes"), "a Family History line is not the patient's");
check(!kw("Father had kidney failure on haemodialysis.").includes("kidney-disease"), "the father's kidney failure is not the patient's");
check(!kw("Mother: gestational diabetes").includes("diabetes"), "a line labelled Mother is not the patient's");
check(!kw("Clinical details: to rule out hypothyroidism").includes("thyroid"), "to rule out hypothyroidism is a question, not a diagnosis");
check(!kw("Clinical details: R/O hypothyroidism").includes("thyroid"), "r/o hypothyroidism is not a diagnosis");
check(kw("Hypothyroidism cannot be ruled out.").includes("thyroid") && kw("Cannot rule out hypothyroidism.").includes("thyroid"), "cannot (be) ruled out still counts (a pseudo-negation)");
check(!kw("Congenital hypothyroidism screen: negative").includes("thyroid"), "a negative screen is not hypothyroidism");
check(kw("Known type 2 diabetes. Father: hypertension").includes("diabetes"), "the patient's own diagnosis on another line still counts");
check(kw("Motherland Fertility Centre. Type 2 diabetes mellitus").includes("diabetes"), "a word that only starts with mother is not a relative");

console.log("\n8) sex not on the report: both sexes' ranges");
{
  const t = "Age: 40 Years\nHemoglobin 12.5 g/dL";
  check(organStatus(t, "hemoglobin") === "normal", "Hb 12.5 with the sex unknown is normal on the Body Map (female range 12 to 15 applies too)", organStatus(t, "hemoglobin"));
  check(labStatus(t, "hemoglobin") === "normal", "and in Lab Results");
  check(hitOf(t, "anemia") === undefined, "and no anaemia finding");
}
check(organStatus("Age: 40 Years\nHemoglobin 11.5 g/dL", "hemoglobin") === "low", "Hb 11.5 is low for both sexes");
check(organStatus("Age: 40 Years\nHemoglobin 16.5 g/dL", "hemoglobin") === "normal", "Hb 16.5 is normal for a man, so not flagged with the sex unknown");
check(interpretRow({ value: 16.5, unit: "g/dL" }, els.get("hemoglobin"), { sex: "F" }).status === "high", "with the sex printed, the female range still applies");

console.log("\n9) advice follows the direction of the value");
{
  const a = analyzeReportText(M + "Lymphocytes 48 % 20 - 40");
  const lym = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === "lymphocytes");
  check(lym?.status === "high", "lymphocytes 48% is high", lym?.status);
  check(lym !== undefined && !lym.howToFix.some((l) => /^low\b/i.test(l)) && lym.howToFix.some((l) => /^high\b/i.test(l)), "no Low: line for a high value", lym?.howToFix);
  const organ = a.organReport.organs.flatMap((o) => o.elements).find((e) => e.key === "lymphocytes");
  check(organ !== undefined && !organ.fixes.some((l) => /^low\b/i.test(l)), "and none on the Body Map", organ?.fixes);
}
{
  const a = analyzeReportText(M + "Serum Folate 2.1 ng/mL 3.38 - 20");
  const fol = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === "folate");
  check(fol !== undefined && !fol.howToFix.some((l) => /\d\s*(?:mg|mcg)\b/i.test(l)), "folate advice names no dose", fol?.howToFix);
}

console.log("\n10) wording");
{
  const a = analyzeReportText("COMPLETE BLOOD COUNT\nHemoglobin 13.5 g/dL 13 - 17\nPlatelet Count 250000 /uL 150000 - 450000");
  check(a.notes.some((n) => /does not show the patient's age, so adult ranges/.test(n)), "an unknown age is said in a note");
  check(!a.notes.some((n) => /printed range when present, else standard/.test(n)), "the note on ranges no longer claims the printed range decides for adults");
}
{
  const a = analyzeReportText("Semen analysis\nSperm Concentration 4.0 Million/ml >16\nTotal Motility 34% >42\nLiquefaction: 30 min");
  check(!a.notes.some((n) => /may not be a medical report/.test(n)), "a semen analysis is a medical report");
}
check(analyzeReportText("").notes.some((n) => /No readable text was found/.test(n)), "an empty text says no readable text was found");

/** Lab Results status (the internal one, so critical is visible) of one element. */
const rawStatus = (t: string, key: string) => {
  const a = analyzeReportText(t);
  const row = a.labCatalog.find((r) => r.elementKey === key);
  return row ? interpretRow(row, els.get(key), a.organReport.patient).status : "not read";
};
const organSeverity = (t: string, key: string) =>
  analyzeReportText(t).organReport.organs.flatMap((o) => o.elements).find((e) => e.key === key)?.severity;

console.log("\n11) SI units, count units and panic values (Phase 5b review)");
check(Math.abs((convertUnit(40, "mg/dL", "mmol/L", "fasting-glucose") ?? 0) - 2.22) < 0.01, "the glucose panic value 40 mg/dL is 2.2 mmol/L (mg/dL into mmol/L)");
check(Math.abs((convertUnit(6.5, "mg/dL", "mmol/L", "calcium") ?? 0) - 1.62) < 0.01, "the calcium panic value 6.5 mg/dL is 1.6 mmol/L");
check(convertUnit(40, "mg/dL", "U/L", "fasting-glucose") === undefined, "a pair that cannot be converted gives no number (never compared raw)");
check(valueInKbUnit(2.5, "lakhs/cumm", "10^3/µL") === 250 && valueInKbUnit(7500, "cells/cu.mm", "10^3/µL") === 7.5, "2.5 lakhs/cumm is 250 x10^3/µL; 7500 cells/cu.mm is 7.5");
check(Math.abs(valueInKbUnit(36, "mmol/mol", "%", "hba1c") - 5.44) < 0.01, "HbA1c 36 mmol/mol (IFCC) is 5.4 %");
check(Math.abs(valueInKbUnit(6.0, "mmol/L", "g/dL", "hemoglobin") - 9.67) < 0.01, "Hb 6.0 mmol/L is 9.7 g/dL");
check(valueInKbUnit(92, "g/L", "g/dL") === 9.2, "92 g/L is 9.2 g/dL");
{
  const C = "Age/Sex: 7 Y / F\n";
  for (const [line, key] of [["Fasting Blood Glucose 5.0 mmol/L 3.9 - 5.6", "fasting-glucose"], ["Calcium 2.4 mmol/L 2.2 - 2.7", "calcium"]] as const) {
    check(rawStatus(C + line, key) === "normal" && organStatus(C + line, key) === "normal" && organSeverity(C + line, key) === undefined, `a 7-year-old's ${line} is normal, not critical-low`, [rawStatus(C + line, key), organSeverity(C + line, key)]);
  }
  const adultLow = M + "Fasting Blood Glucose 2.0 mmol/L 3.9 - 5.6";
  check(rawStatus(adultLow, "fasting-glucose") === "critical-low", "an adult's glucose 2.0 mmol/L (36 mg/dL) is still critical-low", rawStatus(adultLow, "fasting-glucose"));
  const childLow = C + "Fasting Blood Glucose 2.0 mmol/L 3.9 - 5.6";
  check(rawStatus(childLow, "fasting-glucose") === "critical-low", "and so is a child's: the panic value is converted, not dropped", rawStatus(childLow, "fasting-glucose"));
}
for (const head of ["Age/Sex: 9 Y / M\n", "Age/Sex: 45 Y / M\n"]) {
  const t = head + "Platelet Count 2.5 lakhs/cumm 1.5 - 4.5";
  check(rawStatus(t, "platelets") === "normal" && organStatus(t, "platelets") === "normal", `platelets 2.5 lakhs/cumm (${head.trim()}) is normal, not critical-low`, rawStatus(t, "platelets"));
}
check(rawStatus(M + "Total Leucocyte Count 7500 cells/cu.mm 4000 - 11000", "wbc") === "normal", "WBC 7500 cells/cu.mm is normal");
{
  const t = M + "Hemoglobin 6.0 mmol/L 8.1 - 10.9";
  check(rawStatus(t, "hemoglobin") === "low" && hitOf(t, "anemia") !== undefined, "Hb 6.0 mmol/L is low (not critical) and WHO moderate anaemia", [rawStatus(t, "hemoglobin"), hitOf(t, "anemia")?.evidence]);
}
check(labStatus(M + "HbA1c 36 mmol/mol 20 - 42", "hba1c") === "normal" && hitOf(M + "HbA1c 36 mmol/mol 20 - 42", "diabetes") === undefined, "HbA1c 36 mmol/mol is normal, no diabetes");
check(hitOf(M + "HbA1c 53 mmol/mol", "diabetes")?.tier === undefined && hitOf(M + "HbA1c 53 mmol/mol", "diabetes") !== undefined, "HbA1c 53 mmol/mol (7.0 %) is diabetes");
check(hitOf(M + "HbA1c 47 mmol/mol", "diabetes")?.tier === "risk", "HbA1c 47 mmol/mol (6.45 %) is prediabetes, not rounded up into diabetes", hitOf(M + "HbA1c 47 mmol/mol", "diabetes"));
{
  const t = M + "Troponin T (hs) 9 ng/L 3 - 14";
  const row = analyzeReportText(t).labCatalog.find((r) => r.elementKey === "troponin");
  check(row?.unit === "ng/L" && labStatus(t, "troponin") === "normal" && organStatus(t, "troponin") === "normal", "hs-troponin 9 ng/L keeps its unit and is normal everywhere", row);
  check(organStatus(M + "Troponin T (hs) 40 ng/L 3 - 14", "troponin") === "high", "40 ng/L above 3 - 14 is high");
}
{
  const t = M + "Hemoglobin 92 g/L";
  check(labStatus(t, "hemoglobin") === "low" && organStatus(t, "hemoglobin") === "low" && hitOf(t, "anemia") !== undefined, "Hb 92 g/L with no printed range is low (9.2 g/dL) and anaemia", [labStatus(t, "hemoglobin"), organStatus(t, "hemoglobin")]);
  check(labStatus(M + "Albumin 42 g/L 35 - 50", "albumin") === "normal", "albumin 42 g/L in 35 - 50 is normal");
  check(analyzeReportText(M + "Serum Ferritin 45 ug/L 30 - 400").labCatalog.find((r) => r.elementKey === "ferritin")?.unit === "ug/L", "ferritin in ug/L is not read as g/L");
}

console.log("\n12) a test printed twice: the order never decides (Phase 5b review)");
{
  const A = "HbA1c 5.4 % 4.0 - 5.6";
  const B = "HbA1c 7.2 % 4.0 - 5.6";
  const one = analyzeReportText(M + A + "\n" + B);
  const two = analyzeReportText(M + B + "\n" + A);
  const view = (x: typeof one) => JSON.stringify({ d: x.detectedDiseases.map((h) => h.slug), map: x.organReport.organs.flatMap((o) => o.elements).find((e) => e.key === "hba1c")?.measuredValue, n: x.notes.filter((n) => /printed/.test(n)) });
  check(view(one) === view(two), "both printed in full: the same findings, Body Map value and note in either order", [view(one), view(two)]);
  check(!one.detectedDiseases.some((h) => h.slug === "diabetes"), "neither printing triggers diabetes on its own");
  check(one.labCatalog.find((r) => r.elementKey === "hba1c")?.duplicateConflict === true && one.labCatalog.some((r) => r.duplicateOf === "hba1c"), "both values are kept, the conflict marked");
  check(one.notes.some((n) => /cannot be told/.test(n) && /7\.2/.test(n) && /5\.4/.test(n)), "the note names both values and says neither decides", one.notes);
  const withFpg = analyzeReportText(M + A + "\n" + B + "\nFasting Glucose 140 mg/dL 70 - 100");
  check(withFpg.detectedDiseases.some((h) => h.slug === "diabetes"), "another marker still raises the finding (fasting glucose 140)");
}
{
  const serial = Array.from({ length: 30 }, (_, i) => `Hemoglobin ${(8.2 + i * 0.1).toFixed(1)} g/dL 13.0 - 17.0`).join("\n");
  const notes = analyzeReportText(M + serial).notes.filter((n) => /Hemoglobin is printed/.test(n));
  check(notes.length === 1 && /printed 30 times/.test(notes[0]!) && /27 more, from 8\.2 to 11\.1/.test(notes[0]!) && notes[0]!.length < 400, "30 printings give one short note: 3 values, '27 more' and the span", notes);
  check(!/ and 8\.\d and 8\.\d and /.test(notes[0] ?? ""), "not every value joined by 'and'");
}

console.log("\n13) experiencer and negation cues (Phase 5b review, decision 4)");
for (const t of [
  "Antenatal profile. Maternal gestational diabetes mellitus on diet control",
  "Impression: parents counselled regarding type 1 diabetes mellitus",
  "Impression: Mother of two with type 2 diabetes mellitus on metformin.",
  "Type 2 diabetes mellitus GAD antibody negative",
  "Mother: 28 Y. Child diagnosed with type 1 diabetes mellitus"
]) {
  check(kw(t).includes("diabetes"), `the patient's own diabetes counts: "${t}"`, kw(t));
}
check(kw("Diagnosis: maternal hypothyroidism, on levothyroxine").includes("thyroid"), "maternal hypothyroidism on an antenatal report is the patient's");
check(kw("Hypothyroidism TPO antibody negative").includes("thyroid"), "a negative TPO antibody does not cancel hypothyroidism");
check(kw("Pulmonary tuberculosis sputum AFB negative on treatment").includes("tuberculosis"), "a negative sputum AFB does not cancel tuberculosis");
check(kw("Iron deficiency anaemia Coombs negative").includes("anemia"), "a negative Coombs test does not cancel anaemia");
for (const t of ["Mother has type 2 diabetes mellitus.", "Sister with type 2 diabetes mellitus.", "Father had type 2 diabetes mellitus.", "Mother's diabetes mellitus is on insulin."]) {
  check(!kw(t).includes("diabetes"), `a relative as the subject is not the patient: "${t}"`, kw(t));
}

console.log("\n14) printed limits are inclusive (decision 1)");
{
  const t = M + "ALT (SGPT) 56 U/L 7 - 56\nAST (SGOT) 48 U/L 8 - 48\nTotal Bilirubin 1.2 mg/dL 0.1 - 1.2";
  check(["alt", "ast", "bilirubin"].every((k) => labStatus(t, k) === "normal" && organStatus(t, k) === "normal") && hitOf(t, "liver-disease") === undefined, "ALT 56, AST 48 and bilirubin 1.2 on their printed upper limits are normal, no liver finding");
  check(labStatus(M + "ALT (SGPT) 57 U/L 7 - 56", "alt") === "high", "ALT 57 just above 7 - 56 is high");
  check(labStatus(M + "ALT (SGPT) 52 U/L 7 - 56", "alt") === "normal", "an enzyme's printed interval is the lab's own method's: ALT 52 in 7 - 56 is normal");
  const bili = referenceForKey("bilirubin")!;
  check(classifyValue(1.2, resolveBands(bili).bands)?.status === "normal" && classifyValue(1.21, resolveBands(bili).bands)?.status === "high", "a reference interval's upper limit is in range (1.2 in 0.3 - 1.2); just above is high");
  const a1c = referenceForKey("hba1c")!;
  check(classifyValue(5.7, resolveBands(a1c).bands)?.status !== "normal", "a guideline decision limit stays as written: HbA1c 5.7 % is prediabetes, not normal");
}

console.log("\n15) a value with no unit and no printed range is not graded anywhere (decision 2)");
{
  const i = interpretRow({ value: 9.1 }, els.get("hemoglobin"), { sex: "M", age: 45 });
  check(i.status === "unknown" && i.range.text === NO_UNIT_NOR_RANGE_TEXT, "interpretRow: no verdict, and says why", i);
  const t = M + "Hemoglobin 9.1 xyz";
  check(organStatus(t, "hemoglobin") === "not-found" && hitOf(t, "anemia") === undefined, "the Body Map does not grade it and no anaemia is called", organStatus(t, "hemoglobin"));
  const note = analyzeReportText(t).organReport.organs.flatMap((o) => o.elements).find((e) => e.key === "hemoglobin")?.statusNote ?? "";
  check(/not marked high or low/.test(note) && /No unit or range printed/.test(note), "the Body Map says why", note);
  check(organStatus(M + "PT-INR: 1.2", "pt-inr") === "normal", "a marker with no unit by nature (INR) is still graded");
}

console.log("\n16) Lab Results advice follows the direction of the value (Phase 5b review)");
for (const t of ["Age/Sex: 6 Y / M\nFasting Blood Glucose 38 mg/dL 60 - 100", M + "Fasting Blood Glucose 52 mg/dL 70 - 100"]) {
  const a = analyzeReportText(t);
  const g = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === "fasting-glucose");
  check(g?.status === "low", "glucose is low", g?.status);
  check(g !== undefined && !g.howToFix.some((l) => /walk|sugary drinks|strength|refined carbs/i.test(l)), "no 'walk after meals' or 'reduce sugary drinks' for a low glucose", g?.howToFix);
  check(g !== undefined && /low blood sugar needs prompt medical advice/i.test(g.howToFix[0] ?? ""), "the first line, which the Overview shows as a top action, is the low-sugar line", g?.howToFix);
  const organ = a.organReport.organs.flatMap((o) => o.elements).find((e) => e.key === "fasting-glucose");
  check(organ !== undefined && !organ.fixes.some((l) => /sugary drinks|walk/i.test(l)), "and the Body Map agrees", organ?.fixes);
}
{
  const a = analyzeReportText(M + "TSH 0.02 mIU/L 0.4 - 4.2\nFree T4 3.1 ng/dL 0.8 - 1.8");
  const tsh = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === "tsh");
  check(tsh !== undefined && !tsh.howToFix.some((l) => /iodine/i.test(l)), "a low TSH (hyperthyroid) gets no iodine line", tsh?.howToFix);
  const k = analyzeReportText(M + "Potassium 6.1 mEq/L 3.5 - 5.1");
  const pot = analyzeElementsDeterministic(k.labCatalog, k.organReport.patient).find((m) => m.elementKey === "potassium");
  check(pot !== undefined && !pot.howToFix.some((l) => /banana/i.test(l)), "a high potassium gets no banana line", pot?.howToFix);
}

console.log("\n17) The range is shown in the value's own unit (Part 2 report UI review)");
{
  // The shipped sample: WBC 7500 cells/cu.mm was set against "4 to 10 x10^3/µL"
  // (flagged High before Phase 5b, and still shown in the other unit after it).
  const sample = readFileSync(join(ROOT, "frontend", "public", "test-reports", "samples", "cbc-lipid-lft-diabetes.txt"), "utf8");
  const a = analyzeReportText(sample);
  const labs = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient);
  const organ = (key: string) => a.organReport.organs.flatMap((o) => o.elements).find((e) => e.key === key);
  const wbc = labs.find((m) => m.elementKey === "wbc");
  check(wbc?.status === "normal" && organ("wbc")?.status === "normal", "WBC 7500 cells/cu.mm is in range on Lab results and the Body map", [wbc?.status, organ("wbc")?.status]);
  check(/^4000 . 10000 cells\/cu\.mm$/.test(wbc?.referenceText ?? ""), "its range is written in cells/cu.mm, like the value", wbc?.referenceText);
  check(organ("wbc")?.rangeText === wbc?.referenceText, "and the Body map shows the same range", organ("wbc")?.rangeText);
  const plt = labs.find((m) => m.elementKey === "platelets");
  check(plt?.status === "normal" && /^150000 . 410000 \/cumm$/.test(plt.referenceText ?? ""), "platelets 250000 /cumm against 150000 to 410000 /cumm", plt?.referenceText);
  const alt = labs.find((m) => m.elementKey === "alt");
  check(alt?.status === "high", "a high ALT in U/L is still high", alt?.status);
}
{
  const glucose = interpretRow({ value: 5.2, unit: "mmol/L" }, els.get("fasting-glucose"), { sex: "M", age: 52 });
  check(glucose.status === "normal" && /mmol\/L$/.test(glucose.range.text) && !/mg\/dL/.test(glucose.range.text), "a glucose in mmol/L is judged and shown in mmol/L", glucose.range.text);
  const same = interpretRow({ value: 8.2, unit: "10^3/µL" }, els.get("wbc"), { sex: "M", age: 40 });
  check(/^4 . 10 10\^3\/µL$/.test(same.range.text), "a row already in the library's unit keeps the library's text", same.range.text);
  const lakhs = interpretRow({ value: 2.5, unit: "lakhs/cumm" }, els.get("platelets"), { sex: "M", age: 40 });
  check(lakhs.status === "normal" && /^1\.5 . 4\.1 lakhs\/cumm$/.test(lakhs.range.text), "platelets in lakhs show a range in lakhs", lakhs.range.text);
  const odd = interpretRow({ value: 30, unit: "IU/L" }, els.get("alt"), { sex: "M", age: 40 });
  check(/ U\/L$/.test(odd.range.text) && !/IU/.test(odd.range.text), "a unit that cannot be converted keeps the library's text", odd.range.text);
}

console.log("\n18) Red cell counts in M/µL, women's ranges and exclusive upper limits (report UI review)");
{
  const F = "Sex: Female  Age: 34\n";
  const labsOf = (t: string) => {
    const a = analyzeReportText(t);
    return analyzeElementsDeterministic(a.labCatalog, a.organReport.patient);
  };
  // "M/µL" was read as "/µL", so 4.8 million per µL became 0.0000048 and read Low.
  const printed = labsOf(F + "RBC Count: 4.8 M/µL Normal: 4.0–5.2 M/µL (female)\nHematocrit (PCV): 38 % Normal: 36–48% (female)");
  const rbc = printed.find((m) => m.elementKey === "rbc");
  check(rbc?.status === "normal" && rbc.measuredUnit === "M/µL", "RBC 4.8 M/µL in a woman is in range, in its own unit", [rbc?.status, rbc?.measuredUnit]);
  const hct = printed.find((m) => m.elementKey === "hematocrit");
  check(hct?.status === "normal" && /^36 . 48/.test(hct.referenceText ?? ""), "hematocrit 38 % in a woman uses her lab's range (36 to 48), not the men's 40 to 50", [hct?.status, hct?.referenceText]);
  const bare = labsOf(F + "RBC Count: 3.8 M/µL\nHematocrit (PCV): 38 %");
  check(bare.find((m) => m.elementKey === "hematocrit")?.status === "normal", "with no printed range, a woman's hematocrit is judged by the women's range");
  check(bare.find((m) => m.elementKey === "rbc")?.status === "low", "and a low RBC still reads low");
  const men = labsOf(M + "Hematocrit (PCV): 38 %");
  check(men.find((m) => m.elementKey === "hematocrit")?.status === "low", "a man's hematocrit of 38 % still reads low (40 to 50)");

  // The range text never calls a value in range that the verdict marks high.
  const sugar = labsOf(M + "HbA1c 5.7 %\nFasting Glucose 100 mg/dL");
  const a1c = sugar.find((m) => m.elementKey === "hba1c");
  check(a1c?.status === "high" && a1c.referenceText === "< 5.7 %", "HbA1c 5.7 % is high and the range reads < 5.7 % (not ≤ 5.7)", [a1c?.status, a1c?.referenceText]);
  const fbs = sugar.find((m) => m.elementKey === "fasting-glucose");
  check(fbs?.status === "high" && fbs.referenceText === "70 to under 100 mg/dL", "fasting glucose 100 is high and the range reads 70 to under 100 mg/dL", [fbs?.status, fbs?.referenceText]);
}

console.log("\n19) A urine count never decides a blood count; cycle hormones use the whole-cycle range (round 3 review)");
{
  const labsOf = (t: string) => {
    const a = analyzeReportText(t);
    return analyzeElementsDeterministic(a.labCatalog, a.organReport.patient);
  };
  // The shipped kidney sample prints "RBC in Urine: 2–4/HPF [MILD] Normal: 0–2/HPF".
  // It is the urine red cell count (track R): "2 to 4" is the result, read on its upper
  // count, and "0 to 2" the printed normal, so it is high. It is never the blood RBC.
  const ckd = readFileSync(join(ROOT, "frontend", "public", "test-reports", "average", "average-ckd-stage2.txt"), "utf8");
  const ckdLabs = labsOf(ckd);
  const urineRbc = ckdLabs.find((m) => m.elementKey === "urine-rbc");
  check(!ckdLabs.some((m) => m.elementKey === "rbc"), "a urine RBC in /HPF is never the blood red cell count", ckdLabs.map((m) => m.elementKey));
  check(urineRbc?.status === "high" && urineRbc.measuredValue === 4 && /2-4 \/hpf/i.test(urineRbc.whatItMeans), "it is the urine RBC 2-4 /HPF, high against the printed 0-2", [urineRbc?.status, urineRbc?.measuredValue, urineRbc?.whatItMeans]);
  // A blood count in a count unit still takes the lab's printed range (section 18).
  const blood = labsOf("Sex: Female  Age: 34\nRBC Count: 4.1 x10^6/µL Normal: 4.0–5.2 x10^6/µL");
  check(blood.find((m) => m.elementKey === "rbc")?.status === "normal", "a blood RBC with a printed range in a count unit still uses that range");
  // As for testosterone, a sex-specific test with both limits printed is judged by the
  // lab's range: a man's hematocrit of 52 % against 40 to 54 is in range.
  const hct = labsOf(M + "Hematocrit (PCV): 52 % Normal: 40–54 %").find((m) => m.elementKey === "hematocrit");
  check(hct?.status === "normal" && /^40 . 54/.test(hct.referenceText ?? ""), "a man's hematocrit 52 % with a printed 40 to 54 % uses the lab's range", [hct?.status, hct?.referenceText]);

  // The report does not give the cycle day, so a woman's progesterone, FSH, LH and
  // estradiol are read against the whole-cycle range, never the follicular one.
  const W = "Sex: Female  Age: 30\n";
  const prog = labsOf(W + "Progesterone: 12 ng/mL").find((m) => m.elementKey === "progesterone");
  check(prog?.status === "normal", "a woman's progesterone of 12 ng/mL (a usual luteal value) is in range", [prog?.status, prog?.referenceText]);
  const fsh = labsOf(W + "FSH: 15 mIU/mL").find((m) => m.elementKey === "fsh");
  check(fsh?.status === "normal", "a woman's FSH of 15 mIU/mL (usual near ovulation) is in range", [fsh?.status, fsh?.referenceText]);
  const prog55 = labsOf("Sex: Female  Age: 58\nProgesterone: 12 ng/mL").find((m) => m.elementKey === "progesterone");
  check(prog55?.status === "high", "after 51 the postmenopausal range is still picked by age", [prog55?.status, prog55?.referenceText]);
  const fshRange = resolveBands(referenceForKey("fsh")!, { sex: "F", age: 30 });
  const normal = fshRange.bands.find((b) => b.status === "normal");
  check(normal?.min === 1.7 && normal?.max === 21.5, "resolveBands gives a cycling woman the whole-cycle FSH range", normal);

  // mIU/L and µIU/mL are the same unit: the range is written in the value's unit.
  const tsh = interpretRow({ value: 6.8, unit: "mIU/L" }, els.get("tsh"), { sex: "F", age: 30 });
  check(tsh.status === "high" && /mIU\/L$/.test(tsh.range.text) && !/µIU/.test(tsh.range.text), "a TSH in mIU/L is shown with its range in mIU/L", tsh.range.text);
  check(convertUnit(2, "mIU/mL", "IU/L") === 2 && convertUnit(2, "U/L", "IU/L") === undefined, "mIU/mL is IU/L; enzyme U/L and IU/L are still not merged");
}

console.log("\nTrack R: the lab's printed range (D13, D11), units of another kind, urine findings");
{
  const one = (t: string, key: string) => {
    const a = analyzeReportText(t);
    return analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === key);
  };
  const F = "Age/Sex: 31 Years / Female\n";
  // D13: the audit's adult rows outside the lab's printed range that the standard range calls normal.
  const d13: Array<[string, string]> = [
    [M + "Uric Acid: 6.8 mg/dL Normal: 2.5-6.2 mg/dL", "uric-acid"],
    [F + "TIBC (Total Iron Binding Capacity): 452 ug/dL [HIGH] Normal: 250-370 ug/dL", "tibc"],
    [F + "UIBC: 414 ug/dL [HIGH] Normal: 120-330 ug/dL", "uibc"],
    [F + "Neutrophils: 79 % [HIGH] Normal: 40-75 %", "neutrophils"]
  ];
  for (const [t, key] of d13) {
    const m = one(t, key);
    check(m?.status === "high" && m.flag === "H", `D13: "${t.split("\n")[1]}" is high (the printed range wins)`, [m?.status, m?.referenceText]);
  }
  const uric = interpretRow({ value: 6.8, unit: "mg/dL", refLow: 2.5, refHigh: 6.2, refText: "2.5-6.2 mg/dL" }, els.get("uric-acid"), { sex: "M", age: 52 });
  check(uric.range.source === "printed" && /3\.5/.test(uric.standardRange?.text ?? ""), "D13: the printed range decides and the standard range is kept as the second range", [uric.range, uric.standardRange]);
  check(one(F + "HDL Cholesterol: 48 mg/dL Normal: >40 mg/dL", "hdl")?.status === "low", "a printed range never clears a flag the standard range raised (a woman's HDL 48 against 50)");
  check(one(M + "Uric Acid: 6.8 mg/dL Normal: 25-62 mg/dL", "uric-acid")?.status === "normal", "a printed range far from the standard one (another column or unit) is not used");
  // A graded legend is not a normal range: its first band start is not a lower limit.
  for (const [t, key] of [
    ["Total Cholesterol 180 mg/dL Desirable: <200 Borderline: 200-239 High: >240", "total-cholesterol"],
    ["Total Cholesterol 180 mg/dL 200-239", "total-cholesterol"],
    ["LDL Cholesterol 95 mg/dL Optimal <100, Near optimal 100-129, Borderline 130-159", "ldl"],
    ["Triglycerides 120 mg/dL Normal <150, Borderline 150-199, High 200-499", "triglycerides"]
  ] as const) {
    check(one(M + t, key)?.status === "normal", `D13 never reads a legend as a range: "${t}" is in range`, one(M + t, key)?.referenceText);
  }
  // The shipped kidney sample: the lab's own "[BORDERLINE]" flag is not a legend.
  const ckdUric = one(readFileSync(join(ROOT, "frontend", "public", "test-reports", "average", "average-ckd-stage2.txt"), "utf8"), "uric-acid");
  check(ckdUric?.status === "high" && ckdUric.flag === "H", "D13: the CKD sample's uric acid 6.8 [BORDERLINE] above its printed 2.5-6.2 is high", [ckdUric?.status, ckdUric?.referenceText]);
  // D11: a printed pregnancy range decides the badge both ways.
  const P = "Age/Sex: 27 Y / F\nClinical: 30 weeks pregnant (third trimester)\n";
  check(one(P + "Fasting Glucose: 98 mg/dL [HIGH] Normal: <92 mg/dL (pregnancy)", "fasting-glucose")?.status === "high", "D11: fasting glucose 98 above a printed pregnancy limit of 92 is high");
  check(one(P + "TSH: 3.6 uIU/mL [HIGH] Normal: 0.3-3.0 uIU/mL (third trimester)", "tsh")?.status === "high", "D11: TSH 3.6 above a printed third-trimester 3.0 is high");
  check(one(P + "Total Leucocyte Count (WBC): 12500 /uL [NORMAL] Normal: 6000-16000 /uL (pregnancy)", "wbc")?.status === "normal", "D11: a pregnancy WBC of 12,500 in its printed 6,000-16,000 is normal");
  check(one(M + "Total Leucocyte Count (WBC): 12500 /uL Normal: 6000-16000 /uL (pregnancy)", "wbc")?.status === "high", "a pregnancy range printed on a man's report is not used");
  // A unit of another kind than the library's: the lab's printed range decides, in the row's own unit.
  check(one(M + "Serum B6 (Pyridoxine): 18 nmol/L Normal: 20-100 nmol/L", "vitamin-b6")?.status === "low", "vitamin B6 18 nmol/L below its printed 20 is low, never set against a µg/L range");
  const ckmb = one(M + "CK-MB (Creatine Kinase-MB): 15 U/L Normal: 0-25 U/L", "ck-mb");
  check(ckmb?.status === "normal" && /U\/L/.test(ckmb.referenceText ?? ""), "CK-MB 15 U/L in its printed 0-25 U/L is normal, not high against 5 ng/mL", [ckmb?.status, ckmb?.referenceText]);
  check(one(M + "D-Dimer: 350 ng/mL Normal: <500 ng/mL", "d-dimer")?.status === "normal", "a D-dimer of 350 ng/mL under its printed 500 is normal");
  // With no printed range, a value in a unit the library cannot convert is shown, never judged in another unit.
  for (const [t, key] of [
    ["Testosterone Total: 15 nmol/L", "testosterone"],
    ["Cortisol (Morning): 400 nmol/L", "cortisol-am"],
    ["Vitamin D (25-OH): 40 nmol/L", "vitamin-d"]
  ] as const) {
    const m = one(M + t, key);
    check(m?.status === "informational" && m.measuredValue !== undefined, `"${t}" with no printed range is shown and not marked high or low (never judged by a range in another unit)`, [m?.status, m?.referenceText]);
  }
  check(Math.abs(valueInKbUnit(0.8, "mmol/L", "mg/dL", "magnesium") - 1.94) < 0.01, "magnesium 0.8 mmol/L is 1.9 mg/dL");
  // A labelled normal range with a second legend after "|": the labelled part decides.
  check(one(M + "Microalbuminuria: 184 mg/24hr [HIGH] Normal: <30 mg/24hr | Microalb: 30-300", "urine-acr")?.status === "high", "microalbumin 184 mg/24hr against a labelled <30 is high, not inside the legend's 30-300");
  // A urine finding without a number: out of range, with the finding as printed; no number is made up.
  const nitrite = one("Age/Sex: 34 Y / F\nURINE ROUTINE\nNitrite: Positive [ABNORMAL] Normal: Negative", "urine-nitrite");
  check(
    nitrite?.status === "abnormal" && nitrite.flag === "" && nitrite.measuredValue === undefined && /is Positive, outside the range \(Negative\)/.test(nitrite.whatItMeans),
    "a positive nitrite is out of range, with no number and the finding in its explanation",
    nitrite
  );
  const neg = analyzeReportText("URINE ROUTINE\nUrine Glucose: Negative\nUrine Bilirubin: Positive\nUrine Ketones: Negative");
  check(!neg.labCatalog.some((r) => r.elementKey), "a negative finding gives no row, and a urine bilirubin is never the serum bilirubin", neg.labCatalog);
  // Only a urine routine, or a row named urine, gives urine results.
  const keysIn = (t: string) => {
    const a = analyzeReportText(t);
    const organ = a.organReport.organs.flatMap((o) => o.elements.filter((e) => e.measuredValue !== undefined).map((e) => e.key));
    return [...a.labCatalog.filter((r) => r.elementKey).map((r) => r.elementKey!), ...organ];
  };
  const crp = keysIn(M + "URINE ROUTINE AND MICROSCOPY\nC-Reactive Protein (CRP): Positive Normal: Negative\nGlucose: Present");
  check(!crp.includes("urine-protein"), "a qualitative C-reactive protein is never a urine protein, even beside a urine routine", crp);
  check(!keysIn(M + "Glucose: Present\nHaemoglobin 13.5 g/dL 13.0 - 17.0").includes("urine-glucose"), "a finding on a blood report without a urine routine is not a urine result");
  check(keysIn(M + "Nitrite: Positive").includes("urine-nitrite"), "nitrite is a urine test wherever it is printed");
  const stool = keysIn(M + "STOOL ROUTINE EXAMINATION\nPus Cells: 8-10 /hpf Normal: 0-5 /hpf\nRBC: 2 /hpf\nOccult Blood: Positive");
  check(!stool.some((k) => k.startsWith("urine-") || k === "wbc" || k === "rbc"), "a stool examination's pus cells and red cells are not urine or blood results", stool);
  const semen = keysIn("SEMEN ANALYSIS\nAge: 31 Years Sex: Male\nSperm Concentration: 12 million/mL >16\nPus Cells: 2-4 /hpf\nRBC: 1 /hpf");
  check(!semen.some((k) => k.startsWith("urine-")) && semen.includes("sperm-concentration"), "the Body Map reads a semen report's pus cells as the lab table does: not a urine result", semen);
  const both = keysIn(M + "URINE ROUTINE AND MICROSCOPY\nPus Cells: 10-12 /hpf Normal: 0-5 /hpf\nSTOOL ROUTINE\nOccult Blood: Negative");
  check(both.includes("urine-pus-cells"), "a report with a urine routine and a stool test still reads the urine microscopy", both);
}

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all report-unit checks passed");
