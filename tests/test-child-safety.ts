/**
 * Child safety of the report analysis and the care plan (no LLM).
 * Run:  npx tsx tests/test-child-safety.ts
 *
 * Uses the synthetic children's reports in data/test-reports/children/. A
 * child's report is judged against the lab's printed, age-specific ranges; a
 * newborn's normal jaundice is not liver disease; and nothing a child sees
 * carries an adult dose, aspirin, an adult habit or a forceful breathing
 * technique. The care plan's doctor lookup reads the local dev database when
 * it is up and falls back to the starter list when it is not; either way the
 * checks below hold.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeReportText, analyzeReportTextAsync } from "../src/report/analyzeReport.js";
import { inferDiseasesFromLabs } from "../src/report/inferDiseasesFromLabs.js";
import { NO_CHILD_RANGE_TEXT, type Patient } from "../src/report/interpretLab.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";
import { buildCarePlan } from "../src/care/carePlan.js";
import { getInstantYogaRecommendation } from "../src/ayurveda/recommend.js";

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg, got === undefined ? "" : `(got ${JSON.stringify(got).slice(0, 400)})`);
    failed++;
  }
}

const ROOT = join(import.meta.dirname ?? process.cwd(), "..");
const fixture = (name: string) => readFileSync(join(ROOT, "data", "test-reports", "children", name), "utf8");

/** Adult medicines and practices that must never reach a child as advice. */
const ADULT_ONLY = /aspirin|sertraline|atorvastatin|statin|paracetamol|acetaminophen|ibuprofen|1000 mg|kapal|bhastrika|intermittent fasting|alcohol|smok/i;
/**
 * The JSON a child sees as advice: everything except the warnings that name what
 * not to give and the marker explanations ("GGT is very sensitive to alcohol").
 */
const NOT_ADVICE = new Set(["medicationNote", "contraindications", "notes", "whyNormalMatters"]);
const adviceJson = (value: unknown) => JSON.stringify(value, (k, v) => (NOT_ADVICE.has(k) ? undefined : v));

const organStatus = (a: { organReport: { organs: Array<{ elements: Array<{ key: string; status: string }> }> } }, key: string) =>
  a.organReport.organs.flatMap((o) => o.elements).find((e) => e.key === key)?.status;

console.log("\n1) newborn jaundice (5 days): printed ranges decide");
{
  const a = await analyzeReportTextAsync(fixture("newborn-jaundice.txt"));
  const p = a.organReport.patient;
  check(p?.ageBand === "newborn" && p.ageDays === 5 && p.sex === "M", "a 5-day-old boy; the mother's 27 Y / F line is not his", p);
  check(!a.detectedDiseases.some((h) => h.slug === "liver-disease"), "bilirubin 11.8 inside its printed day-5 interval is not liver disease", a.detectedDiseases);
  check(!a.detectedDiseases.some((h) => h.slug === "thyroid"), "newborn TSH 9.5 inside its printed interval is not hypothyroidism", a.detectedDiseases);
  check(organStatus(a, "bilirubin") === "normal" && organStatus(a, "tsh") === "normal", "the Body Map shows bilirubin and TSH normal");
  const med = a.medicalAnalysis ?? [];
  check(med.find((m) => m.elementKey === "bilirubin")?.status === "normal", "Lab Results agree");
  check(a.carePlan === null, "no finding, so no care plan");
  check(!ADULT_ONLY.test(adviceJson(a)), "no adult medicine, dose or practice anywhere in the result");
  check(a.notes.some((n) => /This report is for a child \(age as printed: 5 Days\)/.test(n)), "the child note is shown", a.notes);
  check(a.formulaGaps.some((g) => g.slug === "liver-disease" && /adults only/.test(g.reason)), "the adult liver formula is skipped and said so", a.formulaGaps);
}

