// Generate the PDF and scan fixtures that the report analyzer's end-to-end
// tests read (tests/test-report-pdf-path.ts and tests/test-report-ocr-path.ts),
// from the 15 synthetic text reports in data/test-reports/{severe,minor,average}.
//
//   node scripts/generate-test-report-fixtures.mjs           write every fixture
//   node scripts/generate-test-report-fixtures.mjs --check   exit 1 when a fixture
//                                                            no longer matches its text
//
// What it writes, and why each is a different test of the upload path:
//
//   data/test-reports/pdf/<category>/<id>.pdf
//     A text PDF from a second producer. The shipped samples in
//     frontend/public/test-reports are one Courier line per text run; these place
//     every table cell as its own run at its column (as lab software does), in
//     proportional Helvetica, A4, with compressed content streams, so the PDF
//     reader has to rebuild each row from separate pieces.
//
//   data/test-reports/scans/clean/<id>.pdf
//     An image-only PDF (no text layer, as a scanner makes): a line-printer
//     print of the report (Courier 9 pt) scanned at 150 dpi in black and white.
//     150 dpi is the floor the analyzer's re-scan note asks for, so a clean scan
//     at it must be read. (Why not the table PDF: see LAYOUTS below.)
//
//   data/test-reports/scans/low-quality/<id>.<style>.pdf
//     Scans the analyzer must refuse: 72 dpi greyscale JPEG (about half the
//     values misread) and a page scanned sideways (nothing readable).
//
//   data/test-reports/pdf/manifest.json and data/test-reports/scans/manifest.json
//     Each fixture with the SHA-256 of the report text it was made from (line
//     endings folded to LF), so a test can tell a stale fixture from a real failure.
//
// It uses only Node and two libraries the app already ships for OCR
// (pdfjs-dist renders the page, @napi-rs/canvas holds the pixels); no browser.
// Output is byte-identical between runs on one machine.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const reportsDir = join(root, "data", "test-reports");
const CATEGORIES = ["severe", "minor", "average"];

/** Scans the analyzer must refuse: [report id, style]. */
const LOW_QUALITY = [
  ["minor-thyroid", "gray-72dpi"],
  ["severe-kidney-failure", "gray-72dpi"],
  ["minor-mild-anemia", "rotated-90"]
];

// ── Text ─────────────────────────────────────────────────────────────────────

/** The report text as the fixture saw it: line endings folded to LF. */
function readReport(category, file) {
  return readFileSync(join(reportsDir, category, file), "utf8").replace(/\r\n/g, "\n");
}

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

// WinAnsi bytes for the few non-Latin-1 characters the reports use; characters
// WinAnsi cannot encode get the ASCII spelling a lab printer would use.
const WIN_ANSI = { "\u2013": "\x96", "\u2014": "\x97", "\u2022": "\x95" };
const ASCII_SPELLING = { "\u2265": ">=", "\u2264": "<=", "\u2192": "->", "\u2082": "2", "\u2083": "3", "\u2081": "1" };

function toWinAnsi(s) {
  let out = "";
  for (const ch of s.replace(/\t/g, "    ")) {
    if (WIN_ANSI[ch]) out += WIN_ANSI[ch];
    else if (ASCII_SPELLING[ch]) out += ASCII_SPELLING[ch];
    else if (/[\x20-\x7E\xA0-\xFF]/.test(ch)) out += ch;
    else out += "?";
  }
  return out;
}

const escapePdf = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const COLUMNS = 100;

/** Wrap a long line at a space, continuation indented 4, as a printer does. */
function wrap(lines) {
  const out = [];
  for (const line of lines) {
    let rest = line;
    let first = true;
    for (;;) {
      const width = first ? COLUMNS : COLUMNS - 4;
      if (rest.length <= width) {
        out.push((first ? "" : "    ") + rest);
        break;
      }
      let cut = rest.lastIndexOf(" ", width);
      if (cut <= 0) cut = width;
      out.push((first ? "" : "    ") + rest.slice(0, cut).trimEnd());
      rest = rest.slice(cut).trimStart();
      first = false;
    }
  }
  return out;
}

/** A line's table cells: runs separated by two or more spaces, with their start column. */
function cells(line) {
  const out = [];
  const re = /\S+(?: \S+)*/g;
  let m;
  while ((m = re.exec(line))) out.push({ col: m.index, text: m[0] });
  return out;
}

// ── PDF writing ──────────────────────────────────────────────────────────────

