/**
 * The report context and the safety pipeline every food list passes (DESIGN sections 2 and 3).
 *
 * nutritionContextFor reads one report once (age, pregnancy, sex, kidneys, potassium, phosphorus,
 * sodium, fluid limits, iron stores, warfarin, diabetes, semen motility and the go-easy limits of
 * every out-of-range result) and every surface passes that same context to nutritionForElement,
 * buildOrganPlan and nutritionForReport. applyContext runs steps 2 to 14 of the pipeline on one
 * result: variants, children, pregnancy, cross-result clashes, potassium, kidney and phosphorus
 * notes, fluids, iron, warfarin, diabetes, Veg only and the top-up that keeps every list filled.
 * Nothing is removed silently: every removal is a `leftOut` line with its plain reason.
 *
 * Import note: nutrition-context and nutrition-elements import each other (the context needs each
 * result's go-easy limits; the elements need the pipeline). Neither file uses the other's exports
 * at module top level, only inside functions, so either can load first. Keep it that way.
 */
import type { AgeBand, ReportPatient } from "./types";
import type { FoodItem, HelpLevel, NutritionEntry } from "./nutrition-kb";
import type { ElementFix, FixVariant, LeftOut, ResolvedElementFix, ResolvedFood } from "./nutrition-elements";
import { pickEntry } from "./nutrition-elements";
import {
  MILK_ONLY,
  FIRST_FOODS,
  FIRST_FOODS_NOTE,
  CHOKING_NOTE,
  CHILD_PORTION_NOTE,
  WATER_AS_ADVISED,
  HOME_COOKED,
  organSupportFor
} from "./nutrition-bundles";

/* ── age rules (moved here from nutrition-kb.ts, which re-exports them) ─────
 * One rule set for every diet surface. A rule hides a food, by name, below an age: "both" hides
 * it from the eat and the limit lists, "eat" only from the eat list (a child may still be told to
 * go easy on salt). It is the safety net behind each food's own `kids` rules (step 4).
 *   WHO: breast milk or infant formula only to 6 months; from 6 months soft, iron-rich first
 *        foods with no added salt, sugar or honey (WHO 2023 guideline on complementary feeding).
 *   AAP: no honey before 1 year (infant botulism); whole nuts are a choking risk under 5;
 *        caffeine is not for young children.
 *   Alcohol, tobacco and herbal preparations never appear under 18. */
export const ADULT_MONTHS = 216;

export type AgeRule = { label: string; pattern: RegExp; hiddenUnderMonths: number; side: "both" | "eat" };

const WHOLE_NUT = /\b(nuts?|almonds?|walnuts?|cashews?|peanuts?|pistachios?)\b/i;
const GROUND_NUT = /\b(butter|ground|powder|paste)\b/i;
export const HERBAL_PREPARATION =
  /ashwagandha|shatavari|kaunch|mucuna|safed musli|brahmi|shankhpushpi|arjuna|chyawanprash|leaf juice/i;

export const AGE_RULES: readonly AgeRule[] = [
  { label: "honey", pattern: /\bhoney\b/i, hiddenUnderMonths: 12, side: "both" },
  { label: "whole nuts", pattern: WHOLE_NUT, hiddenUnderMonths: 60, side: "both" },
  { label: "tea or coffee", pattern: /\b(tea|coffee|caffeine)\b/i, hiddenUnderMonths: 144, side: "both" },
  { label: "alcohol or tobacco", pattern: /\b(alcohol|beer|wine|tobacco)\b/i, hiddenUnderMonths: ADULT_MONTHS, side: "both" },
  { label: "herbal preparation", pattern: HERBAL_PREPARATION, hiddenUnderMonths: ADULT_MONTHS, side: "both" },
  { label: "added salt or jaggery", pattern: /\b(salt|jaggery)\b/i, hiddenUnderMonths: 12, side: "eat" },
  // Liver is not gated: well cooked and mashed, it is an iron-rich first food from 6 months (WHO 2023).
  // Cow's milk is not a main drink before 1 year (curd and milk in cooking are fine).
  { label: "milk drink", pattern: /\b(turmeric|warm|fortified)\s+milk\b/i, hiddenUnderMonths: 12, side: "eat" },
  // No herbal drinks for a baby: only breast milk or formula, and water from 6 months.
  { label: "herbal infusion", pattern: /\btulsi\b/i, hiddenUnderMonths: 12, side: "both" },
  // Never offered as a food to a child (DESIGN step 4); a limit may still name smoke.
  { label: "smoking or vaping", pattern: /\b(smok\w*|vap\w*|bidi)\b/i, hiddenUnderMonths: ADULT_MONTHS, side: "eat" },
  { label: "juice or coconut water", pattern: /\bcoconut water\b|(?<!not )\bjuice\b/i, hiddenUnderMonths: 12, side: "eat" }
];

/** True when the rule matches this text (ground nuts and nut butters are the safe way to give nuts). */
export function ageRuleHits(rule: AgeRule, text: string): boolean {
  if (!rule.pattern.test(text)) return false;
  if (rule.pattern === WHOLE_NUT && GROUND_NUT.test(text)) return false;
  return true;
}

/**
 * Text that does not fit a child: steam inhalation (scald risk), a food or supplement amount, a
 * weight-loss percentage or a grams-per-kilogram protein limit. A lab threshold (126 mg/dL, 8 g/dL)
 * applies to children too and is allowed.
 */
const ADULT_ONLY_TEXT =
  /\bsteam\b|\b\d+(?:\.\d+)?\s*(?:g|mg|mcg|µg|iu|ml|kcal)\b(?!\s*\/\s*(?:dl|l)\b)|\d\s*g\/day|percent of (?:your )?body weight|\bg per kg\b/i;

const BAND_FLOOR_MONTHS: Record<AgeBand, number> = {
  newborn: 0,
  infant: 1,
  toddler: 12,
  child: 36,
  adolescent: 120,
  adult: ADULT_MONTHS
};

/**
 * Age in months from the report header: days when printed, else years, else the lower edge of
 * the age band (the safer side). Null when the report shows no age.
 */
export function ageMonthsOf(patient?: ReportPatient | null): number | null {
  if (!patient) return null;
  const { ageDays, age, ageBand } = patient;
  if (typeof ageDays === "number" && Number.isFinite(ageDays) && ageDays >= 0) return ageDays / 30.4375;
  if (typeof age === "number" && Number.isFinite(age) && age >= 0) return age * 12;
  if (ageBand && ageBand in BAND_FLOOR_MONTHS) return BAND_FLOOR_MONTHS[ageBand];
  return null;
}

/** Drop the foods a child of this age should not be offered. Adults and unknown ages pass through. */
export function foodsForAge(items: FoodItem[], months: number | null, side: "eat" | "goEasy"): FoodItem[] {
  if (months === null || months >= ADULT_MONTHS) return items;
  return items.filter(
    (f) => !AGE_RULES.some((r) => months < r.hiddenUnderMonths && (r.side === "both" || side === "eat") && ageRuleHits(r, f.name))
  );
}

