/**
 * Assert key values from repo-root report.pdf after extraction fixes.
 */
import fs from "fs";
import { extractTextFromPdfBase64 } from "../src/report/pdfText.ts";
import { buildOrganReport } from "../src/report/buildOrganReport.ts";
import { buildLabCatalog } from "../src/report/buildLabCatalog.ts";

const pdfPath = process.env.REPORT_PDF_PATH ?? "report.pdf";
if (!fs.existsSync(pdfPath)) {
  console.error("Missing", pdfPath);
  process.exit(1);
}

const b64 = fs.readFileSync(pdfPath).toString("base64");
const { text } = await extractTextFromPdfBase64(b64);
const report = buildOrganReport(text);
const catalog = buildLabCatalog(text);

function val(slug, key) {
  const organ = report.organs.find((o) => o.organSlug === slug);
  const el = organ?.elements.find((e) => e.key === key);
  return el?.measuredValue;
}

const checks = [
  ["liver", "alt", 21],
  ["liver", "bilirubin", 0.86],
  ["kidney", "creatinine", 0.77],
  ["kidney", "urea", 9],
  ["heart", "ldl", 104],
  ["heart", "hdl", 55],
  ["pancreas", "hba1c", 5.2],
  ["pancreas", "fasting-glucose", 88],
  ["blood", "hemoglobin", 12.3],
  ["blood", "rbc", 4.59],
  ["bone", "calcium", 9.5],
  ["bone", "vitamin-d", 4.2]
];

let failed = 0;
for (const [slug, key, expected] of checks) {
  const got = val(slug, key);
  if (got !== expected) {
    console.error(`FAIL ${slug}/${key}: expected ${expected}, got ${got}`);
    failed++;
  } else {
    console.log(`OK ${slug}/${key}=${got}`);
  }
}

const phosphorus = val("bone", "phosphorus");
if (phosphorus !== undefined) {
  console.error(`FAIL bone/phosphorus: should be absent, got ${phosphorus}`);
  failed++;
} else {
  console.log("OK bone/phosphorus=not in PDF");
}

if (catalog.length < 80) {
  console.error(`FAIL labCatalog too small: ${catalog.length}`);
  failed++;
} else {
  console.log(`OK labCatalog rows=${catalog.length}`);
}

if (failed > 0) {
  process.exit(1);
}
console.log("\nAll report.pdf extraction checks passed.");
