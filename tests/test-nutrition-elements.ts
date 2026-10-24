/**
 * Coverage tests for the element-level nutrition KB (frontend/lib/nutrition-elements.ts).
 * Run:  npx tsx tests/test-nutrition-elements.ts
 *
 * For EVERY lab element key defined in organPanels.ts, asserts that:
 *  - nutritionForElement resolves a non-empty "why" for low / high / normal,
 *  - any foods listed carry an emoji and ≥1 source label,
 *  - an out-of-range marker always lists foods and one plain help level (DESIGN 2026-10-23,
 *    "Foods for every result"); the old "no foods, medical note" answer is gone,
 *  - the key diet-correctable markers have a specific (non-fallback) entry,
 *  - the safety pipeline of nutrition-context.ts holds (section 9 below).
 */
import { indexElementsByKey } from "../src/report/organPanels.js";
import type { ReportPatient } from "../frontend/lib/types.js";
import type { ResolvedElementFix } from "../frontend/lib/nutrition-elements.js";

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
  // Kept from before the change; no answer is empty now, so this branch is not reached (DESIGN 8.6).
  if (fix.eat.length === 0) {
    check(!!fix.note, `${label}: no foods → has a medical note`);
    return;
  }
  check(!!fix.help && typeof fix.help.level === "string", `${label}: has a help level`);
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
      }
      // The name checks read eat items only (DESIGN 8.6): a go-easy limit such as "fish oil pills"
      // or "herbal liver tonics" names fish or liver but is a vegetarian product, not a food.
      for (const f of fix.eat) {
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
  // The herb line and the 3-month retest are the semen group's shared note now, shown once per
  // group (DESIGN 4.2 and 8.6), on every semen entry.
  if (ELEMENT_FIX[k]?.low?.eat?.length) {
    check(/talk to your doctor/i.test(low?.sharedNote ?? "") && /ashwagandha/i.test(low?.sharedNote ?? ""), `${k}/low: herbs named only in the shared note, with 'talk to your doctor'`);
    check(/3 months/i.test(low?.sharedNote ?? ""), `${k}/low: says to retest after about 3 months`);
  }
}
{
  // DESIGN 8.6: round cells high now lists everyday foods with a "little effect" help level and
  // one doctor line, instead of an empty list with a medical note.
  const rc = nutritionForElement("semen-round-cells", "high");
  check(!!rc && rc.eat.length >= 3 && rc.help?.level === "little-effect", "pyospermia (round cells high): at least 3 everyday foods, help 'little effect'");
  check(/doctor|andrologist/i.test(rc?.doctor?.text ?? ""), "pyospermia: one doctor line naming a doctor or andrologist");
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
      for (const [field, text] of [["note", fix.note], ["shared note", fix.sharedNote]] as const) {
        if (text && HERBAL.test(text)) problems.push(`${k}/${status} ${field} names a herbal preparation`);
        if (text && band.months < 144 && /\b(tea|coffee)\b/i.test(text)) problems.push(`${k}/${status} ${field} mentions tea or coffee`);
      }
      if (band.months < 6 && fix.eat.length > 0) {
        const onlyMilk = fix.eat.length === 1 && /breast milk|infant formula/i.test(fix.eat[0].name);
        if (!onlyMilk) problems.push(`${k}/${status}: not milk only under 6 months`);
      }
      // The choking line is the child's age note now, set once per answer (DESIGN 6.4 and 8.6).
      if (band.months >= 6 && band.months < 60 && fix.eat.length > 0 && !/choking/i.test(fix.ageNote ?? "")) {
        problems.push(`${k}/${status}: no choking note under 5`);
      }
    }
  }
  check(problems.length === 0, `${band.label}: ${resolved} answers clean${problems.length ? ": " + problems.slice(0, 5).join("; ") : ""}`);
}
{
  // Sex now picks the version of a hormone entry (DESIGN 4.2), so an adult and an unknown age are
  // compared with the same sex (DESIGN 8.6).
  const pairs: Array<[ReportPatient, ReportPatient]> = [
    [{ age: 30, ageBand: "adult" }, {}],
    [{ age: 30, ageBand: "adult", sex: "M" }, { sex: "M" }],
    [{ age: 30, ageBand: "adult", sex: "F" }, { sex: "F" }]
  ];
  const drift = keys.filter((k) =>
    pairs.some(
      ([adult, unknown]) =>
        JSON.stringify(nutritionForElement(k, "low", adult)) !== JSON.stringify(nutritionForElement(k, "low", unknown)) ||
        JSON.stringify(nutritionForElement(k, "high", adult)) !== JSON.stringify(nutritionForElement(k, "high", unknown))
    )
  );
  check(drift.length === 0, `an adult or an unknown age (same sex) gets the answers unchanged${drift.length ? ": " + drift.slice(0, 5).join(", ") : ""}`);
  const noSex = keys.filter((k) => JSON.stringify(nutritionForElement(k, "high", { age: 30 })) !== JSON.stringify(nutritionForElement(k, "high")));
  check(noSex.length === 0, `an adult with no sex printed gets the same answers as no patient${noSex.length ? ": " + noSex.slice(0, 5).join(", ") : ""}`);
  const at8 = nutritionForElement("hemoglobin", "low", { ageDays: 243 });
  check(/6 months/i.test(at8?.ageNote ?? "") && /breastfeeding/i.test(at8?.ageNote ?? ""), "8 months, low haemoglobin: the first-foods note is there (age note)");
  const newborn = nutritionForElement("bilirubin", "high", { ageDays: 5 });
  check(newborn?.eat.length === 1 && /breast milk/i.test(newborn.eat[0].name), "5 days, high bilirubin: milk only, no liver diet");
  check(!JSON.stringify(newborn).match(/green tea|alcohol|turmeric/i), "5 days: no green tea, alcohol or turmeric anywhere");
}