/** Keep a note only when nothing in it is off limits for this age. */
export function noteForAge(note: string | undefined, months: number | null): string | undefined {
  if (!note || months === null || months >= ADULT_MONTHS) return note;
  if (ADULT_ONLY_TEXT.test(note)) return undefined;
  const blocked = AGE_RULES.some((r) => r.side === "both" && months < r.hiddenUnderMonths && ageRuleHits(r, note));
  return blocked ? undefined : note;
}

/** A note filtered sentence by sentence, so one adult sentence does not hide the rest (DESIGN step 4). */
function sentencesForAge(note: string | undefined, months: number | null): string | undefined {
  if (!note || months === null || months >= ADULT_MONTHS) return note;
  const kept = note.split(/(?<=[.!?])\s+(?=[A-Z])/).filter((s) => noteForAge(s, months) !== undefined);
  return kept.length ? kept.join(" ") : undefined;
}

/**
 * A sentence that advises weight loss (a percentage of body weight, "weight loss helps"). In
 * pregnancy it is left out: weight loss is not advised in pregnancy (ADA Standards of Care,
 * section 15; review 2026-10-24).
 */
const WEIGHT_LOSS_ADVICE = /percent of (?:your )?body weight|\bweight loss (?:helps|if)\b|\blos(?:e|ing) extra weight\b|\baim to lose\b/i;

/** A note filtered sentence by sentence for a pregnancy: no weight-loss advice. */
function sentencesForPregnancy(note: string | undefined, pregnant: boolean): string | undefined {
  if (!note || !pregnant) return note;
  const kept = note.split(/(?<=[.!?])\s+(?=[A-Z])/).filter((s) => !WEIGHT_LOSS_ADVICE.test(s));
  return kept.length ? kept.join(" ") : undefined;
}

/** The notes every list for a child carries (organ and disease plans through entryForAge). */
export function childNotes(months: number | null): string[] {
  if (months === null || months >= ADULT_MONTHS) return [];
  const out: string[] = [];
  if (months < 12) out.push(FIRST_FOODS_NOTE);
  if (months < 60) out.push(CHOKING_NOTE);
  out.push(CHILD_PORTION_NOTE);
  return out;
}

/** The one note for a child's age band (DESIGN 6.4); undefined for an adult or an unknown age. */
export function ageNoteFor(months: number | null): string | undefined {
  if (months === null || months >= ADULT_MONTHS) return undefined;
  if (months < 6) return MILK_ONLY.note;
  if (months < 12) return `${FIRST_FOODS_NOTE} No juice or coconut water before 1 year. ${CHOKING_NOTE}`;
  if (months < 60) return `${CHOKING_NOTE} No tea or coffee for young children. ${CHILD_PORTION_NOTE}`;
  if (months < 144) return `No tea, coffee or herbal preparations for children. ${CHILD_PORTION_NOTE}`;
  return `No herbal preparations, alcohol or tobacco for teenagers. ${CHILD_PORTION_NOTE}`;
}

/* ── the report context ───────────────────────────────────────────────────── */
/** One row of a report as the context reads it: an analysis row or an organ element. */
export type NutritionContextRow = {
  elementKey?: string;
  key?: string;
  elementName?: string;
  name?: string;
  status: string;
  measuredValue?: number;
};

export type NutritionContext = {
  /** Age in months; null when the report shows no age. */
  months: number | null;
  pregnant: boolean;
  trimester?: 1 | 2 | 3;
  /** The printed sex; else "M" when the report has a semen analysis; else "F" when a pregnancy is stated; else null. */
  sex: "M" | "F" | null;
  /** eGFR low, creatinine high or potassium high on the same report (KDIGO 2024 trigger). */
  kidney: boolean;
  potassiumHigh: boolean;
  /** Decision D4: potassium high, or eGFR low with potassium near the top of its range. Hides concentrated-potassium foods. */
  potassiumLimit: boolean;
  phosphorusHigh: boolean;
  sodiumLow: boolean;
  egfr?: number;
  /** eGFR below 30 or BNP high: water is shown "as your doctor advises". */
  fluidLimit: boolean;
  /** Ferritin high or serum iron high (decision D3: iron foods stay, with a warning line). */
  ironHigh: boolean;
  /** The report has a PT/INR row, any status. */
  warfarin: boolean;
  /** Fasting glucose, post-meal glucose or HbA1c high. */
  diabetes: boolean;
  /** Total and progressive motility are both on the report and in range. */
  motilityNormal: boolean;
  /** Element keys of the rows that are low, high or abnormal. */
  outOfRangeKeys: string[];
  /** Food ids limited by any result's go-easy list on this report. */
  limitIds: string[];
  /** Food id to the phrase for the result that limits it ("Potassium result is high"). */
  limitedBy: Record<string, string>;
  /** Food id to the element keys whose go-easy list limits it. */
  limitKeys: Record<string, string[]>;
};

/** Semen-analysis markers (organPanels.ts reproductive panel). */
export const SEMEN_KEY = /^(semen-|sperm-|total-sperm-count|total-motility|progressive-motility|non-progressive-motility|non-motile)/;

/** "Near the top of its range" for potassium with weak kidneys (usual range 3.5 to 5.1 mmol/L; clinical reasoning). */
export const POTASSIUM_TOP_OF_RANGE = 4.8;

function isOutOfRange(status: string): boolean {
  return status === "low" || status === "high" || status === "abnormal";
}

