import type {
  CarePlan,
  DiseasePipelineResult,
  DiseaseSummary,
  ReportAnalysisResult,
  ReportJobProgress,
  ReportJobView,
  YogaRecommendation
} from "./types";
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

/** An API answer that is not 2xx, as an ApiError with the server's message and code. */
async function apiErrorFrom(res: Response, fallback: string): Promise<ApiError> {
  const text = await res.text().catch(() => "");
  let body: { error?: string; code?: string } = {};
  try {
    body = JSON.parse(text) as { error?: string; code?: string };
  } catch {
    /* not JSON */
  }
  return new ApiError(body.error || text || `${fallback} (${res.status})`, res.status, body.code ?? null);
}

/** Analyse plain report text (a .txt sample) on the synchronous route. */
export async function analyzeReportText(pdfText: string, filename?: string): Promise<ReportAnalysisResult> {
  const res = await fetch(apiUrl("/api/report/analyze"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pdfText, pdfFilename: filename })
  });
  if (!res.ok) throw await apiErrorFrom(res, "Report analysis failed");
  return (await res.json()) as ReportAnalysisResult;
}

/**
 * Start a background analysis of a PDF of any size: the file itself is the
 * body, streamed by the browser (no base64, no size cap). The file name is not
 * sent, since names often carry the patient's; the caller keeps it.
 */
export async function startReportJob(file: Blob, signal?: AbortSignal): Promise<ReportJobView> {
  const res = await fetch(apiUrl("/api/report/jobs"), {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: file,
    signal
  });
  if (!res.ok) throw await apiErrorFrom(res, "Upload failed");
  return (await res.json()) as ReportJobView;
}

export async function getReportJob(jobId: string, signal?: AbortSignal): Promise<ReportJobView> {
  const res = await fetch(apiUrl(`/api/report/jobs/${encodeURIComponent(jobId)}`), { cache: "no-store", signal });
  if (!res.ok) throw await apiErrorFrom(res, "Could not check the report");
  return (await res.json()) as ReportJobView;
}

/** Cancel a waiting or running job (or remove a finished one). A job that is already gone is not an error. */
export async function cancelReportJob(jobId: string): Promise<void> {
  const res = await fetch(apiUrl(`/api/report/jobs/${encodeURIComponent(jobId)}`), { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw await apiErrorFrom(res, "Could not cancel");
}

const JOB_POLL_MS = 1500;
const JOB_POLL_HIDDEN_MS = 10_000;
const JOB_POLL_RETRY_MS = 5000;
const JOB_POLL_MAX_ERRORS = 5;

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Poll a report job until it ends: every 1.5 s, every 10 s while the tab is
 * hidden, 5 s after a network error (giving up after 5 in a row). Resolves with
 * the result; rejects with an ApiError when the job failed (its own status and
 * code), was cancelled (code "cancelled") or is gone (404 job_not_found, after a
 * restart or when it expired). Aborting `signal` stops polling only: the job
 * keeps running on the server.
 */
export async function pollReportJob(
  jobId: string,
  opts: { onProgress?: (progress: ReportJobProgress, view: ReportJobView) => void; signal?: AbortSignal } = {}
): Promise<ReportAnalysisResult> {
  let errors = 0;
  for (;;) {
    let view: ReportJobView | null = null;
    try {
      view = await getReportJob(jobId, opts.signal);
      errors = 0;
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      if (e instanceof ApiError) {
        if (e.status === 404) {
          throw new ApiError("The server restarted or this result expired, so it is gone. Please upload the report again.", 404, e.code);
        }
        if (e.status < 500) throw e;
      }
      errors++;
      if (errors >= JOB_POLL_MAX_ERRORS) throw e;
      await pause(JOB_POLL_RETRY_MS, opts.signal);
      continue;
    }
    opts.onProgress?.(view.progress, view);
    if (view.state === "done" && view.result) return view.result;
    if (view.state === "failed") {
      throw new ApiError(view.error?.message ?? "The report could not be analysed.", view.error?.status ?? 500, view.error?.code ?? null);
    }
    if (view.state === "cancelled") throw new ApiError("Cancelled. Nothing was saved.", 499, "cancelled");
    const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
    await pause(hidden ? JOB_POLL_HIDDEN_MS : JOB_POLL_MS, opts.signal);
  }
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
