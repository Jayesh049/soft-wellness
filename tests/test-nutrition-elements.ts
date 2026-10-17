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
import type { ReportPatient } from "../frontend/lib/types.js";

const elements = (await import("../frontend/lib/nutrition-elements.js")) as any;
const kbMod = (await import("../frontend/lib/nutrition-kb.js")) as any;
const nutritionForElement = (elements.nutritionForElement ??
  elements.default?.nutritionForElement) as typeof import("../frontend/lib/nutrition-elements.js").nutritionForElement;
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

console.log("\n4) veg/non-veg diet integrity");
const foodDiet = (kbMod.foodDiet ?? kbMod.default?.foodDiet) as (f: any) => string;
check(typeof foodDiet === "function", "foodDiet() exported from nutrition-kb");
{
  const NONVEG_NAME = /\b(fish|seafood|meat|chicken|mutton|liver|prawn)\b/i;
  const EGG_NAME = /\begg/i;
  const VALID = new Set(["veg", "egg", "nonveg"]);
  const badDiet: string[] = [];
  const untaggedMeat: string[] = [];
  const untaggedEgg: string[] = [];
  const lowVeg: string[] = [];
  for (const k of keys) {
    for (const dir of ["low", "high"] as const) {
      const fix = ELEMENT_FIX[k]?.[dir];
      if (!fix?.eat?.length) continue;
      for (const f of [...fix.eat, ...(fix.goEasy ?? [])]) {
        if (f.diet !== undefined && !VALID.has(f.diet)) badDiet.push(`${k}.${dir}: ${f.name}=${f.diet}`);
        if (NONVEG_NAME.test(f.name) && foodDiet(f) !== "nonveg") untaggedMeat.push(`${k}.${dir}: ${f.name}`);
        if (EGG_NAME.test(f.name) && foodDiet(f) === "veg") untaggedEgg.push(`${k}.${dir}: ${f.name}`);
      }
      // A vegetarian must always have something to eat for a correctable marker.
      const vegCount = fix.eat.filter((f: any) => foodDiet(f) === "veg").length;
      if (vegCount < 2) lowVeg.push(`${k}.${dir} (${vegCount} veg)`);
    }
  }
  check(badDiet.length === 0, `diet values valid${badDiet.length ? " — " + badDiet.slice(0, 5).join("; ") : ""}`);
  check(untaggedMeat.length === 0, `meat/fish foods tagged nonveg${untaggedMeat.length ? " — " + untaggedMeat.slice(0, 5).join("; ") : ""}`);
  check(untaggedEgg.length === 0, `egg foods tagged egg${untaggedEgg.length ? " — " + untaggedEgg.slice(0, 5).join("; ") : ""}`);
  check(lowVeg.length === 0, `every correctable marker keeps ≥2 veg foods${lowVeg.length ? " — " + lowVeg.slice(0, 6).join("; ") : ""}`);
}

const specificCount = keys.filter((k) => ELEMENT_FIX[k]?.low?.eat?.length || ELEMENT_FIX[k]?.high?.eat?.length).length;
console.log(`\nspecific food coverage: ${specificCount}/${keys.length} markers`);
check(specificCount >= 35, `≥35 markers have specific corrective foods (${specificCount})`);

/* ── Fertility markers, direction, age bands ──────────────────────────────
 * The banned patterns are written here, independent of nutrition-kb.ts, so
 * the test checks the rule (WHO, AAP; nothing adult under 18), not the code. */
const SEMEN_KEYS = keys.filter((k) => /^(semen-|sperm-|total-sperm-count|total-motility|progressive-motility)/.test(k));
const HERBAL = /ashwagandha|shatavari|kaunch|mucuna|safed musli|brahmi|shankhpushpi|arjuna|chyawanprash/i;