/** Assemble numbered objects (strings or Buffers) into a PDF with a correct xref. */
function assemble(objects) {
  const parts = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let length = parts[0].length;
  const offsets = [];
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
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`;
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}

/** A Flate-compressed stream object. */
function stream(dict, data) {
  const packed = deflateSync(data, { level: 9 });
  return Buffer.concat([
    Buffer.from(`<< ${dict} /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`, "latin1"),
    packed,
    Buffer.from("\nendstream", "latin1")
  ]);
}

const A4 = { w: 595, h: 842 };

/**
 * Page layouts.
 * - "table": Helvetica 8 pt, each cell of each line its own text run at its
 *   column (the committed text PDFs).
 * - "print": Courier 9 pt, one run per line, like a line printer (the paper the
 *   scans are made from). Measured 2026-10-17: a 150 dpi scan of the "table"
 *   layout read at OCR confidence 82 to 87 yet lost the decimal point in about
 *   a third of the values (TSH 6.8 read as 68), so it is not a clean scan; the
 *   "print" layout read every value but one or two per report.
 */
const LAYOUTS = {
  table: { font: "Helvetica", size: 8, leading: 10.5, perPage: 72, colWidth: 4.6, splitCells: true },
  print: { font: "Courier", size: 9, leading: 11, perPage: 66, colWidth: 5.4, splitCells: false }
};

/** Text PDF on A4 in one of the LAYOUTS. */
function textPdf(text, layoutName = "table") {
  const layout = LAYOUTS[layoutName];
  const lines = wrap(text.split("\n"));
  const pages = [];
  for (let i = 0; i < lines.length; i += layout.perPage) pages.push(lines.slice(i, i + layout.perPage));
  const left = 40;
  const top = 800;

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /${layout.font} /Encoding /WinAnsiEncoding >>`
  ];
  pages.forEach((pageLines, p) => {
    let content = `BT\n/F1 ${layout.size} Tf\n`;
    pageLines.forEach((line, i) => {
      const y = (top - i * layout.leading).toFixed(2);
      const runs = layout.splitCells ? cells(line) : [{ col: 0, text: line }];
      for (const run of runs) {
        if (!run.text) continue;
        const x = (left + run.col * layout.colWidth).toFixed(2);
        content += `1 0 0 1 ${x} ${y} Tm (${escapePdf(toWinAnsi(run.text))}) Tj\n`;
      }
    });
    content += "ET";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + p * 2} 0 R >>`,
      stream("", Buffer.from(content, "latin1"))
    );
  });
  return assemble(objects);
}

/** Image-only PDF, one image per page, each page the image's size at its dpi. */
function imagePdf(images) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] /Count ${images.length} >>`
  ];
  images.forEach((img, i) => {
    const pageObj = 3 + i * 3;
    const w = ((img.width * 72) / img.dpi).toFixed(2);
    const h = ((img.height * 72) / img.dpi).toFixed(2);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageObj + 2} 0 R >> >> /Contents ${pageObj + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      img.jpeg
        ? Buffer.concat([
            Buffer.from(
              `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.jpeg.length} >>\nstream\n`,
              "latin1"
            ),
            img.jpeg,
            Buffer.from("\nendstream", "latin1")
          ])
        : stream(`/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceGray /BitsPerComponent 1`, img.bits)
    );
  });
  return assemble(objects);
}

// ── Rendering (pdfjs-dist + @napi-rs/canvas, as src/report/ocr.ts does) ──────

const requireFromRoot = createRequire(join(root, "package.json"));

async function loadRenderer() {
  const pdfjs = await import(pathToFileURL(requireFromRoot.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  const canvas = await import(pathToFileURL(requireFromRoot.resolve("@napi-rs/canvas")).href);
  // Helvetica is not embedded, so pdfjs draws it from its bundled standard fonts.
  const standardFontDataUrl = join(dirname(requireFromRoot.resolve("pdfjs-dist/package.json")), "standard_fonts") + "/";
  return { pdfjs, canvas, standardFontDataUrl };
}

/** Render every page of a PDF to a canvas at `dpi`, on white. */
async function renderPages(renderer, pdf, dpi) {
  const { pdfjs, canvas, standardFontDataUrl } = renderer;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), standardFontDataUrl }).promise;
  try {
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: dpi / 72 });
      const c = canvas.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      page.cleanup();
      out.push(c);
    }
    return out;
  } finally {
    await doc.destroy();
  }
}

/** Black-and-white pixels, 1 bit each, rows padded to a byte, 1 = white (DeviceGray). */
function toBits(c, threshold = 160) {
  const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  const rowBytes = Math.ceil(c.width / 8);
  const bits = Buffer.alloc(rowBytes * c.height, 0xff);
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const p = (y * c.width + x) * 4;
      const grey = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      if (grey < threshold) bits[y * rowBytes + (x >> 3)] &= ~(0x80 >> (x & 7));
    }
  }
  return bits;
}

