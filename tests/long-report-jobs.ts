/**
 * Long reports through the real background job route, with the real OCR:
 * a 150-page text PDF, a 40-page scan read page by page with a live counter,
 * and a scan cancelled after page 3. Heap and RSS are logged around the scan.
 *
 * Takes about 3 to 6 minutes (OCR reads about one page every 3 to 10 seconds),
 * so it is named long-*.ts, not test-*.ts: npm run test:all (240 s per file)
 * does not pick it up. Run it with:  npm run test:report-long
 * It needs the OCR runtime (tesseract.js, pdfjs-dist, @napi-rs/canvas and
 * eng.traineddata at the repository root) and no database.
 */
import { createMcpServer } from "../src/mcp/server.js";
import { startHttpTransport } from "../src/mcp/httpServer.js";
import { scanPdf, textPdf } from "./helpers/pdfFixtures.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

process.env.NODE_ENV = "test";
delete process.env.OCR_ENABLED; // OCR on (the default)
process.env.RATE_UPLOAD_PER_MINUTE = "100";
// One slot, so the job after a cancel can start only once the cancelled OCR has really stopped.
process.env.REPORT_JOB_CONCURRENCY = "1";
delete process.env.TRUST_PROXY;

type Row = { elementKey?: string; value: number };
type JobView = {
  jobId: string;
  state: string;
  progress: { phase: string; message: string; page?: number; pagesTotal?: number; pagesRead: number; pagesSkipped: number };
  result?: { extracted: { pages?: number }; labCatalog: Row[]; input: { pages: number; ocr?: { pagesRead: number; pagesSkipped: number; valueConfidence?: number } } };
  error?: { status: number; code: string; message: string };
};

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;
function memory(label: string) {
  (globalThis as { gc?: () => void }).gc?.();
  const m = process.memoryUsage();
  console.log(`  mem   ${label}: heap ${mb(m.heapUsed)}, rss ${mb(m.rss)}`);
  return m;
}

const running = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
const base = `http://127.0.0.1:${running.port}`;
const post = (pdf: Buffer) => fetch(`${base}/api/report/jobs`, { method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf });
const view = async (id: string) => (await (await fetch(`${base}/api/report/jobs/${id}`)).json()) as JobView;

/** Poll like the browser does, recording every page number seen, until the job ends. */
async function follow(id: string, onView?: (v: JobView) => Promise<void> | void, timeoutMs = 600_000): Promise<{ last: JobView; pagesSeen: number[] }> {
  const pagesSeen: number[] = [];
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await view(id);
    if (v.progress.phase === "ocr" && v.progress.page !== undefined && pagesSeen[pagesSeen.length - 1] !== v.progress.page) pagesSeen.push(v.progress.page);
    await onView?.(v);
    if (["done", "failed", "cancelled"].includes(v.state)) return { last: v, pagesSeen };
    if (Date.now() > end) throw new Error(`job ${id} still ${v.state} after ${timeoutMs / 1000} s`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

const valueOf = (rows: Row[], key: string) => rows.find((r) => r.elementKey === key)?.value;

try {
  console.log("150-page text PDF");
  {
    const t0 = Date.now();
    const started = (await (await post(textPdf(150))).json()) as JobView;
    const { last } = await follow(started.jobId);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    check(last.state === "done" && last.result?.extracted.pages === 150, `done, 150 pages read, in ${secs} s (${last.progress.message})`);
    check(valueOf(last.result?.labCatalog ?? [], "hemoglobin") === 10.8, "the results on page 1 are read");
  }

  console.log("\n40-page scan, read by OCR");
  {
    const before = memory("before");
    const scan = await scanPdf(40);
    console.log(`  info  scan PDF: ${Math.round(scan.length / 1024)} KB, 40 pages`);
    const t0 = Date.now();
    const started = (await (await post(scan)).json()) as JobView;
    let peakRss = 0;
    const { last, pagesSeen } = await follow(started.jobId, () => {
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
    });
    const secs = (Date.now() - t0) / 1000;
    console.log(`  info  ${secs.toFixed(0)} s, ${(secs / 40).toFixed(1)} s a page, peak rss ${mb(peakRss)}`);
    const climbing = pagesSeen.every((p, i) => i === 0 || p > pagesSeen[i - 1]!);
    check(climbing && pagesSeen.length >= 10 && pagesSeen[pagesSeen.length - 1] === 40, `the page counter climbs to 40 (${pagesSeen.length} distinct pages seen, last ${pagesSeen[pagesSeen.length - 1]})`);
    check(last.state === "done", `the scan is analysed (${last.state}${last.error ? `: ${last.error.message}` : ""})`);
    check(last.result?.input.ocr?.pagesRead === 40 && last.result.input.ocr.pagesSkipped === 0, `OCR read all 40 pages (${last.result?.input.ocr?.pagesRead} read, ${last.result?.input.ocr?.pagesSkipped} skipped)`);
    check((last.result?.input.ocr?.valueConfidence ?? 0) >= 75, `the value lines read clearly (${last.result?.input.ocr?.valueConfidence})`);
    const rows = last.result?.labCatalog ?? [];
    check(valueOf(rows, "hemoglobin") === 10.8 && valueOf(rows, "ldl") === 168, `the expected values are found (hemoglobin ${valueOf(rows, "hemoglobin")}, LDL ${valueOf(rows, "ldl")})`);
    await fetch(`${base}/api/report/jobs/${started.jobId}`, { method: "DELETE" });
    const after = memory("after the job is removed");
    check(after.heapUsed < before.heapUsed + 150 * 1024 * 1024, "the heap comes back near where it started");
  }

  console.log("\ncancel a 40-page scan after page 3");
  {
    const started = (await (await post(await scanPdf(40))).json()) as JobView;
    let cancelledAt = 0;
    const { last, pagesSeen } = await follow(started.jobId, async (v) => {
      if (!cancelledAt && v.progress.phase === "ocr" && (v.progress.page ?? 0) >= 4) {
        cancelledAt = Date.now();
        await fetch(`${base}/api/report/jobs/${started.jobId}`, { method: "DELETE" });
      }
    });
    check(last.state === "cancelled" && last.progress.message === "Cancelled. Nothing was saved.", `the job is cancelled (${last.state})`);
    // The slot frees when the runner has really stopped: a new tiny job starts and finishes soon after.
    const t0 = Date.now();
    const next = (await (await post(textPdf(1))).json()) as JobView;
    const nextDone = await follow(next.jobId, undefined, 60_000);
    const stopSecs = (Date.now() - cancelledAt) / 1000;
    check(nextDone.last.state === "done" && stopSecs < 15, `the OCR stopped and freed its slot within 15 s (${stopSecs.toFixed(1)} s; next job in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    check(Math.max(...pagesSeen) < 10, `no page past the cancel was read (last page seen ${Math.max(...pagesSeen)})`);
    memory("end");
  }
} finally {
  await running.close();
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall long report job checks passed");
process.exit(failed ? 1 : 0);
