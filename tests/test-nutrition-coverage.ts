/**
 * Coverage test for the nutrition content (DESIGN 2026-10-23, section 8.1; acceptance criteria A1
 * to A7, A10 and A12 of section 1, and the user's decisions D2 to D12).
 * Run:  npx tsx tests/test-nutrition-coverage.ts
 *
 * The keys are read at test time from the analyzer (src/report/organPanels.ts and
 * src/report/referenceRanges.ts) and from ELEMENT_FIX, so a key the analyzer starts to emit is
 * covered without editing this file. Every key is resolved low, high, abnormal and normal, at 8
 * ages, for a man, a woman and a patient whose sex is not printed, in pregnancy (trimester 1 and
 * 3), in 12 report contexts and with Veg only off and on.
 *
 * The banned patterns are written here, independent of nutrition-context.ts, so the test checks
 * the rules (WHO, AAP, KDIGO, FDA, MedlinePlus, ADA; DESIGN section 3), not the code.
 */
import { indexElementsByKey } from "../src/report/organPanels.js";
import { REFERENCE_RANGES } from "../src/report/referenceRanges.js";
import type { ReportPatient } from "../frontend/lib/types.js";
import type { FoodItem, HelpInfo } from "../frontend/lib/nutrition-kb.js";
import type { ResolvedElementFix, ElementFix } from "../frontend/lib/nutrition-elements.js";

type ElementsMod = typeof import("../frontend/lib/nutrition-elements.js");
type KbMod = typeof import("../frontend/lib/nutrition-kb.js");
type CtxMod = typeof import("../frontend/lib/nutrition-context.js");
type BundlesMod = typeof import("../frontend/lib/nutrition-bundles.js");
const interop = <T>(m: unknown, probe: string): T => {
  const mod = m as Record<string, unknown> & { default?: unknown };
  return (probe in mod ? mod : mod.default) as T;
};
const EL = interop<ElementsMod>(await import("../frontend/lib/nutrition-elements.js"), "nutritionForElement");
const KB = interop<KbMod>(await import("../frontend/lib/nutrition-kb.js"), "SOURCES");
const CX = interop<CtxMod>(await import("../frontend/lib/nutrition-context.js"), "nutritionContextFor");
const BN = interop<BundlesMod>(await import("../frontend/lib/nutrition-bundles.js"), "IRON");

/* ── reporting: one line per check, with the first few failing cases ── */
const problems = new Map<string, string[]>();
const counts = new Map<string, number>();
function check(name: string, ok: boolean, detail?: string) {
  counts.set(name, (counts.get(name) ?? 0) + 1);
  if (!problems.has(name)) problems.set(name, []);
  if (!ok) problems.get(name)!.push(detail ?? "");
}

/* ── patterns (written here on purpose) ── */
const LONG_DASH = new RegExp("[" + String.fromCharCode(0x2013, 0x2014) + "]");
const MICRO = String.fromCharCode(0xb5);
const SUPPLEMENT_AMOUNT = new RegExp(`\\b\\d+(\\.\\d+)?\\s*(mg|mcg|${MICRO}g|IU)\\b(?!\\s*\\/)`, "i");
/** A food or supplement amount (a lab threshold such as 126 mg/dL or 8 g/dL is allowed for children too). */
const CHILD_AMOUNT = new RegExp(`\\b\\d+(\\.\\d+)?\\s*(g|ml|mg|mcg|${MICRO}g|IU|kcal|tablespoons?|teaspoons?)\\b(?!\\s*\\/\\s*(dL|L)\\b)|g per kg|percent of (your )?body weight`, "i");
const OLD_STRINGS = /0 foods|Food is not the way to treat this result|No specific food is known to correct this result|No meal plan is made for this result because it needs medical care/i;
const CURE_WORDS = /\bcures?\b|\bcorrects? (it|this)\b|\bfix(es)? (it|this)\b|\btreats? (it|this)\b/i;
const HERBAL = /ashwagandha|shatavari|kaunch|mucuna|safed musli|brahmi|shankhpushpi|arjuna|chyawanprash|leaf juice/i;
const FEMALE_ONLY = /pcos|menstrua|\bcycle\b|menopaus|ovar|pregnan/i;
const MALE_ONLY = /sperm|semen|testes|testic|father/i;
/** Concentrated-potassium foods (KDIGO 2024 PP 3.11.5.2); colour words and "not juice" are not foods. */
const K_FOOD = /\b(banana|potato|coconut water|dried fruit|raisins?|dates)\b|(?<!not )\bjuice\b|\b(orange|mosambi)\b(?! (and yellow |or red )?vegetables)(?! and yellow)/i;
type Banned = { label: string; re: RegExp; unless?: RegExp; under: number; side: "both" | "eat" };
const BANNED: Banned[] = [
  { label: "honey", re: /\bhoney\b/i, under: 12, side: "both" },
  { label: "whole nuts", re: /\b(nuts?|almonds?|walnuts?|cashews?|peanuts?|pistachios?)\b/i, unless: /ground|butter|paste|powder/i, under: 60, side: "both" },
  { label: "tea or coffee", re: /\b(tea|coffee|caffeine)\b/i, under: 144, side: "both" },
  { label: "alcohol or tobacco", re: /\b(alcohol|beer|wine|spirits|tobacco)\b/i, under: 216, side: "both" },
  // A limit may still name smoke around a child (second-hand smoke); smoking is never a food.
  { label: "smoking", re: /\b(smoking|bidi|vaping)\b/i, under: 216, side: "eat" },
  { label: "herbal preparation", re: HERBAL, under: 216, side: "both" },
  { label: "added salt", re: /\bsalt\b/i, under: 12, side: "eat" },
  { label: "added sugar or sugary drinks", re: /\b(added sugar|sugary|sweets|jaggery)\b/i, under: 24, side: "eat" },
  { label: "juice or coconut water", re: /coconut water|(?<!not )\bjuice\b/i, under: 12, side: "eat" },
  { label: "milk as a drink", re: /\b(turmeric|warm|fortified)\s+milk\b/i, under: 12, side: "eat" },
  { label: "herbal infusion", re: /\btulsi\b/i, under: 12, side: "both" }
];
const banned = (text: string, months: number, side: "eat" | "goEasy") =>
  BANNED.filter((b) => months < b.under && (b.side === "both" || side === "eat") && b.re.test(text) && !(b.unless && b.unless.test(text)));

