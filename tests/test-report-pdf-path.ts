/**
 * The PDF upload path, end to end: a report read from its PDF must give the
 * same analysis as the report's own text.
 *
 * Run: npx tsx tests/test-report-pdf-path.ts   (about 3 s)
 *
 * Two PDF producers:
 *  1. data/test-reports/pdf/: the 15 synthetic reports as table PDFs (Helvetica,
 *     every table cell its own text run at its column, compressed streams),
 *     made by scripts/generate-test-report-fixtures.mjs from
 *     data/test-reports/{severe,minor,average}/*.txt.
 *  2. frontend/public/test-reports/: the PDFs the app ships for its Test Lab
 *     (Courier, one run per line, scripts/stage-test-report-pdfs.mjs), each
 *     against the .txt shipped next to it.
 *
 * Each PDF is read with REPORT_ROUTE_EXTRACT, the options both report routes
 * use (no cap, an unreadable scan refused), with OCR switched off so a lost
 * text layer cannot hide behind OCR, then goes through analyzeReportText.
 * Checks, per PDF:
 *  - the text layer was read (pages counted, more than 80 characters);
 *  - the default options, kept by the chat, the MCP tool and /api/manual/q4,
 *    read the same text;
 *  - the same primary finding as the text: slug, tier and kind;
 *  - the same set of findings;
 *  - every lab value the text maps is read from the PDF with the same value;
 *  - no extra mapped row, except the known one listed in KNOWN_EXTRA_ROWS.
 * The generated PDFs must also be current: each was made from today's text
 * (the generator's manifest keeps its SHA-256), else re-run the generator.
 */

process.env.OCR_ENABLED = "0";

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { analyzeReportText } from "../src/report/analyzeReport.js";
import type { DiseaseHit } from "../src/report/detectDiseasesFromText.js";
import { REPORT_ROUTE_EXTRACT, extractTextFromPdfBase64, extractTextFromPdfBuffer } from "../src/report/pdfText.js";

const ROOT = join(import.meta.dirname ?? process.cwd(), "..");
const REPORTS_DIR = join(ROOT, "data", "test-reports");
const PUBLIC_DIR = join(ROOT, "frontend", "public");

/**
 * Mapped rows a PDF adds that its text does not have, known and accepted.
 * minor-thyroid: the doctor's note wraps so that a line starts with
 * "levothyroxine 25-50mcg once daily. Target TSH: 1-2.5 mIU/L", which the row
 * parser reads as a lab row named levothyroxine, mapped to T4. Prose read as a
 * lab row; it changes no finding.
 */
const KNOWN_EXTRA_ROWS: Record<string, Array<{ key: string; testName: string }>> = {
  "minor-thyroid": [{ key: "t4", testName: "levothyroxine" }]
};

type PdfCase = { label: string; id: string; pdf: string; text: string; sourceSha256?: string };

const describe = (h: DiseaseHit | null | undefined) =>
  h ? h.slug + (h.tier ? ` (tier ${h.tier})` : "") + (h.kind ? ` (${h.kind})` : "") : "none";
const findingSet = (hits: DiseaseHit[]) => hits.map(describe).sort().join(", ");
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function cases(): PdfCase[] {
  const out: PdfCase[] = [];
  const generated = JSON.parse(readFileSync(join(REPORTS_DIR, "pdf", "manifest.json"), "utf8")) as Array<{
    id: string;
    source: string;
    sourceSha256: string;
    file: string;
  }>;
  for (const e of generated) {
    out.push({ label: `generated ${e.file}`, id: e.id, pdf: join(REPORTS_DIR, e.file), text: join(REPORTS_DIR, e.source), sourceSha256: e.sourceSha256 });
  }
  const shipped = JSON.parse(readFileSync(join(PUBLIC_DIR, "test-reports", "manifest.json"), "utf8")) as Array<{
    id: string;
    file: string;
    pdf?: string;
  }>;
  for (const e of shipped) {
    if (!e.pdf) continue;
    out.push({ label: `shipped ${e.pdf}`, id: e.id, pdf: join(PUBLIC_DIR, e.pdf), text: join(PUBLIC_DIR, e.file) });
  }
  return out;
}

let passed = 0;
let failed = 0;
const failures: string[] = [];

