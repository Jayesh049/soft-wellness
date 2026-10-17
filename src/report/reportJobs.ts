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
 * The synchronous route's PDFs (POST /api/report/analyze) wait in the same
 * queue for the same slots (analyzeReportPdfInQueue), so the two report routes
 * together read at most REPORT_JOB_CONCURRENCY PDFs, and run at most that many
 * OCR workers, at once.
 *
 * Accepted trade-off (the owner's "no limits" choice for the report routes,
 * recorded in docs/hardening/FINDINGS.md): a waiting job holds its whole PDF in
 * memory, with no cap on how many wait or on their total size, and extraction
 * and analysis run on the API's main thread, so a small but highly compressed
 * PDF that expands to millions of characters can hold up other requests for
 * seconds while it is analysed.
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
import { abortReason, isAbortOf } from "./ocr.js";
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

/**
 * Why a job failed: the status, code and message the synchronous route answers
 * for the same PDF (415, 422, 503 ocr_unavailable, or 500 internal_error with a
 * stable message), since that route's PDFs run through this store too.
 */
export type ReportJobError = { status: number; code: string; message: string };

/** A failed synchronous-route analysis (analyzeReportPdfInQueue): the job's own error, for the route to answer as is. */
export class ReportJobFailedError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(error: ReportJobError) {
    super(error.message);
    this.name = "ReportJobFailedError";
    this.status = error.status;
    this.code = error.code;
  }
}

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
  /**
   * Set on a synchronous-route analysis: told once when the job ends. Such a
   * job has no id anyone can poll and is never kept in `jobs`.
   */
  settle?: () => void;
};

const jobs = new Map<string, Job>();
/** Synchronous-route analyses, from their upload until their runner has stopped (for __reportJobStats). */
const internalJobs = new Set<Job>();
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
  const job = newJob(pdf, owner);
  jobs.set(job.id, job);
  queue.push(job);
  pump();
  return view(job);
}

/**
 * Analyse a PDF for the synchronous route, POST /api/report/analyze: it waits
 * in the jobs' queue for one of their slots, so that route's OCR is bounded by
 * REPORT_JOB_CONCURRENCY too, and resolves with the same answer a job gives.
 * The job is internal (no id to poll, not kept once it ends). Aborting `signal`
 * (the client went away) cancels it, waiting or running. It fails with
 * ReportJobFailedError, the job's own status, code and message, so both report
 * routes answer a PDF's error the same way.
 */
export function analyzeReportPdfInQueue(pdf: Buffer, owner: ReportJobOwner, signal?: AbortSignal): Promise<ReportPdfAnswer> {
  if (signal?.aborted) return Promise.reject(abortReason(signal));
  return new Promise<ReportPdfAnswer>((resolve, reject) => {
    const job = newJob(pdf, owner);
    const onAbort = () => cancel(job);
    job.settle = () => {
      signal?.removeEventListener("abort", onAbort);
      if (job.state === "done" && job.result) resolve(job.result);
      else if (job.state === "failed" && job.error) reject(new ReportJobFailedError(job.error));
      else reject(signal?.aborted ? abortReason(signal) : new DOMException("The report job was cancelled.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    internalJobs.add(job);
    queue.push(job);
    pump();
  });
}

function newJob(pdf: Buffer, owner: ReportJobOwner): Job {
  return {
    id: randomUUID(),
    owner,
    state: "queued",
    progress: { phase: "queued", message: "", pagesRead: 0, pagesSkipped: 0 },
    createdAt: Date.now(),
    pdf,
    controller: new AbortController()
  };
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
  if (job.state === "queued" || job.state === "running") {
    cancel(job);
    return { jobId: id, state: job.state, removed: false };
  }
  jobs.delete(id);
  return { jobId: id, state: job.state, removed: true };
}

/** Cancel a waiting or running job; a finished one is left as it is. */
function cancel(job: Job): void {
  if (job.state === "queued") {
    queue.splice(queue.indexOf(job), 1);
    internalJobs.delete(job); // it never ran, so it holds nothing more
    finish(job, "cancelled");
  } else if (job.state === "running") {
    // The runner stops between pages, or mid-page when OCR's thread is ended.
    job.controller.abort();
    finish(job, "cancelled");
  }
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
      // A server error is logged even after a cancel or a client that left:
      // only the abort itself ends quietly. The detail stays in the log; the
      // owner gets a stable answer.
      if (!isAbortOf(e, signal) && !isClientFacingError(e)) console.error("[report/jobs]", job.id, e);
      if (job.state !== "running") return; // already cancelled: its owner has the answer
      if (signal.aborted) finish(job, "cancelled");
      else if (isClientFacingError(e)) finish(job, "failed", { error: { status: e.status, code: e.code, message: e.message } });
      else {
        finish(job, "failed", {
          error: { status: 500, code: "internal_error", message: "The report could not be analysed because of a server error." }
        });
      }
    } finally {
      job.pdf = null;
      internalJobs.delete(job);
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
  if (job.settle) {
    // A synchronous-route analysis: its caller gets the outcome; nothing is kept.
    job.settle();
    return;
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

/** Test hook: what the store holds right now (`jobs` counts the pollable jobs; `internal` the synchronous-route analyses). */
export function __reportJobStats(): { jobs: number; internal: number; queued: number; active: number; pdfsHeld: number } {
  let pdfsHeld = 0;
  for (const job of [...jobs.values(), ...internalJobs]) if (job.pdf) pdfsHeld++;
  return { jobs: jobs.size, internal: internalJobs.size, queued: queue.length, active, pdfsHeld };
}
