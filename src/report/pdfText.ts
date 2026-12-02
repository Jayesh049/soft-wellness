import { PDFParse } from "pdf-parse";
import { MIN_OCR_CONFIDENCE, MIN_VALUE_CONFIDENCE, abortReason, ocrPdfBytes } from "./ocr.js";
import {
  OcrUnavailableError,
  UnprocessableInputError,
  UnsupportedMediaTypeError,
  isClientFacingError
} from "../diseases/errors.js";

/** Longest PDF read by the callers that keep the default caps (chat, MCP tool, /api/manual/q4). A 21-page upload is refused before any parsing. */
export const MAX_PDF_PAGES = 20;

export type PdfExtractResult = {
  pages: number;
  text: string;
  /** Present when the text was read from a scan by OCR. Sent as `input.ocr` (ReportOcrInfo in frontend/lib/types.ts). */
  ocr?: {
    meanConfidence: number;
    /** Mean word confidence over the lines that carry a lab value, 0 to 100. */
    valueConfidence?: number;
    /** Lab-value lines read below the clarity threshold, for the reader to check against the paper report. */
    lowConfidenceLines?: string[];
    pagesRead: number;
    pagesSkipped: number;
    /** 1-based numbers of the pages that were blank or could not be rendered. */
    skippedPages?: number[];
  };
};

/** Where an extraction has got to: the text layer ("reading") or OCR of a scan, page by page ("ocr"). */
export type PdfExtractProgress = {
  phase: "reading" | "ocr";
  pagesTotal: number;
  /** The page being read now (OCR only), 1-based. */
  page?: number;
  pagesRead: number;
  pagesSkipped: number;
};

export type PdfExtractOptions = {
  /** Largest PDF accepted, in bytes. Default 8 MB. */
  maxBytes?: number;
  /** Characters of text kept. Default 60,000. */
  maxChars?: number;
  /** Longest PDF accepted, in pages (more is a 422). Default MAX_PDF_PAGES. */
  maxPages?: number;
  /** Pages of a scan read by OCR. Default 8. */
  ocrMaxPages?: number;
  /**
   * Refuse instead of returning no text: a scan the server cannot read (OCR off
   * 422, OCR not working 503, nothing read 422, no lab value read 422), and a
   * file pdf-parse cannot open (422). A text layer under 80 characters, such as
   * a scanner app's stamp, counts as a scan. Off by default, so the other
   * callers keep their older answers.
   */
  requireReadableText?: boolean;
  /** Stops the work: between the text layer and OCR, and between (or inside) OCR pages. */
  signal?: AbortSignal;
  onProgress?: (progress: PdfExtractProgress) => void;
};

/**
 * The report analyzer's options (POST /api/report/jobs and POST /api/report/analyze):
 * no size, page or character cap, OCR reads every page, and a scan that cannot
 * be read is refused rather than analysed as an empty report. The owner chose
 * this for the report routes only; every other caller keeps the defaults.
 */
export const REPORT_ROUTE_EXTRACT = Object.freeze({
  maxBytes: Number.POSITIVE_INFINITY,
  maxChars: Number.POSITIVE_INFINITY,
  maxPages: Number.POSITIVE_INFINITY,
  ocrMaxPages: Number.POSITIVE_INFINITY,
  requireReadableText: true
} satisfies PdfExtractOptions);

const RESCAN_ADVICE = "Re-scan it at 150 dpi or better, upright and flat, or upload the lab's original PDF.";

/**
 * The clarity gate for a scan read by OCR: throws the 422 that asks for a
 * better scan, or returns when the reading may be analysed.
 *
 * A blurred, low-resolution or rotated scan reads as wrong numbers and junk
 * rows that look like real results, so it is refused instead of analysed.
 * Clarity is judged on the lines that carry lab values: the page mean also
 * counts logos, stamps and handwriting that no value depends on, so a page
 * mean below MIN_OCR_CONFIDENCE is accepted when the value lines are clear. A
 * reading with no value line at all is refused by the report routes (strict);
 * the other callers fall back to the page mean.
 */
export function checkScanClarity(ocr: { meanConfidence: number; valueConfidence: number | null }, strict: boolean): void {
  // The score shown is rounded down, so a refused 74.6 never reads as 75, the floor itself.
  if (ocr.valueConfidence !== null) {
    if (ocr.valueConfidence < MIN_VALUE_CONFIDENCE) {
      throw new UnprocessableInputError(
        `This scan is too unclear to read reliably: the lines with lab values were read at ${Math.floor(ocr.valueConfidence)} of 100. ${RESCAN_ADVICE}`
      );
    }
  } else if (strict) {
    throw new UnprocessableInputError(`No lab values could be read from this scan. ${RESCAN_ADVICE}`);
  } else if (ocr.meanConfidence < MIN_OCR_CONFIDENCE) {
    throw new UnprocessableInputError(
      `This scan is too unclear to read reliably (OCR confidence ${Math.floor(ocr.meanConfidence)} of 100). ${RESCAN_ADVICE}`
    );
  }
}

