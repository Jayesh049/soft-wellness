/** Section identifiers (no JSX) so they can be imported from plain TS + tests. */
export type SectionKey =
  | "disease-hub"
  | "chat"
  | "report"
  | "history"
  | "about"
  | "doctors"
  | "dashboard"
  | "board"
  | "consult"
  | "earnings"
  | "settings"
  | "profile"
  | "imaging"
  | "clinical"
  | "signal"
  | "ml";

export const SECTION_KEYS: SectionKey[] = [
  "disease-hub", "chat", "report", "history", "about", "doctors",
  "dashboard", "board", "consult", "earnings", "settings", "profile",
  "imaging", "clinical", "signal", "ml"
];
