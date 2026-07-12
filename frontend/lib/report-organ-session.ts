import type {
  LabCatalogRow,
  OrganReport,
  DiseaseHit,
  ElementOrganAnalysis,
  YogaRecommendation,
  CarePlan,
  ReportAnalysisResult
} from "./types";

export const REPORT_ORGAN_SESSION_KEY = "report_organ_session";

export type ReportOrganSession = {
  organReport: OrganReport;
  labCatalog?: LabCatalogRow[];
  filename?: string;
  analyzedAt: number;
  /** Care-page context (persisted so /care/* work offline from one analysis). */
  detectedDiseases?: DiseaseHit[];
  medicalAnalysis?: ElementOrganAnalysis[];
  yogaRecommendation?: YogaRecommendation | null;
  carePlan?: CarePlan | null;
  /**
   * Full Report Analyzer UI snapshot so /report can restore after navigating
   * to Body Health Map / care pages and back (same browser tab).
   */
  analysisResult?: ReportAnalysisResult;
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

/** Rebuild a ReportAnalysisResult suitable for the Report Analyzer UI. */
export function restoreReportAnalysisResult(session: ReportOrganSession): ReportAnalysisResult {
  if (session.analysisResult?.organReport?.organs?.length) {
    return session.analysisResult;
  }
  const diseases = session.detectedDiseases ?? [];
  return {
    extracted: { charCount: 0, textPreview: "" },
    detectedDiseases: diseases,
    primaryDisease: diseases[0] ?? null,
    carePlan: session.carePlan ?? null,
    organReport: session.organReport,
    labCatalog: session.labCatalog,
    medicalAnalysis: session.medicalAnalysis,
    yogaRecommendation: session.yogaRecommendation ?? null,
    notes: []
  };
}