console.log(`\n5) semen markers (${SEMEN_KEYS.length}): foods only, herbs only as 'talk to your doctor', no dose`);
check(SEMEN_KEYS.length >= 5, `the semen panel keys are present (${SEMEN_KEYS.join(", ")})`);
for (const k of SEMEN_KEYS) {
  for (const status of ["low", "normal"] as const) {
    const fix = nutritionForElement(k, status);
    if (!fix) {
      check(false, `${k}/${status}: resolves`);
      continue;
    }
    const lists = [...fix.eat, ...(fix.goEasy ?? [])];
    const text = JSON.stringify(fix);
    const bad: string[] = [];
    if (fix.eat.some((f) => f.group === "herb")) bad.push("herb-group food");
    if (lists.some((f) => HERBAL.test(f.name))) bad.push("herbal preparation as a list item");
    if (/bromelain/i.test(text)) bad.push("bromelain");
    if (/\d\s*(mg|mcg|µg|iu)\b/i.test(text)) bad.push("a dose");
    if (/honey|madhu/i.test(lists.map((f) => f.name).join(" "))) bad.push("honey as a food");
    check(bad.length === 0, `${k}/${status}: clean${bad.length ? ": " + bad.join(", ") : ""}`);
  }
  const low = nutritionForElement(k, "low");
  // Markers with a food plan (pH and round cells are medical notes, no foods).
  if (ELEMENT_FIX[k]?.low?.eat?.length) {
    check(/talk to your doctor/i.test(low?.note ?? "") && /ashwagandha/i.test(low?.note ?? ""), `${k}/low: herbs named only in the note, with 'talk to your doctor'`);
    check(/3 months/i.test(low?.note ?? ""), `${k}/low: says to retest after about 3 months`);
  }
}
{
  const rc = nutritionForElement("semen-round-cells", "high");
  check(!!rc && rc.eat.length === 0 && /doctor|andrologist/i.test(rc.why + " " + (rc.note ?? "")), "pyospermia (round cells high): a medical matter, no food plan");
  check(!/healthy/i.test(rc?.why ?? ""), "pyospermia is never called healthy");
}

