import { readFileSync } from "node:fs";
import { globSync } from "node:fs";
import { buildLabCatalog } from "../../src/report/buildLabCatalog.js";
import { analyzeReportText } from "../../src/report/analyzeReport.js";
import { readdirSync } from "node:fs";
import { join } from "node:path";
const base = "data/test-reports";
let total = 0, mapped = 0, files = 0;
for (const sev of readdirSync(base)) {
  const dir = join(base, sev);
  let list: string[]; try { list = readdirSync(dir).filter(f => f.endsWith(".txt")); } catch { continue; }
  for (const f of list) {
    files++;
    const text = readFileSync(join(dir, f), "utf8");
    const rows = buildLabCatalog(text);
    const dis = analyzeReportText(text).detectedDiseases.map(d=>d.tier === "risk" ? `${d.slug} (risk range)` : d.slug);
    const m = rows.filter(r=>r.elementName).length;
    total += rows.length; mapped += m;
    console.log(`${f.padEnd(34)} rows=${String(rows.length).padStart(2)} mapped=${String(m).padStart(2)}  dx=[${dis.slice(0,4).join(", ")}]`);
  }
}
console.log(`\nTOTAL: ${files} files, ${total} rows parsed, ${mapped} mapped to organ elements`);
