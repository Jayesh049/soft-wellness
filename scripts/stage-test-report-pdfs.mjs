// Generate clean, de-identified PDF versions of the staged .txt lab reports so
// the Report Analyzer can show "this is the report we're testing" with a real,
// openable PDF. Dependency-free (hand-rolled minimal PDF): no new npm packages,
// no PHI (the source .txt files are already de-identified "Demo Patient" data).
// Re-runnable: re-reads manifest.json, writes <id>.pdf next to each <id>.txt,
// and adds a `pdf` path to every manifest entry.
//
// The PDF must read back as the same text, because the Test Lab and the disease
// pages analyse it: dashes and the micro sign are written in WinAnsi so printed
// ranges (written with an en dash) survive, long lines wrap and pages break the way a printer
// does so nothing falls off the page, and no title is added (the file's title
// names the expected answer, which the report itself must not be given).
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "frontend", "public");
const manifestPath = join(pub, "test-reports", "manifest.json");

const COLUMNS = 100; // printed width of a line, in characters (Courier)
const LINES_PER_PAGE = 66;

function escapePdfText(s) {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

// Characters the reports use that WinAnsi encodes outside Latin-1 (en dash,
// em dash), and the few it cannot encode at all, spelled in plain ASCII.
const WIN_ANSI = { "\u2013": "\x96", "\u2014": "\x97" };
const ASCII_SPELLING = { "\u2265": ">=", "\u2264": "<=", "\u2192": "->", "\u2082": "2", "\u2083": "3" };

/** One line of text as WinAnsi bytes (a latin1 string); anything else unencodable becomes "?". */
function toWinAnsi(line) {
  let out = "";
  for (const ch of line.replace(/\t/g, "    ")) {
    if (WIN_ANSI[ch]) out += WIN_ANSI[ch];
    else if (ASCII_SPELLING[ch]) out += ASCII_SPELLING[ch];
    else if (/[\x20-\x7E\xA0-\xFF]/.test(ch)) out += ch; // ASCII and Latin-1, micro sign included
    else out += "?";
  }
  return out;
}

/** Wrap lines longer than COLUMNS at a space, indenting the continuation like a printer would. */
function wrap(lines) {
  const out = [];
  for (const line of lines) {
    let rest = line;
    let first = true;
    while (true) {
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

// Minimal US-Letter PDF (Courier 9 pt, WinAnsi) from an array of text lines,
// LINES_PER_PAGE lines to a page.
function buildPdf(lines) {
  const left = 36;
  const top = 756;
  const fontSize = 9;
  const leading = 11;

  const pages = [];
  for (let i = 0; i < lines.length; i += LINES_PER_PAGE) pages.push(lines.slice(i, i + LINES_PER_PAGE));
  if (!pages.length) pages.push([]);

  // Objects: 1 catalog, 2 page tree, 3 font, then a page and its content stream per page.
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>"
  ];
  pages.forEach((pageLines, i) => {
    let content = `BT\n/F1 ${fontSize} Tf\n${leading} TL\n${left} ${top} Td\n`;
    pageLines.forEach((ln, j) => {
      const t = `(${escapePdfText(toWinAnsi(ln))}) Tj`;
      content += j === 0 ? `${t}\n` : `T*\n${t}\n`;
    });
    content += "ET";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`
    );
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, idx) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${idx + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, "latin1");
  const size = objects.length + 1;
  pdf += `xref\n0 ${size}\n0000000000 65535 f \n`;
  offsets.forEach((off) => {
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
let written = 0;
for (const entry of manifest) {
  // entry.file is a public-rooted path like /test-reports/severe/severe-diabetes.txt
  const txtAbs = join(pub, entry.file);
  const lines = readFileSync(txtAbs, "utf8").split(/\r?\n/);
  const header = ["De-identified sample \xb7 for testing only", ""];
  const pdfBuf = buildPdf(wrap([...header, ...lines]));
  const pdfRel = entry.file.replace(/\.txt$/, ".pdf");
  writeFileSync(join(pub, pdfRel), pdfBuf);
  entry.pdf = pdfRel;
  written++;
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 0));
console.log(`Wrote ${written} PDFs + updated manifest with \`pdf\` paths.`);
for (const e of manifest) console.log(`  ${e.id} -> ${e.pdf}`);