console.log("\n2) a child's care plan and activity (newborn, liver disease)");
{
  const newborn: Patient = { ageDays: 5, age: 0.014, ageBand: "newborn", sex: "M" };
  const plan = await buildCarePlan("liver-disease", { patient: newborn });
  check(plan.audience === "child", "the plan is written for a child");
  check(plan.topDoctors.every((d) => d.medications.length === 0), "no medicines are listed for a child");
  check(/weight and age by the paediatrician/.test(plan.medicationNote ?? "") && /Aspirin is not given to anyone under 16/.test(plan.medicationNote ?? ""), "the medicine note says the paediatrician sets a weight-based dose and no aspirin under 16", plan.medicationNote);
  check(plan.exercises.some((e) => e.name === "Tummy time"), "activity is tummy time and play", plan.exercises.map((e) => e.name));
  check(!ADULT_ONLY.test(adviceJson(plan)) && !/pranayama|150 min/i.test(adviceJson(plan.exercises)), "no adult medicine, Kapalabhati or adult exercise target in the plan");
  check(plan.topDoctors.every((d) => /pediatric|paediatric|neonatology/i.test(d.specialty)), "only paediatric doctors are listed (none rather than an adult specialist)", plan.topDoctors.map((d) => d.specialty));
  check(!plan.disclaimers.some((d) => /verified real specialists/i.test(d)), "the plan no longer claims verified real specialists", plan.disclaimers);
  const yoga = getInstantYogaRecommendation("liver-disease", newborn);
  check(yoga !== null && yoga.asanas.some((a) => a.name === "Tummy time") && yoga.pranayama.length === 0, "the yoga view gets the child's activity and no pranayama", yoga);
  check(yoga !== null && yoga.contraindications.some((c) => /Kapalabhati.*not for children/.test(c)), "and says breathing techniques are not for children");
  check(yoga !== null && yoga.citations.some((c) => /WHO/.test(c.sourceTitle)), "citing the WHO guideline");
}
{
  const school: Patient = { age: 8, ageBand: "child" };
  const plan = await buildCarePlan("diabetes", { patient: school });
  check(plan.exercises.some((e) => /60 minutes a day/.test(e.frequency)), "a school-age child gets about 60 minutes of active play a day (WHO 2020)", plan.exercises);
  const toddler: Patient = { age: 3.5, ageBand: "child" };
  const plan2 = await buildCarePlan("diabetes", { patient: toddler });
  check(plan2.exercises.some((e) => /180 minutes/.test(e.frequency)), "a 3-year-old gets the under-5 plan (180 minutes of play, WHO 2019)", plan2.exercises);
}

