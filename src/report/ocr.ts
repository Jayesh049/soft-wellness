/**
 * Optional OCR fallback for scanned / image-only PDFs.
 *
 * Pure-text PDFs are parsed by pdf-parse (pdfText.ts). Scanned reports contain
 * no extractable text, so this rasterises each page and runs OCR.
 *
 * Dependencies (tesseract.js, pdfjs-dist, @napi-rs/canvas) ship with the app, so
 * OCR runs automatically when a PDF yields almost no text (a scanned/image-only
 * report). Set OCR_ENABLED=0 to force it off. ocrPdfBytes says what happened
 * ("read", "disabled", "unavailable" with the reason, "empty"), so the report
 * routes can refuse a scan they could not read instead of analysing nothing;
 * ocrPdfBase64 keeps the older null-on-failure answer. No OCR failure may end
 * the API process (see startWorker).
 *
 * Pages are read one at a time and freed after each (page.cleanup), so a long
 * scan holds one decoded page at a time. An AbortSignal stops the work between
 * pages, and mid-page by ending the OCR thread.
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
 * Lowest mean OCR confidence (tesseract, 0 to 100) over the WHOLE page. It is
 * used only when a scan has no value line at all (see MIN_VALUE_CONFIDENCE) and
 * the caller is not a report route, which refuses such a scan outright.
 *
 * Measured 2026-10-17 through this file (tesseract.js 7.0.0, the committed
 * eng.traineddata) on image-only scans of the 15 test reports:
 *   clean 200 dpi 90 to 93, 2 degree skew 87 to 89, 100 dpi 84 to 86,
 *   phone-photo style 71 to 84, 72 dpi 65 to 70 (about half the values misread,
 *   e.g. glucose 318 as 31, ferritin 18 as 1), rotated 21 to 31 (nothing read).
 */
export const MIN_OCR_CONFIDENCE = 75;

/**
 * Lowest confidence of the words on the VALUE LINES (a test name and a number,
 * see isValueLine) whose text is analysed. A real scan carries logos, stamps,
 * signatures and handwriting that pull the page mean down while the printed
 * results read cleanly, so clarity is judged on the words that carry the lab
 * values. A value line below it is returned in lowConfidenceLines, so the
 * reader can check it against the paper report.
 *
 * Measured 2026-10-17 (tesseract.js 7.0.0, the committed eng.traineddata), as
 * the character-weighted mean word confidence of the value lines, on 45 Phase 5
 * diagnosis scans of the test reports, each checked against its text PDF:
 *   clean 200 dpi (15 scans) 89.3 to 92.6, no value wrong;
 *   phone photo (5) 85.6 to 89.5, no value wrong, one at a page mean of 70.6
 *     that the old page-mean floor refused;
 *   2 degree skew (5) 85.9 to 90.0 and 100 dpi (5) 81.1 to 84.7: 5 values wrong
 *     in those 10 scans; 2 sit on lines read below 75 and are listed for
 *     checking (hemoglobin 9.2 as 8.2 at 66, TSH 6.8 as 6 at 73), 3 on lines
 *     read at 88 (as under the old page-mean floor, which passed these scans too);
 *   72 dpi (5) 58.9 to 67.0, up to 4 values wrong and 8 lost: refused;
 *   rotated 90 or 180 degrees (10) 14.8 to 25.7, nothing read: refused;
 *   the real fertility scan 77.7 (page mean 71, which the old floor refused),
 *     every value read right; its concentration and progressive motility lines
 *     read at 53 and 68, so they are listed for checking.
 * 75 refuses every 72 dpi and rotated scan and accepts the real scan. It is a
 * floor, not a guarantee: a confidently misread line can still pass.
 *
 * Re-measured 2026-10-17 after isValueLine stopped counting ids, month-name
 * dates and addresses as value lines, on the 18 fixture scans and the real
 * scan: clean 87.2 to 89.9, 72 dpi 65 and 69 (refused), rotated 21 (refused),
 * the real fertility scan 76.0 (was 77.7; still accepted, same values and the
 * same 3 lines listed for checking), so its margin over the floor is now 1.
 */
export const MIN_VALUE_CONFIDENCE = 75;

