/** Health Journal nav + route helpers. */
import type { NavId } from "../components/report/journal/shared";

export const HJ_NAV: { id: NavId; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "ti-layout-dashboard" },
  { id: "labs", label: "Lab Results", icon: "ti-flask" },
  { id: "bodymap", label: "Body Map", icon: "ti-body-scan" },
  { id: "evidence", label: "Evidence", icon: "ti-zoom-check" },
  { id: "journal", label: "Journal", icon: "ti-book" },
  { id: "nutrition", label: "Nutrition", icon: "ti-salad" },
  { id: "lifestyle", label: "Lifestyle", icon: "ti-walk" },
  { id: "plan", label: "7/14/21-Day Plan", icon: "ti-calendar-check" },
  { id: "trends", label: "Trends", icon: "ti-chart-line" },
  { id: "notes", label: "Notes", icon: "ti-notes" },
  { id: "reminders", label: "Reminders", icon: "ti-bell" },
  { id: "reference", label: "Reference Ranges", icon: "ti-ruler-2" },
  { id: "resources", label: "Resources", icon: "ti-books" }
];

export const HJ_HEADINGS: Record<NavId, { title: string; sub: string }> = {
  overview: { title: "Overview", sub: "Your report at a glance." },
  bodymap: { title: "Body Map", sub: "Explore your body systems and view key health insights." },
  labs: { title: "Lab Results", sub: "Tap a marker for a simple explanation and what you can do." },
  evidence: { title: "Evidence", sub: "Which book, which lines — the source behind every suggestion." },
  journal: { title: "Journal", sub: "Every report you've analyzed, in one place." },
  nutrition: { title: "Nutrition", sub: "Your combined healing-foods plan." },
  lifestyle: { title: "Lifestyle", sub: "Daily actions and yoga drawn from this report." },
  plan: { title: "7 / 14 / 21-Day Plan", sub: "Which asana, pranayam and exercise — day by day, with timings." },
  trends: { title: "Trends", sub: "How your markers move across reports." },
  notes: { title: "Notes", sub: "Your thoughts and follow-ups for this report." },
  reminders: { title: "Reminders", sub: "Gentle nudges from this report’s action list." },
  reference: { title: "Reference Ranges", sub: "The correct measurement for each element — and where it came from." },
  resources: { title: "Resources", sub: "The texts and guidelines behind this journal." }
};

export const HJ_SECTIONS = HJ_NAV.map((n) => n.id);

export function isHjSection(value: string): value is NavId {
  return (HJ_SECTIONS as string[]).includes(value);
}

export function hjPath(section: NavId): string {
  return `/report/results/${section}`;
}

export const HJ_DEFAULT_SECTION: NavId = "overview";