console.log("\n8) an anaemic baby or toddler keeps a haem-iron food (decision 8: liver from 6 months)");
for (const [label, patient] of [
  ["9 months", { ageDays: 274, ageBand: "infant" }],
  ["2 years", { age: 2, ageBand: "toddler" }]
] as const) {
  // DESIGN 8.6: the meat and the liver item may be one item (today) or two (the evidence port);
  // either way a haem-iron food is offered with how to give it to a young child.
  const fix = nutritionForElement("hemoglobin", "low", patient as ReportPatient);
  const meat = fix?.eat.find((f) => /lean meat/i.test(f.name));
  const liver = fix?.eat.find((f) => /liver/i.test(f.name));
  check(!!meat, `${label}, low haemoglobin: lean meat (haem iron) is offered`);
  check(/mash|minced finely/i.test(meat?.howToEat ?? ""), `${label}: with how to give it to a young child`);
  check(!!liver && /mash/i.test(liver.howToEat ?? ""), `${label}: liver is offered, mashed`);
}
{
  const under6 = nutritionForElement("hemoglobin", "low", { ageDays: 120, ageBand: "infant" });
  check(under6?.eat.length === 1 && /breast milk/i.test(under6.eat[0].name), "4 months: still milk only (no liver or meat before 6 months)");
  const rules = (kbMod.AGE_RULES ?? kbMod.default?.AGE_RULES) as Array<{ label: string }>;
  check(!rules.some((r) => /liver/i.test(r.label)), "no age rule hides liver; whole nuts, honey, tea and coffee, alcohol and supplements stay gated");
}

/* ── 9) the data contract and the pipeline (DESIGN sections 2 and 3) ─────────
 * The full matrix of keys, ages, sexes and contexts is the coverage test's
 * (tests/test-nutrition-coverage.ts); these checks pin the contract other code builds on. */
const ctxMod = (await import("../frontend/lib/nutrition-context.js")) as Partial<typeof import("../frontend/lib/nutrition-context.js")> & { default?: typeof import("../frontend/lib/nutrition-context.js") };
const C = (ctxMod.nutritionContextFor ? ctxMod : ctxMod.default) as typeof import("../frontend/lib/nutrition-context.js");
const HELP_LEVEL_TEXT = (kbMod.HELP_LEVEL_TEXT ?? kbMod.default?.HELP_LEVEL_TEXT) as Record<string, string>;
const OLD_STRINGS = /0 foods|Food is not the way to treat this result|No specific food is known to correct this result|No meal plan is made for this result/i;
type Row = { key: string; status: string; measuredValue?: number; name?: string };
const ctxOf = (rows: Row[], patient?: ReportPatient) => C.nutritionContextFor(rows, patient);
const names = (fix: ResolvedElementFix | null | undefined) => (fix?.eat ?? []).map((f) => f.name).join(" | ");