const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;
/**
 * Numbers that are not lab values: a date (24/06/2026, 24 Jun 2026, June 24,
 * 2026), a clock time, a letter-and-digits id ("S-20456") and a long digit run
 * (a phone, lab or sample number). A 6-digit number stays: a platelet count of
 * 250000 is a value.
 */
const NOT_A_VALUE_RE = new RegExp(
  [
    String.raw`\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b`,
    String.raw`\b\d{1,2}[\s-]*${MONTH}[\s,-]*\d{2,4}\b`,
    String.raw`\b${MONTH}\s+\d{1,2},?\s+\d{4}\b`,
    String.raw`\b\d{1,2}:\d{2}(?::\d{2})?\b`,
    String.raw`\b[a-z]{1,3}-\d{3,}\b`,
    String.raw`\d{7,}`
  ].join("|"),
  "gi"
);
/**
 * Report header fields: who, when and where, never a result. Words that also
 * start a test name ("Sex hormone binding globulin", "Gestational age") count
 * only as a field label, followed by ":" or "/", or for age a number at the
 * start of the line ("Age 32 Yrs"). Lab, bill, sample and similar numbers and
 * the words of an address count too.
 */
const HEADER_FIELD_RE = new RegExp(
  [
    String.raw`\b(?:patient|uhid|mrn|d\.?o\.?b|phone|mobile|e-?mail|registration|reg\.?\s*no|ref(?:erred)?\.?\s*by|dr\.|barcode)`,
    String.raw`\b(?:lab|bill|sample|specimen|receipt|invoice|order|visit|accession)\.?\s*(?:no|number|id)\b`,
    String.raw`\b(?:plot|sector|street|road|nagar|marg|colony|pin\s*code|pincode)\b`,
    String.raw`^age\s*\d`,
    String.raw`\b(?:name|age|sex|gender|date|tel)\s*[:/]`,
    String.raw`\bpage\s*\d`
  ].join("|"),
  "i"
);

/**
 * True for a line that carries a lab value: a test name (a word of three or
 * more letters) and a number that is not a date, a time or an id, on a line
 * that is not a header field. "Hemoglobin 13.5 g/dL" is one; "Age: 30 Years",
 * "Date: 24/06/2026", "Lab No 20260624113", "Bill No: 778812", "Printed on
 * 24 Jun 2026 10:30" and "Plot 12, Sector 5, Noida 201301" are not.
 */
export function isValueLine(line: string): boolean {
  const text = line.trim();
  if (!/[A-Za-z]{3,}/.test(text) || HEADER_FIELD_RE.test(text)) return false;
  return /\d/.test(text.replace(NOT_A_VALUE_RE, " "));
}

export type OcrResult = {
  text: string;
  /** Mean tesseract confidence (0 to 100) over the pages read, each page weighted by the text it gave. */
  meanConfidence: number;
  pagesRead: number;
  /** Pages not read: blank or not renderable, or past maxPages (or after maxChars was reached). */
  pagesSkipped: number;
  /** Mean word confidence over the value lines; null when no line carries a lab value. */
  valueConfidence?: number | null;
  /** Value lines read below MIN_VALUE_CONFIDENCE. */
  lowConfidenceLines?: string[];
};

/** Where a running OCR has got to: `page` is the page being read now, 1-based. */
export type OcrPageProgress = { page: number; pagesTotal: number; pagesRead: number; pagesSkipped: number };

export type OcrOptions = {
  /** Pages to read; Infinity reads every page. Default 8. */
  maxPages?: number;
  /** Stop after this many characters; Infinity keeps all. Default 60,000. */
  maxChars?: number;
  lang?: string;
  /** Stops the OCR between pages, and mid-page by ending the OCR thread. */
  signal?: AbortSignal;
  /** Called as each page starts. */
  onPage?: (progress: OcrPageProgress) => void;
};

export type OcrRead = {
  status: "read";
  text: string;
  /** Mean tesseract confidence (0 to 100) over the pages read, each page weighted by the text it gave. */
  meanConfidence: number;
  /** Character-weighted mean word confidence over the value lines; null when no line carries a lab value. */
  valueConfidence: number | null;
  /** How many value lines were read. */
  valueLines: number;
  /** Value lines read below MIN_VALUE_CONFIDENCE, in reading order. */
  lowConfidenceLines: string[];
  pagesTotal: number;
  pagesRead: number;
  /** Pages that were blank or could not be rendered. */
  pagesSkipped: number;
  /** 1-based numbers of those pages. */
  skippedPages: number[];
  /** Pages past maxPages or maxChars, not read at all (0 when nothing is capped). */
  pagesNotReached: number;
};

