/**
 * Background report jobs, behind POST /api/report/jobs.
 *
 * A long report cannot finish inside one HTTP request through the frontend's
 * proxy: a 150-page text PDF is quick, but a scan is read by OCR at about 10 s
 * a page. So the upload answers at once with a job id, the work runs here, and
 * the browser polls GET /api/report/jobs/:id for "Reading page 37 of 150".
 *
 * In memory, in this process, like src/lib/rateLimit.ts: jobs end when the
 * server restarts, and more than one API instance would need sticky sessions
 * or a shared store (not planned). REPORT_JOB_CONCURRENCY jobs run at once
 * (default 2); the others wait in order, and none is refused. A finished job is
 * kept REPORT_JOB_RETENTION_MS (default 30 minutes), at most
 * REPORT_JOB_MAX_FINISHED (default 200, oldest dropped first). The PDF is let
 * go the moment its job ends; only the result is kept.
 *
 * A job belongs to the caller that created it (the signed-in user, or the
 * client address when anonymous). Anyone else is told it does not exist. It
 * runs under its owner's request context, so anything charged or saved on the
 * way is charged to that owner, never to whoever's request happened to start it.
 */
import { randomUUID } from "node:crypto";
import { isClientFacingError } from "../diseases/errors.js";
import { runWithRequestContext } from "../lib/requestContext.js";
import { envInt } from "../lib/rateLimit.js";
import { analyzeReportTextAsync, type ReportAnalysis } from "./analyzeReport.js";
import { abortReason } from "./ocr.js";
import { REPORT_ROUTE_EXTRACT, extractTextFromPdfBuffer, type PdfExtractResult } from "./pdfText.js";

export type ReportJobState = "queued" | "running" | "done" | "failed" | "cancelled";

/** Mirrors ReportJobProgress in frontend/lib/types.ts. */
export type ReportJobProgress = {
  phase: "queued" | "reading" | "ocr" | "analyzing" | "done" | "failed" | "cancelled";
  /** Plain words for the UI: "Waiting: 1 report ahead of yours", "Reading page 37 of 150 (scanned)". */
  message: string;
  pagesTotal?: number;
  /** The page being read now, 1-based. */
  page?: number;
  pagesRead: number;
  pagesSkipped: number;
  /** Reports waiting ahead of this one while queued. */
  queuePosition?: number;
};

/** The same status and code the synchronous route answers (415, 422, 503 ocr_unavailable, 500 internal_error). */
export type ReportJobError = { status: number; code: string; message: string };

/** Mirrors ReportJobView in frontend/lib/types.ts. */
export type ReportJobView = {
  ok: true;
  jobId: string;
  state: ReportJobState;
  progress: ReportJobProgress;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  /** Present when state is "done": exactly the synchronous POST /api/report/analyze answer, without a filename. */
  result?: ReportPdfAnswer;
  error?: ReportJobError;
};

/** Who created a job: the request context it runs under. */
export type ReportJobOwner = { userId: string | null; callerKey: string };

/** What a runner reports as it goes; the store writes the message. */
export type ReportJobUpdate = {
  phase: "reading" | "ocr" | "analyzing";
  pagesTotal?: number;
  page?: number;
  pagesRead: number;
  pagesSkipped: number;
};

/** The answer for an analysed PDF, shared by POST /api/report/analyze and the jobs. */
export type ReportPdfAnswer = ReportAnalysis & {
  input: { kind: "pdf"; filename?: string; pages: number; ocr?: PdfExtractResult["ocr"] };
};

export type ReportJobRunner = (
  pdf: Buffer,
  ctx: { signal: AbortSignal; onProgress: (update: ReportJobUpdate) => void }
) => Promise<ReportPdfAnswer>;

/**
 * Read a PDF with the report routes' options (no size, page or character cap;
 * every page of a scan read by OCR; an unreadable scan refused) and analyse it.
 * Both report routes call this, so a job and the synchronous route give the
 * same result for the same file.
 */