console.log("\n==========================================================");
console.log("  REPORT PDF PATH: PDF text gives the same analysis as the report text");
console.log("==========================================================\n");

const all = cases();
const generatedCount = all.filter((c) => c.sourceSha256).length;
if (generatedCount !== 15) {
  failed++;
  failures.push(`expected 15 generated PDFs in data/test-reports/pdf/manifest.json, found ${generatedCount}`);
}

for (const c of all) {
  const problems: string[] = [];
  if (!existsSync(c.pdf)) {
    failed++;
    failures.push(`${c.label}: file missing`);
    console.log(`  ✗  ${c.label}: file missing`);
    continue;
  }
  const text = readFileSync(c.text, "utf8");
  if (c.sourceSha256 && sha256(text.replace(/\r\n/g, "\n")) !== c.sourceSha256) {
    problems.push(`stale: ${relative(ROOT, c.text)} changed after this PDF was made; run node scripts/generate-test-report-fixtures.mjs`);
  }

  const fromText = analyzeReportText(text);
  let fromPdf: ReturnType<typeof analyzeReportText> | null = null;
  let pages = 0;
  let chars = 0;
  try {
    const bytes = readFileSync(c.pdf);
    const extracted = await extractTextFromPdfBuffer(bytes, REPORT_ROUTE_EXTRACT);
    pages = extracted.pages;
    chars = extracted.text.length;
    if (extracted.ocr) problems.push("read by OCR although OCR is off");
    if (pages < 1 || chars <= 80) problems.push(`text layer not read (pages ${pages}, ${chars} characters)`);
    const byDefault = await extractTextFromPdfBase64(bytes.toString("base64"));
    if (byDefault.text !== extracted.text || byDefault.pages !== pages) problems.push("the default options (chat, MCP tool, q4) read different text");
    fromPdf = analyzeReportText(extracted.text, extracted.pages);
  } catch (err) {
    problems.push(`extract failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (fromPdf) {
    if (describe(fromPdf.primaryDisease) !== describe(fromText.primaryDisease)) {
      problems.push(`primary ${describe(fromPdf.primaryDisease)}, text gives ${describe(fromText.primaryDisease)}`);
    }
    if (findingSet(fromPdf.detectedDiseases) !== findingSet(fromText.detectedDiseases)) {
      problems.push(`findings [${findingSet(fromPdf.detectedDiseases)}], text gives [${findingSet(fromText.detectedDiseases)}]`);
    }
    const textRows = new Map(fromText.labCatalog.filter((r) => r.elementKey).map((r) => [r.elementKey!, r]));
    const pdfRows = new Map(fromPdf.labCatalog.filter((r) => r.elementKey).map((r) => [r.elementKey!, r]));
    for (const [key, row] of textRows) {
      const got = pdfRows.get(key);
      if (!got) problems.push(`lab ${key} (${row.value}) not read from the PDF`);
      // Object.is: a urine finding with no number is NaN in both readings, which is a match.
      else if (!Object.is(got.value, row.value)) problems.push(`lab ${key} read as ${got.value}, text has ${row.value}`);
    }
    const known = KNOWN_EXTRA_ROWS[c.id] ?? [];
    for (const [key, row] of pdfRows) {
      if (textRows.has(key)) continue;
      if (known.some((k) => k.key === key && k.testName === row.testName)) continue;
      problems.push(`extra lab row ${key} = ${row.value} from "${row.testName}"`);
    }
  }

  const name = c.label.padEnd(58);
  if (problems.length === 0) {
    passed++;
    console.log(`  ✓  ${name} pages=${pages} primary=${describe(fromPdf?.primaryDisease)} findings=${fromPdf?.detectedDiseases.length}`);
  } else {
    failed++;
    failures.push(`${c.label}: ${problems.join("; ")}`);
    console.log(`  ✗  ${c.label}`);
    problems.forEach((p) => console.log(`     !  ${p}`));
  }
}

console.log("\n==========================================================");
console.log(`  RESULTS: ${passed} / ${all.length} PDFs pass (${generatedCount} generated, ${all.length - generatedCount} shipped), ${failed} failed`);
if (failed > 0) {
  console.log("\n  FAILURES SUMMARY:");
  failures.forEach((f) => console.log(`  ✗  ${f}`));
}
console.log("==========================================================\n");

process.exit(failed > 0 ? 1 : 0);
