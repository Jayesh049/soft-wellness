/**
 * Coverage tests for the element-level nutrition KB (frontend/lib/nutrition-elements.ts).
 * Run:  npx tsx tests/test-nutrition-elements.ts
 *
 * For EVERY lab element key defined in organPanels.ts, asserts that:
 *  - nutritionForElement resolves a non-empty "why" for low / high / normal,
 *  - any foods listed carry an emoji and ≥1 source label,
 *  - markers with no foods carry a medical note instead,
 *  - the key diet-correctable markers have a specific (non-fallback) entry.
 */
import { indexElementsByKey } from "../src/report/organPanels.js";

const elements = (await import("../frontend/lib/nutrition-elements.js")) as any;
const kbMod = (await import("../frontend/lib/nutrition-kb.js")) as any;
const nutritionForElement = (elements.nutritionForElement ?? elements.default?.nutritionForElement) as (
  k: string,
  s: string
) => any;
const ELEMENT_FIX = (elements.ELEMENT_FIX ?? elements.default?.ELEMENT_FIX) as Record<string, any>;
const SOURCE_LABELS = (kbMod.SOURCE_LABELS ?? kbMod.default?.SOURCE_LABELS) as Record<string, string>;

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}
function hasEmoji(s: string): boolean {
  return /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}]/u.test(s);
}

const keys = [...indexElementsByKey().keys()];
console.log(`\nChecking ${keys.length} element keys`);

function auditResolved(label: string, fix: any) {
  check(!!fix, `${label}: resolves`);
  if (!fix) return;
  check(typeof fix.why === "string" && fix.why.length > 0, `${label}: has a "why"`);
  if (fix.eat.length === 0) {
    check(!!fix.note, `${label}: no foods → has a medical note`);
    return;
  }
  const all = [...fix.eat, ...(fix.goEasy ?? [])];
  const badEmoji = all.filter((f: any) => !hasEmoji(f.emoji)).map((f: any) => f.name);
  check(badEmoji.length === 0, `${label}: every food has an emoji${badEmoji.length ? " — " + badEmoji.join(", ") : ""}`);
  const badSrc = all.filter((f: any) => !f.sourceRefs?.length).map((f: any) => f.name);
  check(badSrc.length === 0, `${label}: every food has a source${badSrc.length ? " — " + badSrc.join(", ") : ""}`);
  const unknown = (fix.sources ?? []).filter((s: string) => !SOURCE_LABELS[s]);
  check(unknown.length === 0, `${label}: source ids all have labels${unknown.length ? " — " + unknown.join(", ") : ""}`);
}

console.log("\n1) every element resolves for low / high / normal");
for (const k of keys) {
  auditResolved(`${k}/low`, nutritionForElement(k, "low"));
  auditResolved(`${k}/high`, nutritionForElement(k, "high"));
  auditResolved(`${k}/normal`, nutritionForElement(k, "normal"));
}

console.log("\n2) key diet-correctable markers have a specific entry");
const DIET_SPECIFIC: Array<[string, "low" | "high"]> = [
  ["hemoglobin", "low"], ["hematocrit", "low"], ["mcv", "low"], ["mcv", "high"], ["mch", "low"],
  ["rdw-cv", "high"], ["ferritin", "low"], ["vitamin-b12", "low"], ["vitamin-d", "low"], ["folate", "low"],
  ["calcium", "low"], ["albumin", "low"], ["ldl", "high"], ["hdl", "low"], ["triglycerides", "high"],
  ["total-cholesterol", "high"], ["hba1c", "high"], ["fasting-glucose", "high"], ["creatinine", "high"],
  ["egfr", "low"], ["urea", "high"], ["uric-acid", "high"], ["alt", "high"], ["ast", "high"],
  ["ggt", "high"], ["bilirubin", "high"], ["tsh", "high"], ["t4", "low"], ["platelets", "low"]
];
for (const [k, dir] of DIET_SPECIFIC) {
  check(!!ELEMENT_FIX[k]?.[dir]?.eat?.length, `${k}.${dir}: specific corrective foods present`);
}

console.log("\n3) not-found → null (no strip)");
check(nutritionForElement("hemoglobin", "not-found") === null, "not-found status → null");

const specificCount = keys.filter((k) => ELEMENT_FIX[k]?.low?.eat?.length || ELEMENT_FIX[k]?.high?.eat?.length).length;
console.log(`\nspecific food coverage: ${specificCount}/${keys.length} markers`);
check(specificCount >= 35, `≥35 markers have specific corrective foods (${specificCount})`);

console.log(failed === 0 ? "\n✓ all element-nutrition checks passed" : `\n✗ ${failed} element-nutrition check(s) failed`);
process.exit(failed ? 1 : 0);
