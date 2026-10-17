/**
 * Synthetic PDFs for the report upload tests, written by hand (no new library):
 * - textPdf: a searchable lab report of any number of pages (Helvetica);
 * - paddedPdf: a valid one-page report padded to a given size;
 * - scanPdf: an image-only "scan" of any number of pages, the way a scanner
 *   writes one. Page 1 of textPdf is rendered once at 150 dpi with the same
 *   libraries OCR uses (pdfjs-dist and @napi-rs/canvas, with pdfjs's bundled
 *   fonts, so no system font is needed), deflated with node:zlib, and every
 *   page shows that one image.
 * No real patient appears anywhere: the rows are made up.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";

/** Made-up results with printed ranges: anaemia, high lipids and glucose, the rest in range. */
export const LAB_ROWS = [
  "Hemoglobin 10.8 g/dL 13.0 - 17.0",
  "Total Cholesterol 248 mg/dL 0 - 200",
  "LDL Cholesterol 168 mg/dL 0 - 100",
  "HDL Cholesterol 36 mg/dL 40 - 60",
  "Triglycerides 212 mg/dL 0 - 150",
  "Fasting Glucose 134 mg/dL 70 - 100",
  "Creatinine 1.0 mg/dL 0.7 - 1.3",
  "SGPT (ALT) 31 U/L 7 - 56",
  "TSH 2.1 uIU/mL 0.4 - 4.0"
];

type PdfObject = string | Buffer;

/** Number the objects (1 is the catalog), write the cross-reference table and the trailer. */
function assemble(objects: PdfObject[]): Buffer {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let length = parts[0]!.length;
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(length);
    const chunk = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`, "latin1"),
      typeof body === "string" ? Buffer.from(body, "latin1") : body,
      Buffer.from("\nendobj\n", "latin1")
    ]);
    parts.push(chunk);
    length += chunk.length;
  });
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

function stream(dictionary: string, data: Buffer | string): Buffer {
  const bytes = typeof data === "string" ? Buffer.from(data, "latin1") : data;
  return Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${bytes.length} >>\nstream\n`, "latin1"),
    bytes,
    Buffer.from("\nendstream", "latin1")
  ]);
}

const escapePdf = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** The lines printed on a page: the header, then the results on page 1, then a short note on later pages. */
function pageLines(page: number, pages: number, rows: string[]): string[] {
  const head = ["City Diagnostic Laboratory", `Age: 45 Years   Sex: Male   Page ${page} of ${pages}`, ""];
  if (page === 1) return [...head, "Test Result Unit Reference Range", ...rows];
  return [...head, "Interpretation notes continue on this page.", "Please discuss these results with your doctor."];
}

/**
 * A searchable lab report of `pages` pages (Letter size, Helvetica 11 pt),
 * with `rows` on page 1. `extra` objects (padding) are written but never drawn.
 */
export function textPdf(pages: number, rows: string[] = LAB_ROWS, extra: PdfObject[] = []): Buffer {
  const objects: PdfObject[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i * 2} 0 R`).join(" ");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  for (let p = 1; p <= pages; p++) {
    let content = "BT\n/F1 11 Tf\n";
    pageLines(p, pages, rows).forEach((line, i) => {
      content += `1 0 0 1 54 ${740 - i * 16} Tm (${escapePdf(line)}) Tj\n`;
    });
    content += "ET";
    const self = 4 + (p - 1) * 2;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${self + 1} 0 R >>`);
    objects.push(stream("", content));
  }
  return assemble([...objects, ...extra]);
}

/** A valid one-page report of at least `bytes` bytes: an unused stream object carries the padding. */
export function paddedPdf(bytes: number, rows: string[] = LAB_ROWS): Buffer {
  const base = textPdf(1, rows);
  const padding = Math.max(0, bytes - base.length);
  return textPdf(1, rows, [stream("", Buffer.alloc(padding, 0x30))]);
}

/** A PDF with `pages` empty pages: no text layer and nothing for OCR to read. */
export function blankPdf(pages: number): Buffer {
  const objects: PdfObject[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
  const kids = Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(" ");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
  for (let i = 0; i < pages; i++) objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>");
  return assemble(objects);
}

/**
 * An image-only scan of `pages` pages, each showing page 1 of textPdf(1, rows)
 * rendered at `dpi` (default 150) in grey. One image object is shared by every
 * page, so a 40-page scan stays small while OCR still reads 40 pages.
 */
export async function scanPdf(pages: number, rows: string[] = LAB_ROWS, dpi = 150): Promise<Buffer> {
  const require = createRequire(import.meta.url);
  const pdfjs: any = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  const canvasMod: any = await import(pathToFileURL(require.resolve("@napi-rs/canvas")).href);
  const fonts = path.join(path.dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts") + "/";

  const doc = await pdfjs.getDocument({ data: new Uint8Array(textPdf(1, rows)), standardFontDataUrl: fonts }).promise;
  let gray: Buffer;
  let width: number;
  let height: number;
  try {
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: dpi / 72 });
    width = Math.ceil(viewport.width);
    height = Math.ceil(viewport.height);
    const canvas = canvasMod.createCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const rgba: Uint8ClampedArray = ctx.getImageData(0, 0, width, height).data;
    gray = Buffer.alloc(width * height);
    for (let p = 0, q = 0; q < gray.length; p += 4, q++) {
      gray[q] = Math.round(0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!);
    }
    page.cleanup();
  } finally {
    await doc.destroy();
  }

  // 1 catalog, 2 pages, 3 image, 4 shared content, then one object per page.
  const objects: PdfObject[] = ["<< /Type /Catalog /Pages 2 0 R >>"];
  const kids = Array.from({ length: pages }, (_, i) => `${5 + i} 0 R`).join(" ");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
  objects.push(stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, deflateSync(gray)));
  objects.push(stream("", "q 612 0 0 792 0 0 cm /Im0 Do Q"));
  for (let i = 0; i < pages; i++) {
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 3 0 R >> >> /Contents 4 0 R >>");
  }
  return assemble(objects);
}