/** Builds the context once per report from every row read (needs and normals) and the patient. */
export function nutritionContextFor(rows: ReadonlyArray<NutritionContextRow>, patient?: ReportPatient | null): NutritionContext {
  const keyOf = (r: NutritionContextRow) => r.elementKey ?? r.key ?? "";
  const present = rows.filter((r) => keyOf(r) && r.status !== "not-found");
  const find = (k: string) => present.find((r) => keyOf(r) === k);
  const status = (k: string) => find(k)?.status;
  const value = (k: string) => {
    const v = find(k)?.measuredValue;
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  };
  const pregnant = patient?.pregnant === true;
  const semen = present.some((r) => SEMEN_KEY.test(keyOf(r)));
  const sex = patient?.sex ?? (semen ? "M" : pregnant ? "F" : null);
  const egfr = value("egfr");
  const egfrLow = status("egfr") === "low";
  const potassiumHigh = status("potassium") === "high";
  const potassium = value("potassium");
  const potassiumLimit = potassiumHigh || (egfrLow && potassium !== undefined && potassium >= POTASSIUM_TOP_OF_RANGE);

  const outOfRange = present.filter((r) => isOutOfRange(r.status));
  const limitIds: string[] = [];
  const limitedBy: Record<string, string> = {};
  const limitKeys: Record<string, string[]> = {};
  for (const r of outOfRange) {
    const key = keyOf(r);
    const picked = pickEntry(key, r.status as "low" | "high" | "abnormal");
    if (!picked) continue;
    const phrase = `${r.elementName ?? r.name ?? key} result is ${picked.direction === "low" ? "low" : "high"}`;
    for (const item of picked.fix.goEasy ?? []) {
      for (const id of item.limits ?? []) {
        if (!limitIds.includes(id)) limitIds.push(id);
        limitedBy[id] ??= phrase;
        const keys = (limitKeys[id] ??= []);
        if (!keys.includes(key)) keys.push(key);
      }
    }
  }

  return {
    months: ageMonthsOf(patient),
    pregnant,
    ...(pregnant && patient?.trimester ? { trimester: patient.trimester } : {}),
    sex,
    kidney: egfrLow || status("creatinine") === "high" || potassiumHigh,
    potassiumHigh,
    potassiumLimit,
    phosphorusHigh: status("phosphorus") === "high",
    sodiumLow: status("sodium") === "low",
    ...(egfr !== undefined ? { egfr } : {}),
    fluidLimit: (egfr !== undefined && egfr < 30) || status("bnp") === "high",
    ironHigh: status("ferritin") === "high" || status("iron-serum") === "high",
    warfarin: Boolean(find("pt-inr")),
    diabetes: ["fasting-glucose", "post-prandial-glucose", "hba1c"].some((k) => status(k) === "high"),
    motilityNormal: status("total-motility") === "normal" && status("progressive-motility") === "normal",
    outOfRangeKeys: outOfRange.map(keyOf),
    limitIds,
    limitedBy,
    limitKeys
  };
}

/** The context of a single call with no report rows: the patient alone (age, sex, pregnancy). */
export function contextFromPatient(patient?: ReportPatient | null): NutritionContext {
  return nutritionContextFor([], patient);
}

/* ── plain lines (new text; the sources are named in each) ── */
export const PREGNANCY_REPORT_NOTE =
  "Ask your obstetrician about folic acid and iron tablets; avoid alcohol, unpasteurized milk or paneer, and herbal preparations.";
export const WARFARIN_REPORT_NOTE =
  "If you take warfarin: keep greens steady, avoid alcohol, and ask before green tea, cranberry juice, herbal teas or any new supplement.";
export const IRON_HIGH_LINE = "Your iron stores are high on this report; ask your doctor before eating for iron.";
export const KIDNEY_LINE =
  "Your kidney results need care: keep salt low, keep protein to the amount your doctor sets, and ask your doctor or dietitian before eating potassium-rich foods (KDIGO 2024).";
/** The kidney line when the phosphorus is high too (review 2026-10-24). */
export const KIDNEY_PHOSPHORUS_LINE =
  "Your kidney results need care: keep salt low, keep protein to the amount your doctor sets, and ask your doctor or dietitian before eating foods rich in potassium or phosphorus, such as dairy, nuts and dals (KDIGO 2024).";
export const CHILD_KIDNEY_LINE =
  "Your child's kidney results need care: the pediatric kidney team sets salt, potassium and phosphorus, and children are not put on a protein limit (KDIGO 2024).";
export const EMPTY_LIST_LINE = "No food on this app's list fits every limit on your report; ask your dietitian.";
export const VEG_NOTE = "Only a few vegetarian foods fit this result; ask a dietitian for more vegetarian choices.";
const PHOSPHORUS_NOTE = "Your phosphorus is high; ask your dietitian about portions of this food.";
const DEFAULT_CKD_NOTE = "If your kidneys are weak, ask your doctor or dietitian about this food first.";
const CHILD_CKD_NOTE = "With kidney disease, the pediatric kidney team sets your child's portions; children are not put on a protein limit.";
const DEFAULT_WARFARIN_NOTE = "If you take warfarin, keep the amount of leafy greens steady from week to week.";
const FISH_PREGNANCY_NOTE =
  "In pregnancy or breastfeeding: 2 to 3 servings a week of low-mercury fish; avoid shark, swordfish, king mackerel, marlin, bigeye tuna.";

/** The report-level lines, shown once per report and never per result (pregnancy, warfarin). */
export function reportNutritionNotes(ctx: NutritionContext): string[] {
  const out: string[] = [];
  if (ctx.pregnant) out.push(PREGNANCY_REPORT_NOTE);
  if (ctx.warfarin && !ctx.outOfRangeKeys.includes("pt-inr")) out.push(WARFARIN_REPORT_NOTE);
  return out;
}

/** The context lines a food list carries: weak kidneys (D4) and high iron stores with iron foods (D3). */
export function contextLinesFor(ctx: NutritionContext, foods: readonly FoodItem[]): string[] {
  const out: string[] = [];
  if (ctx.kidney) out.push(ctx.months !== null && ctx.months < ADULT_MONTHS ? CHILD_KIDNEY_LINE : ctx.phosphorusHigh ? KIDNEY_PHOSPHORUS_LINE : KIDNEY_LINE);
  if (ctx.ironHigh && foods.some((f) => f.tags?.includes("ironBoost") || f.tags?.includes("vitCWithMeal"))) out.push(IRON_HIGH_LINE);
  return out;
}

/* ── the pipeline (DESIGN section 3, steps 2 to 14) ───────────────────────── */
export type ApplyMeta = { key: string; direction: "low" | "high" | "maintain"; organSlug?: string };
export type ApplyOptions = { vegOnly?: boolean };

type Run = { leftOut: LeftOut[]; vegHidden: number; record: boolean };
const newRun = (record: boolean): Run => ({ leftOut: [], vegHidden: 0, record });

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const isVeg = (f: FoodItem) => (f.diet ?? "veg") === "veg";
const supportLevel = (level: HelpLevel) => level === "little-effect" || level === "not-a-concern";

/** Step 4 for one food: its own kids rules (first matching rule wins per field), then the age-rule safety net. */
function forChild(
  item: FoodItem,
  months: number,
  side: "eat" | "goEasy"
): { food: ResolvedFood } | { hiddenBy: string; sourceRefs: string[]; shownName: string } {
  let name = item.name;
  let how = item.howToEat;
  let why = item.why;
  const set = { name: false, how: false, why: false };
  // A hidden food is still named in "Left out for your safety": in its child wording, never an adult amount.
  const childName = (item.kids ?? []).find((r) => months < r.underMonths && r.childName)?.childName ?? item.name;
  for (const r of item.kids ?? []) {
    if (months >= r.underMonths) continue;
    if (r.action === "hide") return { hiddenBy: lowerFirst(r.rule), sourceRefs: r.sourceRefs, shownName: childName };
    if (r.childName && !set.name) {
      name = r.childName;
      set.name = true;
    }
    if (r.childHow && !set.how) {
      how = r.childHow;
      set.how = true;
    }
    if (r.childWhy && !set.why) {
      why = r.childWhy;
      set.why = true;
    }
  }
  const changed = set.name || set.how || set.why;
  const hit = AGE_RULES.find((r) => months < r.hiddenUnderMonths && (r.side === "both" || side === "eat") && ageRuleHits(r, name));
  if (hit) return { hiddenBy: hit.label, sourceRefs: ["WHO_IYCF", "AAP_SOLIDS"], shownName: name };
  return { food: changed ? { ...item, name, howToEat: how, why } : item };
}

