/**
 * The background report job store (src/report/reportJobs.ts), without OCR: a
 * fake runner stands in for the analysis, so the queue, the concurrency cap,
 * progress, cancel, retention, owner isolation and error mapping are checked
 * in milliseconds. The synchronous route's PDFs share the jobs' queue and
 * slots: checked in the store and over HTTP against an in-process server
 * (port 0, no database), with the same error answers on both routes and server
 * errors logged even after a cancel or a client that left. One last check runs
 * the real analysis on a small text PDF.
 * Run:  npx tsx tests/test-report-jobs.ts
 */
import { OcrUnavailableError, UnprocessableInputError, UnsupportedMediaTypeError, isClientFacingError } from "../src/diseases/errors.js";
import { currentCallerKey } from "../src/lib/requestContext.js";
import { startHttpTransport } from "../src/mcp/httpServer.js";
import { createMcpServer } from "../src/mcp/server.js";
import { isAbortOf } from "../src/report/ocr.js";
import {
  __reportJobStats,
  __setReportJobRunner,
  analyzeReportPdfInQueue,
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

/** Run `fn` with console.error captured (each call as one line of text). */
async function withErrorLog<T>(fn: (logged: string[]) => Promise<T>): Promise<T> {
  const original = console.error;
  const logged: string[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map((a) => (a instanceof Error ? a.message : String(a))).join(" "));
  };
  try {
    return await fn(logged);
  } finally {
    console.error = original;
  }
}

