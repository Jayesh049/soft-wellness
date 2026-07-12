export type PageMeta = { title: string; subtitle: string };

export const PAGE_META: Record<string, PageMeta> = {
  "/hub": {
    title: "Disease Hub",
    subtitle: "All 20 supported detection models — imaging + clinical"
  },
  "/platform": {
    title: "Doctors & Patients",
    subtitle: "Disease board · consultations · tips (sign in required)"
  },
  "/chat": {
    title: "Patient Chat",
    subtitle: "Groq-first answers · stored Q&A · Wikipedia for live/date questions"
  },
  "/report": {
    title: "Report Analyzer",
    subtitle: "AI-assisted PDF disease detection & synthetic care plans"
  },
  "/test-lab": {
    title: "Test Lab",
    subtitle: "Every disease's test images & lab reports — open one to test it live"
  },
  "/history": {
    title: "Answer History",
    subtitle: "Past Q&A sessions persisted in Postgres database"
  },
  "/about": {
    title: "About & Sources",
    subtitle: "Where every piece of data in this platform comes from"
  },
  "/care/foods": {
    title: "Foods & Nutrition",
    subtitle: "What to eat, what to limit — for each detected condition"
  },
  "/care/elements": {
    title: "Element Details",
    subtitle: "Every lab value explained in plain language"
  },
  "/care/yoga": {
    title: "Yoga & Exercises",
    subtitle: "Asanas, pranayama and movement for your conditions"
  }
};

export function metaForPath(pathname: string): PageMeta {
  if (pathname.startsWith("/diseases/")) {
    const slug = pathname.split("/").pop() ?? "";
    const name = slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      title: name || "Disease",
      subtitle: "Detection → resolution → solution pipeline"
    };
  }
  return PAGE_META[pathname] ?? { title: "Agents Assemble", subtitle: "Medical intelligence platform" };
}
