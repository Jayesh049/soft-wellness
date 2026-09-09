/**
 * Extract printed reference ranges from the three patient PDFs and compare
 * against the trained KB in src/report/referenceRanges.ts.
 *
 * Usage: npx tsx scripts/compare-pdf-ranges.ts
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractTextFromPdfBase64 } from "../src/report/pdfText.js";
import { parseLabTableRows } from "../src/report/parseLabTableRows.js";
import { parseReferenceRange } from "../src/report/parseReferenceRange.js";
import { REFERENCE_RANGES, type ReferenceRange } from "../src/report/referenceRanges.js";
import { indexElementsByAlias } from "../src/report/organPanels.js";
import { matchRowToElement } from "../src/report/matchLabRowToElement.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const PDFS = [
  "report.pdf",
  "[patient].pdf",
  "[patient], [patient].pdf"
];

type RowOut = {
  pdf: string;
  testName: string;
  value?: number;
  unit?: string;
  refText?: string;
  refLow?: number;
  refHigh?: number;
  elementKey?: string;
  kbNormal?: string;
  kbLow?: number;
  kbHigh?: number;
  mismatch?: string;
};

function kbNormalBand(r: ReferenceRange): { low?: number; high?: number; text: string } {
  const normal = r.bands.find((b) => b.status === "normal");
  if (!normal) return { text: r.bands.map((b) => b.label).join(" / ") };
  const low = normal.min;
  const high = normal.max;
  let text = "";
  if (low != null && high != null) text = `${low}–${high}`;
  else if (high != null) text = `<${high}`;
  else if (low != null) text = `>${low}`;
  else text = normal.label;
  return { low, high, text: `${text} ${r.unit}`.trim() };
}

function near(a?: number, b?: number, tol = 0.2): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (a === 0 && b === 0) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b), 1);
  return Math.abs(a - b) / scale <= tol || Math.abs(a - b) < 0.05;
}

async function extractPdf(pdfName: string): Promise<RowOut[]> {
  const pdfPath = path.join(ROOT, pdfName);
  const raw = await fs.readFile(pdfPath);
  const { text } = await extractTextFromPdfBase64(raw.toString("base64"));
  const rows = parseLabTableRows(text);
  const index = indexElementsByAlias();
  const out: RowOut[] = [];

  for (const row of rows) {
    const parsed = parseReferenceRange(row.refText ?? "");
    const match = matchRowToElement(row.testName, index, row.unit);
    const kb = match?.key ? REFERENCE_RANGES.find((r) => r.key === match.key) : undefined;
    const band = kb ? kbNormalBand(kb) : undefined;

    const refLow = row.refLow ?? parsed?.low;
    const refHigh = row.refHigh ?? parsed?.high;

    const item: RowOut = {
      pdf: pdfName,
      testName: row.testName ?? "",
      value: row.value,
      unit: row.unit,
      refText: row.refText,
      refLow,
      refHigh,
      elementKey: match?.key,
      kbNormal: band?.text,
      kbLow: band?.low,
      kbHigh: band?.high
    };

    if (kb && (refLow != null || refHigh != null)) {
      const lowOk = refLow == null || near(refLow, band?.low);
      const highOk = refHigh == null || near(refHigh, band?.high);
      if (!lowOk || !highOk) {
        item.mismatch = `PDF ${item.refText} vs KB ${band?.text}`;
      }
    }
    out.push(item);
  }
  return out;
}

async function main() {
  const all: RowOut[] = [];
  for (const pdf of PDFS) {
    try {
      const rows = await extractPdf(pdf);
      all.push(...rows);
      console.log(`${pdf}: ${rows.length} rows, ${rows.filter((r) => r.mismatch).length} mismatches`);
    } catch (e) {
      console.error(`FAIL ${pdf}:`, e instanceof Error ? e.message : e);
    }
  }

  const mismatches = all.filter((r) => r.mismatch);
  const byKey = new Map<string, RowOut[]>();
  for (const m of mismatches) {
    const k = m.elementKey ?? `unmapped:${m.testName}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(m);
  }

  const outDir = path.join(ROOT, "data", "report");
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    path.join(outDir, "pdf-range-compare.json"),
    JSON.stringify(
      {
        comparedAt: new Date().toISOString(),
        pdfs: PDFS,
        totalRows: all.length,
        mismatchCount: mismatches.length,
        mismatches: [...byKey.entries()].map(([key, rows]) => ({
          key,
          count: rows.length,
          samples: rows.slice(0, 5).map((r) => ({
            pdf: r.pdf,
            testName: r.testName,
            refText: r.refText,
            refLow: r.refLow,
            refHigh: r.refHigh,
            kbNormal: r.kbNormal,
            mismatch: r.mismatch
          }))
        })),
        allRows: all
      },
      null,
      2
    ),
    "utf8"
  );

  console.log("\n=== MISMATCHES BY KEY ===");
  for (const [key, rows] of [...byKey.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const s = rows[0]!;
    console.log(`\n${key} (${rows.length}x)`);
    console.log(`  PDF: ${s.refText}  →  KB: ${s.kbNormal}`);
    console.log(`  e.g. ${s.pdf} / ${s.testName}`);
  }
  console.log(`\nWrote data/report/pdf-range-compare.json (${all.length} rows)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
