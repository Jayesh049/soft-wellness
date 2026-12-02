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
import { analyzeReportText, analyzeReportTextAsync, parsePatient } from "../src/report/analyzeReport.js";
import { inferDiseasesFromLabs } from "../src/report/inferDiseasesFromLabs.js";
import { NO_CHILD_RANGE_TEXT, type Patient } from "../src/report/interpretLab.js";
import { analyzeElementsDeterministic, CONJUGATED_JAUNDICE_TIMING } from "../src/medical/recommend.js";
import { buildCarePlan } from "../src/care/carePlan.js";
import { childActivityExport } from "../src/care/childActivity.js";
import { getInstantYogaRecommendation } from "../src/ayurveda/recommend.js";
import { PRACTICES } from "../src/lifestyle/practiceRegistry.js";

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
  check(howToFix.some((l) => /pediatrician decides the next step/.test(l)), "and points to the pediatrician (US spelling, as in the rest of the report copy)");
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

console.log("\n10) a newborn's age in hours, days or '0 Y' still gets a child's rules (Phase 5b review)");
for (const ageLine of ["Age/Sex: 0 Y / M", "Age: 36 Hours  Sex: M", "Age/Sex: 5 D / M"]) {
  const text = fixture("newborn-jaundice.txt").replace("Age/Sex: 5 Days / Male", ageLine);
  const a = await analyzeReportTextAsync(text);
  const p = a.organReport.patient;
  check(p?.ageBand === "newborn" || p?.ageBand === "infant", `${ageLine}: read as a baby`, p);
  check(!a.detectedDiseases.some((h) => h.slug === "liver-disease"), `${ageLine}: day-5 jaundice is not liver disease`, a.detectedDiseases);
  check(!ADULT_ONLY.test(adviceJson(a)) && !/\btea\b|coffee/i.test(adviceJson(a.organReport)), `${ageLine}: no adult medicine, practice, tea or alcohol in the advice`);
  const plan = await buildCarePlan("liver-disease", { patient: parsePatient(text) });
  check(plan.audience === "child" && !/kapal|pranayama/i.test(JSON.stringify(plan.exercises)), `${ageLine}: a care plan would be a child's, with no Kapalbhati`, plan.exercises.map((e) => e.name));
}
{
  const a = analyzeReportText("NEONATAL LABORATORY REPORT (synthetic)\nAge/Sex: 0 Y / M\nHemoglobin 9.0 g/dL\nPlatelet Count 250000 /uL 150000 - 450000");
  check(a.notes.some((n) => /prints the age as 0 Y/.test(n) && /under 1 year/.test(n)), "0 Y: a note says the exact age is not known and the baby's rules are used", a.notes);
  check(!a.detectedDiseases.some((h) => h.slug === "anemia"), "0 Y: no anaemia call (WHO sets no cut-off under 6 months, the safer side)");
}

console.log("\n11) an adult with a duration in the history keeps the adult's verdicts");
{
  const a = await analyzeReportTextAsync(
    "Clinical history: Known diabetic for 10 years 6 months\nAge/Sex: 55 Years / Male\nLDL Cholesterol 190 mg/dL < 100\nSerum Creatinine 2.1 mg/dL 0.7 - 1.3\nSGPT (ALT) 120 U/L 7 - 56\nHbA1c 8.1 % 4.0 - 5.6"
  );
  check(a.organReport.patient?.age === 55, "the age is 55, not 10.5", a.organReport.patient);
  const slugs = a.detectedDiseases.map((h) => h.slug);
  check(["heart-disease", "kidney-disease", "liver-disease", "diabetes"].every((s) => slugs.includes(s)), "LDL 190, creatinine 2.1, ALT 120 and HbA1c 8.1 are judged as an adult's", slugs);
  check(a.carePlan?.audience === "adult", "and the care plan is an adult's", a.carePlan?.audience);
}