/* ── the keys the backend can emit ── */
const panel = indexElementsByKey();
const PANEL_KEYS = [...panel.keys()];
const RANGE_KEYS = REFERENCE_RANGES.map((r) => r.key);
const FIX_KEYS = Object.keys(EL.ELEMENT_FIX);
const KEYS = [...new Set([...PANEL_KEYS, "sperm-vitality", ...RANGE_KEYS, ...FIX_KEYS])].sort();
const organOf = (key: string) => panel.get(key)?.organSlug ?? EL.ELEMENT_ORGAN[key];
const HORMONES = ["amh", "fsh", "lh", "estradiol", "progesterone", "prolactin", "testosterone", "dheas"];
const SEMEN_KEY = CX.SEMEN_KEY;
console.log(`\nKeys: ${PANEL_KEYS.length} organ-panel, ${RANGE_KEYS.length} reference-range, ${FIX_KEYS.length} with entries; ${KEYS.length} in all`);

/* ── patients, report contexts ── */
type Patient = { label: string; months: number | null; patient: ReportPatient | null };
const AGES: Array<{ label: string; months: number | null; p: ReportPatient }> = [
  { label: "no age", months: null, p: {} },
  { label: "2 months", months: 61 / 30.4375, p: { ageDays: 61, ageBand: "infant" } },
  { label: "8 months", months: 243 / 30.4375, p: { ageDays: 243, ageBand: "infant" } },
  { label: "18 months", months: 18, p: { age: 1.5, ageBand: "toddler" } },
  { label: "4 years", months: 48, p: { age: 4, ageBand: "child" } },
  { label: "8 years", months: 96, p: { age: 8, ageBand: "child" } },
  { label: "15 years", months: 180, p: { age: 15, ageBand: "adolescent" } },
  { label: "30 years", months: 360, p: { age: 30, ageBand: "adult" } }
];
const PATIENTS: Patient[] = [];
for (const a of AGES) {
  for (const sex of ["M", "F", undefined] as const) {
    PATIENTS.push({ label: `${a.label}, sex ${sex ?? "not printed"}`, months: a.months, patient: { ...a.p, ...(sex ? { sex } : {}) } });
  }
}
PATIENTS.push({ label: "pregnant 28 years, trimester 1", months: 336, patient: { age: 28, ageBand: "adult", sex: "F", pregnant: true, trimester: 1 } });
PATIENTS.push({ label: "pregnant 28 years, trimester 3", months: 336, patient: { age: 28, ageBand: "adult", sex: "F", pregnant: true, trimester: 3 } });

type Row = { key: string; status: string; measuredValue?: number };
const CONTEXTS: Array<{ label: string; rows: Row[] }> = [
  { label: "none", rows: [] },
  { label: "kidney (eGFR low)", rows: [{ key: "egfr", status: "low", measuredValue: 45 }] },
  { label: "potassium high", rows: [{ key: "potassium", status: "high", measuredValue: 5.9 }] },
  { label: "eGFR low, potassium near the top", rows: [{ key: "egfr", status: "low", measuredValue: 40 }, { key: "potassium", status: "normal", measuredValue: 4.9 }] },
  { label: "phosphorus high", rows: [{ key: "phosphorus", status: "high", measuredValue: 6.1 }] },
  { label: "sodium low", rows: [{ key: "sodium", status: "low", measuredValue: 128 }] },
  { label: "fluid limit (eGFR 20)", rows: [{ key: "egfr", status: "low", measuredValue: 20 }] },
  { label: "iron high", rows: [{ key: "ferritin", status: "high", measuredValue: 900 }] },
  { label: "warfarin (PT/INR on the report)", rows: [{ key: "pt-inr", status: "normal", measuredValue: 1 }] },
  { label: "diabetes", rows: [{ key: "hba1c", status: "high", measuredValue: 8.1 }] },
  { label: "normal motility", rows: [{ key: "total-motility", status: "normal", measuredValue: 62 }, { key: "progressive-motility", status: "normal", measuredValue: 41 }] },
  {
    label: "all together",
    rows: [
      { key: "egfr", status: "low", measuredValue: 20 },
      { key: "potassium", status: "high", measuredValue: 5.9 },
      { key: "phosphorus", status: "high", measuredValue: 6.1 },
      { key: "sodium", status: "low", measuredValue: 128 },
      { key: "ferritin", status: "high", measuredValue: 900 },
      { key: "pt-inr", status: "normal", measuredValue: 1 },
      { key: "hba1c", status: "high", measuredValue: 8.1 },
      { key: "total-motility", status: "normal", measuredValue: 62 },
      { key: "progressive-motility", status: "normal", measuredValue: 41 }
    ]
  }
];