function ckdNoteFor(f: FoodItem, months: number | null): string {
  if (months !== null && months < ADULT_MONTHS) return f.ckdNote && !ADULT_ONLY_TEXT.test(f.ckdNote) ? f.ckdNote : CHILD_CKD_NOTE;
  return f.ckdNote ?? DEFAULT_CKD_NOTE;
}

/**
 * Steps 4 to 13 on a list of foods. Eat items get every step; go-easy items get the child step
 * only (a limit is never hidden by the report's context). With `run.record`, each removal is a
 * `leftOut` line. `selfKey` is the result the list belongs to: its own go-easy list never removes
 * its own foods.
 */
function passFoods(
  items: readonly FoodItem[],
  side: "eat" | "goEasy",
  ctx: NutritionContext,
  opts: ApplyOptions,
  run: Run,
  selfKey?: string
): ResolvedFood[] {
  const out: ResolvedFood[] = [];
  const seen = new Set<string>();
  const months = ctx.months;
  const child = months !== null && months < ADULT_MONTHS;
  const leave = (f: FoodItem, reason: LeftOut["reason"], text: string, sourceRefs: string[], foodName = f.name) => {
    if (run.record && side === "eat") run.leftOut.push({ foodName, reason, text, sourceRefs });
  };
  for (const item of items) {
    if (seen.has(item.id)) continue;
    // Step 4: children, by the food's own rules and the age-rule safety net.
    let f: ResolvedFood = item;
    if (child && months !== null) {
      const r = forChild(item, months, side);
      if ("hiddenBy" in r) {
        leave(item, "age", `${r.shownName}: left out for a child of this age (${r.hiddenBy}).`, r.sourceRefs, r.shownName);
        continue;
      }
      f = r.food;
    }
    if (side === "goEasy") {
      seen.add(f.id);
      out.push(f);
      continue;
    }
    const tags = new Set(f.tags ?? []);
    const notes: string[] = [];
    // Step 5: pregnancy.
    if (ctx.pregnant) {
      if (tags.has("liver") || tags.has("herbal") || f.pregnancy?.action === "hide") {
        const text = f.pregnancy?.action === "hide" ? f.pregnancy.text : tags.has("herbal") ? "herbal preparations are left out in pregnancy." : "left out in pregnancy.";
        leave(f, "pregnancy", `${f.name}: ${lowerFirst(text)}`, f.pregnancy?.sourceRefs ?? ["CLINICAL"]);
        continue;
      }
      if (f.pregnancy?.action === "note") notes.push(f.pregnancy.text);
      else if (tags.has("fish")) notes.push(FISH_PREGNANCY_NOTE);
    }
    // Step 6: another result on this report limits this food.
    if (f.role !== "action" && ctx.limitIds.includes(f.id)) {
      const keys = ctx.limitKeys[f.id] ?? [];
      const onlySelf = selfKey !== undefined && keys.length > 0 && keys.every((k) => k === selfKey);
      if (!onlySelf) {
        leave(f, "clash", `${f.name}: left out because your ${ctx.limitedBy[f.id] ?? "other results limit it"}.`, ["KDIGO2024", "CLINICAL"]);
        continue;
      }
    }
    // Step 7: potassium high (or weak kidneys with potassium near the top of its range).
    if (ctx.potassiumLimit && tags.has("kHigh")) {
      const why = ctx.potassiumHigh ? "your potassium is high" : "your kidney results are low and your potassium is near the top of its range";
      leave(f, "potassium", `${f.name}: left out because ${why}.`, ["KDIGO2024"]);
      continue;
    }
    // Step 8: kidney and phosphorus notes (never hidden).
    // With a high phosphorus, a food that is only phosphorus-rich carries the phosphorus note alone (not two near-copies).
    const phosphorusOnly = ctx.phosphorusHigh && tags.has("pRich") && !tags.has("kRich") && !tags.has("highProtein");
    if (ctx.kidney && !phosphorusOnly && (tags.has("kRich") || tags.has("pRich") || tags.has("highProtein"))) notes.push(ckdNoteFor(f, months));
    if (ctx.phosphorusHigh && tags.has("pRich")) notes.push(PHOSPHORUS_NOTE);
    // Step 9: fluids.
    if (tags.has("fluidPush")) {
      if (ctx.sodiumLow) {
        leave(f, "low-sodium", `${f.name}: left out because your sodium is low; your doctor may limit how much water you drink.`, ["MLP_HYPONA"]);
        continue;
      }
      if (ctx.fluidLimit) {
        leave(f, "fluid-limit", `${f.name}: shown as "Water as your doctor advises" because weak kidneys or heart failure can need a fluid limit.`, ["KDIGO2024", "CLINICAL"]);
        const water = child && months !== null ? forChild(WATER_AS_ADVISED, months, "eat") : { food: WATER_AS_ADVISED };
        if ("food" in water && !seen.has(water.food.id)) {
          seen.add(water.food.id);
          out.push(water.food);
        }
        continue;
      }
    }
    // Step 10: high iron stores keep the iron foods (decision D3); the list carries a warning line.
    // Step 11: warfarin keeps the greens with a note to keep them steady.
    if (ctx.warfarin && tags.has("vitK")) notes.push(f.warfarinNote ?? DEFAULT_WARFARIN_NOTE);
    // Step 12: diabetes hides added sugar (never the low-sugar first-aid step).
    if (ctx.diabetes && tags.has("addedSugar") && f.role !== "action") {
      leave(f, "diabetes", `${f.name}: left out because your blood sugar is high.`, ["ADA_SOC"]);
      continue;
    }
    // Step 13: Veg only.
    if (opts.vegOnly && !isVeg(f)) {
      if (run.record) run.vegHidden++;
      continue;
    }
    seen.add(f.id);
    out.push(notes.length ? { ...f, contextNotes: [...new Set([...(f.contextNotes ?? []), ...notes])] } : f);
  }
  return out;
}

/** Steps 4 to 13 on a list, with nothing recorded (top-ups, organ and disease plans). */
export function foodsForContext(
  items: readonly FoodItem[],
  side: "eat" | "goEasy",
  ctx: NutritionContext,
  opts: ApplyOptions = {}
): ResolvedFood[] {
  return passFoods(items, side, ctx, opts, newRun(false));
}

/** Step 14's source: first foods from 6 to 11 months, else the everyday foods of the body system. */
function topUpCandidates(ctx: NutritionContext, organSlug: string | undefined): FoodItem[] {
  return ctx.months !== null && ctx.months < 12 ? FIRST_FOODS.eat : organSupportFor(organSlug, ctx.sex).eat;
}