export async function analyzeReportPdfBuffer(
  pdf: Buffer,
  opts?: { signal?: AbortSignal; onProgress?: (update: ReportJobUpdate) => void }
): Promise<ReportPdfAnswer> {
  const signal = opts?.signal;
  const extracted = await extractTextFromPdfBuffer(pdf, {
    ...REPORT_ROUTE_EXTRACT,
    signal,
    onProgress: (p) => opts?.onProgress?.({ phase: p.phase, pagesTotal: p.pagesTotal, page: p.page, pagesRead: p.pagesRead, pagesSkipped: p.pagesSkipped })
  });
  if (signal?.aborted) throw abortReason(signal);
  opts?.onProgress?.({
    phase: "analyzing",
    pagesTotal: extracted.pages,
    pagesRead: extracted.ocr ? extracted.ocr.pagesRead : extracted.pages,
    pagesSkipped: extracted.ocr ? extracted.ocr.pagesSkipped : 0
  });
  const analysis = await analyzeReportTextAsync(extracted.text, extracted.pages);
  return { ...analysis, input: { kind: "pdf", pages: extracted.pages, ocr: extracted.ocr } };
}

type Job = {
  id: string;
  owner: ReportJobOwner;
  state: ReportJobState;
  progress: ReportJobProgress;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  /** The upload, held only while the job waits or runs. */
  pdf: Buffer | null;
  result?: ReportPdfAnswer;
  error?: ReportJobError;
  controller: AbortController;
};

const jobs = new Map<string, Job>();
/** Jobs waiting for a slot, oldest first. */
const queue: Job[] = [];
/** Runners still working. A cancelled job keeps its slot until its runner has really stopped. */
let active = 0;
let runner: ReportJobRunner = (pdf, ctx) => analyzeReportPdfBuffer(pdf, ctx);
let sweeper: NodeJS.Timeout | null = null;

const concurrency = () => envInt("REPORT_JOB_CONCURRENCY", 2);
const retentionMs = () => envInt("REPORT_JOB_RETENTION_MS", 30 * 60_000);
const maxFinished = () => envInt("REPORT_JOB_MAX_FINISHED", 200);

/** Queue a PDF for analysis and answer at once. The job starts now if a slot is free. */
export function createReportJob(pdf: Buffer, owner: ReportJobOwner): ReportJobView {
  sweep(Date.now());
  if (!sweeper) {
    sweeper = setInterval(() => sweep(Date.now()), 60_000);
    sweeper.unref();
  }
  const job: Job = {
    id: randomUUID(),
    owner,
    state: "queued",
    progress: { phase: "queued", message: "", pagesRead: 0, pagesSkipped: 0 },
    createdAt: Date.now(),
    pdf,
    controller: new AbortController()
  };
  jobs.set(job.id, job);
  queue.push(job);
  pump();
  return view(job);
}

/** The job as its owner sees it, or null when it does not exist, has expired, or belongs to someone else. */
export function getReportJob(id: string, callerKey: string): ReportJobView | null {
  sweep(Date.now());
  const job = jobs.get(id);
  return job && job.owner.callerKey === callerKey ? view(job) : null;
}

/**
 * Cancel a waiting or running job (it stays visible as "cancelled" until it
 * expires), or remove a finished one. Null when the caller has no such job.
 */
export function cancelReportJob(id: string, callerKey: string): { jobId: string; state: ReportJobState; removed: boolean } | null {
  sweep(Date.now());
  const job = jobs.get(id);
  if (!job || job.owner.callerKey !== callerKey) return null;
  if (job.state === "queued") {
    queue.splice(queue.indexOf(job), 1);
    finish(job, "cancelled");
    return { jobId: id, state: job.state, removed: false };
  }
  if (job.state === "running") {
    // The runner stops between pages, or mid-page when OCR's thread is ended.
    job.controller.abort();
    finish(job, "cancelled");
    return { jobId: id, state: job.state, removed: false };
  }
  jobs.delete(id);
  return { jobId: id, state: job.state, removed: true };
}

/** Start waiting jobs while there are free slots. */
function pump(): void {
  while (active < concurrency() && queue.length) start(queue.shift()!);
}

