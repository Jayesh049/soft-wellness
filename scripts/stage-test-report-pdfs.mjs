// Generate clean, de-identified PDF versions of the staged .txt lab reports so
// the Report Analyzer can show "this is the report we're testing" with a real,
// openable PDF. Dependency-free (hand-rolled minimal PDF) — no new npm packages,
// no PHI (the source .txt files are already de-identified "Demo Patient" data).
// Re-runnable: re-reads manifest.json, writes <id>.pdf next to each <id>.txt,
// and adds a `pdf` path to every manifest entry.
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "frontend", "public");
const manifestPath = join(pub, "test-reports", "manifest.json");

function escapePdfText(s) {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}
function sanitize(line) {
  return line.replace(/\t/g, "  ").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

// Minimal single-page US-Letter PDF (Helvetica) from an array of text lines.
function buildPdf(lines) {
  const left = 42;
  const top = 752;
  const fontSize = 11;
  const leading = 14;

  let content = `BT\n/F1 ${fontSize} Tf\n${leading} TL\n${left} ${top} Td\n`;
  lines.forEach((ln, i) => {
    const t = `(${escapePdfText(sanitize(ln))}) Tj`;
    content += i === 0 ? `${t}\n` : `T*\n${t}\n`;
  });
  content += "ET";

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
  ];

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
  const header = [`PERSONAL HEALTH SMART REPORT — ${entry.title}`, "De-identified sample · for testing only", ""];
  const pdfBuf = buildPdf([...header, ...lines]);
  const pdfRel = entry.file.replace(/\.txt$/, ".pdf");
  writeFileSync(join(pub, pdfRel), pdfBuf);
  entry.pdf = pdfRel;
  written++;
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 0));
console.log(`Wrote ${written} PDFs + updated manifest with \`pdf\` paths.`);
for (const e of manifest) console.log(`  ${e.id} -> ${e.pdf}`);