function topUp(
  eat: ResolvedFood[],
  target: number,
  ctx: NutritionContext,
  opts: ApplyOptions,
  organSlug: string | undefined,
  selfKey?: string
): { eat: ResolvedFood[]; added: boolean } {
  if (eat.length >= target) return { eat, added: false };
  const ids = new Set(eat.map((f) => f.id));
  const out = [...eat];
  for (const f of passFoods(topUpCandidates(ctx, organSlug), "eat", ctx, opts, newRun(false), selfKey)) {
    if (out.length >= target) break;
    if (ids.has(f.id)) continue;
    ids.add(f.id);
    out.push(f);
  }
  return { eat: out, added: out.length > eat.length };
}

const VARIANT_ORDER: FixVariant[] = ["male", "female", "pregnancy", "normalMotility", "child"];

/** Step 2: the entry's versions for this patient, in a fixed order (child last, so child wording wins). */
function applyVariants(base: ElementFix, ctx: NutritionContext): { fix: ElementFix; applied: FixVariant[] } {
  const variants = base.variants;
  if (!variants) return { fix: base, applied: [] };
  const wanted: Record<FixVariant, boolean> = {
    male: ctx.sex === "M",
    female: ctx.sex === "F",
    pregnancy: ctx.pregnant,
    normalMotility: ctx.motilityNormal,
    child: ctx.months !== null && ctx.months < ADULT_MONTHS
  };
  let fix: ElementFix = base;
  const applied: FixVariant[] = [];
  for (const name of VARIANT_ORDER) {
    const patch = variants[name];
    if (!patch || !wanted[name]) continue;
    const { doctor, ...rest } = patch;
    const next: ElementFix = { ...fix, ...rest };
    if (doctor === null) delete next.doctor;
    else if (doctor) next.doctor = doctor;
    fix = next;
    applied.push(name);
  }
  return { fix, applied };
}

function sourcesOf(fix: ElementFix, foods: ReadonlyArray<FoodItem>): string[] {
  const set = new Set<string>([...(fix.sources ?? []), ...fix.help.sourceRefs, ...(fix.noteSources ?? [])]);
  for (const f of foods) f.sourceRefs.forEach((s) => set.add(s));
  return [...set];
}

/**
 * Steps 2 to 15 for one result: the entry picked by nutritionForElement (step 1) made fit for this
 * report. The doctor line (step 15) is the entry's own, after the variants; a "not a concern"
 * result never carries one. The UI raises its urgency to the analyzer's and adds a generic line
 * only when the data has none.
 */
export function applyContext(base: ElementFix, meta: ApplyMeta, ctx: NutritionContext, opts: ApplyOptions = {}): ResolvedElementFix {
  const { fix, applied } = applyVariants(base, ctx);
  const months = ctx.months;
  const help = fix.help;
  const doctor = help.level === "not-a-concern" ? undefined : fix.doctor;
  const askDoctor = (fix.askDoctor ?? []).filter((q) => noteForAge(q, months) !== undefined && sentencesForPregnancy(q, ctx.pregnant) !== undefined);
  const ageNote = ageNoteFor(months);
  const head = {
    why: fix.why,
    help,
    direction: meta.direction,
    ...(doctor ? { doctor } : {}),
    ...(askDoctor.length ? { askDoctor } : {}),
    ...(fix.noteSources ? { noteSources: fix.noteSources } : {}),
    variants: applied,
    supportOnly: supportLevel(help.level),
    ...(ageNote ? { ageNote } : {})
  };

  // Step 3: under 6 months, breast milk or infant formula only, for every result.
  if (months !== null && months < 6) {
    return {
      ...head,
      eat: MILK_ONLY.eat,
      goEasy: MILK_ONLY.goEasy,
      leftOut: [],
      toppedUp: false,
      vegHidden: 0,
      warnings: [],
      sources: sourcesOf(fix, [...MILK_ONLY.eat, ...MILK_ONLY.goEasy])
    };
  }

  const run = newRun(true);
  const passed = passFoods(fix.eat, "eat", ctx, opts, run, meta.key);
  const goEasy = passFoods(fix.goEasy ?? [], "goEasy", ctx, opts, run, meta.key);

  // Step 14: never fewer than 3 foods (2 with Veg only), never an empty list.
  const filled = topUp(passed, opts.vegOnly ? 2 : 3, ctx, opts, meta.organSlug, meta.key);
  let eat = filled.eat;
  const warnings: string[] = [];
  if (eat.length === 0) {
    eat = [HOME_COOKED];
    warnings.push(EMPTY_LIST_LINE);
  }
  warnings.push(...contextLinesFor(ctx, eat));
  const vegNote = opts.vegOnly && eat.filter(isVeg).length < 2 ? VEG_NOTE : undefined;

  const note = sentencesForPregnancy(sentencesForAge(fix.note, months), ctx.pregnant);
  const sharedNote = sentencesForPregnancy(sentencesForAge(fix.sharedNote, months), ctx.pregnant);
  const leftOut = run.leftOut.filter((l, i, all) => all.findIndex((m) => m.foodName === l.foodName && m.reason === l.reason) === i);
  return {
    ...head,
    eat,
    goEasy,
    ...(note ? { note } : {}),
    ...(sharedNote ? { sharedNote } : {}),
    leftOut,
    toppedUp: filled.added,
    vegHidden: run.vegHidden,
    ...(vegNote ? { vegNote } : {}),
    warnings,
    sources: sourcesOf(fix, [...eat, ...goEasy])
  };
}

/**
 * A whole plan (a disease plan, or the everyday foods of an organ) through steps 4 to 14: milk only
 * under 6 months, the safety steps on every food, at least 3 foods, and one note with the plan's
 * own note (filtered for the age), the context lines and the child's age note.
 */
export function entryForContext(
  entry: NutritionEntry,
  ctx: NutritionContext,
  opts: ApplyOptions & { organSlug?: string } = {}
): NutritionEntry {
  const months = ctx.months;
  if (months !== null && months < 6) return MILK_ONLY;
  const passed = passFoods(entry.eat, "eat", ctx, opts, newRun(false));
  const goEasy = passFoods(entry.goEasy, "goEasy", ctx, opts, newRun(false));
  const eat = topUp(passed, opts.vegOnly ? 2 : 3, ctx, opts, opts.organSlug).eat;
  const notes = [sentencesForPregnancy(sentencesForAge(entry.note, months), ctx.pregnant), ...contextLinesFor(ctx, eat), ageNoteFor(months)].filter(
    (n): n is string => Boolean(n)
  );
  return { ...entry, eat, goEasy, note: notes.length ? notes.join(" ") : undefined };
}

/* ── the analyzer's howToFix steps (DESIGN 2 and 7) ───────────────────────── */
export type HowToFixKind = "food" | "drink" | "supplement" | "medical" | "lifestyle";

