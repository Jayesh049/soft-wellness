/**
 * Lab-row → element matching + analyzer accuracy.
 * Guards the exact mis-attribution bugs the user hit:
 *  - "SGOT/SGPT 1.10 Ratio" must NOT bind to ALT (it's a derived ratio).
 *  - "Bilirubin-Direct 0.23" must be direct-bilirubin, not Total.
 *  - The report's normal markers (ALT 21, Total Bilirubin 0.86) stay Normal;
 *    only genuinely abnormal (Albumin 4.84 High) is flagged.
 */
import { indexElementsByAlias } from "../src/report/organPanels.js";
import { scoreRowAgainstIndex } from "../src/report/matchLabRowToElement.js";
import { buildLabCatalog } from "../src/report/buildLabCatalog.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";

let failures = 0;
function check(name: string, cond: boolean, detail = "") {
  if (!cond) {
    failures++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  } else {
    console.log(`  ✓ ${name}`);
  }
}

const index = indexElementsByAlias();
const key = (name: string, unit?: string) => scoreRowAgainstIndex(name, index, unit)?.element.key ?? null;

// ── 1. matching ──────────────────────────────────────────────────────────────
check("SGOT/SGPT (Ratio) → no element", key("SGOT/SGPT", "Ratio") === null, `got ${key("SGOT/SGPT", "Ratio")}`);
// Since fc54b261 the two ratios are their own tests (Appendix B), never albumin, globulin, BUN or creatinine.
check("A/G Ratio → ag-ratio", key("A/G Ratio", "Ratio") === "ag-ratio", `got ${key("A/G Ratio", "Ratio")}`);
check("BUN/Creatinine Ratio → bun-creatinine-ratio", key("BUN/Creatinine Ratio", "Ratio") === "bun-creatinine-ratio", `got ${key("BUN/Creatinine Ratio", "Ratio")}`);
check("ALT (SGPT) U/L → alt", key("ALT (SGPT)", "U/L") === "alt", `got ${key("ALT (SGPT)", "U/L")}`);
check("SGPT → alt", key("SGPT", "U/L") === "alt", `got ${key("SGPT", "U/L")}`);
check("SGOT → ast", key("SGOT", "U/L") === "ast", `got ${key("SGOT", "U/L")}`);
check("Bilirubin-Total → bilirubin", key("Bilirubin-Total", "mg/dL") === "bilirubin", `got ${key("Bilirubin-Total", "mg/dL")}`);
check("Bilirubin-Direct → direct-bilirubin", key("Bilirubin-Direct", "mg/dL") === "direct-bilirubin", `got ${key("Bilirubin-Direct", "mg/dL")}`);
check("Bilirubin-Indirect → indirect-bilirubin", key("Bilirubin-Indirect", "mg/dL") === "indirect-bilirubin", `got ${key("Bilirubin-Indirect", "mg/dL")}`);
check("Albumin → albumin", key("Albumin", "g/dL") === "albumin", `got ${key("Albumin", "g/dL")}`);

// ── 2. catalog dedup + analyzer accuracy (mini liver panel like report.pdf) ───
const liverPanel = `
Liver Function Test
Bilirubin-Total 0.86 mg/dL 0.3 - 1.2
Bilirubin-Direct 0.23 mg/dL 0.0-0.3
Bilirubin-Indirect 0.63 mg/dL 0.2-0.8
Albumin 4.84 g/dL 3.2-4.8
SGOT (Aspartate Aminotransferase) 23 U/L 0 - 33.9
SGPT (Alanine Transaminase) 21 U/L 10-49
SGOT/SGPT 1.10 Ratio
Alkaline Phosphatase 107 U/L 46-116
`;
const catalog = buildLabCatalog(liverPanel);
const byKey = (k: string) => catalog.filter((r) => r.elementKey === k);

check("no duplicate elementKey in catalog", catalog.filter((r) => r.elementKey).length === new Set(catalog.filter((r) => r.elementKey).map((r) => r.elementKey)).size);
check("alt row value = 21 (not 1.1 ratio)", byKey("alt")[0]?.value === 21, `got ${byKey("alt")[0]?.value}`);
check("bilirubin (total) value = 0.86 (not 0.23)", byKey("bilirubin")[0]?.value === 0.86, `got ${byKey("bilirubin")[0]?.value}`);
check("direct-bilirubin value = 0.23", byKey("direct-bilirubin")[0]?.value === 0.23, `got ${byKey("direct-bilirubin")[0]?.value}`);

const analysis = analyzeElementsDeterministic(catalog, { sex: "M", age: 25 });
const status = (k: string) => analysis.find((a) => a.elementKey === k)?.status;
check("ALT status = normal", status("alt") === "normal", `got ${status("alt")}`);
check("Total Bilirubin status = normal", status("bilirubin") === "normal", `got ${status("bilirubin")}`);
check("Albumin status = high", status("albumin") === "high", `got ${status("albumin")}`);
check("no duplicate elementKey in analysis", analysis.filter((a) => a.elementKey).length === new Set(analysis.map((a) => a.elementKey)).size);

console.log(`\ncatalog rows: ${catalog.length}`);
console.log(failures === 0 ? "LAB-MATCHING TESTS PASS" : `LAB-MATCHING TESTS FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