export type OcrOutcome =
  | OcrRead
  /** OCR_ENABLED=0. */
  | { status: "disabled" }
  /** The OCR engine, its model or a PDF library could not run. */
  | { status: "unavailable"; reason: string }
  /** OCR ran and found no text on any page. */
  | { status: "empty"; pagesTotal: number; pagesSkipped: number; skippedPages: number[] };

/** The error an aborted OCR or report job ends with: the signal's own reason, or an AbortError. */
export function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new DOMException("The report job was cancelled.", "AbortError");
}

/**
 * True when `e` is how work stopped by `signal` ends (its reason, or an
 * AbortError), not a real failure. A bug that throws after a cancel is not an
 * abort, so it is still logged.
 */
export function isAbortOf(e: unknown, signal: AbortSignal): boolean {
  return signal.aborted && (e === signal.reason || (e as { name?: unknown } | null)?.name === "AbortError");
}

/** Read a PDF's pages by OCR, one page at a time, and say what happened. Never throws except on abort. */
export async function ocrPdfBytes(bytes: Uint8Array, opts?: OcrOptions): Promise<OcrOutcome> {
  if (process.env.OCR_ENABLED === "0") return { status: "disabled" }; // on by default; opt out with OCR_ENABLED=0

  const maxPages = opts?.maxPages ?? 8;
  const maxChars = opts?.maxChars ?? 60_000;
  const lang = opts?.lang ?? "eng";
  const signal = opts?.signal;
  if (signal?.aborted) throw abortReason(signal);

  let doc: any = null;
  let ocr: OcrThread | null = null;
  // Cancel mid-page: ending the thread fails the recognise in flight at once.
  const stopOnAbort = () => void ocr?.stop();
  signal?.addEventListener("abort", stopOnAbort, { once: true });
  try {
    const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs" as string);
    const canvasMod: any = await import("@napi-rs/canvas" as string);
    const tesseract: any = await import("tesseract.js" as string);

    // A font the PDF names but does not embed (a scanner's "Scanned with" stamp)
    // is drawn from pdfjs's bundled standard fonts. Without them pdfjs falls back
    // to the canvas's own text drawing, which can abort the process natively.
    doc = await pdfjs.getDocument({ data: bytes, standardFontDataUrl: standardFontDir() }).promise;
    ocr = startWorker(tesseract, lang);
    if (signal?.aborted) throw abortReason(signal);
    const worker = await ocr.ready;

    const pagesTotal: number = doc.numPages ?? 0;
    const pages = Math.min(pagesTotal, maxPages);
    let out = "";
    let confidenceSum = 0;
    let charsRead = 0;
    let pagesRead = 0;
    let lastPage = 0;
    const skippedPages: number[] = [];
    const valueLines: ValueLine[] = [];
    for (let i = 1; i <= pages; i++) {
      if (signal?.aborted) throw abortReason(signal);
      opts?.onPage?.({ page: i, pagesTotal, pagesRead, pagesSkipped: skippedPages.length });
      lastPage = i;
      const png = await renderPage(doc, i, canvasMod);
      if (!png) {
        skippedPages.push(i);
        continue;
      }
      // Lines and words come back with their own confidence (blocks), for the value-line check.
      const result: any = await ocr.run(worker.recognize(png, {}, { text: true, blocks: true }));
      const pageText: string = result?.data?.text ?? "";
      // Weight each page by the characters it gave, so a nearly blank page
      // neither sinks a clean report nor hides an unreadable one.
      const chars = pageText.replace(/\s+/g, "").length;
      if (!chars) {
        skippedPages.push(i);
        continue;
      }
      confidenceSum += Number(result?.data?.confidence ?? 0) * chars;
      charsRead += chars;
      pagesRead++;
      valueLines.push(...valueLinesOf(result?.data));
      out += pageText + "\n";
      if (out.length > maxChars) break;
    }

    const text = out.trim();
    if (!text) return { status: "empty", pagesTotal, pagesSkipped: skippedPages.length, skippedPages };
    return {
      status: "read",
      text: text.length > maxChars ? text.slice(0, maxChars) : text,
      meanConfidence: charsRead ? confidenceSum / charsRead : 0,
      ...valueLineClarity(valueLines),
      pagesTotal,
      pagesRead,
      pagesSkipped: skippedPages.length,
      skippedPages,
      pagesNotReached: pagesTotal - lastPage
    };
  } catch (e) {
    if (signal?.aborted) throw abortReason(signal);
    // Optional deps missing or the engine failed: said plainly, so a missing
    // model or engine file never looks like a blank scan.
    return { status: "unavailable", reason: e instanceof Error ? e.message : String(e) };
  } finally {
    signal?.removeEventListener("abort", stopOnAbort);
    await ocr?.stop();
    try {
      await doc?.destroy();
    } catch {
      /* nothing left to free */
    }
  }
}

