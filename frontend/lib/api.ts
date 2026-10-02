import type { CarePlan, DiseasePipelineResult, DiseaseSummary, ReportAnalysisResult, YogaRecommendation } from "./types";
import { apiUrl } from "./api-base";

export async function fetchDiseases(): Promise<DiseaseSummary[]> {
  const res = await fetch(apiUrl("/api/diseases"), { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to load diseases (${res.status})`);
  const data = (await res.json()) as { diseases: DiseaseSummary[] };
  return data.diseases;
}

/** An API refusal with its stable code, for example "model_unavailable" or "invalid_input". */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function predictDisease(
  slug: string,
  body: {
    imageBase64?: string;
    imageMimeType?: string;
    imageByteLength?: number;
    form?: Record<string, string | number | boolean>;
  }
): Promise<DiseasePipelineResult> {
  const res = await fetch(apiUrl(`/api/diseases/${slug}/predict`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text();
    let body: { error?: string; code?: string } = {};
    try {
      body = JSON.parse(text) as { error?: string; code?: string };
    } catch {
      /* not JSON */
    }
    throw new ApiError(body.error || text || `Request failed (${res.status})`, res.status, body.code ?? null);
  }
  return (await res.json()) as DiseasePipelineResult;
}

export async function fetchCarePlan(slug: string): Promise<CarePlan> {
  const res = await fetch(apiUrl(`/api/diseases/${slug}/care-plan`), { cache: "no-store" });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Failed to load care plan (${res.status})`);
  }
  return (await res.json()) as CarePlan;
}

export async function analyzeReportPdf(body: {
  pdfBase64: string;
  pdfFilename?: string;
}): Promise<ReportAnalysisResult> {
  const res = await fetch(apiUrl("/api/report/analyze"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Report analysis failed (${res.status})`);
  }
  return (await res.json()) as ReportAnalysisResult;
}

export async function analyzeReportFile(body: {
  fileBase64: string;
  filename: string;
}): Promise<ReportAnalysisResult> {
  const res = await fetch(apiUrl("/api/report/analyze"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Report analysis failed (${res.status})`);
  }
  return (await res.json()) as ReportAnalysisResult;
}

export async function fetchYoga(diseaseSlug: string): Promise<{ ok: boolean; result: YogaRecommendation }> {
  const res = await fetch(apiUrl(`/api/ayurveda/yoga?disease=${encodeURIComponent(diseaseSlug)}`), {
    cache: "no-store"
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Yoga fetch failed (${res.status})`);
  }
  return (await res.json()) as { ok: boolean; result: YogaRecommendation };
}