function start(job: Job): void {
  const pdf = job.pdf!;
  const signal = job.controller.signal;
  active++;
  job.state = "running";
  job.startedAt = Date.now();
  job.progress = { phase: "reading", message: "Opening the PDF", pagesRead: 0, pagesSkipped: 0 };
  const onProgress = (update: ReportJobUpdate) => {
    if (job.state === "running") job.progress = { ...update, message: progressMessage(update) };
  };
  void runWithRequestContext({ userId: job.owner.userId, callerKey: job.owner.callerKey }, async () => {
    try {
      const result = await runner(pdf, { signal, onProgress });
      if (job.state === "running") finish(job, "done", { result });
    } catch (e) {
      if (job.state !== "running") return; // already cancelled
      if (signal.aborted) finish(job, "cancelled");
      else if (isClientFacingError(e)) finish(job, "failed", { error: { status: e.status, code: e.code, message: e.message } });
      else {
        // The detail stays in the log; the owner gets a stable answer.
        console.error("[report/jobs]", job.id, e);
        finish(job, "failed", {
          error: { status: 500, code: "internal_error", message: "The report could not be analysed because of a server error." }
        });
      }
    } finally {
      job.pdf = null;
      active--;
      pump();
    }
  });
}

function finish(job: Job, state: "done" | "failed" | "cancelled", extra?: { result?: ReportPdfAnswer; error?: ReportJobError }): void {
  job.state = state;
  job.finishedAt = Date.now();
  job.pdf = null;
  job.result = extra?.result;
  job.error = extra?.error;
  const { pagesTotal, pagesRead, pagesSkipped } = job.progress;
  const counts = { ...(pagesTotal !== undefined ? { pagesTotal } : {}), pagesRead, pagesSkipped };
  if (state === "done") {
    const skipped = pagesSkipped ? `, ${pagesSkipped} skipped (blank or unreadable)` : "";
    job.progress = { phase: "done", message: `Done: ${pagesRead} page${pagesRead === 1 ? "" : "s"} read${skipped}`, ...counts };
  } else if (state === "failed") {
    job.progress = { phase: "failed", message: job.error?.message ?? "The report could not be analysed.", ...counts };
  } else {
    job.progress = { phase: "cancelled", message: "Cancelled. Nothing was saved.", ...counts };
  }
  // Keep at most maxFinished() finished jobs: drop the ones that finished first.
  const finished = [...jobs.values()].filter((j) => j.finishedAt !== undefined).sort((a, b) => a.finishedAt! - b.finishedAt!);
  for (let extraJobs = finished.length - maxFinished(); extraJobs > 0; extraJobs--) jobs.delete(finished.shift()!.id);
}

function progressMessage(u: ReportJobUpdate): string {
  if (u.phase === "ocr") return `Reading page ${u.page ?? u.pagesRead + 1} of ${u.pagesTotal ?? "?"} (scanned)`;
  if (u.phase === "analyzing") return "Matching values to reference ranges";
  if (u.pagesTotal === undefined) return "Opening the PDF";
  return `Reading the text in ${u.pagesTotal} page${u.pagesTotal === 1 ? "" : "s"}`;
}

function view(job: Job): ReportJobView {
  let progress = job.progress;
  if (job.state === "queued") {
    const ahead = queue.indexOf(job);
    progress = {
      phase: "queued",
      message:
        ahead > 0
          ? `Waiting: ${ahead} report${ahead === 1 ? "" : "s"} ahead of yours`
          : "Waiting: yours is next, as soon as a report being read now finishes",
      pagesRead: 0,
      pagesSkipped: 0,
      queuePosition: ahead
    };
  }
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    ok: true,
    jobId: job.id,
    state: job.state,
    progress,
    createdAt: iso(job.createdAt),
    ...(job.startedAt !== undefined ? { startedAt: iso(job.startedAt) } : {}),
    ...(job.finishedAt !== undefined ? { finishedAt: iso(job.finishedAt) } : {}),
    ...(job.state === "done" && job.result ? { result: job.result } : {}),
    ...(job.error ? { error: job.error } : {})
  };
}

/** Drop finished jobs older than the retention window. */
function sweep(now: number): void {
  const keepMs = retentionMs();
  for (const [id, job] of jobs) {
    if (job.finishedAt !== undefined && now - job.finishedAt > keepMs) jobs.delete(id);
  }
}

/** Test hook: replace the work a job does (null restores the real analysis). */
export function __setReportJobRunner(next: ReportJobRunner | null): void {
  runner = next ?? ((pdf, ctx) => analyzeReportPdfBuffer(pdf, ctx));
}

/** Test hook: what the store holds right now. */
export function __reportJobStats(): { jobs: number; queued: number; active: number; pdfsHeld: number } {
  let pdfsHeld = 0;
  for (const job of jobs.values()) if (job.pdf) pdfsHeld++;
  return { jobs: jobs.size, queued: queue.length, active, pdfsHeld };
}
