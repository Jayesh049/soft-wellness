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

import { analyzeReportText } from "../src/report/analyzeReport.js";
import { valueInKbUnit, interpretRow } from "../src/report/interpretLab.js";
import { detectDiseasesFromText } from "../src/report/detectDiseasesFromText.js";
import { indexElementsByKey } from "../src/report/organPanels.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg, got === undefined ? "" : `(got ${JSON.stringify(got)})`);
    failed++;
  }
}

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
check(interpretRow({ value: 16.5 }, els.get("hemoglobin"), { sex: "F" }).status === "high", "with the sex printed, the female range still applies");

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

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all report-unit checks passed");
