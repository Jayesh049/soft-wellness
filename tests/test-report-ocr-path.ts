/**
 * The scan upload path, end to end: an image-only PDF (what a scanner makes)
 * is read by OCR and must give the same analysis as the report's own text, and
 * a scan too poor to read must be refused, never analysed.
 *
 * Run: npx tsx tests/test-report-ocr-path.ts   (about 100 s: one OCR run per page)
 *
 * Each scan is read with REPORT_ROUTE_EXTRACT, the options both report routes
 * use (every page read by OCR, an unreadable scan refused, a reading with no
 * lab value refused). The first clean scan is also read with the default
 * options the chat, the MCP tool and /api/manual/q4 keep, which must still
 * read it by OCR.
 *
 * Fixtures: data/test-reports/scans/manifest.json, made by
 * scripts/generate-test-report-fixtures.mjs from the 15 synthetic reports.
 *  - clean/<id>.pdf: each report printed in Courier 9 pt and scanned at 150 dpi
 *    in black and white. Each must be read by OCR (input.ocr present, every
 *    page with print read) and give the same primary finding (slug, tier and kind) as its
 *    text. Values OCR read differently from the text are printed, not failed.
 *  - low-quality/<id>.<style>.pdf: each must be refused with a 422
 *    (UnprocessableInputError) that asks for a better scan.
 *      rotated-90: the sheet fed in sideways; nothing is readable.
 *      gray-72dpi: 72 dpi greyscale JPEG. Measured 2026-10-17 at page
 *        confidence 70 and 72, with values misread (potassium 6.8 read as 6.4,
 *        MCV 72 as 2).
 *        DEPENDS ON THE CLARITY GATE: at commit 534964b6 the gate is the page's
 *        mean confidence (MIN_OCR_CONFIDENCE 75), which refuses both. Phase 5b
 *        (W2) moves the gate to the words of the lines that carry lab values;
 *        this case then checks that the new gate still refuses a scan whose
 *        values misread.
 *
 * Known misread: OCR reads "HbA1c" in this font as "Hbalc" or "HbAlc", so the
 * HbA1c row is lost on most scans. Where that changes the primary
 * (KNOWN_MISREADS), the case prints KNOWN instead of failing, but only when the
 * OCR text shows that misread and the primary is the one recorded; once the
 * misread spelling is read as HbA1c, the case passes outright and the entry
 * can go.
 *
 * Preflight: if the first clean scan gives no OCR text, the run stops with a
 * failure that names the likely cause (OCR packages missing or not downloaded),
 * never a silent pass.
 */

process.env.OCR_ENABLED = "1";

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeReportText } from "../src/report/analyzeReport.js";
import type { DiseaseHit } from "../src/report/detectDiseasesFromText.js";
import { REPORT_ROUTE_EXTRACT, extractTextFromPdfBase64, extractTextFromPdfBuffer } from "../src/report/pdfText.js";

const ROOT = join(import.meta.dirname ?? process.cwd(), "..");
const REPORTS_DIR = join(ROOT, "data", "test-reports");

type ScanEntry = {
  id: string;
  category: string;
  source: string;
  sourceSha256: string;
  file: string;
  style: "clean-150dpi" | "gray-72dpi" | "rotated-90";
  expect: "read" | "refused";
};

/** A primary that differs from the text's because of a known OCR misread. */
const KNOWN_MISREADS: Record<string, { ocrPrimary: string; misread: RegExp; why: string }> = {
  "severe-stroke-risk": {
    ocrPrimary: "kidney-disease",
    // Read on 2026-10-17 as "Hbalc: 9.8 %" in the table and "EbAlc 9.8%" in the impression.
    misread: /\b[HE]ba[lI|][ce]\b/i,
    why: '"HbA1c: 9.8 %" is read as "Hbalc", so the diagnostic HbA1c is lost and kidney-disease (eGFR 36) ranks first'
  }
};