export async function extractTextFromPdfBase64(pdfBase64: string, opts?: PdfExtractOptions): Promise<PdfExtractResult> {
  const maxBytes = opts?.maxBytes ?? 8 * 1024 * 1024; // 8 MB
  // Refuse an oversized upload from the base64 length, before decoding it.
  if (pdfBase64.length > Math.ceil((maxBytes * 4) / 3) + 4) {
    throw new Error(`PDF too large. Limit is ${maxBytes} bytes.`);
  }
  return extractTextFromPdfBuffer(Buffer.from(pdfBase64, "base64"), opts);
}

export async function extractTextFromPdfBuffer(buf: Buffer, opts?: PdfExtractOptions): Promise<PdfExtractResult> {
  const maxBytes = opts?.maxBytes ?? 8 * 1024 * 1024; // 8 MB
  const maxChars = opts?.maxChars ?? 60_000;
  const maxPages = opts?.maxPages ?? MAX_PDF_PAGES;
  const strict = opts?.requireReadableText === true;
  const signal = opts?.signal;

  if (buf.byteLength === 0) throw new Error("Empty PDF payload.");
  if (buf.byteLength > maxBytes) {
    throw new Error(`PDF too large (${buf.byteLength} bytes). Limit is ${maxBytes} bytes.`);
  }
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new UnsupportedMediaTypeError("The upload is not a PDF.");
  }
  if (signal?.aborted) throw abortReason(signal);

  // One getText() call for the whole text layer: pdf-parse's page joiner shapes
  // the text the analyzer reads, so it is not split into chunks.
  const parser = new PDFParse({ data: buf } as any);
  let text: string;
  let pages: number;
  try {
    const info = await parser.getInfo();
    if (info.total > maxPages) {
      throw new UnprocessableInputError(`The PDF has ${info.total} pages; the limit is ${maxPages}.`);
    }
    opts?.onProgress?.({ phase: "reading", pagesTotal: info.total, pagesRead: 0, pagesSkipped: 0 });
    const data = await parser.getText();
    text = (data.text ?? "").replace(/\s+\n/g, "\n").trim();
    pages = Number((data as any).total ?? 0);
  } catch (e) {
    if (strict && !isClientFacingError(e)) {
      console.warn("[report/pdf] pdf-parse could not read the file:", e instanceof Error ? e.message : String(e));
      throw new UnprocessableInputError("This PDF could not be read. It may be damaged or password protected.");
    }
    throw e;
  } finally {
    await parser.destroy();
  }
  if (signal?.aborted) throw abortReason(signal);

  // Scanned / image-only PDFs yield little or no text: try the OCR fallback.
  // pdf-parse writes "-- 1 of 40 --" between pages, so the text it gives a scan
  // is never empty, and grows with the page count: it is measured without them,
  // or a scan of six pages or more would never reach OCR.
  const textLayer = text.replace(/^-- \d+ of \d+ --$/gm, "").trim();
  let ocrRead: PdfExtractResult["ocr"];
  if (textLayer.length < 80) {
    const textLayerEmpty = !textLayer;
    // OCR gets its own copy: pdfjs may take ownership of the bytes it is given.
    const ocr = await ocrPdfBytes(new Uint8Array(buf), {
      maxPages: opts?.ocrMaxPages ?? 8,
      maxChars,
      signal,
      onPage: (p) => opts?.onProgress?.({ phase: "ocr", pagesTotal: p.pagesTotal, page: p.page, pagesRead: p.pagesRead, pagesSkipped: p.pagesSkipped })
    });
    // The report routes (strict) judge every OCR reading, even one no longer
    // than the text layer: a scanner app's stamp ("Scanned with ...") is a short
    // text layer that must never pass for the report.
    if (ocr.status === "read" && (strict || ocr.text.length > textLayer.length)) {
      checkScanClarity(ocr, strict);
      text = ocr.text;
      ocrRead = {
        meanConfidence: Math.round(ocr.meanConfidence * 10) / 10,
        ...(ocr.valueConfidence !== null ? { valueConfidence: Math.round(ocr.valueConfidence * 10) / 10 } : {}),
        ...(ocr.lowConfidenceLines.length ? { lowConfidenceLines: ocr.lowConfidenceLines } : {}),
        pagesRead: ocr.pagesRead,
        pagesSkipped: ocr.pagesSkipped + ocr.pagesNotReached,
        ...(ocr.skippedPages.length ? { skippedPages: ocr.skippedPages } : {})
      };
    } else if (ocr.status === "unavailable") {
      // Never silent: a broken OCR engine must not look like a blank scan.
      console.error("[report/pdf] the scan reader (OCR) could not run:", ocr.reason);
      if (strict) {
        throw new OcrUnavailableError(
          "Scanned pages cannot be read on the server right now, so nothing was analyzed. Try again later, or upload the lab's original PDF."
        );
      }
    } else if (strict) {
      // OCR is off or read nothing: a text layer under 80 characters (none, or
      // only a stamp) is refused, never analysed as the report.
      throw new UnprocessableInputError(
        ocr.status === "disabled"
          ? `This PDF has ${textLayerEmpty ? "no text layer" : "almost no text"} (it looks like a scan) and the server's text reader is switched off, so nothing was analyzed. Upload the lab's original PDF.`
          : `No ${textLayerEmpty ? "text" : "lab values"} could be read from this scan. ${RESCAN_ADVICE}`
      );
    }
  }

  return {
    pages,
    text: text.length > maxChars ? text.slice(0, maxChars) : text,
    ...(ocrRead ? { ocr: ocrRead } : {})
  };
}