/** The older answer: the text and its confidence, or null when OCR is off or failed (the reason is logged). */
export async function ocrPdfBase64(
  base64: string,
  opts?: { maxPages?: number; maxChars?: number; lang?: string }
): Promise<OcrResult | null> {
  const r = await ocrPdfBytes(new Uint8Array(Buffer.from(base64, "base64")), opts);
  if (r.status === "unavailable") console.warn("[report/ocr] OCR failed:", r.reason);
  if (r.status !== "read") return null;
  return {
    text: r.text,
    meanConfidence: r.meanConfidence,
    pagesRead: r.pagesRead,
    pagesSkipped: r.pagesSkipped + r.pagesNotReached,
    valueConfidence: r.valueConfidence,
    lowConfidenceLines: r.lowConfidenceLines
  };
}

/**
 * One page as a PNG, or null when it cannot be rendered (that page is skipped,
 * the others are still read). Scale 2 for normal pages, smaller for huge ones:
 * the longest side is capped at MAX_SIDE_PX so one oversized page cannot
 * allocate gigabytes. The page's decoded images are freed before returning.
 */
async function renderPage(doc: any, pageNumber: number, canvasMod: any): Promise<Buffer | null> {
  let page: any = null;
  try {
    page = await doc.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_SIDE_PX / Math.max(base.width, base.height, 1));
    const viewport = page.getViewport({ scale });
    const canvas = canvasMod.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    return canvas.toBuffer("image/png");
  } catch (e) {
    console.warn(`[report/ocr] page ${pageNumber} could not be rendered:`, e instanceof Error ? e.message : String(e));
    return null;
  } finally {
    try {
      page?.cleanup();
    } catch {
      /* nothing to free */
    }
  }
}

export type ValueLine = { text: string; confidence: number; chars: number };

/**
 * How clearly the value lines were read: their character-weighted mean word
 * confidence (null when no line carries a lab value), how many there were, and
 * the ones read below MIN_VALUE_CONFIDENCE, in reading order.
 */
export function valueLineClarity(lines: ValueLine[]): Pick<OcrRead, "valueConfidence" | "valueLines" | "lowConfidenceLines"> {
  const chars = lines.reduce((sum, l) => sum + l.chars, 0);
  return {
    valueConfidence: chars ? lines.reduce((sum, l) => sum + l.confidence * l.chars, 0) / chars : null,
    valueLines: lines.length,
    lowConfidenceLines: lines.filter((l) => l.confidence < MIN_VALUE_CONFIDENCE).map((l) => l.text)
  };
}

/** The value lines of one recognised page (tesseract's blocks), each with the character-weighted confidence of its words. */
export function valueLinesOf(data: any): ValueLine[] {
  const out: ValueLine[] = [];
  for (const block of data?.blocks ?? []) {
    for (const paragraph of block?.paragraphs ?? []) {
      for (const line of paragraph?.lines ?? []) {
        const text = String(line?.text ?? "").trim();
        if (!isValueLine(text)) continue;
        let chars = 0;
        let sum = 0;
        for (const word of line?.words ?? []) {
          const n = String(word?.text ?? "").trim().length;
          chars += n;
          sum += Number(word?.confidence ?? 0) * n;
        }
        if (chars) out.push({ text, confidence: sum / chars, chars });
      }
    }
  }
  return out;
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
