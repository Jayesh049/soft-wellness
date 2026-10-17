/**
 * Activity for a child's age, used wherever the journal and the care pages
 * would otherwise show adult yoga and breathing practice (Lifestyle, the
 * 7/14/21-day Plan, /care/yoga).
 *
 * The guidance itself is the backend's (src/care/childActivity.ts, which the
 * care plan and the child's yoga recommendation use), written to
 * lib/child-activity.json by scripts/export-child-activity.ts; this file only
 * picks the age group and shapes it for the views, so a child sees the same
 * guidance on every surface.
 *
 * Sources: WHO 2019, Guidelines on physical activity, sedentary behaviour and
 * sleep for children under 5 years of age; WHO 2020, Guidelines on physical
 * activity and sedentary behaviour (children and adolescents, 5 to 17 years).
 */
import whoChildActivity from "../../../lib/child-activity.json";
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

type GroupKey = keyof typeof whoChildActivity.guides;

/** Said wherever adult practice would have been shown to a child. */
export const CHILD_BREATHING_CAUTION: string = whoChildActivity.caution;

function guideFor(group: GroupKey): ChildActivityGuide {
  const g = whoChildActivity.guides[group];
  return {
    title: g.title,
    items: g.items.map((it) => ({ name: it.name, detail: `${it.frequency}. ${it.description}` })),
    caution: CHILD_BREATHING_CAUTION,
    source: g.source,
    sourceUrl: g.sourceUrl
  };
}

/** The WHO activity guidance for the patient's age; null for an adult or a report with no age. */
export function childActivityGuide(patient?: ReportPatient | null): ChildActivityGuide | null {
  const months = ageMonthsOf(patient);
  if (months === null || months >= ADULT_MONTHS) return null;
  const band = whoChildActivity.ageGroups.find((g) => months < g.underMonths) ?? whoChildActivity.ageGroups[whoChildActivity.ageGroups.length - 1];
  return guideFor(band.group as GroupKey);
}

/** What the practice library needs to know about a practice to judge it for a child. */
export type LibraryPracticeFacts = {
  kind: string;
  level?: string;
  breath?: { holdIn?: number; holdOut?: number; style?: string };
};

/** Said above a child's practice library: why some practices are left out. */
export const CHILD_LIBRARY_NOTE =
  "Only gentle practices are listed for a child. Forceful breathing (Kapalabhati, Bhastrika), breath holding and harder poses are left out: they are written for adults and are not for children. Under 5 years, play and movement for the child's age, above, take the place of these practices.";

/**
 * True when a library practice suits a child of this age: nothing under 5
 * years (play for the age replaces practice), and from 5 years only beginner
 * practices with no forceful breathing (rapid strokes, such as Kapalabhati and
 * Bhastrika) and no breath holding. An adult or an unknown age keeps the whole
 * library.
 */
export function practiceSafeForChild(practice: LibraryPracticeFacts, patient?: ReportPatient | null): boolean {
  const months = ageMonthsOf(patient);
  if (months === null || months >= ADULT_MONTHS) return true;
  if (months < 60) return false;
  if (practice.level === "intermediate") return false;
  const b = practice.breath;
  if (b && (b.style === "strokes" || (b.holdIn ?? 0) > 0 || (b.holdOut ?? 0) > 0)) return false;
  return true;
}
