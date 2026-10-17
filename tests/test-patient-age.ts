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
{
  // "0 Y" is a baby under 1 year: the infant band (the safer side), with no age in months.
  const a = p("Age/Sex: 0 Y / M");
  check(a.age === undefined && a.ageDays === undefined && a.ageBand === "infant" && a.sex === "M" && a.ageText === "0 Y", "0 Y / M is a baby boy under 1 year: infant band, no exact age", a);
  check(p("Age: 0 Years").age === undefined && p("Age: 0 Years").ageBand === "infant", "Age: 0 Years alone is the infant band, never an unknown (adult) age", p("Age: 0 Years"));
}

console.log("\n8) age bands");
check(ageBandOf({ ageDays: 27 }) === "newborn" && ageBandOf({ ageDays: 28 }) === "infant", "newborn is under 28 days");
check(ageBandOf({ age: 0.99 }) === "infant" && ageBandOf({ age: 1 }) === "toddler", "infant is under 1 year");
check(ageBandOf({ age: 2.9 }) === "toddler" && ageBandOf({ age: 3 }) === "child", "toddler is 1 to under 3");
check(ageBandOf({ age: 9.9 }) === "child" && ageBandOf({ age: 10 }) === "adolescent", "child is 3 to under 10");
check(ageBandOf({ age: 17.9 }) === "adolescent" && ageBandOf({ age: 18 }) === "adult", "adolescent is 10 to under 18");
check(ageBandOf({}) === undefined, "no age, no band");

console.log("\n9) the age comes from the Age field only (Phase 5b review)");
{
  // A duration elsewhere in the text is never the age.
  const a = p("Clinical history: Known diabetic for 10 years 6 months\nAge/Sex: 55 Years / Male");
  check(a.age === 55 && a.ageBand === "adult" && a.sex === "M", "'Known diabetic for 10 years 6 months' does not beat 'Age/Sex: 55 Years / Male'", a);
  const b = p("Age/Sex: 30 Y / M\nMarried life: 3 Y 2 M");
  check(b.age === 30 && b.sex === "M", "'Married life: 3 Y 2 M' on a 30 Y / M semen report is not the age", b);
  const c = p("Name: X\nAge/Sex: 0 Y 6 M 10 D / Male");
  check(c.ageDays === 193 && c.sex === "M", "years, months and days in the Age field are still read", c);
  const d = p("Gestational age: 38 weeks\nAge: 5 Days Sex: M");
  check(d.ageDays === 5 && d.ageBand === "newborn", "a gestational age printed first is not the baby's age", d);
}

console.log("\n10) hours, short month and day spellings");
for (const [text, days, band] of [
  ["Age: 36 Hours  Sex: M", 2, "newborn"],
  ["Age: 48 hrs", 2, "newborn"],
  ["Age: 10 Hrs", 0, "newborn"],
  ["Age/Sex: 5 D / M", 5, "newborn"],
  ["Age/Sex: 15 D/F", 15, "newborn"],
  ["Age: 6 Mon", 183, "infant"],
  ["Age/Sex: 6 Mon / F", 183, "infant"],
  ["Age/Sex: 7 Mnths / Male", 213, "infant"]
] as const) {
  const a = p(text);
  check(a.ageDays === days && a.ageBand === band, `${text}: ${days} days, ${band} (never read as years)`, a);
}
check(p("Age/Sex: 15 D/F").sex === "F" && p("Age/Sex: 7 Mnths / Male").sex === "M", "the sex after a day or month age is read");

console.log("\n11) M as months, not the sex");
{
  const a = p("Age/Sex: 5M/F");
  check(a.ageDays === 152 && a.ageBand === "infant" && a.sex === "F", "5M/F is 5 months and female (an M followed by a sex can only be months)", a);
  const b = p("Age: 11 M  Sex: Male");
  check(b.ageDays === 335 && b.ageBand === "infant" && b.sex === "M", "Age: 11 M with a separate Sex field is 11 months", b);
  const c = p("Age: 45 M  Sex: Male");
  check(c.age === 45 && c.ageBand === "adult", "45 M is not read as months (labs print months only under 2 years)", c);
  const d = p("Age/Sex: 5 M");
  check(d.age === 5 && d.sex === "M", "a bare 5 M with nothing after it is still 5 years, male", d);
}

console.log("\n12) a parent or husband named on the header line keeps the patient's age and sex");
{
  const a = p("Name: Baby A   Father: B   Age: 8 Months   Sex: M");
  check(a.ageDays === 244 && a.ageBand === "infant" && a.sex === "M", "Father: B in the middle of the line drops only the father's field", a);
  const b = p("Patient Name: A  Husband: B  Age: 27 Y  Sex: F");
  check(b.age === 27 && b.sex === "F", "Husband: B in the middle of the line", b);
  const c = p("Patient: Test Child  Father's Name: Test Parent  Age/Sex: 8 Y / M");
  check(c.age === 8 && c.ageBand === "child" && c.sex === "M", "Father's Name before Age/Sex on the same line", c);
}

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all patient-age checks passed");
