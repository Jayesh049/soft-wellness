/** Health Journal nav + route helpers. */
import type { NavId } from "../components/report/journal/shared";

/** The journal's name in the browser tab, the top bar and the print cover. */
export const HJ_NAME = "Health Journal";

export const HJ_NAV: { id: NavId; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "ti-layout-dashboard" },
  { id: "labs", label: "Lab results", icon: "ti-flask" },
  { id: "bodymap", label: "Body map", icon: "ti-body-scan" },
  { id: "evidence", label: "Evidence", icon: "ti-zoom-check" },
  { id: "journal", label: "Past reports", icon: "ti-book" },
  { id: "nutrition", label: "Nutrition", icon: "ti-salad" },
  { id: "lifestyle", label: "Lifestyle", icon: "ti-walk" },
  { id: "plan", label: "7, 14 or 21-day plan", icon: "ti-calendar-check" },
  { id: "trends", label: "Trends", icon: "ti-chart-line" },
  { id: "notes", label: "Notes", icon: "ti-notes" },
  { id: "reminders", label: "Reminders", icon: "ti-bell" },
  { id: "reference", label: "Reference ranges", icon: "ti-ruler-2" },
  { id: "resources", label: "Resources", icon: "ti-books" }
];

/**
 * Page title and subtitle per section. Each subtitle says what the page is for
 * in one or two plain sentences, so a view does not repeat it in a lead line.
 */
export const HJ_HEADINGS: Record<NavId, { title: string; sub: string }> = {
  overview: { title: "Overview", sub: "Your report at a glance." },
  bodymap: { title: "Body map", sub: "Your body systems, with the tests from this report that relate to each one." },
  labs: { title: "Lab results", sub: "Every test read from your report. Select a test for a plain explanation and simple next steps." },
  evidence: {
    title: "Evidence",
    sub: "Passages from classical books whose words match your results and the foods suggested for them. Select a book to read the lines."
  },
  journal: { title: "Past reports", sub: "Every report you have analyzed, in one place." },
  nutrition: { title: "Nutrition", sub: "Foods to favor and foods to limit, based on this report's results." },
  lifestyle: { title: "Lifestyle", sub: "Daily actions, yoga and breathing practices drawn from this report." },
  plan: {
    title: "7, 14 or 21-day plan",
    sub: "Asana, pranayama and movement, day by day with timings. The load builds each week, with a lighter recovery day every seventh day."
  },
  trends: { title: "Trends", sub: "How your results change from one report to the next." },
  notes: { title: "Notes", sub: "Questions for your doctor, symptoms and anything else worth remembering about this report." },
  reminders: {
    title: "Reminders",
    sub: "A to-do list from this report that you tick off as you go. It does not send alerts."
  },
  reference: { title: "Reference ranges", sub: "The standard range for each test, its bands, and where each range comes from." },
  resources: { title: "Resources", sub: "The books and guidelines this journal draws on." }
};

/** The plan's subtitle for a child: the activity for the age, not a day-by-day training plan. */
export const HJ_CHILD_PLAN_SUB = "Play and movement for each day, set for the child's age (WHO).";

export const HJ_SECTIONS = HJ_NAV.map((n) => n.id);

export function isHjSection(value: string): value is NavId {
  return (HJ_SECTIONS as string[]).includes(value);
}

export function hjPath(section: NavId): string {
  return `/report/results/${section}`;
}

export const HJ_DEFAULT_SECTION: NavId = "overview";
