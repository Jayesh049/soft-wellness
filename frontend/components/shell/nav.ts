import type { IconName } from "../ds/icons";
import { MARKETPLACE_ENABLED, PLATFORM_LABEL } from "../../lib/features";

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  /** Leaves the Agents Assemble shell (separate signed-in platform). */
  external?: boolean;
  match: (path: string) => boolean;
  keywords?: string;
};

/** Centralized navigation — sidebar, command palette and breadcrumbs all read from here. */
export const MAIN_NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: "layout-dashboard", match: (p) => p === "/dashboard", keywords: "home overview today" },
  {
    href: "/platform",
    label: PLATFORM_LABEL,
    icon: "users-round",
    external: true,
    match: (p) => p.startsWith("/platform"),
    keywords: MARKETPLACE_ENABLED
      ? "appointments care team consult doctors patients sign in"
      : "profile reminders settings account sign in"
  },
  { href: "/hub", label: "Disease Hub", icon: "layout-grid", match: (p) => p === "/hub" || p.startsWith("/diseases/"), keywords: "models detectors diseases" },
  { href: "/test-lab", label: "Test Lab", icon: "flask-conical", match: (p) => p.startsWith("/test-lab"), keywords: "validation samples test images reports" },
  { href: "/chat", label: "Patient Chat", icon: "message-circle", match: (p) => p.startsWith("/chat"), keywords: "assistant ask question" },
  { href: "/report", label: "Report Analyzer", icon: "file-search", match: (p) => p.startsWith("/report"), keywords: "lab report pdf upload biomarkers" },
  { href: "/history", label: "History", icon: "history", match: (p) => p.startsWith("/history"), keywords: "past answers timeline" },
  { href: "/about", label: "About & Sources", icon: "info", match: (p) => p.startsWith("/about"), keywords: "trust transparency data sources privacy credentials" }
];

export const ML_NAV: NavItem[] = [
  { href: "/ml/training-status", label: "Training status", icon: "graduation-cap", match: (p) => p === "/ml/training-status", keywords: "models trained artifacts" },
  { href: "/ml/api-tokens", label: "API tokens", icon: "key-round", match: (p) => p === "/ml/api-tokens", keywords: "keys groq gemini huggingface env" },
  { href: "/ml/setup", label: "Setup guide", icon: "settings-2", match: (p) => p === "/ml/setup", keywords: "install configure database" }
];

export const CARE_NAV: NavItem[] = [
  { href: "/care/foods", label: "Foods and nutrition", icon: "salad", match: (p) => p === "/care/foods" },
  { href: "/care/elements", label: "Test details", icon: "test-tubes", match: (p) => p === "/care/elements" },
  { href: "/care/yoga", label: "Yoga and exercises", icon: "person-standing", match: (p) => p === "/care/yoga" }
];

export type Crumb = { label: string; href?: string };

export function crumbsFor(path: string, diseaseName?: (slug: string) => string | undefined): Crumb[] {
  if (path.startsWith("/diseases/")) {
    const slug = path.split("/")[2] ?? "";
    const name = diseaseName?.(slug) ?? slug.replace(/-/g, " ");
    return [{ label: "Disease Hub", href: "/hub" }, { label: name }];
  }
  if (path.startsWith("/report/organs")) return [{ label: "Report Analyzer", href: "/report" }, { label: "Body Health Lab" }];
  const ml = ML_NAV.find((n) => n.match(path));
  if (ml) return [{ label: "ML Sidecar", href: "/ml/training-status" }, { label: ml.label }];
  const care = CARE_NAV.find((n) => n.match(path));
  if (care) return [{ label: "Care", href: "/report" }, { label: care.label }];
  const main = MAIN_NAV.find((n) => n.match(path));
  if (main) return [{ label: main.label }];
  return [{ label: "Agents Assemble" }];
}
