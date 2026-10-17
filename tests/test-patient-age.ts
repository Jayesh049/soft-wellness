/**
 * Patient header parsing: age in every printed form, the age band, sex,
 * pregnancy, and the lines that belong to someone else (no DB, no LLM).
 * Run:  npx tsx tests/test-patient-age.ts
 *
 * A child's age is printed in years, months and days ("0 Y 6 M 10 D"), in one
 * unit ("8 Months", "10 Days", "2 Wks") or as a date of birth. Reading
 * "8 Months" as 8 years, or an unknown age as an adult, put adult ranges and an
 * adult care plan on a baby's report.
 */

import { parsePatient } from "../src/report/analyzeReport.js";
import { ageBandOf } from "../src/report/interpretLab.js";

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg, got === undefined ? "" : `(got ${JSON.stringify(got)})`);
    failed++;
  }
}

/** A fixed analysis day, so a date of birth with no report date gives the same age every run. */
const TODAY = new Date(Date.UTC(2026, 9, 17));
const p = (text: string) => parsePatient(text, TODAY);

console.log("\n1) a child's age in years, months and days");
{
  const a = p("Age/Sex : 0 Y 6 M 10 D / Male");
  check(a.ageDays === 193 && a.ageBand === "infant" && a.sex === "M", "0 Y 6 M 10 D / Male is a 193-day-old boy, infant", a);
  check(a.ageText === "0 Y 6 M 10 D" && a.ageSource === "printed", "the age is kept as printed", a);
}
{
  const a = p("Age/Gender: 1 Yr 2 Mon / Male");
  check(a.age !== undefined && Math.abs(a.age - 1.167) < 0.01 && a.ageBand === "toddler" && a.sex === "M", "1 Yr 2 Mon is about 1.17 years, toddler", a);
}
{
  const a = p("Age/Sex: 1 Y 6 M / F");
  check(a.age === 1.5 && a.sex === "F", "1 Y 6 M / F: the F after the months is the sex", a);
}
{
  const a = p("Age/Sex: 30 Y 7 M 0 D / Female");
  check(a.age === 30 && a.ageBand === "adult" && a.sex === "F", "30 Y 7 M 0 D is an adult of 30 (whole years from 18)", a);
}

console.log("\n2) one unit: months, weeks, days");
{
  const a = p("Age/Sex: 8 Months / F");
  check(a.ageDays === 244 && a.age !== undefined && a.age < 1 && a.ageBand === "infant" && a.sex === "F", "8 Months is about 0.67 years, never 8 years", a);
}
check(p("Age: 8 Months").ageBand === "infant", "Age: 8 Months alone is an infant", p("Age: 8 Months"));
check(p("Age : 6 Mths  Sex: Female").ageDays === 183, "6 Mths is 183 days", p("Age : 6 Mths  Sex: Female"));
{
  const a = p("Age: 10 Days Sex: M");
  check(a.ageDays === 10 && a.ageBand === "newborn" && a.sex === "M", "10 Days is a newborn boy", a);
}
check(p("Age/Sex: 2 Wks / M").ageDays === 14 && p("Age/Sex: 2 Wks / M").ageBand === "newborn", "2 Wks is 14 days, newborn", p("Age/Sex: 2 Wks / M"));
{
  const a = p("Age: 18 Months");
  check(a.age === 1.5 && a.ageBand === "toddler", "18 Months is 1.5 years, toddler", a);
}

console.log("\n3) adult regressions (the formats the corpus prints)");
{
  const a = p("Age/Sex: 40 Years / Female");
  check(a.age === 40 && a.sex === "F" && a.ageBand === "adult" && a.ageDays === undefined, "40 Years / Female", a);
}
check(p("Age / Gender : 29Y / F").age === 29 && p("Age / Gender : 29Y / F").sex === "F", "29Y / F", p("Age / Gender : 29Y / F"));
check(p("34 Yrs / Female").age === 34 && p("34 Yrs / Female").sex === "F", "34 Yrs / Female with no labels", p("34 Yrs / Female"));
check(p("Sex/Age: Female / 29 Years").age === 29, "Sex/Age reversed", p("Sex/Age: Female / 29 Years"));
{
  // With no year part, "5 M" is read as 5 years, male (documented choice).
  const a = p("Age/Sex: 5 M");
  check(a.age === 5 && a.sex === "M", "a bare 5 M is 5 years, male", a);
}

console.log("\n4) date of birth");
{
  const a = p("Name: Test Baby  DOB: 12/09/2026  Collected on: 17/10/2026  Sex: F");
  check(a.ageDays === 35 && a.ageSource === "dob" && a.ageBand === "infant", "DOB 12/09/2026 (day first) to the collection date is 35 days", a);
}
{
  const a = p("D.O.B: 2026-04-01 Report Date: 2026-10-01");
  check(a.ageDays === 183 && a.ageSource === "dob", "ISO dates: 183 days", a);
}
{
  const a = p("DOB: 12-Sep-2026");
  check(a.ageDays === 35 && a.ageSource === "dob-analysis-date", "with no report date the age is counted to the day of analysis, and says so", a);
}
check(p("Age: 40 Years\nDOB: 01/01/2026").age === 40, "a printed age wins over a date of birth", p("Age: 40 Years\nDOB: 01/01/2026"));