type TableLine = { line: string; kind: HowToFixKind; careText?: string };

/** Lines are matched trimmed, with en and em dashes read as " - ", spaces collapsed, a final full stop dropped and case ignored. */
export function normalizeHowToFixLine(line: string): string {
  return line
    .trim()
    .replace(/\s*[\u2013\u2014]\s*/g, " - ")
    .replace(/\s+/g, " ")
    .replace(/\.+$/, "")
    .toLowerCase();
}

/**
 * The hand-reviewed kind of every organ-panel howToFix line. The reviewed source is
 * tests/fixtures/howtofix-kinds.json (the analyzer clean-up reads it too); this copy keeps the
 * frontend build self-contained, and tests/test-nutrition-elements.ts checks the two match.
 * Lines are in the normalized dash form (a spaced hyphen). Third field: the care part of a mixed line.
 */
export const HOWTOFIX_TABLE: ReadonlyArray<readonly [line: string, kind: HowToFixKind, careText?: string]> = [
  ["30 min brisk walking 5x/week to reduce liver fat", "lifestyle"],
  ["Cut sugar and alcohol", "food"],
  ["Lose 5-10% body weight if overweight", "lifestyle"],
  ["Aerobic exercise 150 min/week", "lifestyle"],
  ["Avoid alcohol and unnecessary painkillers", "lifestyle"],
  ["Stay well hydrated", "drink"],
  ["Maintain a healthy weight", "lifestyle"],
  ["Eat fiber-rich foods to support bile flow", "food"],
  ["Limit fatty/fried foods", "food"],
  ["Stop alcohol for a few weeks", "lifestyle"],
  ["Hydrate well", "drink"],
  ["Avoid processed foods", "food"],
  ["Stay hydrated", "drink"],
  ["Eat liver-friendly foods (leafy greens, beetroot)", "food"],
  ["Avoid alcohol", "lifestyle"],
  ["Eat adequate protein (eggs, dal, fish)", "food"],
  ["Resistance/strength training 2x/week", "lifestyle"],
  ["Treat any underlying infection", "medical"],
  ["See a doctor if elevated - may indicate bile duct blockage", "medical"],
  ["Avoid fatty foods", "food"],
  ["Ultrasound abdomen recommended", "medical"],
  ["Check for hemolysis or Gilbert's syndrome if elevated", "medical"],
  ["Stay hydrated", "drink"],
  ["Eat iron-rich foods if associated with anemia", "food"],
  ["Increase dietary protein if low", "food"],
  ["Rule out liver or kidney disease", "medical"],
  ["Check for infection/inflammation if high", "medical"],
  ["Drink enough water through the day", "drink"],
  ["Limit very high-protein/creatine supplements", "supplement"],
  ["Control blood pressure and sugar", "medical"],
  ["Keep blood pressure < 130/80", "medical"],
  ["Reduce salt intake", "food"],
  ["Moderate aerobic exercise", "lifestyle"],
  ["Stay hydrated", "drink"],
  ["Balance protein intake", "food"],
  ["Avoid dehydration during exercise", "drink"],
  ["Stay hydrated", "drink"],
  ["Balance protein intake", "food"],
  ["Correlate with creatinine and eGFR", "medical"],
  ["Limit red meat, organ meat and alcohol", "food"],
  ["Drink more water", "drink"],
  ["Maintain a healthy weight", "lifestyle"],
  ["Balance fluid intake", "drink"],
  ["Avoid excess salty/processed food", "food"],
  ["Treat underlying causes", "medical"],
  ["Eat balanced fruits/veg (banana, spinach)", "food"],
  ["Follow your doctor on supplements", "medical"],
  ["Stay hydrated", "drink"],
  ["Balance sodium intake", "food"],
  ["Stay well hydrated", "drink"],
  ["Treat any vomiting or diarrhea promptly", "medical"],
  ["Ensure adequate hydration", "drink"],
  ["Treat underlying respiratory or kidney causes if abnormal", "medical"],
  ["Avoid extreme diets that affect acid-base balance", "food"],
  ["150 min/week aerobic exercise", "lifestyle"],
  ["Eat oats, nuts and soluble fiber", "food"],
  ["Cut trans/saturated fats", "food"],
  ["Regular aerobic exercise", "lifestyle"],
  ["Use healthy fats (olive oil, nuts)", "food"],
  ["Quit smoking", "lifestyle"],
  ["Reduce sugar and refined carbs", "food"],
  ["Exercise regularly", "lifestyle"],
  ["Limit alcohol", "lifestyle"],
  ["Heart-healthy diet", "food"],
  ["Daily physical activity", "lifestyle"],
  ["Maintain healthy weight", "lifestyle"],
  ["Emergency marker - seek care if elevated", "medical"],
  ["Control BP, sugar and cholesterol long-term", "medical"],
  ["Increase B6, B12 and folate (leafy greens, legumes)", "food"],
  ["Reduce red meat and alcohol", "food"],
  ["Quit smoking", "lifestyle"],
  ["Mainly genetic - inform your cardiologist", "medical"],
  ["Manage all other modifiable risk factors aggressively", "lifestyle"],
  ["Niacin therapy in discussion with cardiologist", "medical"],
  ["Elevated BNP requires urgent cardiac evaluation", "medical"],
  ["Reduce salt and fluid intake as directed", "food"],
  ["Diuretics and ACE inhibitors per cardiologist", "medical"],
  ["Walk 10-15 min after meals", "lifestyle"],
  ["Reduce sugary drinks and refined carbs", "food"],
  ["Strength training 2-3x/week", "lifestyle"],
  ["Low blood sugar needs prompt medical advice: if there is shaking, sweating, confusion or drowsiness, take a sugary drink or food and get help now.", "medical"],
  ["Consistent aerobic + resistance exercise", "lifestyle"],
  ["Portion-controlled, low-GI diet", "food"],
  ["Lose excess weight gradually", "lifestyle"],
  ["Walk 10-15 min after every meal", "lifestyle"],
  ["Choose low-GI foods (oats, pulses, vegetables)", "food"],
  ["Avoid sugary drinks with meals", "drink"],
  ["Low blood sugar needs prompt medical advice: if there is shaking, sweating, confusion or drowsiness, take a sugary drink or food and get help now.", "medical"],
  ["Ask your doctor whether a structured eating plan suits you", "medical"],
  ["Reduce processed carbohydrates", "food"],
  ["30+ min exercise 5 days/week", "lifestyle"],
  ["Protect beta cell function with weight management", "lifestyle"],
  ["See endocrinologist if low (may indicate Type 1 diabetes)", "medical"],
  ["High C-Peptide with high sugar suggests Type 2 insulin resistance", "medical"],
  ["Regular exercise to support metabolism", "lifestyle"],
  ["Ensure adequate iodine/selenium in diet", "food"],
  ["Manage stress and sleep", "lifestyle"],
  ["Balanced diet", "food"],
  ["Consistent sleep schedule", "lifestyle"],
  ["Follow thyroid medication if prescribed", "medical"],
  ["Regular activity", "lifestyle"],
  ["Adequate protein and micronutrients", "food"],
  ["Reduce chronic stress", "lifestyle"],
  ["Follow prescribed levothyroxine dose if on treatment", "medical"],
  ["Consistent medication timing on empty stomach", "medical"],
  ["Recheck 6 weeks after any dose change", "medical"],
  ["Ensure adequate selenium and zinc", "food"],
  ["Reduce stress (cortisol suppresses T3 conversion)", "lifestyle"],
  ["Discuss T3 supplementation with endocrinologist if symptomatic", "medical"],
  ["Gluten-free diet may reduce antibodies in sensitive individuals", "food"],
  ["Ask your endocrinologist before taking selenium", "medical"],
  ["Regular TSH monitoring annually if elevated", "medical"],
  ["Eat iron-rich foods (spinach, legumes, lean meat)", "food"],
  ["Pair iron with vitamin C", "food"],
  ["Treat any source of blood loss", "medical"],
  ["Sleep 7-8 hrs", "lifestyle"],
  ["Balanced diet with vitamins", "food"],
  ["Manage stress; treat infections", "medical"],
  ["Iron, B12 and folate-rich foods", "food"],
  ["Stay hydrated", "drink"],
  ["Regular moderate exercise", "lifestyle"],
  ["Balanced nutrition", "food"],
  ["Avoid excess alcohol", "lifestyle"],
  ["Treat underlying causes", "medical"],
  ["Stay hydrated", "drink"],
  ["Iron-rich diet if low", "food"],
  ["Regular exercise", "lifestyle"],
  ["Low MCV: iron-rich foods, check for chronic bleeding", "food", "Low MCV: check for chronic bleeding"],
  ["High MCV: B12 and folate supplementation", "supplement"],
  ["Recheck after 3 months of treatment", "medical"],
  ["Iron-rich diet: spinach, jaggery, lentils", "food"],
  ["Vitamin C helps iron absorption", "food"],
  ["Rule out thalassaemia if persistently low", "medical"],
  ["High RDW: check iron, B12, and folate levels", "medical"],
  ["Balanced nutrition with leafy greens and legumes", "food"],
  ["See a hematologist if persistently elevated", "medical"],
  ["High: usually indicates bacterial infection - see a doctor", "medical"],
  ["Low (neutropenia): can indicate viral illness, medications, or bone marrow issue", "medical"],
  ["Avoid immunosuppressants unless prescribed", "medical"],
  ["Low: may indicate steroid use, HIV, or post-infection - investigate", "medical"],
  ["High: common in viral infections (COVID, dengue, EBV)", "medical"],
  ["Sleep, nutrition and stress management support lymphocyte health", "lifestyle"],
  ["Elevated monocytes can signal chronic infection or inflammation", "medical"],
  ["Anti-inflammatory diet (omega-3, turmeric)", "food"],
  ["Investigate TB or autoimmune conditions if persistently elevated", "medical"],
  ["High eosinophils: check for allergies, asthma, or parasites", "medical"],
  ["Deworm if parasitic infection suspected", "medical"],
  ["Antihistamines for allergic causes per doctor guidance", "medical"],
  ["Elevated basophils: rare; a hematologist checks for myeloproliferative disorders", "medical"],
  ["Normal levels require no specific action", "medical"],
  ["Monitor in context of full WBC differential", "medical"],
  ["Low ANC: infection risk - seek care if febrile", "medical"],
  ["High ANC: often bacterial infection or stress response", "medical"],
  ["Interpret with the differential % and clinical context", "medical"],
  ["Persistently high values warrant investigation for chronic inflammation", "medical"],
  ["High AEC: check allergies, asthma, or parasites", "medical"],
  ["Elevated ABC: hematology evaluation if persistent", "medical"],
  ["Elevated INR: check liver function, vitamin K intake, and warfarin dose", "medical"],
  ["Vitamin K (green leafy vegetables) for low INR", "food"],
  ["Urgent evaluation if INR > 4.0", "medical"],
  ["Prolonged APTT: check for hemophilia, anticoagulants, or lupus anticoagulant", "medical"],
  ["Needs a hematologist's evaluation if persistently elevated", "medical"],
  ["Stop heparin if therapeutic cause confirmed", "medical"],
  ["Elevated: anti-inflammatory diet, address underlying infection/inflammation", "food", "Elevated: address underlying infection/inflammation"],
  ["Low: urgent evaluation for DIC or severe liver disease", "medical"],
  ["Omega-3 fatty acids reduce fibrinogen levels", "supplement"],
  ["Deep-breathing / pranayama exercises", "lifestyle"],
  ["Aerobic activity to build lung capacity", "lifestyle"],
  ["Avoid smoking and polluted air", "lifestyle"],
  ["Weight-bearing exercise (walking, jogging)", "lifestyle"],
  ["Dairy / fortified foods", "food"],
  ["Get enough vitamin D", "supplement"],
  ["15-20 min sunlight several times a week", "lifestyle"],
  ["Vitamin-D rich foods or supplements", "food"],
  ["Regular outdoor activity", "lifestyle"],
  ["Balanced diet", "food"],
  ["Manage kidney health", "medical"],
  ["Avoid excess phosphate additives", "food"],
  ["Elevated CRP: identify source of inflammation or infection", "medical"],
  ["Anti-inflammatory diet (omega-3, turmeric, berries)", "food"],
  ["Treat any underlying infection with antibiotics as directed", "medical"],
  ["Chronically elevated ESR: investigate for TB, autoimmune disease, or malignancy", "medical"],
  ["Treat identified infection or inflammatory condition", "medical"],
  ["Recheck after treatment to confirm resolution", "medical"],
  ["Elevated PCT > 0.5: likely bacterial infection - antibiotic treatment needed urgently", "medical"],
  ["PCT-guided therapy helps determine antibiotic duration", "medical"],
  ["ICU monitoring required if PCT > 10 ng/mL (sepsis)", "medical"],
  ["Low: iron-rich diet and investigate blood loss", "food", "Low: investigate blood loss"],
  ["High: check ferritin and transferrin saturation", "medical"],
  ["High UIBC often accompanies iron deficiency", "medical"],
  ["Interpret with serum iron, TIBC and ferritin", "medical"],
  ["Correlate with ferritin and transferrin saturation", "medical"],
  ["Low ferritin: iron-rich diet; ask your doctor whether an iron supplement is needed", "food", "Low ferritin: ask your doctor whether an iron supplement is needed"],
  ["High ferritin: check for liver disease, hemochromatosis, or active infection", "medical"],
  ["Ferritin is an acute-phase reactant: interpret with CRP", "medical"],
  ["Low B12: your doctor may prescribe B12 tablets or injections; the form and dose depend on the cause", "medical"],
  ["Vegetarians are at high risk: B12-fortified foods or supplements are essential", "food"],
  ["Treat underlying cause: pernicious anemia, malabsorption, or strict vegan diet", "medical"],
  ["Low folate: ask your doctor about a folic acid supplement and the right dose", "medical"],
  ["Eat leafy greens, legumes, fortified cereals", "food"],
  ["Critical for women planning pregnancy: start 3 months before conception", "supplement"],
  ["Stay well hydrated", "drink"],
  ["2-5 days of abstinence before the test for an accurate reading", "medical"],
  ["See a urologist/andrologist if persistently low", "medical"],
  ["Avoid smoking, alcohol and heat (hot tubs, laptops on lap)", "lifestyle"],
  ["Zinc, folate and antioxidant-rich diet", "food"],
  ["Manage weight and treat varicocele/infection if present", "medical"],
  ["Same lifestyle steps as concentration", "lifestyle"],
  ["Adequate sleep and stress control support hormone levels", "lifestyle"],
  ["Retest after 3 months (a full sperm cycle)", "medical"],
  ["Antioxidants (CoQ10, vitamin C/E) under guidance", "supplement"],
  ["Avoid heat and toxins", "lifestyle"],
  ["Treat any genital-tract infection", "medical"],
  ["CoQ10 and L-carnitine may help (clinician-guided)", "supplement"],
  ["Stop smoking/alcohol", "lifestyle"],
  ["Regular moderate exercise", "lifestyle"],
  ["Antioxidant-rich diet", "food"],
  ["Avoid heat, smoking and environmental toxins", "lifestyle"],
  ["Consider ICSI if trying assisted conception", "medical"],
  ["See a doctor to check for genital-tract infection", "medical"],
  ["A course of antibiotics may be prescribed if infection is confirmed", "medical"],
  ["Antioxidants to counter oxidative stress", "supplement"],
  ["Usually corrects once an underlying infection/blockage is treated", "medical"],
  ["Discuss persistent abnormalities with a urologist", "medical"],
  ["AMH mostly reflects biology/age and can't be raised much", "medical"],
  ["If low and planning a family, discuss timing/fertility preservation early", "medical"],
  ["Overall health, no smoking, healthy weight support ovarian function", "lifestyle"],
  ["Interpretation depends on cycle day - test on day 2-4", "medical"],
  ["High FSH: discuss ovarian reserve with a fertility specialist", "medical"],
  ["Treat thyroid/prolactin issues that disturb the axis", "medical"],
  ["Test on the right cycle day for meaning", "medical"],
  ["PCOS pattern: weight, diet and a specialist review", "medical"],
  ["Treat underlying thyroid/prolactin problems", "medical"],
  ["Interpret with cycle day and FSH together", "medical"],
  ["Discuss abnormal levels with a fertility specialist", "medical"],
  ["Support with healthy weight and no smoking", "lifestyle"],
  ["Time the test to ~7 days after ovulation", "medical"],
  ["Low mid-luteal value: discuss ovulation support with a specialist", "medical"],
  ["Manage stress and thyroid health", "lifestyle"],
  ["Recheck fasting and rested (stress raises prolactin)", "medical"],
  ["High levels: check for medication cause or pituitary adenoma", "medical"],
  ["Dopamine-agonist medication is very effective when treatment is needed", "medical"],
  ["Women with high levels: evaluate for PCOS (weight, diet, specialist)", "medical"],
  ["Men with low levels: check LH/FSH and see an endocrinologist", "medical"],
  ["Sleep, exercise and healthy weight support balance", "lifestyle"],
  ["High levels: evaluate adrenal vs ovarian source with a specialist", "medical"],
  ["Manage insulin resistance and weight", "lifestyle"],
  ["Follow endocrinology guidance", "medical"]
];