console.log("\n12) a sick child with no printed ranges is never an all-clear (decision 6)");
{
  const t = "Age/Sex: 8 Y / M\nSGPT (ALT) 450 U/L\nSGOT (AST) 380 U/L\nSerum Creatinine 4.5 mg/dL\nBlood Urea 180 mg/dL\nTSH 80 uIU/mL\nHemoglobin 9.0 g/dL";
  const a = analyzeReportText(t);
  const med = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient);
  const hb = med.find((m) => m.elementKey === "hemoglobin");
  check(hb?.status === "low" && /WHO 2024/.test(hb.referenceText ?? ""), "haemoglobin 9.0 at 8 years is graded by the WHO cut-off (11.5) and low", hb?.referenceText);
  const notJudged = med.filter((m) => m.notJudged).map((m) => m.elementKey).sort();
  check(JSON.stringify(notJudged) === JSON.stringify(["alt", "ast", "creatinine", "tsh", "urea"]), "ALT, AST, creatinine, urea and TSH are marked as not judged", notJudged);
  check(med.filter((m) => m.notJudged).every((m) => /could not be judged for a child without the lab's own range/.test(m.whatItMeans)), "and each explanation says so plainly");
  check(a.notes.some((n) => /^5 values could not be judged for a child without the lab's own range/.test(n)), "a note counts and names them", a.notes);
  const map = a.organReport.organs.flatMap((o) => o.elements).find((e) => e.key === "alt");
  check(map?.status === "not-found" && /could not be judged for a child/.test(map.statusNote), "the Body Map says the same", map?.statusNote);
  const healthy = analyzeElementsDeterministic(analyzeReportText("Age/Sex: 8 Y / M\nHemoglobin 12.5 g/dL").labCatalog, { age: 8, ageBand: "child", sex: "M" });
  check(healthy[0]?.status === "normal" && !healthy[0].notJudged, "a healthy child's Hb 12.5 is normal by the WHO cut-off");
  const veryHigh = analyzeElementsDeterministic(analyzeReportText("Age/Sex: 8 Y / M\nHemoglobin 19.5 g/dL").labCatalog, { age: 8, ageBand: "child", sex: "M" });
  check(veryHigh[0]?.status === "informational" && veryHigh[0].notJudged !== undefined, "Hb 19.5 at 8 years (above any child's normal, WHO sets no upper cut-off) is not called normal", veryHigh[0]?.status);
  const infant = analyzeElementsDeterministic(analyzeReportText("Age/Sex: 3 Months / F\nHemoglobin 9.2 g/dL").labCatalog, { ageDays: 91, ageBand: "infant", sex: "F" });
  check(infant[0]?.status === "informational" && infant[0].notJudged !== undefined, "under 6 months (no WHO cut-off) Hb with no printed range is not judged", infant[0]);
}

console.log("\n13) a baby's conjugated jaundice gets 'see the paediatrician soon' (decision 7, AAP 2022)");
{
  const t = "Age/Sex: 6 Weeks / F\nDirect Bilirubin 6.5 mg/dL 0.0 - 0.3\nGGT 400 U/L 10 - 160\nTotal Bilirubin 9 mg/dL 0.3 - 12";
  const a = analyzeReportText(t);
  const direct = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).find((m) => m.elementKey === "direct-bilirubin");
  check(direct?.urgency === "soon" && direct.howToFix.some((l) => l.includes(CONJUGATED_JAUNDICE_TIMING)), "direct bilirubin 6.5 at 6 weeks: soon, with the prompt-review wording", direct?.howToFix);
  check(a.notes.some((n) => /^See the paediatrician soon/.test(n) && /above 1\.0 mg\/dL/.test(n)), "and a note at the top of the analysis", a.notes);
  const noRange = analyzeReportText("Age/Sex: 3 Weeks / M\nDirect Bilirubin 1.4 mg/dL\nTotal Bilirubin 6.0 mg/dL");
  check(noRange.notes.some((n) => /^See the paediatrician soon/.test(n)), "direct 1.4 mg/dL with no printed range still raises it (above 1.0 at any age)", noRange.notes);
  const umol = analyzeReportText("Age/Sex: 3 Weeks / M\nDirect Bilirubin 30 umol/L 0 - 5");
  check(umol.notes.some((n) => /^See the paediatrician soon/.test(n)), "direct bilirubin 30 umol/L (1.75 mg/dL) is converted and raises it", umol.notes);
  const fine = analyzeReportText("Age/Sex: 3 Weeks / M\nDirect Bilirubin 0.6 mg/dL 0.0 - 0.6\nTotal Bilirubin 8.0 mg/dL 1.0 - 12.0");
  check(!fine.notes.some((n) => /paediatrician soon/.test(n)), "direct 0.6 of total 8.0 (8 percent) does not");
  const older = analyzeReportText("Age/Sex: 3 Y / M\nDirect Bilirubin 1.5 mg/dL 0.0 - 0.3");
  check(!older.notes.some((n) => /paediatrician soon/.test(n)), "the baby rule is for newborns and infants only");
}

console.log("\n14) adult advice lines never reach a child (Phase 5b review)");
{
  const panel = [
    "LDL Cholesterol 190 mg/dL < 110",
    "HDL Cholesterol 25 mg/dL > 40",
    "Triglycerides 260 mg/dL < 100",
    "SGPT (ALT) 90 U/L 5 - 45",
    "SGOT (AST) 95 U/L 10 - 60",
    "GGT 120 U/L 5 - 40",
    "Fasting Insulin 40 uIU/mL 2 - 20",
    "Total Leucocyte Count 21000 /uL 5000 - 15000",
    "Serum Creatinine 1.9 mg/dL 0.2 - 0.6",
    "Hemoglobin 8.0 g/dL 11.0 - 14.0",
    "Direct Bilirubin 2.5 mg/dL 0.0 - 0.3"
  ].join("\n");
  const bands: Array<[string, number]> = [
    ["Age/Sex: 5 Days / M", 5],
    ["Age/Sex: 6 Weeks / F", 42],
    ["Age/Sex: 2 Y / M", 730],
    ["Age/Sex: 9 Y / F", 3287]
  ];
  for (const [head, days] of bands) {
    const a = analyzeReportText(head + "\n" + panel);
    const lines = [
      ...a.organReport.organs.flatMap((o) => o.elements).flatMap((e) => e.fixes),
      ...analyzeElementsDeterministic(a.labCatalog, a.organReport.patient).flatMap((m) => m.howToFix)
    ];
    const bad = lines.filter(
      (l) =>
        /brisk|x\/week|days\/week|min\/week|\d+\s*min\b|sleep \d|\d\s*hrs?\b|aerobic|strength training/i.test(l) ||
        (days < 5 * 365 && /\b(?:nuts?|walnuts?|almonds?)\b/i.test(l)) ||
        (days < 183 && /\bhydrat|water|\bdrinks?\b|\bfoods?\b|\beat\b|\bdiet\b|carbohydrate|\biron\b|vitamin/i.test(l))
    );
    check(bad.length === 0, `${head}: no nuts under 5, no adult exercise prescription or sleep hours, nothing to eat or drink under 6 months`, [...new Set(bad)]);
  }
}

console.log("\n15) one WHO child activity source for the backend and the frontend");
{
  const json = JSON.parse(readFileSync(join(ROOT, "frontend", "lib", "child-activity.json"), "utf8"));
  check(
    JSON.stringify(json) === JSON.stringify(childActivityExport()),
    "frontend/lib/child-activity.json matches src/care/childActivity.ts (run: npx tsx scripts/export-child-activity.ts)"
  );
  const raw = (await import("../frontend/components/report/journal/child-activity.js")) as Record<string, unknown>;
  const ca = (raw.childActivityGuide ? raw : (raw.default as Record<string, unknown>)) as typeof import("../frontend/components/report/journal/child-activity.js");
  const toddler = ca.childActivityGuide({ age: 2, ageBand: "toddler" });
  const plan = await buildCarePlan("diabetes", { patient: { age: 2, ageBand: "toddler" } });
  check(
    toddler !== null && toddler.items.map((i) => i.name).join("|") === plan.exercises.map((e) => e.name).join("|"),
    "a 2-year-old sees the same activities in the journal as in the care plan",
    [toddler?.items.map((i) => i.name), plan.exercises.map((e) => e.name)]
  );

  console.log("\n16) the Lifestyle library for a child lists only practices safe for the age (decision 9)");
  const named = (id: string) => PRACTICES.find((x) => x.id === id)!;
  const eight = { age: 8, ageBand: "child" as const };
  check(!ca.practiceSafeForChild(named("kapalabhati"), eight) && !ca.practiceSafeForChild(named("bhastrika"), eight), "Kapalabhati and Bhastrika (forceful breathing) are left out for a child");
  check(!ca.practiceSafeForChild(named("nadi-shodhana"), eight), "breath holding is left out");
  check(!ca.practiceSafeForChild(named("sarvangasana"), eight), "an intermediate pose (shoulder stand) is left out");
  check(ca.practiceSafeForChild(named("tadasana"), eight) && ca.practiceSafeForChild(named("bhramari"), eight), "gentle poses and humming breath stay for an 8-year-old");
  check(PRACTICES.every((x) => !ca.practiceSafeForChild(x, { ageDays: 42, ageBand: "infant" })), "a baby gets no library practice (play for the age instead)");
  check(PRACTICES.every((x) => ca.practiceSafeForChild(x, { age: 30, ageBand: "adult" })) && PRACTICES.every((x) => ca.practiceSafeForChild(x, null)), "an adult or an unknown age keeps the whole library");
  check(/Kapalabhati, Bhastrika/.test(ca.CHILD_LIBRARY_NOTE) && /written for adults/.test(ca.CHILD_LIBRARY_NOTE), "the library note says why they are left out");
}

console.log("\n17) a child's urine routine and the tests read since track R");
{
  const t = [
    "Age/Sex: 6 Y / F",
    "URINE ROUTINE AND MICROSCOPY",
    "Nitrite:            Positive     Normal: Negative",
    "Pus Cells:          15-20 /hpf   Normal: 0-5 /hpf",
    "Urine Ketones:      Negative",
    "Serum Magnesium     1.5 mg/dL"
  ].join("\n");
  const a = analyzeReportText(t);
  const labs = analyzeElementsDeterministic(a.labCatalog, a.organReport.patient);
  const nitrite = labs.find((m) => m.elementKey === "urine-nitrite");
  check(nitrite?.status === "abnormal" && nitrite.measuredValue === undefined, "a positive nitrite is out of range at any age (negative is normal for everyone), with no number made up", nitrite);
  check(labs.find((m) => m.elementKey === "urine-pus-cells")?.status === "high", "pus cells 15-20 /hpf above the printed 0-5 are high for a child too (the printed range decides)");
  const mg = labs.find((m) => m.elementKey === "magnesium");
  check(mg?.status === "informational" && mg.referenceText === NO_CHILD_RANGE_TEXT, "a newly read test with no printed range is not judged for a child by the adult range", mg);
  check(labs.every((m) => !m.howToFix.some((l) => /alcohol|smok|supplement|\bmg\b/i.test(l))), "the advice for the new tests has no adult habit or dose", labs.flatMap((m) => m.howToFix));
}

console.log("\n18) the Body map's Everyday support for a child has no adult habit (final verification, DEMO B)");
{
  const rawDetail = (await import("../frontend/lib/body-map-organ-detail.js")) as Record<string, unknown>;
  const detail = (rawDetail.organDetailContent ? rawDetail : (rawDetail.default as Record<string, unknown>)) as typeof import("../frontend/lib/body-map-organ-detail.js");
  const rawData = (await import("../frontend/lib/body-map-data.js")) as Record<string, unknown>;
  const data = (rawData.organsForGender ? rawData : (rawData.default as Record<string, unknown>)) as typeof import("../frontend/lib/body-map-data.js");
  const cards = (["male", "female"] as const).flatMap((g) => data.organsForGender(g).map((o) => ({ slug: o.slug, g })));
  // "Avoid smoke" (keeping away from smoke) is advice for any age; drinking and smoking are not.
  const childBad = cards.flatMap(({ slug, g }) =>
    detail.organDetailContent(slug, g, true).support.filter((r) => ADULT_ONLY.test(r.text.replace(/\bsmoke\b/gi, ""))).map((r) => `${g} ${slug}: ${r.text}`)
  );
  check(cards.length > 20 && childBad.length === 0, `no support line on ${cards.length} cards names alcohol, smoking or an adult medicine for a child`, childBad);
  check(cards.every(({ slug, g }) => detail.organDetailContent(slug, g, true).support.length >= 3), "every card still has at least 3 support lines for a child");
  const blood = detail.organDetailContent("blood", "male", true).support.map((r) => r.text);
  check(!blood.some((t) => /alcohol/i.test(t)) && blood.length === 3, "the 8-month-old's Blood card has no alcohol line", blood);
  check(detail.organDetailContent("lungs", "male", true).support.some((r) => /Avoid smoke/.test(r.text)), "the Lungs card keeps 'Avoid smoke' for a child");
  check(
    cards.every(({ slug, g }) => detail.organDetailContent(slug, g).support.length === detail.organDetailContent(slug, g, false).support.length) &&
      detail.organDetailContent("blood", "male").support.some((r) => /alcohol/i.test(r.text)),
    "an adult or an unknown age keeps every line"
  );
}

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all child-safety checks passed");
process.exit(0);