/** Where a promise has got to, without waiting for it. */
function track<T>(p: Promise<T>) {
  const state: { settled: boolean; value?: T; error?: unknown } = { settled: false };
  p.then(
    (value) => Object.assign(state, { settled: true, value }),
    (error) => Object.assign(state, { settled: true, error })
  );
  return state;
}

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

  console.log("\nserver errors after a cancel are still logged");
  {
    await withErrorLog(async (logged) => {
      __setReportJobRunner(async (_pdf, ctx) => {
        await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve()));
        throw new Error("bug thrown after the cancel");
      });
      const job = createReportJob(PDF, ALICE);
      await waitFor(() => __reportJobStats().active === 1);
      cancelReportJob(job.jobId, ALICE.callerKey);
      await waitFor(() => __reportJobStats().active === 0);
      check(logged.some((l) => l.includes("bug thrown after the cancel")), "a bug that throws after the owner cancelled is logged, not swallowed");
      check(getReportJob(job.jobId, ALICE.callerKey)?.state === "cancelled", "the job still reads as cancelled to its owner");

      logged.length = 0;
      const g = gatedRunner(); // rejects with an AbortError when cancelled
      __setReportJobRunner(g.runner);
      const quiet = createReportJob(named("QUIET"), ALICE);
      await waitFor(() => g.started.includes("QUIET"));
      cancelReportJob(quiet.jobId, ALICE.callerKey);
      await waitFor(() => __reportJobStats().active === 0);
      check(logged.length === 0, `the abort itself is not logged (${logged.length} lines)`);
    });
    const controller = new AbortController();
    controller.abort();
    check(isAbortOf(controller.signal.reason, controller.signal), "isAbortOf: the signal's own reason is the abort");
    check(isAbortOf(new DOMException("x", "AbortError"), controller.signal), "isAbortOf: an AbortError is the abort");
    check(!isAbortOf(new Error("TypeError: x is undefined"), controller.signal), "isAbortOf: any other error is not");
    check(!isAbortOf(new DOMException("x", "AbortError"), new AbortController().signal), "isAbortOf: nothing is an abort while the signal is not aborted");
  }

  console.log("\nthe synchronous route's PDFs share the job slots");
  {
    process.env.REPORT_JOB_CONCURRENCY = "1";
    const g = gatedRunner();
    __setReportJobRunner(g.runner);
    const before = __reportJobStats().jobs;
    const job = createReportJob(named("J1"), ALICE);
    await waitFor(() => g.started.includes("J1"));
    const sync = track(analyzeReportPdfInQueue(named("S1"), BOB));
    await waitFor(() => __reportJobStats().queued === 1);
    check(g.started.join(",") === "J1" && __reportJobStats().queued === 1 && !sync.settled, "with one slot, a synchronous PDF waits while a job is read");
    const behind = createReportJob(named("J2"), ALICE);
    check(getReportJob(behind.jobId, ALICE.callerKey)?.progress.message === "Waiting: 1 report ahead of yours", "a job queued after it counts it as a report ahead");
    g.open("J1");
    await waitFor(() => g.started.includes("S1"));
    check(g.started.join(",") === "J1,S1", "it runs in the slot the job freed, in order");
    check(g.seenKeys[g.seenKeys.length - 1] === BOB.callerKey, "it runs under its own caller's request context");
    g.open("S1");
    await waitFor(() => sync.settled);
    check(sync.value === FAKE_ANSWER, "it resolves with the analysis the runner gave");
    check(__reportJobStats().jobs === before + 2 && __reportJobStats().internal === 0, "it is never listed as a job (no id to poll) and is not kept");
    await waitFor(() => g.started.includes("J2"));
    g.open("J2");
    await waitFor(() => __reportJobStats().active === 0);
    check(__reportJobStats().pdfsHeld === 0, "no PDF is held once all three ended");
    for (const j of [job, behind]) cancelReportJob(j.jobId, ALICE.callerKey);

    // A caller that leaves takes its PDF out of the queue, or stops it running.
    const g2 = gatedRunner();
    __setReportJobRunner(g2.runner);
    const blocker = createReportJob(named("B1"), ALICE);
    await waitFor(() => g2.started.includes("B1"));
    const leaving = new AbortController();
    const waiting = track(analyzeReportPdfInQueue(named("S2"), BOB, leaving.signal));
    await waitFor(() => __reportJobStats().queued === 1);
    leaving.abort();
    await waitFor(() => waiting.settled);
    check(isAbortOf(waiting.error, leaving.signal) && __reportJobStats().queued === 0 && __reportJobStats().internal === 0, "a waiting synchronous PDF is dropped when its caller leaves");
    g2.open("B1");
    await waitFor(() => __reportJobStats().active === 0);
    check(!g2.started.includes("S2"), "it never runs");
    const leavingLater = new AbortController();
    const running = track(analyzeReportPdfInQueue(named("S3"), BOB, leavingLater.signal));
    await waitFor(() => g2.started.includes("S3"));
    leavingLater.abort();
    await waitFor(() => running.settled && __reportJobStats().active === 0);
    check(isAbortOf(running.error, leavingLater.signal) && __reportJobStats().internal === 0 && __reportJobStats().pdfsHeld === 0, "a running one is stopped through its signal and frees its slot");
    const alreadyGone = new AbortController();
    alreadyGone.abort();
    const never = track(analyzeReportPdfInQueue(named("S4"), BOB, alreadyGone.signal));
    await waitFor(() => never.settled);
    check(isAbortOf(never.error, alreadyGone.signal) && !g2.started.includes("S4"), "a caller already gone queues nothing");
    cancelReportJob(blocker.jobId, ALICE.callerKey);

    // The same error answer as a job.
    await withErrorLog(async (logged) => {
      for (const [label, error, status, code] of [
        ["unclear scan", new UnprocessableInputError("This scan is too unclear to read reliably."), 422, "unprocessable_input"],
        ["server bug", new Error("TypeError deep inside: secret path C:/x"), 500, "internal_error"]
      ] as Array<[string, Error, number, string]>) {
        __setReportJobRunner(async () => {
          throw error;
        });
        const job = createReportJob(PDF, ALICE);
        await waitFor(() => getReportJob(job.jobId, ALICE.callerKey)?.state === "failed");
        const jobError = getReportJob(job.jobId, ALICE.callerKey)!.error!;
        const outcome = track(analyzeReportPdfInQueue(PDF, BOB));
        await waitFor(() => outcome.settled);
        const e = outcome.error;
        check(
          isClientFacingError(e) && e.status === jobError.status && e.code === jobError.code && e.message === jobError.message,
          `${label}: the synchronous PDF fails with the job's own answer (${isClientFacingError(e) ? `${e.status} ${e.code}` : String(e)})`
        );
        if (status === 500) {
          check(isClientFacingError(e) && e.status === status && e.code === code && !/secret|TypeError/.test(e.message), "a server error is a stable 500 internal_error, its detail kept out of the answer");
          check(logged.filter((l) => l.includes("secret path")).length === 2, "and its detail is logged, once per run");
        }
      }
    });
    process.env.REPORT_JOB_CONCURRENCY = "2";
  }

  console.log("\nboth report routes over HTTP: one set of slots, the same errors");
  {
    process.env.RATE_UPLOAD_PER_MINUTE = "100";
    const server = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
    const base = `http://127.0.0.1:${server.port}`;
    const analyze = (body: unknown, signal?: AbortSignal) =>
      fetch(`${base}/api/report/analyze`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    const uploadJob = async (pdf: Buffer) =>
      (await (await fetch(`${base}/api/report/jobs`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf })).json()) as { jobId: string };
    const pollJob = async (jobId: string) => {
      for (let i = 0; i < 200; i++) {
        const view = (await (await fetch(`${base}/api/report/jobs/${jobId}`)).json()) as { state: string; error?: { status: number; code: string; message: string } };
        if (["done", "failed", "cancelled"].includes(view.state)) return view;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`job ${jobId} did not end`);
    };
    try {
      process.env.REPORT_JOB_CONCURRENCY = "1";
      const g = gatedRunner();
      __setReportJobRunner(g.runner);
      const job = await uploadJob(named("H1"));
      await waitFor(() => g.started.includes("H1"));
      const sync = analyze({ pdfBase64: named("H2").toString("base64"), pdfFilename: "h2.pdf" });
      await waitFor(() => __reportJobStats().queued === 1);
      check(g.started.join(",") === "H1" && __reportJobStats().queued === 1, "POST /api/report/analyze with a PDF waits for the slot a job holds");
      g.open("H1");
      await waitFor(() => g.started.includes("H2"));
      g.open("H2");
      const syncRes = await sync;
      const syncBody = (await syncRes.json()) as { input?: { kind: string; filename?: string } };
      check(syncRes.status === 200 && syncBody.input?.kind === "pdf" && syncBody.input.filename === "h2.pdf", `then answers 200 with its own file name (${syncRes.status})`);
      await pollJob(job.jobId);

      // A client that leaves while its PDF waits takes it out of the queue.
      const g2 = gatedRunner();
      __setReportJobRunner(g2.runner);
      const blocker = await uploadJob(named("D1"));
      await waitFor(() => g2.started.includes("D1"));
      const leaving = new AbortController();
      const left = analyze({ pdfBase64: named("D2").toString("base64") }, leaving.signal).catch(() => null);
      await waitFor(() => __reportJobStats().queued === 1);
      leaving.abort();
      await left;
      await waitFor(() => __reportJobStats().queued === 0);
      check(__reportJobStats().queued === 0 && __reportJobStats().internal === 0, "a client that disconnects while its PDF waits takes it out of the queue");
      g2.open("D1");
      await pollJob(blocker.jobId);
      check(!g2.started.includes("D2"), "its PDF is never read");

      // A server error after the client left is still logged.
      await withErrorLog(async (logged) => {
        __setReportJobRunner(async (_pdf, ctx) => {
          await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve()));
          throw new Error("bug thrown after the client left");
        });
        const gone = new AbortController();
        const request = analyze({ pdfBase64: named("L1").toString("base64") }, gone.signal).catch(() => null);
        await waitFor(() => __reportJobStats().active === 1);
        gone.abort();
        await request;
        await waitFor(() => __reportJobStats().active === 0);
        check(logged.some((l) => l.includes("bug thrown after the client left")), "a server error after the client disconnected is logged");
      });

      // The same error answer on both routes.
      await withErrorLog(async () => {
        for (const error of [new UnprocessableInputError("This scan is too unclear to read reliably."), new Error("TypeError deep inside: secret path C:/x")]) {
          __setReportJobRunner(async () => {
            throw error;
          });
          const viaJob = await pollJob((await uploadJob(PDF)).jobId);
          const viaSync = await analyze({ pdfBase64: PDF.toString("base64") });
          const body = (await viaSync.json()) as { ok: boolean; code: string; error: string };
          check(
            viaJob.state === "failed" && viaSync.status === viaJob.error?.status && body.code === viaJob.error?.code && body.error === viaJob.error?.message,
            `"${error.message.slice(0, 24)}...": both routes answer ${viaSync.status} ${body.code} with the same message`
          );
          if (viaSync.status === 500) check(body.code === "internal_error" && !/secret|TypeError/.test(body.error), "a server error is 500 internal_error on the synchronous route too, with no detail");
        }
      });
      const empty = await analyze({ pdfBase64: "====" });
      const emptyBody = (await empty.json()) as { code: string; error: string };
      check(empty.status === 400 && emptyBody.code === "invalid_input" && emptyBody.error === "Empty PDF payload.", `an empty PDF is still 400 invalid_input (${empty.status} ${emptyBody.code})`);
    } finally {
      process.env.REPORT_JOB_CONCURRENCY = "2";
      await server.close();
    }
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
