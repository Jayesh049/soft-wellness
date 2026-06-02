import fs from "fs";
import { extractTextFromPdfBase64 } from "../src/report/pdfText.ts";
import { buildOrganReport } from "../src/report/buildOrganReport.ts";

const b64 = fs.readFileSync("report.pdf").toString("base64");
const { text, pages } = await extractTextFromPdfBase64(b64);
console.log("pages", pages, "chars", text.length);
console.log("--- preview 2500 ---\n", text.slice(0, 2500));
const report = buildOrganReport(text);
console.log("\ntotalMeasured", report.totalMeasured, "organsWithData", report.organsWithData);
for (const o of report.organs) {
  const found = o.elements.filter((e) => e.measuredValue !== undefined);
  console.log(
    o.organSlug,
    `${found.length}/${o.elements.length}`,
    found.map((e) => `${e.name}=${e.measuredValue}`).join("; ") || "NONE"
  );
}

const lower = text.toLowerCase();
console.log("\n--- key test snippets ---");
for (const term of [
  "alt", "sgpt", "ast", "sgot", "bilirubin", "hba1c", "glycosylated",
  "albumin", "ggt", "alp", "ldl", "hdl", "tsh", "vitamin d", "phosphorus", "urea", "bun", "fasting glucose"
]) {
  const idx = lower.indexOf(term);
  if (idx >= 0) {
    console.log(term + ":", text.slice(idx, idx + 90).replace(/\s+/g, " "));
  }
}