console.log("\n5) another person's line is never the patient's");
{
  const a = p("Patient: Mr X  Age/Sex: 30 Y / M\nPartner's Name: Mrs Y  Age/Sex: 27 Y / F");
  check(a.age === 30 && a.sex === "M", "the partner's 27 Y / F is not read", a);
}
{
  const a = p("Partner's Name: Mrs Y  Age/Sex: 27 Y / F\nPatient: Mr X  Age/Sex: 30 Y / M");
  check(a.age === 30 && a.sex === "M", "even when the partner is printed first", a);
}
{
  // A two-row header (labels, then values): the value row under a partner label goes too.
  const a = p("PatientName: ~~ AgeY/M  UHIDNo:\nMr. [NAME] 30v 100000000\nPartner's Name: ~~ AgeY/F  Date:dd/mm/yyyy\nMrs. [PARTNER] 27Y 24/06/2026");
  check(a.age === undefined && a.sex === undefined, "an unreadable patient age stays unknown; the partner's 27Y is not used", a);
}
{
  const a = p("Mother's Name: Test Mother  Age/Sex: 28 Yrs / F\nAge: 5 Days  Sex: M");
  check(a.ageDays === 5 && a.sex === "M", "the mother's age and sex on a baby's report are not the baby's", a);
}

console.log("\n6) pregnancy, only from a positive statement");
const F = "Age/Sex: 28 Y / F\n";
check(p(F + "Clinical: 24 weeks pregnant").pregnant === true && p(F + "Clinical: 24 weeks pregnant").trimester === 2, "24 weeks pregnant is the second trimester", p(F + "Clinical: 24 weeks pregnant"));
check(p(F + "Pregnancy: 2nd trimester").trimester === 2, "Pregnancy: 2nd trimester", p(F + "Pregnancy: 2nd trimester"));
check(p(F + "Gestational age: 10 weeks").trimester === 1, "gestational age 10 weeks is the first trimester", p(F + "Gestational age: 10 weeks"));
check(p(F + "Obstetric history: G2P1").pregnant === true, "G2P1 is a pregnancy in progress", p(F + "Obstetric history: G2P1"));
check(p(F + "Obstetric history: G2P1A1").pregnant === undefined, "G2P1A1 is not (2 pregnancies, 1 delivery, 1 abortion)", p(F + "Obstetric history: G2P1A1"));
check(p(F + "Urine pregnancy test: Negative").pregnant === undefined, "a pregnancy test line is never a pregnancy", p(F + "Urine pregnancy test: Negative"));
check(
  p(F + "TSH reference: 1st trimester 0.1 - 2.5\n2nd trimester 0.2 - 3.0\n3rd trimester 0.3 - 3.0").pregnant === undefined,
  "a trimester legend with ranges is not a pregnancy",
  p(F + "TSH reference: 1st trimester 0.1 - 2.5\n2nd trimester 0.2 - 3.0")
);
check(p("Age/Sex: 30 Y / M\n24 weeks pregnant").pregnant === undefined, "never for a man", p("Age/Sex: 30 Y / M\n24 weeks pregnant"));
check(p("Age: 5 Days Sex: M\nGestational age: 38 weeks").pregnant === undefined, "a newborn's gestational age is not a pregnancy", p("Age: 5 Days Sex: M\nGestational age: 38 weeks"));

console.log("\n7) unknown age stays unknown");
check(p("Hemoglobin 12.5 g/dL").age === undefined && p("Hemoglobin 12.5 g/dL").ageBand === undefined, "no age printed: no age and no band (adult logic runs, with a note)", p("Hemoglobin 12.5 g/dL"));
check(p("Age: 0 Years").age === undefined, "an age of 0 with no months or days is not used", p("Age: 0 Years"));

console.log("\n8) age bands");
check(ageBandOf({ ageDays: 27 }) === "newborn" && ageBandOf({ ageDays: 28 }) === "infant", "newborn is under 28 days");
check(ageBandOf({ age: 0.99 }) === "infant" && ageBandOf({ age: 1 }) === "toddler", "infant is under 1 year");
check(ageBandOf({ age: 2.9 }) === "toddler" && ageBandOf({ age: 3 }) === "child", "toddler is 1 to under 3");
check(ageBandOf({ age: 9.9 }) === "child" && ageBandOf({ age: 10 }) === "adolescent", "child is 3 to under 10");
check(ageBandOf({ age: 17.9 }) === "adolescent" && ageBandOf({ age: 18 }) === "adult", "adolescent is 10 to under 18");
check(ageBandOf({}) === undefined, "no age, no band");

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all patient-age checks passed");
