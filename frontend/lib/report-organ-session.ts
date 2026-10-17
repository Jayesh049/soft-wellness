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

/** The browser tab's storage is full (each browser names it differently). */
function isQuotaError(e: unknown): boolean {
  return e instanceof DOMException && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22);
}

/**
 * Save the analysis for this browser tab. A very long report can pass the tab's
 * storage limit (about 5 MB): then it is saved once more without the copies the
 * snapshot repeats from the top-level fields (restoreReportAnalysisResult puts
 * them back), and if that is still too large a plain error says so.
 */
export function saveReportOrganSession(session: ReportOrganSession): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(REPORT_ORGAN_SESSION_KEY, JSON.stringify(session));
    return;
  } catch (e) {
    if (!isQuotaError(e) || !session.analysisResult) throw e;
  }
  const {
    organReport: _organReport,
    labCatalog: _labCatalog,
    detectedDiseases: _detectedDiseases,
    medicalAnalysis: _medicalAnalysis,
    yogaRecommendation: _yogaRecommendation,
    carePlan: _carePlan,
    ...rest
  } = session.analysisResult;
  try {
    sessionStorage.setItem(
      REPORT_ORGAN_SESSION_KEY,
      JSON.stringify({ ...session, analysisResult: { ...rest, extracted: { ...rest.extracted, textPreview: "" } } })
    );
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    throw new Error(
      "These results are too large to keep in this browser tab, so the Health Journal cannot open them. Try a shorter part of the report."
    );
  }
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
  // A compact snapshot (saved without its repeated fields when the tab's storage was full).
  if (session.analysisResult) {
    return {
      ...session.analysisResult,
      organReport: session.organReport,
      labCatalog: session.labCatalog,
      detectedDiseases: session.detectedDiseases ?? [],
      medicalAnalysis: session.medicalAnalysis,
      yogaRecommendation: session.yogaRecommendation ?? null,
      carePlan: session.carePlan ?? null
    };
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