/* ── what a page can show of one answer ── */
const label = (id: string) => KB.SOURCE_LABELS[id] ?? id;
function foodText(f: FoodItem & { contextNotes?: string[] }): string[] {
  return [f.name, f.why, f.howToEat ?? "", ...(f.contextNotes ?? []), f.traditionalUse?.text ?? ""];
}
function shownTexts(fix: ResolvedElementFix): string[] {
  return [
    fix.why,
    fix.help ? KB.helpText(fix.help) : "",
    ...(fix.help?.sourceRefs ?? []).map(label),
    ...(fix.noteSources ?? []).map(label),
    fix.doctor?.text ?? "",
    ...(fix.askDoctor ?? []),
    fix.note ?? "",
    fix.sharedNote ?? "",
    fix.ageNote ?? "",
    fix.vegNote ?? "",
    ...fix.warnings,
    ...fix.leftOut.map((l) => l.text),
    ...fix.eat.flatMap(foodText),
    ...fix.goEasy.flatMap(foodText)
  ].filter(Boolean);
}
const isOut = (s: string) => s === "low" || s === "high" || s === "abnormal";
const MILK_ID = BN.MILK_ONLY.eat[0]!.id;

/* ── 1) every key, status, patient, context and Veg only ── */
console.log("\n1) every key and direction the backend can emit (A1 to A7, A12, D2 to D12)");
const started = Date.now();
let answers = 0;
for (const key of KEYS) {
  const organSlug = organOf(key);
  for (const status of ["low", "high", "abnormal", "normal"] as const) {
    for (const p of PATIENTS) {
      const months = p.months;
      const child = months !== null && months < 216;
      for (const c of CONTEXTS) {
        const rows: Row[] = [{ key, status }, ...c.rows.filter((r) => r.key !== key)];
        const ctx = CX.nutritionContextFor(rows, p.patient);
        for (const vegOnly of [false, true]) {
          const fix = EL.nutritionForElement(key, status, p.patient, { ctx, vegOnly, organSlug });
          answers++;
          const where = `${key}/${status}, ${p.label}, ${c.label}${vegOnly ? ", Veg only" : ""}`;
          check("an answer for every status", !!fix, where);
          if (!fix) continue;
          const texts = shownTexts(fix);
          const all = texts.join(" | ");
          const eatNames = fix.eat.map((f) => f.name).join(" | ");

          // A4, A10, D5: no old empty-list string, no long dash, no supplement amount, anywhere.
          check("A4 no old empty-list string", !OLD_STRINGS.test(all), where);
          check("A10 no long dash in shown text", !LONG_DASH.test(all), where);
          check("D5 no supplement amount", !SUPPLEMENT_AMOUNT.test(all.replace(/mg\/dL/gi, "")), `${where}: ${all.match(SUPPLEMENT_AMOUNT)?.[0]}`);
          if (!isOut(status)) continue;

          // A1: at least 1 food; under 6 months exactly the milk item; from 6 months at least 3 (2 with Veg only, or the veg note).
          check("A1 at least one food", fix.eat.length >= 1, where);
          if (months !== null && months < 6) {
            check("A1 under 6 months: only breast milk or formula", fix.eat.length === 1 && fix.eat[0]!.id === MILK_ID, `${where}: ${eatNames}`);
          } else if (vegOnly) {
            check("A1 Veg only: at least 2 foods or the veg note", fix.eat.length >= 2 || !!fix.vegNote, `${where}: ${eatNames}`);
          } else {
            check("A1 at least 3 foods from 6 months", fix.eat.length >= 3, `${where}: ${eatNames}`);
          }
          // A2: one plain help level with known sources.
          const help = fix.help as HelpInfo | null;
          check("A2 one help level of the four", !!help && help.level in KB.HELP_LEVEL_TEXT, where);
          check(
            "A2 help sources known",
            !!help && help.sourceRefs.length > 0 && help.sourceRefs.every((s) => s in KB.SOURCES),
            `${where}: ${help?.sourceRefs.join(",")}`
          );
          check("A2 help wording is the label or the entry's own words", !!help && (help.text === undefined || /^Diet (has little effect|can help)/.test(help.text)), where);
          // A3: at most one doctor line (one field), none for "not a concern".
          check("A3 no doctor line on 'not a concern'", !(help?.level === "not-a-concern" && fix.doctor), where);
          // A5: support wording never claims a cure.
          if (KB.isSupportOnly(help)) {
            check("A5 supportOnly set for little effect and not a concern", fix.supportOnly === true, where);
            check("A5 no cure words in why or note", !CURE_WORDS.test(`${fix.why} ${fix.note ?? ""}`), `${where}: ${(fix.why + " " + (fix.note ?? "")).match(CURE_WORDS)?.[0]}`);
          }
          // A7: Veg only hides egg and non-veg foods and says how many.
          if (vegOnly) check("A7 Veg only shows vegetarian foods only", fix.eat.every((f) => (f.diet ?? "veg") === "veg"), `${where}: ${eatNames}`);
          // Herbs are never a meal (no herbal preparation as a food).
          check("no herbal preparation as a food", !fix.eat.some((f) => HERBAL.test(f.name) || f.tags?.includes("herbal")), `${where}: ${eatNames}`);

          // A6: children by age.
          if (child && months !== null) {
            for (const f of fix.eat) for (const b of banned(f.name, months, "eat")) check("A6 child: nothing below its age (eat)", false, `${where}: "${f.name}" (${b.label})`);
            for (const f of fix.goEasy) {
              if (/never before 1 year|choking risk/i.test(f.why)) continue; // the baby lists name honey and whole nuts as warnings
              for (const b of banned(f.name, months, "goEasy")) check("A6 child: nothing below its age (go easy)", false, `${where}: "${f.name}" (${b.label})`);
            }
            const amount = texts.find((t) => CHILD_AMOUNT.test(t));
            check("A6 child: no food or supplement amount, weight-loss percentage or grams per kg", !amount, `${where}: "${amount}"`);
            for (const t of [fix.note, fix.sharedNote].filter(Boolean) as string[]) check("A6 child: no herbal preparation in a note", !HERBAL.test(t), `${where}: ${t}`);
            if (months >= 6 && months < 60) check("A6 child under 5: the choking note", /choking/i.test(fix.ageNote ?? ""), where);
          }
          if (child && ((key === "ldl" && fix.direction === "high") || (key === "triglycerides" && fix.direction === "high") || (key === "hemoglobin" && fix.direction === "low"))) {
            check("A6 child: the pediatrician doctor line (LDL, triglycerides, hemoglobin)", /pediatrician/i.test(fix.doctor?.text ?? ""), `${where}: ${fix.doctor?.text}`);
          }
          // D12: adults get the ADA 15-15 first aid; a child gets the pediatrician line and no amount.
          if (key === "fasting-glucose" && fix.direction === "low" && !(months !== null && months < 6)) {
            if (child) check("D12 child low sugar: pediatrician, urgent, no amount", /pediatrician/i.test(fix.doctor?.text ?? "") && fix.doctor?.urgency === "urgent" && !/\b15 g\b/.test(all), where);
            else if (!vegOnly) check("D12 adult low sugar: the 15 g fast-acting first aid", /15 g of fast-acting sugar/i.test(eatNames), where);
          }

          // A12: a man never sees female-only text, a woman never male-only text, in the hormones and folate.
          const sexScoped = HORMONES.includes(key) || (key === "folate" && fix.direction === "low") || key === "beta-hcg";
          if (sexScoped && p.patient?.sex === "M") check("A12 a man: no female-only text", !FEMALE_ONLY.test(all), `${where}: ${all.match(FEMALE_ONLY)?.[0]}`);
          if (sexScoped && p.patient?.sex === "F" && !p.patient.pregnant) check("A12 a woman: no male-only text", !MALE_ONLY.test(all), `${where}: ${all.match(MALE_ONLY)?.[0]}`);
          if (HORMONES.includes(key) && !p.patient?.sex && !c.rows.some((r) => SEMEN_KEY.test(r.key))) {
            check("A12 no sex printed: the sex-neutral version", !fix.variants.includes("male") && !fix.variants.includes("female"), where);
          }

          // Pregnancy (D2, FDA_FISH): no liver, herbal or alcohol food; fish carries the FDA note.
          if (p.patient?.pregnant) {
            check("pregnancy: no liver, herbal or alcohol item", !fix.eat.some((f) => f.tags?.includes("liver") || f.tags?.includes("herbal") || /alcohol/i.test(f.name)), `${where}: ${eatNames}`);
            check(
              "pregnancy: fish items carry the low-mercury note",
              fix.eat.filter((f) => f.tags?.includes("fish")).every((f) => (f.contextNotes ?? []).some((n) => /low-mercury/i.test(n))),
              where
            );
          }

          // Report contexts (DESIGN steps 6 to 12, decisions D3 and D4).
          if (ctx.potassiumLimit) {
            check("D4 potassium: no concentrated-potassium food", !fix.eat.some((f) => f.tags?.includes("kHigh")) && !fix.eat.some((f) => K_FOOD.test(f.name)), `${where}: ${eatNames}`);
          }
          if (ctx.phosphorusHigh) {
            check("phosphorus high: every phosphorus-rich food carries the note", fix.eat.filter((f) => f.tags?.includes("pRich")).every((f) => (f.contextNotes ?? []).some((n) => /phosphorus/i.test(n))), where);
          }
          if (ctx.sodiumLow) check("D4 sodium low: no water-pushing item", !fix.eat.some((f) => f.tags?.includes("fluidPush")), `${where}: ${eatNames}`);
          if (ctx.fluidLimit) {
            check("D4 fluid limit: no 'plain water through the day'", !fix.eat.some((f) => f.tags?.includes("fluidPush")), `${where}: ${eatNames}`);
            if (!ctx.sodiumLow && fix.leftOut.some((l) => l.reason === "fluid-limit")) {
              check("D4 fluid limit: water shown as the doctor advises", /water as (your doctor|the pediatrician) advises/i.test(eatNames), `${where}: ${eatNames}`);
            }
          }
          // Under 6 months the answer is milk only and the pediatrician decides (step 3), so no list line.
          if (ctx.kidney && !(months !== null && months < 6)) check("D4 weak kidneys: the KDIGO line", fix.warnings.some((w) => /kidney results need care/i.test(w)), where);
          if (ctx.ironHigh && fix.eat.some((f) => f.tags?.includes("ironBoost") || f.tags?.includes("vitCWithMeal"))) {
            check("D3 high iron stores: iron foods kept, with the warning line", fix.warnings.includes(CX.IRON_HIGH_LINE), where);
          }
          if (ctx.warfarin) {
            check("warfarin: every vitamin K food carries the keep-steady note", fix.eat.filter((f) => f.tags?.includes("vitK")).every((f) => (f.contextNotes ?? []).some((n) => /warfarin/i.test(n))), where);
          }
          if (ctx.diabetes) check("diabetes: no added sugar except the first-aid step", !fix.eat.some((f) => f.tags?.includes("addedSugar") && f.role !== "action"), `${where}: ${eatNames}`);
          for (const f of fix.eat) {
            if (!ctx.limitIds.includes(f.id) || f.role === "action") continue;
            const keys = ctx.limitKeys[f.id] ?? [];
            check("clash: no food another result limits", keys.length > 0 && keys.every((k) => k === key), `${where}: ${f.name}`);
          }
          if ((key === "non-motile" || key === "non-progressive-motility") && fix.direction === "high" && ctx.motilityNormal && !(months !== null && months < 6)) {
            check("normal motility: not a concern, no doctor line", help?.level === "not-a-concern" && !fix.doctor, where);
          }
        }
      }
    }
  }
}
console.log(`   ${answers} answers in ${((Date.now() - started) / 1000).toFixed(1)} s`);

