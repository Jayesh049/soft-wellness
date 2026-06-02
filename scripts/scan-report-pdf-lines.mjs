import fs from "fs";
import { extractTextFromPdfBase64 } from "../src/report/pdfText.ts";

const b64 = fs.readFileSync("report.pdf").toString("base64");
const { text } = await extractTextFromPdfBase64(b64);

const UNITS =
  "g/dl|mg/dl|g/dL|mg/dL|u/l|U/L|mEq/L|meq/l|mmol/l|%|mg/L|ng/ml|ng/mL|pg/ml|μg/dL|ug/dL|10\\^3|/μL|/µL|mm/hr|ratio|iu/l|mIU/L|pg/mL|fL|pg";

const rowRe = new RegExp(
  `^(.{2,90}?)[\\s\\t]+([0-9]+(?:\\.[0-9]+)?|<[0-9.]+)\\s*(${UNITS})?\\b`,
  "i"
);

const rows = [];
for (const line of text.split(/\r?\n/)) {
  const m = rowRe.exec(line.trim());
  if (m) {
    rows.push({ name: m[1].trim(), value: m[2], unit: m[3] ?? "" });
  }
}

console.log("Total table-like rows:", rows.length);
for (const t of ["calcium", "phosph", "vitamin d", "t4", "t3", "tsh", "urea", "egfr", "ca "]) {
  console.log("\n=== matches:", t, "===");
  for (const r of rows) {
    if (r.name.toLowerCase().includes(t)) console.log(JSON.stringify(r));
  }
}
