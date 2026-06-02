import fs from "fs";
import { extractTextFromPdfBase64 } from "../src/report/pdfText.ts";
import { parseLabTableRows } from "../src/report/parseLabTableRows.ts";

const b64 = fs.readFileSync("report.pdf").toString("base64");
const { text } = await extractTextFromPdfBase64(b64);
const rows = parseLabTableRows(text);
const byName = new Map();
for (const r of rows) {
  const k = r.testName.toLowerCase();
  if (!byName.has(k)) byName.set(k, r);
}
const sorted = [...byName.values()].sort((a, b) => a.testName.localeCompare(b.testName));
console.log("Valid lab rows:", sorted.length);
for (const r of sorted) {
  console.log(`${r.testName}\t${r.valueRaw}\t${r.unit ?? ""}`);
}
