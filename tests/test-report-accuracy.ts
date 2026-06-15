/**
 * Accuracy tests for the deterministic report engine (no DB, no LLM).
 * Run:  npx tsx tests/test-report-accuracy.ts
 *
 * Validates: reference-range parsing, printed-range capture, deterministic
 * low/normal/high flagging, and value-based disease inference.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { parseReferenceRange } from "../src/report/parseReferenceRange.js";
import { buildLabCatalog } from "../src/report/buildLabCatalog.js";
import { interpretRow } from "../src/report/interpretLab.js";
import { inferDiseasesFromLabs } from "../src/report/inferDiseasesFromLabs.js";
import { indexElementsByKey } from "../src/report/organPanels.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg);
    failed++;
  }
}

console.log("\n1) parseReferenceRange");
check(JSON.stringify(parseReferenceRange("13.0 - 17.0")) === JSON.stringify({ low: 13, high: 17, text: "13.0 - 17.0" }), "two-sided 13.0 - 17.0");
check(parseReferenceRange("< 200")?.high === 200, "upper-bound < 200");
check(parseReferenceRange("Up to 5.7")?.high === 5.7, "Up to 5.7");
check(parseReferenceRange("> 40")?.low === 40, "lower-bound > 40");
{
  const r = parseReferenceRange("4,000 - 11,000");
  check(r?.low === 4000 && r?.high === 11000, "thousands separators 4,000-11,000");
}

console.log("\n2) buildLabCatalog captures printed reference ranges");
const here = dirname(fileURLToPath(import.meta.url));
const text = readFileSync(join(here, "../data/test-reports/samples/cbc-lipid-lft-diabetes.txt"), "utf8");
const catalog = buildLabCatalog(text);
const byKey = new Map(catalog.filter((r) => r.elementKey).map((r) => [r.elementKey!, r]));

check(byKey.has("hemoglobin"), "parsed Hemoglobin row");
check(byKey.get("hemoglobin")?.refLow === 13 && byKey.get("hemoglobin")?.refHigh === 17, "Hemoglobin printed range 13-17 captured");
check(byKey.get("ldl")?.refHigh === 100, "LDL printed range < 100 captured");
check(byKey.get("hba1c")?.refHigh === 5.7, "HbA1c printed range < 5.7 captured");
check(byKey.has("alt") && byKey.has("ast") && byKey.has("triglycerides"), "LFT + lipid rows mapped");

console.log("\n3) deterministic flagging");
const els = indexElementsByKey();
{
  const hb = byKey.get("hemoglobin")!;
  const i = interpretRow(hb, els.get("hemoglobin"));
  check(i.status === "low" && i.flag === "L", `Hemoglobin 11.2 flagged LOW (got ${i.status}/${i.flag})`);
}
{
  const ldl = byKey.get("ldl")!;
  const i = interpretRow(ldl, els.get("ldl"));
  check(i.status === "high" && i.flag === "H", `LDL 165 flagged HIGH (got ${i.status}/${i.flag})`);
}
{
  const bili = byKey.get("bilirubin")!;
  const i = interpretRow(bili, els.get("bilirubin"));
  check(i.status === "normal", `Bilirubin 0.9 NORMAL (got ${i.status})`);
}
{
  // Sex-specific built-in range when no printed range: female Hb 11.2 → still low (<12).
  const i = interpretRow({ value: 11.2, refLow: undefined, refHigh: undefined }, els.get("hemoglobin"), { sex: "F" });
  check(i.status === "low", `Female Hb 11.2 LOW via built-in variant (got ${i.status})`);
}

console.log("\n4) value-based disease inference");
const signals = inferDiseasesFromLabs(catalog);
const slugs = new Set(signals.map((s) => s.slug));
check(slugs.has("heart-disease"), "infers heart-disease (LDL/TG/HDL)");
check(slugs.has("liver-disease"), "infers liver-disease (ALT/AST)");
check(slugs.has("diabetes"), "infers diabetes/prediabetes (HbA1c/FPG)");

console.log("");
if (failed > 0) {
  console.error(`✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("✓ all report-accuracy checks passed");
