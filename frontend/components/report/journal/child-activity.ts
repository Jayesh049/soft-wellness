/**
 * Activity for a child's age, used wherever the journal and the care pages
 * would otherwise show adult yoga and breathing practice (Lifestyle, the
 * 7/14/21-day Plan, /care/yoga). The backend sends a child's activity in the
 * yoga recommendation when a condition was found; this guide covers every other
 * case, so a child never sees an adult practice plan.
 *
 * Sources: WHO 2019, Guidelines on physical activity, sedentary behaviour and
 * sleep for children under 5 years of age; WHO 2020, Guidelines on physical
 * activity and sedentary behaviour (children and adolescents, 5 to 17 years).
 */
import { ADULT_MONTHS, ageMonthsOf } from "../../../lib/nutrition-kb";
import type { ReportPatient } from "../../../lib/types";

export type ChildActivity = { name: string; detail: string };

export type ChildActivityGuide = {
  title: string;
  items: ChildActivity[];
  caution: string;
  source: string;
  sourceUrl: string;
};

/** Said wherever adult practice would have been shown to a child. */
export const CHILD_BREATHING_CAUTION =
  "Yoga breathing techniques such as Kapalabhati, and breath holding, are written for adults and are not for children.";

const WHO_UNDER_5 = {
  source: "WHO 2019, physical activity, sedentary behaviour and sleep for children under 5",
  sourceUrl: "https://www.who.int/publications/i/item/9789241550536"
};
const WHO_5_TO_17 = {
  source: "WHO 2020, guidelines on physical activity and sedentary behaviour",
  sourceUrl: "https://www.who.int/publications/i/item/9789240015128"
};

const UNDER_1: ChildActivityGuide = {
  title: "Activity for a baby under 1 year",
  items: [
    { name: "Tummy time", detail: "At least 30 minutes a day on the tummy while awake and watched, spread through the day." },
    { name: "Floor play", detail: "Several times a day: reaching, grasping, rolling and, later, crawling." },
    { name: "Not strapped in for long", detail: "No more than 1 hour at a time in a pram, high chair or carrier." },
    { name: "Stories, not screens", detail: "No screen time. When the baby is still, read or tell stories together." },
    { name: "Sleep", detail: "14 to 17 hours a day from 0 to 3 months, 12 to 16 hours from 4 to 11 months, naps included." }
  ],
  caution: CHILD_BREATHING_CAUTION,
  ...WHO_UNDER_5
};

const AGE_1_TO_2: ChildActivityGuide = {
  title: "Activity for a child of 1 to 2 years",
  items: [
    { name: "Active play", detail: "At least 180 minutes a day of varied play at any intensity; more is better." },
    { name: "Not strapped in for long", detail: "No more than 1 hour at a time in a pram, high chair or car seat." },
    { name: "Screens", detail: "None at 1 year; at 2 years no more than 1 hour a day, and less is better." },
    { name: "Sleep", detail: "11 to 14 hours a day, naps included, with regular sleep and wake times." }
  ],
  caution: CHILD_BREATHING_CAUTION,
  ...WHO_UNDER_5
};

const AGE_3_TO_4: ChildActivityGuide = {
  title: "Activity for a child of 3 to 4 years",
  items: [
    { name: "Active play", detail: "At least 180 minutes a day, of which at least 60 minutes is running, jumping or other energetic play." },
    { name: "Sitting", detail: "Not sitting for more than 1 hour at a time; screen time no more than 1 hour a day." },
    { name: "Sleep", detail: "10 to 13 hours a day, which may include a nap." }
  ],
  caution: CHILD_BREATHING_CAUTION,
  ...WHO_UNDER_5
};

const AGE_5_TO_17: ChildActivityGuide = {
  title: "Activity for a child or teenager (5 to 17 years)",
  items: [
    { name: "Daily activity", detail: "An average of 60 minutes a day of moderate to vigorous activity, mostly aerobic: active play, running, cycling, sport." },
    { name: "Strength and bone", detail: "Vigorous activity and muscle and bone strengthening play on at least 3 days a week." },
    { name: "Sitting and screens", detail: "Limit time sitting, especially recreational screen time." }
  ],
  caution: CHILD_BREATHING_CAUTION,
  ...WHO_5_TO_17
};

/** The WHO activity guidance for the patient's age; null for an adult or a report with no age. */
export function childActivityGuide(patient?: ReportPatient | null): ChildActivityGuide | null {
  const months = ageMonthsOf(patient);
  if (months === null || months >= ADULT_MONTHS) return null;
  if (months < 12) return UNDER_1;
  if (months < 36) return AGE_1_TO_2;
  if (months < 60) return AGE_3_TO_4;
  return AGE_5_TO_17;
}
