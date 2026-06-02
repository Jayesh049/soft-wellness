import type { LabCatalogRow, OrganReport } from "./types";

export const REPORT_ORGAN_SESSION_KEY = "report_organ_session";

export type ReportOrganSession = {
  organReport: OrganReport;
  labCatalog?: LabCatalogRow[];
  filename?: string;
  analyzedAt: number;
};

export function saveReportOrganSession(session: ReportOrganSession): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(REPORT_ORGAN_SESSION_KEY, JSON.stringify(session));
}

export function loadReportOrganSession(): ReportOrganSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(REPORT_ORGAN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ReportOrganSession;
    if (!parsed?.organReport?.organs?.length) return null;
    return parsed;
  } catch {
    return null;
  }
}
