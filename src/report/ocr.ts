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
 * "scanned PDF" note. First run downloads the language model (~eng.traineddata).
 *
 * The dynamic import specifiers are cast to `string` so the TypeScript compiler
 * treats them as dynamic (no hard module-resolution dependency at build time).
 */

const MAX_SIDE_PX = 3000;

export async function ocrPdfBase64(
  base64: string,
  opts?: { maxPages?: number; maxChars?: number; lang?: string }
): Promise<string | null> {
  if (process.env.OCR_ENABLED === "0") return null; // on by default; opt out with OCR_ENABLED=0

  const maxPages = opts?.maxPages ?? 8;
  const maxChars = opts?.maxChars ?? 60_000;
  const lang = opts?.lang ?? "eng";

  try {
    const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs" as string);
    const canvasMod: any = await import("@napi-rs/canvas" as string);
    const tesseract: any = await import("tesseract.js" as string);

    const bytes = new Uint8Array(Buffer.from(base64, "base64"));
    const doc = await pdfjs.getDocument({ data: bytes }).promise;
    const worker = await tesseract.createWorker(lang);

    let out = "";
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
      const result = await worker.recognize(png);
      out += (result?.data?.text ?? "") + "\n";
      if (out.length > maxChars) break;
    }

    await worker.terminate();
    const text = out.trim();
    return text ? text.slice(0, maxChars) : null;
  } catch {
    return null; // optional deps missing or OCR failed — graceful fallback
  }
}
