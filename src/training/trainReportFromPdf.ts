/**
 * Train lab-test lexicon + ground-truth dataset from repo-root report.pdf
 * Usage: npm run train:report
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { extractTextFromPdfBase64 } from "../report/pdfText.js";
import { buildReportLexiconFromPdfText } from "./reportLexiconBuilder.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..");

async function main() {
  const pdfPath = process.env.REPORT_PDF_PATH ?? path.join(REPO_ROOT, "report.pdf");
  const raw = await fs.readFile(pdfPath);
  const { text, pages } = await extractTextFromPdfBase64(raw.toString("base64"));

  if (text.length < 500) {
    throw new Error(`report.pdf extract too short (${text.length} chars). Check ${pdfPath}`);
  }

  const model = buildReportLexiconFromPdfText(text, { sourcePdf: path.basename(pdfPath) });
  model.matchedRows = model.entries.length;

  const outDir = path.join(REPO_ROOT, "data", "report");
  await fs.mkdir(outDir, { recursive: true });

  const lexiconPath = path.join(outDir, "report-lexicon.json");
  const groundPath = path.join(outDir, "report-pdf-ground-truth.json");

  await fs.writeFile(lexiconPath, JSON.stringify(model, null, 2), "utf8");
  await fs.writeFile(
    groundPath,
    JSON.stringify(
      {
        sourcePdf: model.sourcePdf,
        trainedAt: model.trainedAt,
        pages,
        pdfCharCount: model.pdfCharCount,
        totalParsedRows: model.totalParsedRows,
        matchedToOrganPanel: model.matchedRows,
        rows: model.allRows
      },
      null,
      2
    ),
    "utf8"
  );

  process.stdout.write(`Wrote ${lexiconPath}\n`);
  process.stdout.write(`Wrote ${groundPath}\n`);
  process.stdout.write(
    `\nParsed ${model.totalParsedRows} lab rows; ${model.matchedRows} mapped to organ elements.\n`
  );
  process.stdout.write(
    `Unmapped sample: ${model.allRows
      .filter((r) => !r.matched)
      .slice(0, 8)
      .map((r) => r.testName)
      .join(", ")}\n`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