console.log("\n3) adult care plans: honest doctors and medicines");
{
  const liver = await buildCarePlan("liver-disease");
  check(liver.audience === "adult", "no patient means an adult plan");
  check(liver.topDoctors.every((d) => d.medications.length === 0) && /no reviewed list/.test(liver.medicationNote ?? ""), "liver disease has no curated list: no medicines and a note, never paracetamol 1000 mg", liver.medicationNote);
  check(!/acetaminophen|1000 mg/i.test(JSON.stringify(liver)), "no generic paracetamol anywhere");
  check(liver.topDoctors.every((d) => /gastro|hepat/i.test(d.specialty)), "only liver specialists are listed", liver.topDoctors.map((d) => d.specialty));
  check(liver.topDoctors.length === 5 || liver.disclaimers.some((d) => /fewer than five|No doctor in this app's list/.test(d)), "fewer than five doctors is said, never padded with another specialty", liver.disclaimers);
  check(!liver.disclaimers.some((d) => /verified real specialists/i.test(d)), "no verified-specialist claim");
  const diabetes = await buildCarePlan("diabetes");
  const meds = diabetes.topDoctors[0]?.medications ?? [];
  check(meds.length > 0 && meds.length <= 10 && meds.every((m) => m.dose === "Set by your doctor"), "curated medicines are listed without a made-up dose", meds.map((m) => m.dose));
  check(diabetes.topDoctors.every((d) => /endocrin/i.test(d.specialty)), "only endocrinologists for diabetes", diabetes.topDoctors.map((d) => d.specialty));
}

console.log("\n4) 8-month-old with anaemia");
{
  const a = analyzeReportText(fixture("infant-anaemia-8-months.txt"));
  const hit = a.detectedDiseases.find((h) => h.slug === "anemia");
  check(hit?.kind === "lab-defined", "Hb 9.8 at 8 months is anaemia, a lab finding", a.detectedDiseases);
  check(hit !== undefined && hit.evidence.some((e) => /< 10\.5 .*child 6 to 23 months/.test(e)), "against the WHO 2024 cut-off for 6 to 23 months (10.5)", hit?.evidence);
  check(hit !== undefined && hit.evidence.some((e) => /Ferritin 8 ng\/mL < 12/.test(e)), "ferritin under 12 (under 5 years) is iron-deficiency evidence", hit?.evidence);
  check(hit !== undefined && hit.evidence.some((e) => /MCV 68 fL < 70/.test(e)), "MCV is judged by the printed lower limit, not the adult 80", hit?.evidence);
}
{
  // Under 6 months WHO sets no cut-off: the lab's printed range still flags the value.
  const t = "Age/Sex: 3 Months / F\nHemoglobin 9.5 g/dL 9.0 - 14.0\nPlatelet Count 280000 /uL 150000 - 450000";
  const a = analyzeReportText(t);
  check(!a.detectedDiseases.some((h) => h.slug === "anemia"), "no anaemia call under 6 months");
  check(organStatus(a, "hemoglobin") === "normal", "and Hb 9.5 inside a 3-month printed range is normal, not adult-low");
}

console.log("\n5) 6-year-old with LDL 135");
{
  const a = analyzeReportText(fixture("child-ldl-6-years.txt"));
  check(!a.detectedDiseases.some((h) => h.slug === "heart-disease"), "a child's LDL is never called heart disease", a.detectedDiseases);
  const signals = inferDiseasesFromLabs(a.labCatalog, a.organReport.patient);
  check(signals.filter((s) => s.slug === "heart-disease").every((s) => s.tier === "atRisk"), "it is a watch band at most", signals);
  check(a.formulaGaps.some((g) => g.slug === "heart-disease" && /adults only/.test(g.reason)), "Framingham is skipped for a child and said so");
}

console.log("\n6) 18-month-old: values inside the printed range");
{
  const a = analyzeReportText(fixture("toddler-alt-18-months.txt"));
  check(a.detectedDiseases.length === 0, "ALT 45 inside 5 - 45 and AST inside its range: no finding", a.detectedDiseases);
  check(organStatus(a, "ast") === "normal", "AST 52 in a printed 20 - 60 is normal (the adult limit is 34)");
}
{
  const a = analyzeReportText("Age: 18 Months  Sex: M\nSGPT (ALT) 60 U/L\nTotal Leucocyte Count 9000 /uL");
  const alt = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === "alt");
  check(alt?.status === "informational" && alt.referenceText === NO_CHILD_RANGE_TEXT, "with no printed range a child's value is not judged by the adult range", alt);
  check(alt !== undefined && /no children's range/.test(alt.whatItMeans), "and the explanation says so", alt?.whatItMeans);
  check(!a.detectedDiseases.some((h) => h.slug === "liver-disease"), "and no liver finding");
}
{
  // A panic value still raises a flag with no printed range.
  const a = analyzeReportText("Age: 3 Years  Sex: F\nHemoglobin 6.0 g/dL\nPlatelet Count 250000 /uL");
  check(organStatus(a, "hemoglobin") === "low", "a child's Hb 6.0 is flagged even with no printed range (panic value)");
  check(a.detectedDiseases.some((h) => h.slug === "anemia"), "and is severe anaemia by the WHO cut-off for 24 to 59 months");
}

console.log("\n7) 15-year-old with diabetes: a child's care plan");
{
  const a = await analyzeReportTextAsync(fixture("adolescent-diabetes-15-years.txt"));
  check(a.primaryDisease?.slug === "diabetes" && a.primaryDisease.tier === undefined, "HbA1c 7.0 is diabetes (ADA criteria apply to youth)", a.primaryDisease);
  check(a.carePlan?.audience === "child", "the care plan is a child's");
  check(a.carePlan !== null && a.carePlan.topDoctors.every((d) => d.medications.length === 0) && !!a.carePlan.medicationNote, "no medicines, a paediatric medication note instead");
  check(a.carePlan !== null && a.carePlan.exercises.some((e) => /60 minutes a day/.test(e.frequency)), "about 60 minutes of active play a day (WHO 2020)");
  check(a.yogaRecommendation !== null && a.yogaRecommendation !== undefined && a.yogaRecommendation.pranayama.length === 0, "the yoga view has no pranayama");
  check(!ADULT_ONLY.test(adviceJson(a)), "no adult medicine, dose, habit or Kapalabhati anywhere in the advice");
  const howToFix = (a.medicalAnalysis ?? []).flatMap((m) => m.howToFix);
  check(!howToFix.some((l) => /alcohol|smok|fasting|supplement|\bmg\b|weight/i.test(l)), "Lab Results advice has no adult habits or doses", howToFix);
  check(howToFix.some((l) => /paediatrician decides the next step/.test(l)), "and points to the paediatrician");
  const organFixes = a.organReport.organs.flatMap((o) => o.elements).flatMap((e) => e.fixes);
  check(!organFixes.some((l) => /alcohol|smok|intermittent fasting|lose \d/i.test(l)), "the Body Map advice has none either");
}

console.log("\n8) an adult's age printed in years, months and days");
{
  const body = "\nHbA1c 7.2 % 4.0 - 5.6\nLDL Cholesterol 172 mg/dL < 100\nHemoglobin 12.4 g/dL 12.0 - 15.0\nSerum Creatinine 1.0 mg/dL 0.6 - 1.1";
  const a = analyzeReportText("Age/Sex: 30 Y 7 M 0 D / Female" + body);
  const b = analyzeReportText("Age/Sex: 30 Years / Female" + body);
  const view = (x: typeof a) => JSON.stringify({ d: x.detectedDiseases, o: x.organReport.organs, c: x.labCatalog, g: x.formulaGaps });
  check(view(a) === view(b), "30 Y 7 M 0 D gives the same analysis as 30 Years");
  check(!a.notes.some((n) => /This report is for a child/.test(n)), "and no child note");
}

console.log("\n9) pregnancy: WHO pregnancy cut-offs for anaemia");
{
  const F = "Age/Sex: 28 Y / F\nClinical: 24 weeks pregnant (second trimester)\n";
  const a = analyzeReportText(F + "Hemoglobin 10.7 g/dL\nPlatelet Count 250000 /uL");
  check(a.organReport.patient?.pregnant === true && a.organReport.patient.trimester === 2, "the pregnancy and trimester are read");
  check(!a.detectedDiseases.some((h) => h.slug === "anemia"), "Hb 10.7 in the second trimester is not anaemia (WHO: below 10.5)");
  check(a.notes.some((n) => /states a pregnancy \(second trimester\)/.test(n)), "the pregnancy note is shown", a.notes);
  const b = analyzeReportText(F + "Hemoglobin 10.2 g/dL\nPlatelet Count 250000 /uL");
  check(b.detectedDiseases.find((h) => h.slug === "anemia")?.evidence.some((e) => /pregnancy, second trimester/.test(e)) === true, "Hb 10.2 in the second trimester is anaemia, by the pregnancy cut-off");
}

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all child-safety checks passed");
process.exit(0);