/* ── 2) every key-direction with an entry resolves to its own entry ── */
console.log("\n2) entries: no key-direction falls back to the unknown-key answer");
{
  const UNKNOWN = /not in this app's food guide yet|no advice written for/i;
  // Every key the analyzer can emit today (organ panels and reference ranges) has content of its own
  // in both directions; a key added later without content fails here until its entry is written.
  for (const key of new Set([...PANEL_KEYS, "sperm-vitality", ...RANGE_KEYS])) {
    for (const dir of ["low", "high"] as const) {
      check("every key the analyzer can emit has its own entry, both directions", !!EL.ELEMENT_FIX[key]?.[dir], `${key}/${dir}`);
    }
  }
  for (const [key, set] of Object.entries(EL.ELEMENT_FIX)) {
    for (const dir of ["low", "high"] as const) {
      if (!set[dir]) continue;
      const fix = EL.nutritionForElement(key, dir);
      check("an entry resolves to itself, not the unknown-key answer", !!fix && !UNKNOWN.test(fix.why), `${key}/${dir}`);
    }
  }
  const E01: Array<[string, "low" | "high"]> = [
    ["chloride", "low"], ["chloride", "high"], ["bicarbonate", "low"], ["bicarbonate", "high"], ["troponin", "high"], ["bnp", "high"],
    ["neutrophils", "low"], ["neutrophils", "high"], ["lymphocytes", "low"], ["lymphocytes", "high"], ["monocytes", "high"], ["basophils", "high"],
    ["pt-inr", "high"], ["pt-inr", "low"], ["aptt", "high"], ["fibrinogen", "high"], ["procalcitonin", "high"], ["semen-round-cells", "high"],
    ["semen-ph", "high"], ["semen-ph", "low"]
  ];
  for (const [k, d] of E01) {
    const fix = EL.nutritionForElement(k, d);
    check("E01 the 20 results that showed 0 foods: at least 3 foods and one doctor line", (fix?.eat.length ?? 0) >= 3 && !!fix?.doctor, `${k}/${d}`);
  }
  const future = EL.nutritionForElement("not-a-key-yet", "high", null, { organSlug: "liver" });
  check("a future key: everyday foods for the body system, help 'little effect'", !!future && future.eat.length >= 3 && future.help?.level === "little-effect" && /liver/.test(future.why), future?.why);
  // A key with an entry for one direction only (if any is left): the other direction is worded honestly.
  const oneSided = Object.entries(EL.ELEMENT_FIX).find(([, s]) => !s.low !== !s.high);
  if (oneSided) {
    const dir = oneSided[1].low ? "high" : "low";
    const otherDir = EL.nutritionForElement(oneSided[0], dir);
    check("a direction with no entry: everyday foods, honest wording", !!otherDir && otherDir.eat.length >= 3 && new RegExp(`no advice written for a ${dir} value`).test(otherDir.why), `${oneSided[0]}/${dir}: ${otherDir?.why}`);
  }
}