const HOWTOFIX_KINDS: Map<string, TableLine> = (() => {
  const map = new Map<string, TableLine>();
  for (const [line, kind, careText] of HOWTOFIX_TABLE) {
    map.set(normalizeHowToFixLine(line), { line, kind, ...(careText ? { careText } : {}) });
    if (careText) map.set(normalizeHowToFixLine(careText), { line: careText, kind: "medical" });
  }
  return map;
})();

const DOCTOR_TIMING = /^when to see a doctor/i;
const CARE_WORDS =
  /\b(doctors?|medical|get help|emergency|urgent\w*|tests?|testing|check\w*|rule out|evaluat\w*|investigat\w*|treat\w*|specialist|refer\w*|recheck|retest|hematologist|endocrinologist|andrologist|urologist|cardiologist|clinician|prescri\w*|monitor\w*)\b/i;
const DRINK_WORDS = /\b(water|hydrat\w*|fluids?|drink\w*)\b/i;
const SUPPLEMENT_WORDS = /\b(supplements?|supplementation|tablets?|capsules?|pills?|coq10|l-carnitine|antioxidants?)\b/i;
const FOOD_WORDS =
  /\b(diet\w*|foods?|eat\w*|iron-rich|spinach|jaggery|beetroot|greens|legumes|pulses|lentils|oats|nuts|fish|protein|salt\w*|sugar\w*|carbs?|vitamin\w*|omega\w*|turmeric|zinc|selenium|iodine|gluten|b12|folate|fib(?:re|er)|low-gi|dairy|fortified|fats?|oils?)\b/i;