console.log("\n6) an out-of-range value is never called healthy");
{
  const called: string[] = [];
  for (const k of keys) {
    for (const status of ["low", "high", "abnormal"] as const) {
      const fix = nutritionForElement(k, status);
      if (fix && /healthy range|it's healthy|it is healthy/i.test(fix.why)) called.push(`${k}/${status}`);
    }
  }
  check(called.length === 0, `no low, high or out-of-range marker says 'healthy'${called.length ? ": " + called.slice(0, 6).join(", ") : ""}`);
  const highHb = nutritionForElement("hemoglobin", "high");
  check(!!highHb && !/healthy/i.test(highHb.why), "a high haemoglobin (only a 'low' plan exists) gets the neutral answer");
}

console.log("\n7) every marker, every age band: nothing below its age");
type Banned = { label: string; re: RegExp; unless?: RegExp; under: number; side: "both" | "eat" };
const BANNED: Banned[] = [
  { label: "honey", re: /\bhoney\b/i, under: 12, side: "both" },
  { label: "whole nuts", re: /\b(nuts?|almonds?|walnuts?|cashews?|peanuts?|pistachios?)\b/i, unless: /ground|butter|paste|powder/i, under: 60, side: "both" },
  { label: "tea or coffee", re: /\b(tea|coffee|caffeine)\b/i, under: 144, side: "both" },
  { label: "alcohol or tobacco", re: /\b(alcohol|beer|wine|tobacco)\b/i, under: 216, side: "both" },
  { label: "herbal preparation", re: HERBAL, under: 216, side: "both" },
  { label: "added salt", re: /\bsalt\b/i, under: 12, side: "eat" },
  { label: "milk drink", re: /\b(turmeric|warm|fortified)\s+milk\b/i, under: 12, side: "eat" },
  { label: "herbal infusion", re: /\btulsi\b/i, under: 12, side: "both" }
];
const banned = (text: string, months: number, side: "eat" | "goEasy") =>
  BANNED.filter((b) => months < b.under && (b.side === "both" || side === "eat") && b.re.test(text) && !(b.unless && b.unless.test(text)));
const BANDS: Array<{ label: string; months: number; patient: ReportPatient }> = [
  { label: "newborn 5 days", months: 5 / 30.4375, patient: { ageDays: 5, ageBand: "newborn" } },
  { label: "infant 8 months", months: 243 / 30.4375, patient: { ageDays: 243, ageBand: "infant" } },
  { label: "toddler 2 years", months: 24, patient: { age: 2, ageBand: "toddler" } },
  { label: "child 4 years", months: 48, patient: { age: 4, ageBand: "child" } },
  { label: "child 8 years", months: 96, patient: { age: 8, ageBand: "child" } },
  { label: "adolescent 15 years", months: 180, patient: { age: 15, ageBand: "adolescent" } }
];
for (const band of BANDS) {
  const problems: string[] = [];
  let resolved = 0;
  for (const k of keys) {
    for (const status of ["low", "high", "normal"] as const) {
      const fix = nutritionForElement(k, status, band.patient);
      if (!fix) continue;
      resolved++;
      for (const f of fix.eat) for (const b of banned(f.name, band.months, "eat")) problems.push(`${k}/${status} eat "${f.name}" (${b.label})`);
      for (const f of fix.goEasy ?? []) {
        if (/never before 1 year|choking risk/i.test(f.why)) continue; // the baby lists name honey as a warning
        for (const b of banned(f.name, band.months, "goEasy")) problems.push(`${k}/${status} limit "${f.name}" (${b.label})`);
      }
      if (fix.note && HERBAL.test(fix.note)) problems.push(`${k}/${status} note names a herbal preparation`);
      if (fix.note && band.months < 144 && /\b(tea|coffee)\b/i.test(fix.note)) problems.push(`${k}/${status} note mentions tea or coffee`);
      if (band.months < 6 && fix.eat.length > 0) {
        const onlyMilk = fix.eat.length === 1 && /breast milk|infant formula/i.test(fix.eat[0].name);
        if (!onlyMilk) problems.push(`${k}/${status}: not milk only under 6 months`);
      }
      if (band.months >= 6 && band.months < 60 && fix.eat.length > 0 && !/choking/i.test(fix.note ?? "")) {
        problems.push(`${k}/${status}: no choking note under 5`);
      }
    }
  }
  check(problems.length === 0, `${band.label}: ${resolved} answers clean${problems.length ? ": " + problems.slice(0, 5).join("; ") : ""}`);
}
{
  const adult = { age: 30, ageBand: "adult" };
  const unknown = { sex: "M" };
  const drift = keys.filter(
    (k) =>
      JSON.stringify(nutritionForElement(k, "low", adult)) !== JSON.stringify(nutritionForElement(k, "low")) ||
      JSON.stringify(nutritionForElement(k, "high", unknown)) !== JSON.stringify(nutritionForElement(k, "high"))
  );
  check(drift.length === 0, `an adult or an unknown age gets the answers unchanged${drift.length ? ": " + drift.slice(0, 5).join(", ") : ""}`);
  const at8 = nutritionForElement("hemoglobin", "low", { ageDays: 243 });
  check(/6 months/i.test(at8?.note ?? "") && /breastfeeding/i.test(at8?.note ?? ""), "8 months, low haemoglobin: the first-foods note is there");
  const newborn = nutritionForElement("bilirubin", "high", { ageDays: 5 });
  check(newborn?.eat.length === 1 && /breast milk/i.test(newborn.eat[0].name), "5 days, high bilirubin: milk only, no liver diet");
  check(!JSON.stringify(newborn).match(/green tea|alcohol|turmeric/i), "5 days: no green tea, alcohol or turmeric anywhere");
}

console.log("\n8) an anaemic baby or toddler keeps a haem-iron food (decision 8: liver from 6 months)");
for (const [label, patient] of [
  ["9 months", { ageDays: 274, ageBand: "infant" }],
  ["2 years", { age: 2, ageBand: "toddler" }]
] as const) {
  const fix = nutritionForElement("hemoglobin", "low", patient as ReportPatient);
  const meat = fix?.eat.find((f) => /lean meat \/ liver/i.test(f.name));
  check(!!meat, `${label}, low haemoglobin: "Lean meat / liver" (haem iron) is offered`);
  check(/mash or mince it finely/i.test(meat?.howToEat ?? ""), `${label}: with how to give it to a young child`);
}
{
  const under6 = nutritionForElement("hemoglobin", "low", { ageDays: 120, ageBand: "infant" });
  check(under6?.eat.length === 1 && /breast milk/i.test(under6.eat[0].name), "4 months: still milk only (no liver or meat before 6 months)");
  const rules = (kbMod.AGE_RULES ?? kbMod.default?.AGE_RULES) as Array<{ label: string }>;
  check(!rules.some((r) => /liver/i.test(r.label)), "no age rule hides liver; whole nuts, honey, tea and coffee, alcohol and supplements stay gated");
}

console.log(failed === 0 ? "\n✓ all element-nutrition checks passed" : `\n✗ ${failed} element-nutrition check(s) failed`);
process.exit(failed ? 1 : 0);