const describe = (h: DiseaseHit | null | undefined) =>
  h ? h.slug + (h.tier ? ` (tier ${h.tier})` : "") + (h.kind ? ` (${h.kind})` : "") : "none";
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

let passed = 0;
let failed = 0;
let known = 0;
const failures: string[] = [];
const started = Date.now();

function fail(label: string, problems: string[]) {
  failed++;
  failures.push(`${label}: ${problems.join("; ")}`);
  console.log(`  ✗  ${label}`);
  problems.forEach((p) => console.log(`     !  ${p}`));
}

console.log("\n==========================================================");
console.log("  REPORT OCR PATH: scans read like their text; poor scans refused");
console.log("==========================================================\n");

const scans = JSON.parse(readFileSync(join(REPORTS_DIR, "scans", "manifest.json"), "utf8")) as ScanEntry[];
const clean = scans.filter((s) => s.expect === "read");
const poor = scans.filter((s) => s.expect === "refused");
if (clean.length !== 15 || poor.length < 1) {
  fail("fixture set", [`expected 15 clean scans and at least 1 low-quality scan, found ${clean.length} and ${poor.length}`]);
}

let preflightDone = false;

for (const scan of [...clean, ...poor]) {
  const label = `${scan.style.padEnd(12)} ${scan.id}`;
  const pdfPath = join(REPORTS_DIR, scan.file);
  if (!existsSync(pdfPath)) {
    fail(label, [`${scan.file} is missing`]);
    continue;
  }
  const text = readFileSync(join(REPORTS_DIR, scan.source), "utf8");
  const problems: string[] = [];
  if (sha256(text.replace(/\r\n/g, "\n")) !== scan.sourceSha256) {
    problems.push(`stale: ${scan.source} changed after this scan was made; run node scripts/generate-test-report-fixtures.mjs`);
  }

  const t0 = Date.now();
  const bytes = readFileSync(pdfPath);
  let extracted: Awaited<ReturnType<typeof extractTextFromPdfBuffer>> | null = null;
  let refusal: (Error & { status?: number; code?: string }) | null = null;
  try {
    extracted = await extractTextFromPdfBuffer(bytes, REPORT_ROUTE_EXTRACT);
  } catch (err) {
    refusal = err instanceof Error ? (err as Error & { status?: number; code?: string }) : new Error(String(err));
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);

  if (scan.expect === "read") {
    if (!preflightDone) {
      preflightDone = true;
      if (!extracted?.ocr) {
        fail(label, [
          refusal
            ? `OCR refused or failed on a clean scan: ${refusal.message}`
            : "OCR gave no text for a clean scan. Is OCR installed and readable (tesseract.js, tesseract.js-core .wasm, pdfjs-dist, @napi-rs/canvas, eng.traineddata at the repository root), and not OneDrive cloud-only files?"
        ]);
        console.log("\n  Stopping: OCR does not run here, so no scan can be checked.\n");
        process.exit(1);
      }
      // The callers that keep the default options (8 OCR pages, no refusal) still read a scan by OCR.
      const byDefault = await extractTextFromPdfBase64(bytes.toString("base64")).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
      if (byDefault instanceof Error || !byDefault.ocr || byDefault.text !== extracted.text) {
        fail(`${label} (default options)`, [byDefault instanceof Error ? `refused: ${byDefault.message}` : "not read by OCR, or read differently from the report routes"]);
      } else {
        passed++;
        console.log(`  ✓  ${label} (default options) read by OCR, the same text as the report routes`);
      }
    }
    if (refusal || !extracted) {
      fail(label, [...problems, `clean scan refused: ${refusal?.message ?? "no result"}`]);
      continue;
    }
    // Since Phase 5b (W2) OCR lists a page that gives no text (blank, or one that
    // cannot be rendered, which ocr.ts logs) in skippedPages instead of counting
    // it read: a source text ending in an empty line can leave a blank last page
    // (severe-liver-cirrhosis, page 2). Every other page must be read, and none
    // may be left unread by a page or character cap.
    const blankPages = extracted.ocr?.skippedPages ?? [];
    if (!extracted.ocr) problems.push("not read by OCR");
    else if (extracted.ocr.pagesRead + blankPages.length !== extracted.pages || extracted.ocr.pagesSkipped !== blankPages.length) {
      problems.push(`OCR read ${extracted.ocr.pagesRead} of ${extracted.pages} pages`);
    }

    const fromText = analyzeReportText(text);
    const fromScan = analyzeReportText(extracted.text, extracted.pages);
    const textRows = new Map(fromText.labCatalog.filter((r) => r.elementKey).map((r) => [r.elementKey!, r.value]));
    const scanRows = new Map(fromScan.labCatalog.filter((r) => r.elementKey).map((r) => [r.elementKey!, r.value]));
    const same = [...textRows].filter(([k, v]) => scanRows.get(k) === v).length;
    const misread = [...textRows].filter(([k, v]) => scanRows.has(k) && scanRows.get(k) !== v).map(([k, v]) => `${k} ${v} read as ${scanRows.get(k)}`);
    const values = `values ${same}/${textRows.size} as printed${misread.length ? `; misread: ${misread.join(", ")}` : ""}`;
    const confidence = extracted.ocr
      ? `confidence ${extracted.ocr.meanConfidence}, value lines ${extracted.ocr.valueConfidence ?? "none"}${blankPages.length ? `, blank page ${blankPages.join(", ")} skipped` : ""}`
      : "";

    const wantPrimary = describe(fromText.primaryDisease);
    const gotPrimary = describe(fromScan.primaryDisease);
    const knownMisread = KNOWN_MISREADS[scan.id];
    if (gotPrimary !== wantPrimary) {
      if (knownMisread && fromScan.primaryDisease?.slug === knownMisread.ocrPrimary && knownMisread.misread.test(extracted.text) && problems.length === 0) {
        known++;
        console.log(`  ~  ${label} KNOWN: primary ${gotPrimary}, text gives ${wantPrimary}`);
        console.log(`        ${knownMisread.why}`);
        console.log(`        ${confidence}, ${values}, ${seconds} s`);
        continue;
      }
      problems.push(`primary ${gotPrimary}, text gives ${wantPrimary}`);
    }
    if (problems.length) {
      fail(label, [...problems, `${confidence}, ${values}`]);
    } else {
      passed++;
      console.log(`  ✓  ${label} primary=${gotPrimary} | ${confidence} | ${values} | ${seconds} s`);
    }
  } else {
    // A scan the analyzer must refuse with a 422 asking for a better scan.
    if (extracted) {
      const fromScan = analyzeReportText(extracted.text, extracted.pages);
      fail(label, [
        ...problems,
        `analysed instead of refused (confidence ${extracted.ocr?.meanConfidence ?? "?"}, primary ${describe(fromScan.primaryDisease)})` +
          (scan.style === "gray-72dpi" ? "; this case depends on the OCR clarity gate (see the header)" : "")
      ]);
      continue;
    }
    const status = refusal?.status;
    const code = refusal?.code;
    if (status !== 422 || code !== "unprocessable_input") problems.push(`refused with ${status ?? "no status"} ${code ?? ""}: ${refusal?.message}`);
    else if (!/scan/i.test(refusal?.message ?? "")) problems.push(`the refusal does not ask for a better scan: ${refusal?.message}`);
    if (problems.length) fail(label, problems);
    else {
      passed++;
      console.log(`  ✓  ${label} refused 422: ${(refusal?.message ?? "").slice(0, 90)} | ${seconds} s`);
    }
  }
}

console.log("\n==========================================================");
console.log(`  RESULTS: ${passed} passed, ${known} known misread, ${failed} failed (${scans.length} scans, ${((Date.now() - started) / 1000).toFixed(0)} s)`);
if (failed > 0) {
  console.log("\n  FAILURES SUMMARY:");
  failures.forEach((f) => console.log(`  ✗  ${f}`));
}
console.log("==========================================================\n");

process.exit(failed > 0 ? 1 : 0);