/** The kind of one howToFix line: the hand-reviewed table first, the rule for lines not in it. */
export function howToFixKind(line: string): HowToFixKind {
  const hit = HOWTOFIX_KINDS.get(normalizeHowToFixLine(line));
  if (hit) return hit.kind;
  if (CARE_WORDS.test(line)) return "medical";
  if (SUPPLEMENT_WORDS.test(line)) return "supplement";
  if (DRINK_WORDS.test(line)) return "drink";
  if (FOOD_WORDS.test(line)) return "food";
  return "lifestyle";
}

/**
 * The analyzer's howToFix split for the Lab results modal and /care/elements: `care` holds the
 * steps the page keeps (tests, causes, activity, smoking, alcohol; and the care part of a mixed
 * line), `food` the food, drink and supplement steps the page sets aside for the app's own foods,
 * and `doctorTiming` the "When to see a doctor" line.
 */
export function splitHowToFix(steps: readonly string[]): { care: string[]; food: string[]; doctorTiming?: string } {
  const care: string[] = [];
  const food: string[] = [];
  let doctorTiming: string | undefined;
  for (const raw of steps) {
    const step = raw.trim();
    if (!step) continue;
    if (DOCTOR_TIMING.test(step)) {
      doctorTiming ??= step;
      continue;
    }
    const kind = howToFixKind(step);
    if (kind === "food" || kind === "drink" || kind === "supplement") {
      food.push(step);
      const careText = HOWTOFIX_KINDS.get(normalizeHowToFixLine(step))?.careText;
      if (careText) care.push(careText);
    } else care.push(step);
  }
  return { care, food, ...(doctorTiming ? { doctorTiming } : {}) };
}
