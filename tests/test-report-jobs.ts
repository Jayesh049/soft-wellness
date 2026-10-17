/**
 * The background report job store (src/report/reportJobs.ts), without HTTP and
 * without OCR: a fake runner stands in for the analysis, so the queue, the
 * concurrency cap, progress, cancel, retention, owner isolation and error
 * mapping are checked in milliseconds. One last check runs the real analysis
 * on a small text PDF.
 * Run:  npx tsx tests/test-report-jobs.ts
 */
import { OcrUnavailableError, UnprocessableInputError, UnsupportedMediaTypeError } from "../src/diseases/errors.js";
import { currentCallerKey } from "../src/lib/requestContext.js";
import {
  __reportJobStats,
  __setReportJobRunner,
  cancelReportJob,
  createReportJob,
  getReportJob,
  type ReportJobOwner,
  type ReportJobRunner,
  type ReportPdfAnswer
} from "../src/report/reportJobs.js";
import { textPdf } from "./helpers/pdfFixtures.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

async function waitFor(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 5));
  }
  return cond();
}

const PDF = Buffer.from("%PDF-1.4 fake body for the fake runner");
const ALICE: ReportJobOwner = { userId: "alice", callerKey: "user:alice" };
const BOB: ReportJobOwner = { userId: null, callerKey: "ip:203.0.113.7" };
const FAKE_ANSWER = { input: { kind: "pdf", pages: 1 } } as unknown as ReportPdfAnswer;

/** A runner whose jobs finish only when the test says so, recording the order they start in. */
function gatedRunner() {
  const started: string[] = [];
  const gates = new Map<string, () => void>();
  const seenKeys: Array<string | null> = [];
  const runner: ReportJobRunner = async (pdf, ctx) => {
    const name = pdf.subarray(9).toString("latin1");
    started.push(name);
    seenKeys.push(currentCallerKey());
    ctx.onProgress({ phase: "reading", pagesTotal: 3, pagesRead: 0, pagesSkipped: 0 });
    await new Promise<void>((resolve, reject) => {
      gates.set(name, resolve);
      ctx.signal.addEventListener("abort", () => reject(new DOMException("cancelled", "AbortError")));
    });
    return FAKE_ANSWER;
  };
  return { runner, started, open: (name: string) => gates.get(name)?.(), seenKeys };
}
const named = (name: string) => Buffer.from(`%PDF-1.4 ${name}`, "latin1");