/* ── 3) the versions (DESIGN 4.2) ── */
console.log("\n3) versions: sex, pregnancy, normal body changes, normal motility, children");
{
  const NORMAL_CHANGE = /it can be a normal change/;
  for (const [k, d] of [["estradiol", "high"], ["estradiol", "low"], ["progesterone", "high"], ["progesterone", "low"], ["lh", "high"], ["fsh", "high"]] as const) {
    check("normal-change wording (no sex printed and a woman)", NORMAL_CHANGE.test(EL.nutritionForElement(k, d)?.help?.text ?? "") && NORMAL_CHANGE.test(EL.nutritionForElement(k, d, { sex: "F", age: 30 })?.help?.text ?? ""), `${k}/${d}`);
    check("a man's version has no cycle wording", !NORMAL_CHANGE.test(EL.nutritionForElement(k, d, { sex: "M", age: 30 })?.help?.text ?? ""), `${k}/${d}`);
  }
  const alp = EL.nutritionForElement("alp", "high", { age: 30 });
  check("ALP high: normally high in growing children and in pregnancy", /growing children and in pregnancy/.test(alp?.help?.text ?? ""), alp?.help?.text);
  check("ALP high in a child: not a concern, no doctor line", EL.nutritionForElement("alp", "high", { age: 10 })?.help?.level === "not-a-concern" && !EL.nutritionForElement("alp", "high", { age: 10 })?.doctor);
  check("ALP high in pregnancy: not a concern", EL.nutritionForElement("alp", "high", { age: 28, sex: "F", pregnant: true })?.help?.level === "not-a-concern");
  check("semen volume low: the sample collection wording", /how the sample was collected/.test(EL.nutritionForElement("semen-volume", "low")?.help?.text ?? ""));
  check("semen pH high: the testing delay wording (DESIGN 5.3)", /a delay before testing can raise it/.test(EL.nutritionForElement("semen-ph", "high")?.help?.text ?? ""));
  for (const k of ["progesterone", "beta-hcg"]) {
    const preg = EL.nutritionForElement(k, "high", { age: 28, sex: "F", pregnant: true, trimester: 1 });
    check("pregnancy: progesterone and beta-hCG high are normal, no doctor line, no pregnancy-test line", preg?.help?.level === "not-a-concern" && !preg.doctor && !/pregnancy test|could i be pregnant/i.test(JSON.stringify(preg)), k);
  }
  const folateMan = EL.nutritionForElement("folate", "low", { sex: "M", age: 30 });
  check("folate low for a man: no 'if you could become pregnant' line", !!folateMan && !/pregnan/i.test(JSON.stringify(folateMan)));
  const testoF = EL.nutritionForElement("testosterone", "low", { sex: "F", age: 30 });
  check("a woman's low testosterone: not a concern, no doctor line", testoF?.help?.level === "not-a-concern" && !testoF.doctor);
  const semenOnly = CX.nutritionContextFor([{ key: "sperm-concentration", status: "low" }], { age: 30 });
  check("a semen analysis with no sex printed reads as male", semenOnly.sex === "M");
  const hormoneOnSemen = EL.nutritionForElement("fsh", "high", { age: 30 }, { ctx: CX.nutritionContextFor([{ key: "sperm-concentration", status: "low" }, { key: "fsh", status: "high" }], { age: 30 }) });
  check("the user's semen report: hormones get the male version", hormoneOnSemen?.variants.includes("male") === true);
  const hbPreg = EL.nutritionForElement("hemoglobin", "low", { age: 28, sex: "F", pregnant: true, trimester: 3 });
  check("D2 pregnancy with low hemoglobin: liver left out, chicken, fish or lean meat kept", !!hbPreg && !hbPreg.eat.some((f) => f.tags?.includes("liver")) && hbPreg.eat.some((f) => f.id === "chicken-fish-or-lean-meat"));
  const hbAdult = EL.nutritionForElement("hemoglobin", "low", { age: 30 });
  check("an adult with low hemoglobin: the liver item from the evidence (D2 keeps it outside pregnancy)", !!hbAdult?.eat.some((f) => f.id === "liver-small-portion"));
  const baby = EL.nutritionForElement("hemoglobin", "low", { ageDays: 274 });
  check("a 9-month-old with low hemoglobin: liver and meat mashed or minced", !!baby && /mash/i.test(baby.eat.find((f) => f.id === "liver-small-portion")?.howToEat ?? "") && /mash|minced finely/i.test(baby.eat.find((f) => f.id === "chicken-fish-or-lean-meat")?.howToEat ?? ""));
  const warf = CX.nutritionContextFor([{ key: "pt-inr", status: "normal" }]);
  check("warfarin with PT/INR in range: one report-level note", CX.reportNutritionNotes(warf).length === 1 && /warfarin/i.test(CX.reportNutritionNotes(warf)[0] ?? ""));
  const pregCtx = CX.nutritionContextFor([], { age: 28, sex: "F", pregnant: true });
  check("pregnancy: one report-level note, with no amount", CX.reportNutritionNotes(pregCtx).length === 1 && !SUPPLEMENT_AMOUNT.test(CX.reportNutritionNotes(pregCtx)[0] ?? ""));
}

