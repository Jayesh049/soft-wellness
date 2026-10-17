import { PDFParse } from "pdf-parse";
import { MIN_OCR_CONFIDENCE, ocrPdfBase64 } from "./ocr.js";
import { UnprocessableInputError, UnsupportedMediaTypeError } from "../diseases/errors.js";

/** Longest report the analyzer will read. A 21-page upload is refused before any parsing. */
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

export async function extractTextFromPdfBase64(
  pdfBase64: string,
  opts?: { maxBytes?: number; maxChars?: number }
): Promise<PdfExtractResult> {
  const maxBytes = opts?.maxBytes ?? 8 * 1024 * 1024; // 8 MB
  const maxChars = opts?.maxChars ?? 60_000;

  // Refuse an oversized upload from the base64 length, before decoding it.
  if (pdfBase64.length > Math.ceil((maxBytes * 4) / 3) + 4) {
    throw new Error(`PDF too large. Limit is ${maxBytes} bytes.`);
  }
  const buf = Buffer.from(pdfBase64, "base64");
  if (buf.byteLength === 0) throw new Error("Empty PDF payload.");
  if (buf.byteLength > maxBytes) {
    throw new Error(`PDF too large (${buf.byteLength} bytes). Limit is ${maxBytes} bytes.`);
  }
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw new UnsupportedMediaTypeError("The upload is not a PDF.");
  }

  const parser = new PDFParse({ data: buf } as any);
  let text: string;
  let pages: number;
  try {
    const info = await parser.getInfo();
    if (info.total > MAX_PDF_PAGES) {
      throw new UnprocessableInputError(`The PDF has ${info.total} pages; the limit is ${MAX_PDF_PAGES}.`);
    }
    const data = await parser.getText();
    text = (data.text ?? "").replace(/\s+\n/g, "\n").trim();
    pages = Number((data as any).total ?? 0);
  } finally {
    await parser.destroy();
  }

  // Scanned / image-only PDFs yield little or no text: try the OCR fallback.
  let ocrRead: PdfExtractResult["ocr"];
  if (text.trim().length < 80) {
    const ocr = await ocrPdfBase64(pdfBase64, { maxChars });
    if (ocr && ocr.text.length > text.length) {
      // A blurred, low-resolution or rotated scan reads as wrong numbers and junk
      // rows that look like real results, so it is refused instead of analysed.
      if (ocr.meanConfidence < MIN_OCR_CONFIDENCE) {
        throw new UnprocessableInputError(
          `This scan is too unclear to read reliably (OCR confidence ${Math.round(ocr.meanConfidence)} of 100). ` +
            "Re-scan it at 150 dpi or better, upright and flat, or upload the lab's original PDF."
        );
      }
      text = ocr.text;
      ocrRead = {
        meanConfidence: Math.round(ocr.meanConfidence * 10) / 10,
        pagesRead: ocr.pagesRead,
        pagesSkipped: ocr.pagesSkipped
      };
    }
  }

  return {
    pages,
    text: text.length > maxChars ? text.slice(0, maxChars) : text,
    ...(ocrRead ? { ocr: ocrRead } : {})
  };
}
