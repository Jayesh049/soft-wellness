import { PDFParse } from "pdf-parse";
import { ocrPdfBase64 } from "./ocr.js";
import { UnprocessableInputError, UnsupportedMediaTypeError } from "../diseases/errors.js";

/** Longest report the analyzer will read. A 21-page upload is refused before any parsing. */
export const MAX_PDF_PAGES = 20;

export type PdfExtractResult = {
  pages: number;
  text: string;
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

  // Scanned / image-only PDFs yield little/no text — try optional OCR fallback.
  if (text.trim().length < 80) {
    const ocr = await ocrPdfBase64(pdfBase64, { maxChars });
    if (ocr && ocr.length > text.length) text = ocr;
  }

  return { pages, text: text.length > maxChars ? text.slice(0, maxChars) : text };
}