/* ── 4) the reproductive group follows the sex (A12) ── */
console.log("\n4) the reproductive group's foods and notes follow the sex (A12)");
{
  const repro = (keys: string[], status: "low" | "high") => keys.map((key) => ({ key, elementKey: key, name: key, status }));
  const hormones = HORMONES.flatMap((k) => [k]);
  const semen = [...PANEL_KEYS.filter((k) => SEMEN_KEY.test(k)), "sperm-vitality"];
  for (const status of ["low", "high"] as const) {
    for (const months of [180, 360]) {
      const man = KB.buildOrganPlan([...repro(hormones, status), ...repro(semen, status), { key: "beta-hcg", status: "high" }], "reproductive", { age: months / 12, sex: "M" });
      const manText = JSON.stringify([man.eat.map((f) => [f.name, f.why, f.howToEat]), man.goEasy.map((f) => [f.name, f.why]), man.note, man.results?.map((r) => KB.helpText(r.help))]);
      check("A12 a man's reproductive group: no female-only text", !FEMALE_ONLY.test(manText), `${status}, ${months} months: ${manText.match(FEMALE_ONLY)?.[0]}`);
      const woman = KB.buildOrganPlan([...repro(hormones, status), { key: "beta-hcg", status: "high" }], "reproductive", { age: months / 12, sex: "F" });
      const womanText = JSON.stringify([woman.eat.map((f) => [f.name, f.why, f.howToEat]), woman.goEasy.map((f) => [f.name, f.why]), woman.note, woman.results?.map((r) => KB.helpText(r.help))]);
      check("A12 a woman's reproductive group: no male-only text", !MALE_ONLY.test(womanText), `${status}, ${months} months: ${womanText.match(MALE_ONLY)?.[0]}`);
    }
  }
  const newborn = KB.buildOrganPlan(repro(["hemoglobin"], "low"), "blood", { ageDays: 20 });
  check("group plan under 6 months: exactly the milk item, never topped up", newborn.eat.length === 1 && newborn.eat[0]!.id === MILK_ID);
  const eight = KB.buildOrganPlan(repro(["hemoglobin"], "low"), "blood", { ageDays: 243 });
  check("group plan at 8 months: no whole nuts, honey, juice or coconut water", eight.eat.length >= 4 && !eight.eat.some((f) => banned(f.name, 8, "eat").length > 0), eight.eat.map((f) => f.name).join(" | "));
  const vegGroup = KB.buildOrganPlan(repro(["hemoglobin", "ferritin"], "low"), "blood", { age: 30 }, { vegOnly: true });
  check("group plan with Veg only: no egg or non-veg food, top-up included", vegGroup.eat.every((f) => (f.diet ?? "veg") === "veg") && vegGroup.eat.length >= 4);
  const pregGroup = KB.buildOrganPlan(repro(["hemoglobin"], "low"), "blood", { age: 28, sex: "F", pregnant: true, trimester: 3 });
  check("group plan in pregnancy: no liver item", !pregGroup.eat.some((f) => f.tags?.includes("liver")));
}

