/**
 * Optional OCR fallback for scanned / image-only PDFs.
 *
 * Pure-text PDFs are parsed by pdf-parse (pdfText.ts). Scanned reports contain
 * no extractable text, so this rasterises each page and runs OCR.
 *
 * Dependencies (tesseract.js, pdfjs-dist, @napi-rs/canvas) ship with the app, so
 * OCR runs automatically when a PDF yields almost no text (a scanned/image-only
 * report). Set OCR_ENABLED=0 to force it off. If any dependency is missing or
 * anything fails, it returns null and the caller falls back to the normal
 * "scanned PDF" note. No OCR failure may end the API process (see startWorker).
 *
 * It works offline. The English model is the committed eng.traineddata at the
 * repository root (the Docker image copies it to /app). Its folder is found
 * from this module's own location, not the working directory, and the file is
 * read in place: never downloaded, never written.
 *
 * The dynamic import specifiers are cast to `string` so the TypeScript compiler
 * treats them as dynamic (no hard module-resolution dependency at build time).
 */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Worker } from "node:worker_threads";

const MAX_SIDE_PX = 3000;

/** Where eng.traineddata lives: the repository root, two levels above src/report and dist/report. */
const LANG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Lowest mean OCR confidence (tesseract, 0 to 100) whose text is analysed; the
 * caller refuses a scan below it and asks for a re-scan.
 *
 * Measured 2026-10-17 through this file (tesseract.js 7.0.0, the committed
 * eng.traineddata) on image-only scans of the 15 test reports:
 *   clean 200 dpi 90 to 93, 2 degree skew 87 to 89, 100 dpi 84 to 86,
 *   phone-photo style 71 to 84, 72 dpi 65 to 70 (about half the values misread,
 *   e.g. glucose 318 as 31, ferritin 18 as 1), rotated 21 to 31 (nothing read).
 * 75 sits 5 points above the best misread scan. It also refuses 1 of 5
 * photo-style scans (71), which costs only a re-scan. It is a floor, not a
 * guarantee: one 100 dpi scan (86) still misread hemoglobin 9.2 as 8.2.
 */
export const MIN_OCR_CONFIDENCE = 75;

export type OcrResult = {
  text: string;
  /** Mean tesseract confidence (0 to 100) over the pages read, each page weighted by the text it gave. */
  meanConfidence: number;
  pagesRead: number;
  /** Pages past maxPages (or after maxChars was reached) that were not read. */
  pagesSkipped: number;
};

export async function ocrPdfBase64(
  base64: string,
  opts?: { maxPages?: number; maxChars?: number; lang?: string }
): Promise<OcrResult | null> {
  if (process.env.OCR_ENABLED === "0") return null; // on by default; opt out with OCR_ENABLED=0

  const maxPages = opts?.maxPages ?? 8;
  const maxChars = opts?.maxChars ?? 60_000;
  const lang = opts?.lang ?? "eng";

  let doc: any = null;
  let ocr: OcrThread | null = null;
  try {
    const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs" as string);
    const canvasMod: any = await import("@napi-rs/canvas" as string);
    const tesseract: any = await import("tesseract.js" as string);

    const bytes = new Uint8Array(Buffer.from(base64, "base64"));
    // A font the PDF names but does not embed (a scanner's "Scanned with" stamp)
    // is drawn from pdfjs's bundled standard fonts. Without them pdfjs falls back
    // to the canvas's own text drawing, which can abort the process natively.
    doc = await pdfjs.getDocument({ data: bytes, standardFontDataUrl: standardFontDir() }).promise;
    ocr = startWorker(tesseract, lang);
    const worker = await ocr.ready;

    let out = "";
    let confidenceSum = 0;
    let charsRead = 0;
    let pagesRead = 0;
    const pages = Math.min(doc.numPages ?? 0, maxPages);
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      // Scale 2 for normal pages, smaller for huge ones: the longest side is
      // capped at MAX_SIDE_PX so one oversized page cannot allocate gigabytes.
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2, MAX_SIDE_PX / Math.max(base.width, base.height, 1));
      const viewport = page.getViewport({ scale });
      const canvas = canvasMod.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx, viewport }).promise;
      const png = canvas.toBuffer("image/png");
      const result: any = await ocr.run(worker.recognize(png));
      const pageText: string = result?.data?.text ?? "";
      // Weight each page by the characters it gave, so a nearly blank page
      // neither sinks a clean report nor hides an unreadable one.
      const chars = pageText.replace(/\s+/g, "").length;
      confidenceSum += Number(result?.data?.confidence ?? 0) * chars;
      charsRead += chars;
      pagesRead++;
      out += pageText + "\n";
      if (out.length > maxChars) break;
    }

    const text = out.trim();
    if (!text) return null;
    return {
      text: text.slice(0, maxChars),
      meanConfidence: charsRead ? confidenceSum / charsRead : 0,
      pagesRead,
      pagesSkipped: (doc.numPages ?? 0) - pagesRead
    };
  } catch (e) {
    // Optional deps missing or OCR failed: graceful fallback, but logged, so a
    // missing model or engine file does not look like a blank scan.
    console.warn("[report/ocr] OCR failed:", e instanceof Error ? e.message : String(e));
    return null;
  } finally {
    await ocr?.stop();
    try {
      await doc?.destroy();
    } catch {
      /* nothing left to free */
    }
  }
}