try {
  console.log("queue order and concurrency");
  {
    process.env.REPORT_JOB_CONCURRENCY = "2";
    const g = gatedRunner();
    __setReportJobRunner(g.runner);
    const a = createReportJob(named("A"), ALICE);
    const b = createReportJob(named("B"), BOB);
    const c = createReportJob(named("C"), ALICE);
    const d = createReportJob(named("D"), ALICE);
    await waitFor(() => g.started.length === 2);
    check(g.started.join(",") === "A,B", `two jobs run at once, oldest first (${g.started.join(",")})`);
    check(__reportJobStats().active === 2 && __reportJobStats().queued === 2, "the other two wait in the queue");
    const cView = getReportJob(c.jobId, ALICE.callerKey)!;
    const dView = getReportJob(d.jobId, ALICE.callerKey)!;
    check(cView.state === "queued" && cView.progress.queuePosition === 0 && /yours is next/.test(cView.progress.message), `the first waiting job is next (${cView.progress.message})`);
    check(dView.progress.queuePosition === 1 && dView.progress.message === "Waiting: 1 report ahead of yours", `the second waiting job has 1 ahead (${dView.progress.message})`);
    g.open("A");
    await waitFor(() => g.started.length === 3);
    check(g.started.join(",") === "A,B,C", "a finished job frees its slot for the oldest waiting job");
    check(getReportJob(a.jobId, ALICE.callerKey)?.state === "done", "the finished job is done");
    check(getReportJob(a.jobId, ALICE.callerKey)?.result === FAKE_ANSWER, "a done job carries its result");
    g.open("B");
    await waitFor(() => g.started.length === 4);
    // D (Alice's) is started from the end of B (Bob's): it must still run as Alice.
    check(
      g.seenKeys.join(",") === "user:alice,ip:203.0.113.7,user:alice,user:alice",
      `every job runs under its owner's request context, whoever's job freed the slot (${g.seenKeys.join(",")})`
    );
    g.open("C");
    g.open("D");
    await waitFor(() => __reportJobStats().active === 0);
    check(__reportJobStats().pdfsHeld === 0, "no finished job still holds its PDF");
    for (const j of [a, b, c, d]) cancelReportJob(j.jobId, j === b ? BOB.callerKey : ALICE.callerKey);
  }

  console.log("\nprogress");
  {
    const seen: number[] = [];
    let release: () => void = () => {};
    __setReportJobRunner(async (_pdf, ctx) => {
      for (let page = 1; page <= 5; page++) {
        ctx.onProgress({ phase: "ocr", pagesTotal: 5, page, pagesRead: page - 1, pagesSkipped: 0 });
        await new Promise((r) => setTimeout(r, 15));
      }
      ctx.onProgress({ phase: "analyzing", pagesTotal: 5, pagesRead: 5, pagesSkipped: 0 });
      await new Promise<void>((r) => (release = r));
      return FAKE_ANSWER;
    });
    const job = createReportJob(PDF, ALICE);
    const messages = new Set<string>();
    await waitFor(() => {
      const v = getReportJob(job.jobId, ALICE.callerKey)!;
      seen.push(v.progress.pagesRead);
      messages.add(v.progress.message);
      return v.progress.phase === "analyzing";
    });
    check(seen.every((n, i) => i === 0 || n >= seen[i - 1]!), `pages read never go backwards (${[...new Set(seen)].join(",")})`);
    check([...messages].some((m) => /^Reading page \d of 5 \(scanned\)$/.test(m)), `the message names the page being read (${[...messages].find((m) => m.startsWith("Reading page"))})`);
    check(messages.has("Matching values to reference ranges"), "the analysing step has its own message");
    release();
    await waitFor(() => getReportJob(job.jobId, ALICE.callerKey)?.state === "done");
    const done = getReportJob(job.jobId, ALICE.callerKey)!;
    check(done.progress.phase === "done" && done.progress.message === "Done: 5 pages read" && done.progress.pagesTotal === 5, `done keeps the page counts (${done.progress.message})`);
    check(Boolean(done.startedAt && done.finishedAt && done.createdAt), "the view has its created, started and finished times");
  }

  console.log("\ncancel");
  {
    let aborted = false;
    let lateUpdates = 0;
    __setReportJobRunner(async (_pdf, ctx) => {
      ctx.onProgress({ phase: "ocr", pagesTotal: 40, page: 1, pagesRead: 0, pagesSkipped: 0 });
      await new Promise<void>((resolve) =>
        ctx.signal.addEventListener("abort", () => {
          aborted = true;
          resolve();
        })
      );
      // A runner that keeps reporting after the cancel must not change the job.
      ctx.onProgress({ phase: "ocr", pagesTotal: 40, page: 2, pagesRead: 1, pagesSkipped: 0 });
      lateUpdates++;
      throw new DOMException("cancelled", "AbortError");
    });
    const job = createReportJob(PDF, ALICE);
    await waitFor(() => getReportJob(job.jobId, ALICE.callerKey)?.progress.phase === "ocr");
    check(cancelReportJob(job.jobId, BOB.callerKey) === null, "another caller cannot cancel the job");
    const out = cancelReportJob(job.jobId, ALICE.callerKey);
    check(out?.state === "cancelled" && out.removed === false, "the owner cancels a running job");
    await waitFor(() => __reportJobStats().active === 0);
    const v = getReportJob(job.jobId, ALICE.callerKey)!;
    check(aborted && lateUpdates === 1, "the runner was told to stop through its signal");
    check(v.state === "cancelled" && v.progress.phase === "cancelled" && v.progress.page === undefined && v.progress.pagesRead === 0, "no progress is recorded after the cancel");
    check(v.progress.message === "Cancelled. Nothing was saved.", "the cancel message is plain");
    check(__reportJobStats().pdfsHeld === 0, "the cancelled job let go of its PDF");

    // A queued job is cancelled without ever running.
    process.env.REPORT_JOB_CONCURRENCY = "1";
    const g = gatedRunner();
    __setReportJobRunner(g.runner);
    const first = createReportJob(named("Q1"), ALICE);
    const waiting = createReportJob(named("Q2"), ALICE);
    check(cancelReportJob(waiting.jobId, ALICE.callerKey)?.state === "cancelled", "a waiting job can be cancelled");
    g.open("Q1");
    await waitFor(() => __reportJobStats().active === 0);
    check(!g.started.includes("Q2"), "a cancelled waiting job never starts");
    const removed = cancelReportJob(first.jobId, ALICE.callerKey);
    check(removed?.removed === true && getReportJob(first.jobId, ALICE.callerKey) === null, "DELETE of a finished job removes it");
    process.env.REPORT_JOB_CONCURRENCY = "2";
  }

  console.log("\nowner isolation");
  {
    __setReportJobRunner(async () => FAKE_ANSWER);
    const job = createReportJob(PDF, ALICE);
    await waitFor(() => getReportJob(job.jobId, ALICE.callerKey)?.state === "done");
    check(getReportJob(job.jobId, BOB.callerKey) === null, "another caller gets nothing (the route answers 404)");
    check(getReportJob(job.jobId, "user:alice-2") === null, "a similar key is still another caller");
    check(getReportJob("not-a-job", ALICE.callerKey) === null, "an unknown id gets nothing");
  }

  console.log("\nerror mapping");
  {
    const cases: Array<[string, Error, number, string]> = [
      ["wrong type", new UnsupportedMediaTypeError("The upload is not a PDF."), 415, "unsupported_media_type"],
      ["unclear scan", new UnprocessableInputError("This scan is too unclear to read reliably."), 422, "unprocessable_input"],
      ["no OCR", new OcrUnavailableError("Scanned pages cannot be read on the server right now."), 503, "ocr_unavailable"],
      ["server bug", new Error("TypeError deep inside: secret path C:/x"), 500, "internal_error"]
    ];
    const errorLog = console.error;
    console.error = () => {}; // the server-bug case logs its detail on purpose
    try {
      for (const [label, error, status, code] of cases) {
        __setReportJobRunner(async () => {
          throw error;
        });
        const job = createReportJob(PDF, ALICE);
        await waitFor(() => getReportJob(job.jobId, ALICE.callerKey)?.state === "failed");
        const v = getReportJob(job.jobId, ALICE.callerKey)!;
        check(v.error?.status === status && v.error.code === code, `${label}: failed ${status} ${code} (${v.error?.status} ${v.error?.code})`);
        if (status === 500) check(!/secret|TypeError/.test(v.error?.message ?? ""), "a server error does not leak its detail");
        else check(v.error?.message === error.message && v.progress.message === error.message, `${label}: the message is passed on`);
      }
    } finally {
      console.error = errorLog;
    }
  }

  console.log("\nretention and the finished-job cap");
  {
    __setReportJobRunner(async () => FAKE_ANSWER);
    process.env.REPORT_JOB_RETENTION_MS = "60";
    const job = createReportJob(PDF, ALICE);
    await waitFor(() => getReportJob(job.jobId, ALICE.callerKey)?.state === "done");
    check(getReportJob(job.jobId, ALICE.callerKey) !== null, "a finished job is kept inside the retention window");
    await new Promise((r) => setTimeout(r, 120));
    check(getReportJob(job.jobId, ALICE.callerKey) === null, "it is dropped once the retention window has passed");
    process.env.REPORT_JOB_RETENTION_MS = String(30 * 60_000);

    process.env.REPORT_JOB_MAX_FINISHED = "3";
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const j = createReportJob(PDF, ALICE);
      ids.push(j.jobId);
      await waitFor(() => getReportJob(j.jobId, ALICE.callerKey)?.state === "done");
      await new Promise((r) => setTimeout(r, 2)); // distinct finish times
    }
    const kept = ids.map((id) => getReportJob(id, ALICE.callerKey) !== null);
    check(kept.join(",") === "false,false,true,true,true", `only the 3 newest finished jobs are kept (${kept.join(",")})`);
    check(__reportJobStats().jobs <= 3, `the store holds at most the cap (${__reportJobStats().jobs})`);
    delete process.env.REPORT_JOB_MAX_FINISHED;
  }

  console.log("\nthe real analysis on a small text PDF");
  {
    __setReportJobRunner(null);
    const job = createReportJob(textPdf(3), ALICE);
    const finished = await waitFor(() => ["done", "failed"].includes(getReportJob(job.jobId, ALICE.callerKey)?.state ?? ""), 30_000);
    const v = getReportJob(job.jobId, ALICE.callerKey)!;
    check(finished && v.state === "done", `a 3-page text PDF is analysed (${v.state}${v.error ? ` ${v.error.message}` : ""})`);
    check(v.result?.input.kind === "pdf" && v.result.input.pages === 3 && v.result.extracted.pages === 3, "the result names the 3 pages");
    check((v.result?.labCatalog.length ?? 0) >= 8, `the lab rows were read (${v.result?.labCatalog.length})`);
    check(v.progress.message === "Done: 3 pages read", `done message (${v.progress.message})`);
  }
} finally {
  __setReportJobRunner(null);
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall report job checks passed");
process.exit(failed ? 1 : 0);