/* ── 5) the data: every food carries what the pipeline and the page read ── */
console.log("\n5) data: ids, roles, sources, tags, child rules, search terms, diet, no herbs, no doses");
type Listed = { list: string; side: "eat" | "goEasy"; f: FoodItem };
const LISTED: Listed[] = [];
for (const [name, value] of Object.entries(BN)) {
  if (!Array.isArray(value)) continue;
  for (const f of value as FoodItem[]) if (f && typeof f === "object" && "name" in f) LISTED.push({ list: name, side: /GOEASY/.test(name) ? "goEasy" : "eat", f });
}
for (const [k, f] of Object.entries(BN.GE)) LISTED.push({ list: `GE.${k}`, side: "goEasy", f: f as FoodItem });
for (const [name, entry] of [["MILK_ONLY", BN.MILK_ONLY], ["FIRST_FOODS", BN.FIRST_FOODS]] as const) {
  for (const f of entry.eat) LISTED.push({ list: `${name}.eat`, side: "eat", f });
  for (const f of entry.goEasy) LISTED.push({ list: `${name}.goEasy`, side: "goEasy", f });
}
const allFixes: Array<{ where: string; fix: Partial<ElementFix> }> = [];
for (const [key, set] of Object.entries(EL.ELEMENT_FIX)) {
  for (const [dir, fix] of Object.entries(set)) {
    if (!fix) continue;
    allFixes.push({ where: `${key}/${dir}`, fix });
    for (const [variant, patch] of Object.entries(fix.variants ?? {})) allFixes.push({ where: `${key}/${dir} (${variant})`, fix: patch as Partial<ElementFix> });
  }
}
for (const { where, fix } of allFixes) {
  for (const f of fix.eat ?? []) LISTED.push({ list: where, side: "eat", f });
  for (const f of fix.goEasy ?? []) LISTED.push({ list: where, side: "goEasy", f });
}
{
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}]/u;
  const NONVEG_NAME = /\b(fish|seafood|meat|chicken|mutton|liver|prawn|sardine|mackerel)\b/i;
  const ROLES = new Set(["main", "breakfast", "snack", "drink", "habit", "action"]);
  const MIXED_K_OK = new Set(["raisins-almonds-and-sesame-seeds", "tomato-potato-and-sweet-potato"]);
  // Review 2026-10-24: green leafy vegetables and guava are potassium-rich too (USDA FoodData Central), so an
  // item that names them as its main food carries kHigh and leaves the list under a potassium limit.
  const K_REVIEW = /\b(green leafy|leafy greens|including greens|guava)\b/i;
  const K_WORDS = /\b(sweet potato|potato|banana|orange|mosambi|coconut water|juice|dried fruit|raisins?|dates|tomato|and|or|other|citrus|fruit|adults)\b|[,()]/gi;
  for (const { list, side, f } of LISTED) {
    const at = `${list}: ${f.name}`;
    check("every food has an id, an emoji, a group and a source", !!f.id && EMOJI.test(f.emoji) && !!f.group && f.sourceRefs.length > 0, at);
    check("A10 every source id has a label", f.sourceRefs.every((s) => s in KB.SOURCES), `${at}: ${f.sourceRefs.join(",")}`);
    check("no herbal preparation in any list item name", !HERBAL.test(f.name), at);
    check("no long dash in any food text", !LONG_DASH.test(JSON.stringify(f)), at);
    check("D5 no supplement amount in any food text", !SUPPLEMENT_AMOUNT.test(JSON.stringify(f).replace(/mg\/dL/gi, "")), at);
    if (f.traditionalUse) check("D8 a traditional-use line cites a classical book", f.traditionalUse.sourceRefs.every((s) => KB.SOURCES[s]?.status === "classical"), at);
    if (side === "goEasy") continue;
    check("every eat item has a meal role", !!f.role && ROLES.has(f.role), at);
    if (f.role === "habit" || f.role === "action") check("habit and action items have no search terms", !f.searchTerms, at);
    for (const t of f.searchTerms ?? []) check("search terms are single words found in the name or how", /^[a-z]+$/i.test(t) && `${f.name} ${f.howToEat ?? ""}`.toLowerCase().includes(t.toLowerCase()), `${at}: ${t}`);
    if (NONVEG_NAME.test(f.name)) check("meat and fish names are non-veg", (f.diet ?? "veg") === "nonveg", at);
    if (/\beggs?\b/i.test(f.name) && !NONVEG_NAME.test(f.name)) check("egg names are egg", (f.diet ?? "veg") === "egg", at);
    if (K_FOOD.test(f.name)) check("a concentrated-potassium food carries kHigh", !!f.tags?.includes("kHigh"), at);
    if (f.tags?.includes("kHigh") && f.name.replace(K_WORDS, " ").trim().length > 0) {
      check("only the listed mixed items and the review's greens and guava carry kHigh beside other foods", MIXED_K_OK.has(f.id) || K_REVIEW.test(f.name), at);
    }
    if (f.tags?.includes("liver")) check("D2 the liver item is hidden in pregnancy", f.pregnancy?.action === "hide", at);
  }
  // Every source id: a label; a URL unless it is clinical reasoning, a classical book or a general reference.
  for (const [id, meta] of Object.entries(KB.SOURCES)) {
    check("A10 every source has a label, and a URL unless clinical, classical or general", !!meta.label && (!!meta.url || ["clinical", "classical", "general"].includes(meta.status)), id);
  }
  check("D9 clinical reasoning is labelled as such", KB.SOURCE_LABELS.CLINICAL === "Clinical reasoning, not yet checked against a guideline" && KB.isClinicalOnly(["CLINICAL"]));
  for (const { where, fix } of allFixes) {
    const text = JSON.stringify(fix);
    check("no long dash in any entry", !LONG_DASH.test(text), where);
    check("D5 no supplement amount in any entry", !SUPPLEMENT_AMOUNT.test(text.replace(/mg\/dL/gi, "")), `${where}: ${text.match(SUPPLEMENT_AMOUNT)?.[0]}`);
    if (fix.help && KB.isSupportOnly(fix.help)) check("A5 no cure words in a 'little effect' entry", !CURE_WORDS.test(`${fix.why ?? ""} ${fix.note ?? ""}`), where);
    for (const s of [...(fix.help?.sourceRefs ?? []), ...(fix.noteSources ?? [])]) check("A10 entry source ids have labels", s in KB.SOURCES, `${where}: ${s}`);
  }
}