/** pdfjs-dist's bundled standard fonts, in the form pdfjs wants: a folder path ending in "/". */
function standardFontDir(): string {
  const pkg = createRequire(import.meta.url).resolve("pdfjs-dist/package.json");
  return path.join(path.dirname(pkg), "standard_fonts") + "/";
}

type OcrThread = {
  /** The tesseract worker, once its model is loaded. */
  ready: Promise<any>;
  /** Waits for one tesseract call, failing instead of waiting for ever if the worker fails. */
  run<T>(job: Promise<T>): Promise<T>;
  /** Stops the worker thread, whether or not it finished starting. */
  stop(): Promise<void>;
};

/**
 * Start a tesseract worker that cannot take the API process down.
 *
 * tesseract.js runs OCR on a worker_threads Worker and hands that Worker back
 * only once the model is loaded. Three failures escape a try/catch around it:
 * - a rejected job is rethrown from its message listener unless an
 *   errorHandler is given;
 * - a thread that dies while starting (an unreadable core or model file) emits
 *   "error" with no listener, which Node treats as an uncaught exception;
 * - a failed model load leaves createWorker pending for ever, thread running.
 *
 * Node announces every new Worker on process "worker" one tick after creating
 * it, in creation order, and createWorker creates its thread synchronously. So
 * the first Worker announced after a tick marker queued just before the call is
 * this one: it gets error and exit listeners, and stop() can end it even when
 * createWorker never resolves.
 */
function startWorker(tesseract: any, lang: string): OcrThread {
  let fail: (reason: unknown) => void = () => {};
  const failed = new Promise<never>((_, reject) => {
    fail = reject;
  });
  failed.catch(() => {}); // the first failure settles it; later ones change nothing

  let thread: Worker | null = null;
  let armed = false;
  let stopped = false;
  const guard = (w: Worker) => {
    thread = w;
    w.on("error", fail);
    w.on("exit", (code) => fail(new Error(`OCR worker stopped (exit code ${code}).`)));
  };
  const adopt = (w: Worker) => {
    if (!armed) return; // announced before our marker: some other code's Worker
    process.off("worker", adopt);
    guard(w);
    if (stopped) void w.terminate();
  };

  process.on("worker", adopt);
  process.nextTick(() => {
    armed = true;
  });
  let created: Promise<any>;
  try {
    created = tesseract.createWorker(lang, tesseract.OEM?.LSTM_ONLY ?? 1, {
      langPath: LANG_DIR,
      cachePath: LANG_DIR,
      cacheMethod: "readOnly",
      gzip: false,
      errorHandler: fail
    });
  } catch (e) {
    process.off("worker", adopt); // nothing was started
    throw e;
  }

  const run = <T>(job: Promise<T>): Promise<T> => Promise.race([job, failed]);
  // Self-check of the timing above: tesseract.js hands its thread back as
  // `worker` once loaded. If the adopted thread is another one, say so and
  // guard the real one, so stop() never ends some other request's Worker.
  const ready = run(created).then((w: any) => {
    if (w?.worker && w.worker !== thread) {
      console.warn("[report/ocr] OCR worker was not the one adopted at start; the crash guard now follows it.");
      process.off("worker", adopt);
      guard(w.worker);
    }
    return w;
  });
  return {
    ready,
    run,
    async stop() {
      stopped = true;
      if (!thread) {
        // Not announced yet: adopt() ends it when it is, one tick away. Drop the
        // listener after that so it can never adopt another module's Worker.
        setImmediate(() => process.off("worker", adopt));
        return;
      }
      try {
        await thread.terminate();
      } catch {
        /* already gone */
      }
    }
  };
}
