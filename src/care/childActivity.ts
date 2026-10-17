/**
 * A child's activity, by WHO age group: the one source for the care plan's
 * exercises (carePlan.ts), the child's version of the yoga recommendation
 * (ayurveda/recommend.ts) and, through frontend/lib/child-activity.json, the
 * journal's Lifestyle and Plan views and /care/yoga. That file is written from
 * this one by `npx tsx scripts/export-child-activity.ts`, and
 * tests/test-child-safety.ts fails when the two differ, so the backend and the
 * frontend can never show a child different guidance.
 *
 * Sources: WHO 2019, Guidelines on physical activity, sedentary behaviour and
 * sleep for children under 5 years of age (under 1 year, 1 to 2 years, 3 to 4
 * years); WHO 2020, Guidelines on physical activity and sedentary behaviour
 * (children and adolescents, 5 to 17 years). No adult exercise prescription
 * and no yoga breathing technique: forceful breathing such as Kapalabhati is
 * not for children.
 */

export type ChildActivityGroup = "under-1" | "1-to-2" | "3-to-4" | "5-to-17";

export type ChildActivityItem = {
  name: string;
  description: string;
  frequency: string;
  intensity: "low" | "moderate";
  cautions?: string[];
};

export type ChildActivityGuideData = {
  title: string;
  items: ChildActivityItem[];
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
const FOLLOW_PAEDIATRICIAN = "Follow the paediatrician's advice for the child's condition";

/** The group for an age: under 12 months, then under 36, then under 60, then 5 to 17 years (WHO's own age groups). */
export const CHILD_ACTIVITY_AGE_GROUPS: ReadonlyArray<{ group: ChildActivityGroup; underMonths: number }> = [
  { group: "under-1", underMonths: 12 },
  { group: "1-to-2", underMonths: 36 },
  { group: "3-to-4", underMonths: 60 },
  { group: "5-to-17", underMonths: 216 }
];

export const CHILD_ACTIVITY_GUIDES: Record<ChildActivityGroup, ChildActivityGuideData> = {
  "under-1": {
    title: "Activity for a baby under 1 year",
    items: [
      {
        name: "Tummy time",
        description: "While awake and watched, lay the baby on the tummy to strengthen the neck, shoulders and back, building up from a few minutes at a time.",
        frequency: "At least 30 minutes a day, spread through the day",
        intensity: "low",
        cautions: ["Always supervised", "Put the baby to sleep on the back, never on the tummy"]
      },
      { name: "Floor play", description: "Interactive play on a safe floor: reaching, grasping, rolling, kicking and, later, crawling.", frequency: "Several times a day", intensity: "low" },
      { name: "Not strapped in for long", description: "No more than 1 hour at a time in a pram, high chair or carrier.", frequency: "Every day", intensity: "low" },
      { name: "Stories, not screens", description: "No screen time under 1 year. When the baby is still, read, sing or tell stories together.", frequency: "Every day", intensity: "low" },
      { name: "Good sleep", description: "14 to 17 hours a day from 0 to 3 months, 12 to 16 hours from 4 to 11 months, naps included.", frequency: "Every day", intensity: "low" }
    ],
    ...WHO_UNDER_5
  },
  "1-to-2": {
    title: "Activity for a child of 1 to 2 years",
    items: [
      {
        name: "Active play",
        description: "Physical activity of any intensity, spread through the day: walking, climbing, ball play; more is better.",
        frequency: "At least 180 minutes a day in total",
        intensity: "moderate",
        cautions: [FOLLOW_PAEDIATRICIAN]
      },
      { name: "Not strapped in for long", description: "No more than 1 hour at a time in a pram, high chair or car seat.", frequency: "Every day", intensity: "low" },
      { name: "Screens", description: "No screen time at 1 year; at 2 years no more than 1 hour a day, and less is better.", frequency: "Every day", intensity: "low" },
      { name: "Good sleep", description: "11 to 14 hours a day, naps included, with regular sleep and wake times.", frequency: "Every day", intensity: "low" }
    ],
    ...WHO_UNDER_5
  },
  "3-to-4": {
    title: "Activity for a child of 3 to 4 years",
    items: [
      {
        name: "Active play",
        description: "Physical activity spread through the day, of which at least 60 minutes is energetic play such as running and jumping.",
        frequency: "At least 180 minutes a day in total",
        intensity: "moderate",
        cautions: [FOLLOW_PAEDIATRICIAN]
      },
      { name: "Less sitting still", description: "Not sitting or strapped in for more than 1 hour at a time; screen time no more than 1 hour a day, and less is better.", frequency: "Every day", intensity: "low" },
      { name: "Good sleep", description: "10 to 13 hours a day, which may include a nap, with regular sleep and wake times.", frequency: "Every day", intensity: "low" }
    ],
    ...WHO_UNDER_5
  },
  "5-to-17": {
    title: "Activity for a child or teenager (5 to 17 years)",
    items: [
      {
        name: "Active play and sport",
        description: "Moderate to vigorous activity, mostly aerobic: running games, cycling, swimming, dance, team sport.",
        frequency: "An average of 60 minutes a day",
        intensity: "moderate",
        cautions: [FOLLOW_PAEDIATRICIAN]
      },
      { name: "Strong muscles and bones", description: "Vigorous activity and play that strengthens muscles and bones: climbing, jumping, skipping.", frequency: "At least 3 days a week", intensity: "moderate" },
      { name: "Less screen time", description: "Limit time sitting still, especially recreational screen time.", frequency: "Every day", intensity: "low" }
    ],
    ...WHO_5_TO_17
  }
};

/** The WHO activity group for a child's age in years. */
export function childActivityGroup(ageYears: number): ChildActivityGroup {
  const months = ageYears * 12;
  return (CHILD_ACTIVITY_AGE_GROUPS.find((g) => months < g.underMonths) ?? CHILD_ACTIVITY_AGE_GROUPS[CHILD_ACTIVITY_AGE_GROUPS.length - 1]!).group;
}

/** Everything the frontend reads, as written to frontend/lib/child-activity.json. */
export function childActivityExport() {
  return {
    generatedBy: "scripts/export-child-activity.ts from src/care/childActivity.ts",
    caution: CHILD_BREATHING_CAUTION,
    ageGroups: CHILD_ACTIVITY_AGE_GROUPS,
    guides: CHILD_ACTIVITY_GUIDES
  };
}