/* ── 6) the analyzer's howToFix lines: the reviewed table and the split (DESIGN 2 and 7) ── */
console.log("\n6) splitHowToFix and the hand-reviewed table");
{
  const fs = await import("node:fs");
  const table = JSON.parse(fs.readFileSync(new URL("./fixtures/howtofix-kinds.json", import.meta.url), "utf8")) as {
    lines: Array<{ line: string; kind: string; careText?: string }>;
  };
  // A mixed line the analyzer now writes as its care text is a medical step, as nutrition-context.ts reads it.
  const byLine = new Map(
    table.lines.flatMap((l) => [[CX.normalizeHowToFixLine(l.line), l.kind], ...(l.careText ? [[CX.normalizeHowToFixLine(l.careText), "medical"]] : [])] as Array<[string, string]>)
  );
  for (const [key, entry] of panel) {
    for (const line of (entry as { fixes?: string[] }).fixes ?? []) {
      check("every organ-panel fix line is in the reviewed table", byLine.has(CX.normalizeHowToFixLine(line)), `${key}: ${line}`);
      if (byLine.has(CX.normalizeHowToFixLine(line))) check("howToFixKind returns the table's kind", CX.howToFixKind(line) === byLine.get(CX.normalizeHowToFixLine(line)), `${key}: ${line}`);
    }
  }
  const lows = table.lines.filter((l) => /^Low blood sugar needs prompt medical advice/.test(l.line));
  check("the low-sugar first-aid lines are care steps", lows.length >= 1 && lows.every((l) => CX.splitHowToFix([l.line]).care.length === 1));
  check(
    "a line not in the table goes through the rule",
    CX.howToFixKind("Drink coconut water daily") === "drink" && CX.howToFixKind("See your cardiologist this week") === "medical" && CX.howToFixKind("Eat more ragi") === "food"
  );
}

/* ── summary ── */
let failed = 0;
for (const [name, list] of problems) {
  const n = counts.get(name) ?? 0;
  if (list.length === 0) console.log(`  ok    ${name} (${n})`);
  else {
    failed++;
    console.log(`  FAIL  ${name}: ${list.length} of ${n}\n          ${[...new Set(list)].slice(0, 5).join("\n          ")}`);
  }
}
console.log(failed === 0 ? "\n✓ all nutrition coverage checks passed" : `\n✗ ${failed} nutrition coverage check(s) failed`);
process.exit(failed ? 1 : 0);