console.log("\n9) the data contract and the pipeline");
{
  const problems: string[] = [];
  for (const k of keys) {
    for (const status of ["low", "high", "abnormal"] as const) {
      const fix = nutritionForElement(k, status);
      if (!fix) {
        problems.push(`${k}/${status}: no answer`);
        continue;
      }
      if (fix.eat.length < 3) problems.push(`${k}/${status}: ${fix.eat.length} foods`);
      if (!fix.help || !(fix.help.level in HELP_LEVEL_TEXT)) problems.push(`${k}/${status}: no help level`);
      for (const s of fix.help?.sourceRefs ?? []) if (!SOURCE_LABELS[s]) problems.push(`${k}/${status}: unknown help source ${s}`);
      if (fix.help?.level === "not-a-concern" && fix.doctor) problems.push(`${k}/${status}: a doctor line on a 'not a concern' result`);
      if (OLD_STRINGS.test(JSON.stringify(fix))) problems.push(`${k}/${status}: an old empty-list string`);
      if (fix.supportOnly !== (fix.help?.level === "little-effect" || fix.help?.level === "not-a-concern")) problems.push(`${k}/${status}: supportOnly`);
      if (!fix.eat.every((f) => typeof f.id === "string" && f.id && f.role)) problems.push(`${k}/${status}: an eat item without id or role`);
    }
  }
  check(problems.length === 0, `every key, low/high/abnormal: 3+ foods with ids and roles, one help level with known sources, no doctor line on 'not a concern', no old strings${problems.length ? ": " + problems.slice(0, 6).join("; ") : ""}`);
  const MEDICAL_BEFORE: Array<[string, "low" | "high"]> = [
    ["chloride", "low"], ["chloride", "high"], ["bicarbonate", "low"], ["bicarbonate", "high"], ["troponin", "high"], ["bnp", "high"],
    ["neutrophils", "low"], ["neutrophils", "high"], ["lymphocytes", "low"], ["lymphocytes", "high"], ["monocytes", "high"], ["basophils", "high"],
    ["pt-inr", "high"], ["pt-inr", "low"], ["aptt", "high"], ["fibrinogen", "high"], ["procalcitonin", "high"], ["semen-round-cells", "high"],
    ["semen-ph", "high"], ["semen-ph", "low"]
  ];
  const e01 = MEDICAL_BEFORE.filter(([k, d]) => (nutritionForElement(k, d)?.eat.length ?? 0) < 3 || !nutritionForElement(k, d)?.doctor);
  check(e01.length === 0, `the 20 results that showed 0 foods now list foods and one doctor line${e01.length ? ": " + e01.map((x) => x.join(".")).join(", ") : ""}`);
  const info = nutritionForElement("hemoglobin", "informational");
  check(!!info && info.informational === true && info.help === null && info.eat.length === 0 && /information only/i.test(info.why), "informational: today's one-line answer, no help chip, no foods");
  const future = nutritionForElement("not-a-key-yet", "high", null, { organSlug: "kidney" });
  check(!!future && future.eat.length >= 3 && future.help?.level === "little-effect" && /not in this app's food guide yet/i.test(future.why) && /kidneys/i.test(future.why), "a future key: the body system's everyday foods, help 'little effect'");
  const ph = nutritionForElement("semen-ph", "high");
  check(/a delay before testing can raise it/i.test(ph?.help?.text ?? ""), "semen pH high: the entry's own help wording (DESIGN 5.3)");
}
{
  const kHigh = ctxOf([{ key: "potassium", status: "high" }]);
  // The evidence port took coconut water out of the low-sodium list itself (E02, E18), so the clash
  // rule is checked on a list that still names a concentrated-potassium food: vitamin B6 low (VITB
  // "Banana and potato") with potassium high on the same report.
  const lowB6 = nutritionForElement("vitamin-b6", "low", null, { ctx: ctxOf([{ key: "potassium", status: "high" }, { key: "vitamin-b6", status: "low" }]) });
  check(!/banana/i.test(names(lowB6)) && lowB6!.leftOut.some((l) => /banana/i.test(l.foodName)), "potassium high: banana and potato left out of the vitamin B6 list, with a reason");
  const lowNa = nutritionForElement("sodium", "low", null, { ctx: ctxOf([{ key: "potassium", status: "high" }, { key: "sodium", status: "low" }]) });
  check(!/coconut water|light salt/i.test(names(lowNa)), "potassium high and sodium low: no coconut water or light salt on the low-sodium list");
  const kLow = nutritionForElement("potassium", "low", null, { ctx: kHigh });
  check(!!kLow && kLow.eat.length >= 3 && !kLow.eat.some((f) => f.tags?.includes("kHigh")), "potassium high: no concentrated-potassium food on any list, and the list is still filled");
  const kidneyTop = ctxOf([{ key: "egfr", status: "low", measuredValue: 40 }, { key: "potassium", status: "normal", measuredValue: 4.9 }]);
  check(kidneyTop.potassiumLimit && !kidneyTop.potassiumHigh && kidneyTop.kidney, "eGFR low with potassium near the top of its range counts as a potassium limit (decision D4)");
  const naLow = ctxOf([{ key: "sodium", status: "low" }]);
  const uric = nutritionForElement("uric-acid", "high", null, { ctx: naLow });
  check(!uric!.eat.some((f) => f.tags?.includes("fluidPush")) && uric!.leftOut.some((l) => l.reason === "low-sodium"), "sodium low: water-pushing items left out, with the reason");
  const fluid = ctxOf([{ key: "egfr", status: "low", measuredValue: 20 }]);
  const uric2 = nutritionForElement("uric-acid", "high", null, { ctx: fluid });
  check(/water as your doctor advises/i.test(names(uric2)) && !/plenty of water/i.test(names(uric2)), "eGFR below 30: water shown 'as your doctor advises'");
  check(uric2!.warnings.some((w: string) => /kidney/i.test(w)), "weak kidneys: the list carries the KDIGO line (decision D4)");
  const iron = ctxOf([{ key: "ferritin", status: "high" }, { key: "hemoglobin", status: "low" }]);
  const hb = nutritionForElement("hemoglobin", "low", null, { ctx: iron });
  check(/lean meat/i.test(names(hb)) && hb!.warnings.some((w: string) => /iron stores are high/i.test(w)), "high iron stores: iron foods kept, with the warning line (decision D3)");
  const warf = ctxOf([{ key: "pt-inr", status: "normal" }]);
  const greens = nutritionForElement("hemoglobin", "low", null, { ctx: warf });
  // The evidence names the item "Green leafy vegetables (palak, methi, ...)", so the name check reads both forms.
  check(greens!.eat.some((f) => /green leafy|greens/i.test(f.name) && (f.contextNotes ?? []).some((n: string) => /warfarin/i.test(n))), "warfarin on the report: greens carry the keep-steady note");
  check(C.reportNutritionNotes(warf).some((n: string) => /warfarin/i.test(n)), "warfarin with PT/INR in range: one report-level note");
  const diab = ctxOf([{ key: "hba1c", status: "high" }, { key: "hemoglobin", status: "low" }]);
  const hb2 = nutritionForElement("hemoglobin", "low", null, { ctx: diab });
  // The evidence IRON list has no dates or jaggery (E22), so the check is that no added-sugar food is offered.
  check(!/jaggery/i.test(names(hb2)) && !hb2!.eat.some((f) => f.tags?.includes("addedSugar")), "diabetes: no added sugar (dates, jaggery) on the anemia list");
  const hypo = nutritionForElement("fasting-glucose", "low", { age: 40 }, { ctx: diab });
  // Decision D12: the adult first aid is worded as ADA words it ("fast-acting").
  check(/15 g of fast-acting sugar/i.test(names(hypo)), "diabetes: the low-sugar first-aid step stays (role action)");
  const kid = nutritionForElement("fasting-glucose", "low", { age: 8 });
  check(!/\b15 g\b/.test(JSON.stringify(kid)) && /pediatrician/i.test(kid?.doctor?.text ?? "") && kid!.variants.includes("child"), "a child's low sugar: no adult amount, the pediatrician line (decision D12)");
  const preg = nutritionForElement("iron-serum", "low", { age: 28, sex: "F", pregnant: true, trimester: 3 });
  check(!preg!.eat.some((f) => f.tags?.includes("liver")) && /chicken, fish or lean meat/i.test(names(preg)) && preg!.leftOut.some((l) => l.reason === "pregnancy"), "pregnancy: the liver item is left out, chicken, fish or lean meat stays (decision D2)");
  const veg = nutritionForElement("iron-serum", "low", null, { vegOnly: true });
  check(veg!.eat.every((f) => (f.diet ?? "veg") === "veg") && veg!.vegHidden > 0 && veg!.eat.length >= 2, "Veg only: no egg or non-veg food, the hidden count is set, at least 2 foods");
  const baby = nutritionForElement("sodium", "low", { ageDays: 60 });
  check(baby?.eat.length === 1 && /breast milk/i.test(baby.eat[0].name) && !!baby.help, "2 months: milk only, the help level kept");
  const eight = nutritionForElement("ferritin", "high", { ageDays: 243 });
  check(!!eight && eight.eat.length >= 3 && !/\b(honey|juice|coconut water|tea)\b/i.test(names(eight)), "8 months: topped up to 3 foods, no honey, juice, coconut water or tea");
}
{
  const m = nutritionForElement("testosterone", "high", { sex: "M", age: 30 });
  const f = nutritionForElement("testosterone", "high", { sex: "F", age: 30 });
  const n = nutritionForElement("testosterone", "high", { age: 30 });
  check(!/pcos|menstrual|menopause|ovar|pregnan/i.test(JSON.stringify(m)) && m!.variants.includes("male"), "a man's high testosterone: no female-only text (A12)");
  check(!/sperm|semen|testes|testic|father/i.test(JSON.stringify(f)) && f!.variants.includes("female") && !!f!.doctor, "a woman's high testosterone: no male-only text, one doctor line (A12)");
  check(n!.variants.length === 0, "no sex printed: the sex-neutral version");
  const fsh = nutritionForElement("fsh", "high", { sex: "F", age: 50 });
  check(!/sperm|testes|\bman\b/i.test(JSON.stringify(fsh)), "a woman's high FSH names no testes or sperm");
  const semenCtx = ctxOf([{ key: "total-motility", status: "normal" }, { key: "progressive-motility", status: "normal" }, { key: "non-motile", status: "high" }]);
  check(semenCtx.sex === "M", "a semen analysis with no sex printed reads as male");
  const nm = nutritionForElement("non-motile", "high", null, { ctx: semenCtx });
  check(nm!.help?.level === "not-a-concern" && !nm!.doctor && nm!.variants.includes("normalMotility"), "normal total and progressive motility: non-motile high is 'not a concern', no doctor line");
}
{
  const table = JSON.parse((await import("node:fs")).readFileSync(new URL("./fixtures/howtofix-kinds.json", import.meta.url), "utf8")) as {
    lines: Array<{ key: string; line: string; kind: string; careText?: string }>;
  };
  const panelLines: Array<[string, string]> = [];
  for (const [key, entry] of indexElementsByKey()) for (const line of (entry as { fixes?: string[] }).fixes ?? []) panelLines.push([key, line]);
  const norm = C.normalizeHowToFixLine;
  // A mixed line the analyzer now writes as its care text is a medical step, as nutrition-context.ts reads it.
  const byLine = new Map(table.lines.flatMap((l) => [[norm(l.line), l.kind], ...(l.careText ? [[norm(l.careText), "medical"]] : [])] as Array<[string, string]>));
  const embedded = C.HOWTOFIX_TABLE.map(([line, kind, careText]) => `${line}|${kind}|${careText ?? ""}`).join("\n");
  const reviewed = table.lines.map((l) => `${l.line}|${l.kind}|${l.careText ?? ""}`).join("\n");
  check(embedded === reviewed, "the frontend's copy of the table (HOWTOFIX_TABLE) matches tests/fixtures/howtofix-kinds.json");
  const missing = panelLines.filter(([, l]) => !byLine.has(norm(l)));
  check(missing.length === 0, `every organ-panel fix line (${panelLines.length}) is in tests/fixtures/howtofix-kinds.json${missing.length ? ": " + missing.slice(0, 4).map((x) => x.join(": ")).join("; ") : ""}`);
  const wrong = panelLines.filter(([, l]) => C.howToFixKind(l) !== byLine.get(norm(l)));
  check(wrong.length === 0, `howToFixKind returns the table's kind for every panel line${wrong.length ? ": " + wrong.slice(0, 4).map((x) => x[1]).join("; ") : ""}`);
  const split = C.splitHowToFix([
    "Iron-rich diet: spinach, jaggery, lentils",
    "Rule out thalassaemia if persistently low",
    "Low MCV: iron-rich foods, check for chronic bleeding",
    "Low blood sugar needs prompt medical advice: if there is shaking, sweating, confusion or drowsiness, take a sugary drink or food and get help now.",
    "When to see a doctor: within a few weeks"
  ]);
  check(
    split.food.length === 2 && split.care.includes("Rule out thalassaemia if persistently low") && split.care.includes("Low MCV: check for chronic bleeding") && /^When to see a doctor/.test(split.doctorTiming ?? ""),
    "splitHowToFix: food steps set aside, care steps and the care part of a mixed line kept, the doctor timing apart"
  );
  check(split.care.some((s: string) => /^Low blood sugar/.test(s)), "the low-sugar first-aid line is a care step");
  check(C.howToFixKind("Drink coconut water daily") === "drink" && C.howToFixKind("See your cardiologist this week") === "medical" && C.howToFixKind("Walk every evening") === "lifestyle", "a line not in the table goes through the rule");
}

console.log(failed === 0 ? "\n✓ all element-nutrition checks passed" : `\n✗ ${failed} element-nutrition check(s) failed`);
process.exit(failed ? 1 : 0);