/** The page turned a quarter clockwise, as a sheet fed into the scanner sideways. */
function rotateQuarter(renderer, c) {
  const out = renderer.canvas.createCanvas(c.height, c.width);
  const ctx = out.getContext("2d");
  ctx.translate(out.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(c, 0, 0);
  return out;
}

/** One page image as the scanner stores it: greyscale JPEG at 72 dpi, else black and white. */
function scanImage(c, style) {
  if (style === "gray-72dpi") {
    const ctx = c.getContext("2d");
    const img = ctx.getImageData(0, 0, c.width, c.height);
    for (let p = 0; p < img.data.length; p += 4) {
      const grey = Math.round(0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2]);
      img.data[p] = img.data[p + 1] = img.data[p + 2] = grey;
    }
    ctx.putImageData(img, 0, 0);
    return { width: c.width, height: c.height, dpi: 72, jpeg: c.toBuffer("image/jpeg", 75) };
  }
  return { width: c.width, height: c.height, dpi: 150, bits: toBits(c) };
}

const SCAN_DPI = { "clean-150dpi": 150, "rotated-90": 150, "gray-72dpi": 72 };

async function scanPdf(renderer, pdf, style) {
  if (!SCAN_DPI[style]) throw new Error(`unknown scan style ${style}`);
  const pages = await renderPages(renderer, pdf, SCAN_DPI[style]);
  return imagePdf(pages.map((c) => scanImage(style === "rotated-90" ? rotateQuarter(renderer, c) : c, style)));
}

// ── Main ─────────────────────────────────────────────────────────────────────

function listReports() {
  const out = [];
  for (const category of CATEGORIES) {
    for (const file of readdirSync(join(reportsDir, category)).filter((f) => f.endsWith(".txt")).sort()) {
      const text = readReport(category, file);
      out.push({ id: file.replace(/\.txt$/, ""), category, source: `${category}/${file}`, text, sha: sha256(text) });
    }
  }
  return out;
}

function writeFile(rel, buf) {
  const abs = join(reportsDir, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, buf);
  return buf.length;
}

async function generate() {
  const reports = listReports();
  const renderer = await loadRenderer();
  const pdfManifest = [];
  const scanManifest = [];
  let total = 0;
  for (const r of reports) {
    const pdf = textPdf(r.text, "table");
    const pdfRel = `pdf/${r.category}/${r.id}.pdf`;
    total += writeFile(pdfRel, pdf);
    pdfManifest.push({ id: r.id, category: r.category, source: r.source, sourceSha256: r.sha, file: pdfRel, bytes: pdf.length });

    const paper = textPdf(r.text, "print");
    const clean = await scanPdf(renderer, paper, "clean-150dpi");
    const cleanRel = `scans/clean/${r.id}.pdf`;
    total += writeFile(cleanRel, clean);
    scanManifest.push({ id: r.id, category: r.category, source: r.source, sourceSha256: r.sha, file: cleanRel, style: "clean-150dpi", expect: "read", bytes: clean.length });

    for (const [id, style] of LOW_QUALITY.filter(([id]) => id === r.id)) {
      const low = await scanPdf(renderer, paper, style);
      const lowRel = `scans/low-quality/${id}.${style}.pdf`;
      total += writeFile(lowRel, low);
      scanManifest.push({ id, category: r.category, source: r.source, sourceSha256: r.sha, file: lowRel, style, expect: "refused", bytes: low.length });
    }
    console.log(`  ${r.source} -> ${pdfRel}, ${cleanRel}`);
  }
  writeFile("pdf/manifest.json", Buffer.from(JSON.stringify(pdfManifest, null, 1) + "\n"));
  writeFile("scans/manifest.json", Buffer.from(JSON.stringify(scanManifest, null, 1) + "\n"));
  console.log(`Wrote ${pdfManifest.length} text PDFs and ${scanManifest.length} scans, ${(total / 1024).toFixed(0)} KB in all.`);
}

/** Every fixture exists and was made from the report text as it is now. */
function check() {
  const reports = new Map(listReports().map((r) => [r.source, r]));
  const problems = [];
  for (const name of ["pdf/manifest.json", "scans/manifest.json"]) {
    const path = join(reportsDir, name);
    if (!existsSync(path)) {
      problems.push(`${name} is missing`);
      continue;
    }
    for (const entry of JSON.parse(readFileSync(path, "utf8"))) {
      const report = reports.get(entry.source);
      if (!report) problems.push(`${entry.file}: its source ${entry.source} is gone`);
      else if (report.sha !== entry.sourceSha256) problems.push(`${entry.file}: ${entry.source} changed since it was generated`);
      if (!existsSync(join(reportsDir, entry.file))) problems.push(`${entry.file} is missing`);
    }
  }
  if (problems.length) {
    for (const p of problems) console.error(`  stale: ${p}`);
    console.error("Run: node scripts/generate-test-report-fixtures.mjs");
    process.exit(1);
  }
  console.log("Report fixtures are current.");
}

if (process.argv.includes("--check")) check();
else await generate();
