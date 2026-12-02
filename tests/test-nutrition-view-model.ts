/**
 * Tests for the Nutrition page's view model
 * (frontend/components/report/journal/nutrition-view-model.ts, DESIGN 8.2).
 * Run:  npx tsx tests/test-nutrition-view-model.ts
 *
 * Guards what the page draws and lists:
 *  - parseRange reads child prose, "to under", comparators and bracketed notes;
 *  - the range scale: positions inside the rail, a value outside at least 8 points from the
 *    nearest end, end labels 50 points apart (or alone), far values clamped with an arrow, the
 *    exact distance written with its unit;
 *  - meal plans: no drink, habit, first-aid step, herbal preparation or juice in a meal slot,
 *    at least 3 distinct meal foods when 3 exist, "rotated for variety" only with 7 or more;
 *  - splitNormals (in range, not judged, outside the lab's printed range) and the sort order;
 *  - group foods at 2 months (milk only), 8 months (first foods, no whole nuts, honey, juice or
 *    coconut water), in pregnancy (no liver) and with Veg only (no egg or non-veg food);
 *  - one doctor line at most; none for "usually not a concern" unless the analyzer says urgent;
 *  - classical passages never match through a generic word or for a habit or first-aid step.
 *
 * The frontend has no "type":"module", so its files load as CJS under tsx: dynamic import with
 * a `.default` fallback, as the other nutrition tests do.
 */
import type { ElementOrganAnalysis, ReportPatient } from "../frontend/lib/types.js";
import type { FoodItem } from "../frontend/lib/nutrition-kb.js";

type Vm = typeof import("../frontend/components/report/journal/nutrition-view-model.js");
const raw = (await import("../frontend/components/report/journal/nutrition-view-model.js")) as Vm & { default?: Vm };
const vm: Vm = raw.parseRange ? raw : (raw.default ?? raw);
const { parseRange, buildMarkerScale, buildMealPlan, splitNormals, buildNutritionGroups, matchPassages, doctorFor, formatDiff, gaugeRangeText, rangeName, LAB_RANGE, STANDARD_RANGE } = vm;

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

function row(over: Partial<ElementOrganAnalysis> & Pick<ElementOrganAnalysis, "elementKey" | "status">): ElementOrganAnalysis {
  return {
    elementName: over.elementKey,
    organSlug: "blood",
    organName: "Blood",
    organMechanism: "",
    whatItMeans: "",
    howToFix: [],
    urgency: "routine",
    citations: [],
    ...over
  } as ElementOrganAnalysis;
}

console.log("1) parseRange");
{
  const child = parseRange("at least 11.5 g/dL (WHO 2024 anemia cut-off, child 5 to 11 years)");
  check(child?.kind === "atLeast" && child.low === 11.5, "child Hb prose reads as at least 11.5, not 5 to 11");
  const under = parseRange("70 to under 100 mg/dL");
  check(under?.kind === "between" && under.low === 70 && under.high === 100 && under.exclusive === true, '"70 to under 100" is 70 to 100 with the top outside');
  const atMost = parseRange("<= 99.9");
  check(atMost?.kind === "atMost" && atMost.high === 99.9, '"<= 99.9" is up to 99.9');
  const above = parseRange(">16 million/ml");
  check(above?.kind === "atLeast" && above.low === 16 && above.exclusive === true, '">16 million/ml" is above 16');
  const preg = parseRange("11.0-14.0 g/dL (pregnancy)");
  check(preg?.kind === "between" && preg.low === 11 && preg.high === 14 && preg.lowText === "11.0", '"11.0-14.0 g/dL (pregnancy)" is 11.0 to 14.0, written as printed');
  const thousands = parseRange("150,000 – 410,000 /µL");
  check(thousands?.kind === "between" && thousands.low === 150000 && thousands.high === 410000, "thousands separators and an en dash");
  const debris = parseRange("104 mg/dl <= 99.9");
  check(debris?.kind === "atMost" && debris.high === 99.9, "OCR debris before a comparator is dropped");
  const first = parseRange("Desirable < 200; Borderline 200-239");
  check(first?.kind === "atMost" && first.high === 200, "the first statement wins (< 200 before 200-239)");
  check(parseRange("Not printed") === null, "text with no number is no range");
}

console.log("\n2) the range scale over 30 ranges");
{
  const ranges: Array<[string, number]> = [
    ["7.2 – 7.8", 8], ["7.2 – 7.8", 7.5], ["7.2 – 7.8", 6.9], ["7.2 – 7.8", 12],
    ["12 – 16 g/dL", 6.4], ["12 – 16 g/dL", 10.2], ["12 – 16 g/dL", 16.1], ["12 – 16 g/dL", 14],
    ["136 – 145 mEq/L", 122], ["3.5 – 5.1 mEq/L", 6.8], ["0.5 – 1.1 mg/dL", 8.6], ["200 – 900 pg/mL", 198],
    ["240.24 – 870.68 ng/dL", 238], ["150000 – 410000 /µL", 72000], ["4000 – 10000 /µL", 13400],
    ["≥ 60 mL", 6], ["≥ 60 mL", 75], ["≥ 16 million/mL", 6.6], ["≥ 4 %", 3], ["≥ 30 %", 41],
    ["≤ 35%", 38], ["≤ 20%", 21], ["< 5.7 %", 9.2], ["< 5.7 %", 5.1], ["< 200 mg/dL", 260], ["< 100 mg/dL", 40],
    ["70 to under 100 mg/dL", 188], ["70 to under 100 mg/dL", 85], ["-2 to 2", -5], ["0 – 40 U/L", 400]
  ];
  let inRail = 0;
  let farEnough = 0;
  let labelsApart = 0;
  let outsideCount = 0;
  for (const [range, value] of ranges) {
    const s = buildMarkerScale(row({ elementKey: "x", status: "high", referenceText: range, printedRange: range, measuredValue: value, measuredUnit: "" }));
    if (!s) {
      check(false, `a scale for ${value} against ${range}`);
      continue;
    }
    if (s.position >= 4 && s.position <= 96) inRail++;
    const ticks = s.ticks.map((t) => t.at);
    if (s.gapSide !== "inside") {
      outsideCount++;
      if (Math.min(...ticks.map((t) => Math.abs(t - s.position))) >= 8 - 1e-9) farEnough++;
    }
    if (ticks.length === 1 || (ticks.length === 2 && Math.abs(ticks[1] - ticks[0]) === 50)) labelsApart++;
  }
  check(inRail === ranges.length, `every "You" is within 4 to 96 of the rail (${inRail}/${ranges.length})`);
  check(farEnough === outsideCount, `every value outside the range is at least 8 points from the nearest end (${farEnough}/${outsideCount})`);
  check(labelsApart === ranges.length, `end labels are 50 points apart or alone (${labelsApart}/${ranges.length})`);

  const ph = buildMarkerScale(row({ elementKey: "semen-ph", status: "high", referenceText: "7.2 – 7.8", printedRange: "7.2 – 7.8", measuredValue: 8 }));
  check(ph?.gapText === "0.2 pH units above the range", `semen pH 8 against 7.2 to 7.8 says "0.2 pH units above the range" (${ph?.gapText})`);
  check(Boolean(ph && ph.position > 75 && ph.position < 96 && !ph.clamped), "semen pH 8 sits past the range end, not clamped");
  const far = buildMarkerScale(row({ elementKey: "alt", status: "high", referenceText: "0 – 40 U/L", measuredValue: 400, measuredUnit: "U/L" }));
  check(far?.clamped === "above" && far.position === 96, "a value far above the range sits at the edge with an arrow");
  check(far?.gapText === "360 U/L above the range", "the exact distance keeps its unit");
  const egfr = buildMarkerScale(row({ elementKey: "egfr", status: "low", referenceText: "≥ 60 mL", measuredValue: 6, measuredUnit: "mL" }));
  check(egfr?.unit === "mL/min/1.73 m²" && egfr.gapText === "54 mL/min/1.73 m² below the lower limit", "eGFR shows mL/min/1.73 m²");
  const testo = buildMarkerScale(row({ elementKey: "testosterone", status: "low", referenceText: "240.24 – 870.68 ng/dL", measuredValue: 238, measuredUnit: "ng/dL" }));
  check(testo?.bandLabel === "240.24 to 870.68 ng/dL" && testo.gapText === "2.24 ng/dL below the range", "range ends are never rounded");
  check(formatDiff(8, 7.8) === "0.2" && formatDiff(198, 200) === "2", "distances use the report's decimals");
  const hba1c = buildMarkerScale(row({ elementKey: "hba1c", status: "high", referenceText: "< 5.7 %", measuredValue: 5.7, measuredUnit: "%" }));
  check(hba1c?.gapSide === "above", "a value at an exclusive limit is outside the range, as the verdict says");
}

console.log("\n3) the range shown is the one the verdict used");
{
  const a = row({ elementKey: "bun", status: "high", referenceText: "9 – 23 mg/dL", printedRange: "7 – 25 mg/dL", measuredValue: 112, measuredUnit: "mg/dL" });
  check(gaugeRangeText(a) === "9 – 23 mg/dL" && rangeName(a, gaugeRangeText(a)) === STANDARD_RANGE, "the analyzer's range first, named Standard range when the lab printed another");
  const b = row({ elementKey: "semen-volume", status: "normal", referenceText: "1.4 to under 5.5 mL", printedRange: "1.4 – 5.5 ml", measuredValue: 2.8, measuredUnit: "ml" });
  check(rangeName(b, gaugeRangeText(b)) === LAB_RANGE, "the same limits written two ways are the lab's range");
}

console.log("\n4) meal plans");
{
  const F = (id: string, role: FoodItem["role"], group: FoodItem["group"] = "grain", extra: Partial<FoodItem> = {}): FoodItem => ({ id, emoji: "x", name: id, group, why: "", sourceRefs: ["WHO"], role, ...extra });
  const foods = [
    F("water", "drink", "drink"), F("sunlight", "habit", "herb"), F("fast-sugar", "action"), F("papaya-leaf-juice", "drink", "herb", { name: "Papaya leaf juice", tags: ["herbal"] }),
    F("dal", "main"), F("roti", "main"), F("curd", "breakfast", "protein"), F("nuts", "snack", "protein"), F("oil", "habit", "herb")
  ];
  const plan = buildMealPlan(foods, 7);
  const slotted = plan.days.flatMap((d) => d.meals.map((m) => m.food.id));
  check(plan.enough && !slotted.some((id) => ["water", "sunlight", "fast-sugar", "papaya-leaf-juice", "oil"].includes(id)), "no drink, habit, first-aid step, herbal juice or oil fills a slot");
  check(new Set(slotted).size >= 3, "at least 3 distinct meal foods are used when 3 exist");
  check(!plan.rotated && plan.distinct < 7, "fewer than 7 foods never claims variety");
  check(plan.everyDay.map((f) => f.id).join(",") === "water,sunlight,oil", "drinks and habits show once as Every day (never the first-aid step or a herbal juice)");
  check(plan.days.every((d) => new Set(d.meals.map((m) => m.food.id)).size === d.meals.length), "no food twice in one day");
  const few = buildMealPlan([F("dal", "main"), F("water", "drink", "drink")], 7);
  check(!few.enough && few.mealFoodCount === 1, "one meal food is not a plan");
  const topped = buildMealPlan([F("dal", "main")], 7, { topUp: [F("rice", "main"), F("veg", "main", "vegetable"), F("juice", "drink", "drink")] });
  check(topped.enough && topped.toppedUp && topped.distinct === 3, "a short list is topped up with the body system's meal foods only");
  const many = buildMealPlan(["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => F(id, "main")), 7);
  check(many.rotated && many.distinct >= 7, "7 or more foods rotate for variety");
}

console.log("\n5) splitNormals and the sort order");
{
  const split = splitNormals([
    row({ elementKey: "hdl", status: "normal", referenceText: "40 – 60", printedRange: "40 – 60", measuredValue: 50 }),
    row({ elementKey: "uric-acid", status: "normal", referenceText: "3.5 – 7.2 mg/dL", printedRange: "2.5 – 6.2 mg/dL", measuredValue: 6.8, measuredUnit: "mg/dL" }),
    row({ elementKey: "vitamin-x", status: "informational", notJudged: "No range was printed for a child of this age.", measuredValue: 3 }),
    row({ elementKey: "hdl", status: "normal", referenceText: "40 – 60", measuredValue: 50 })
  ]);
  check(split.inRange.length === 1 && split.inRange[0].elementKey === "hdl", "a judged in-range row is In range (deduped by test)");
  check(split.outsidePrinted.length === 1 && split.outsidePrinted[0].elementKey === "uric-acid", "uric acid 6.8 against a printed 2.5 to 6.2 is outside the lab's print");
  check(split.notJudged.length === 1 && split.notJudged[0].elementKey === "vitamin-x", "a Not judged row is never In range");

  const needs = [
    row({ elementKey: "alt", status: "low", organSlug: "liver", organName: "Liver", urgency: "routine", measuredValue: 4 }),
    row({ elementKey: "hemoglobin", status: "low", urgency: "soon", measuredValue: 10 }),
    row({ elementKey: "platelets", status: "low", urgency: "urgent", measuredValue: 72000 }),
    row({ elementKey: "ggt", status: "high", organSlug: "liver", organName: "Liver", urgency: "routine", measuredValue: 90 }),
    row({ elementKey: "ferritin", status: "low", organSlug: "immune", organName: "Immune System", urgency: "routine", measuredValue: 6 })
  ];
  const page = buildNutritionGroups(needs, [], { sex: "F", age: 30 });
  check(page.groups[0].slug === "blood" && page.groups[0].results[0].analysis.elementKey === "platelets", "the group and result with the most urgent result come first");
  check(page.groups[0].results.some((r) => r.analysis.elementKey === "ferritin") && page.groups[0].regrouped, "decision D7: ferritin shows in the Blood group");
  const liver = page.groups.find((g) => g.slug === "liver");
  check(liver?.results.map((r) => r.analysis.elementKey).join(",") === "ggt,alt", "within a group, more help from diet comes first (GGT high before ALT low)");
  check(page.groups.every((g) => g.results.every((r) => r.fix && r.fix.eat.length >= 3)), "every result lists at least 3 foods for an adult");
  check(page.groups.every((g) => g.results.every((r) => (r.fix?.help ?? null) !== null)), "every result has a help level");
}

console.log("\n6) group foods by age, pregnancy and Veg only");
{
  const needs = [
    row({ elementKey: "hemoglobin", status: "low", urgency: "soon", measuredValue: 9.8 }),
    row({ elementKey: "mcv", status: "low", urgency: "soon", measuredValue: 68 })
  ];
  const at = (p: ReportPatient, vegOnly = false) => buildNutritionGroups(needs, [], p, { vegOnly }).groups[0];
  const baby = at({ ageDays: 60, ageBand: "infant" });
  check(baby.plan.eat.length === 1 && baby.plan.eat[0].name === "Breast milk or infant formula only", "2 months: exactly the milk item, no top-up");
  check(baby.results.every((r) => r.fix?.eat.length === 1 && r.fix.eat[0].name === "Breast milk or infant formula only"), "2 months: every result lists the milk item only");
  const infant = at({ ageDays: 244, age: 0.667, ageBand: "infant" });
  const infantNames = infant.plan.eat.map((f) => f.name).join(" | ");
  check(infant.plan.eat.length >= 4, `8 months: the group has at least 4 foods (${infant.plan.eat.length})`);
  check(!/honey|juice|coconut water/i.test(infantNames), "8 months: no honey, juice or coconut water");
  const wholeNut = infant.plan.eat.filter((f) => /\b(nuts?|almonds?|walnuts?|peanuts?|cashews?)\b/i.test(f.name) && !/ground|paste|butter|powder/i.test(`${f.name} ${f.howToEat ?? ""}`));
  check(wholeNut.length === 0, `8 months: no whole nuts${wholeNut.length ? ` (${wholeNut.map((f) => f.name).join(", ")})` : ""}`);
  const pregnant = at({ sex: "F", age: 28, pregnant: true, trimester: 3 });
  check(!pregnant.plan.eat.some((f) => f.tags?.includes("liver") || /\bliver\b/i.test(f.name)), "third trimester: no liver item in the group");
  const veg = at({ sex: "F", age: 30 }, true);
  check(veg.plan.eat.length >= 2 && veg.plan.eat.every((f) => (f.diet ?? "veg") === "veg"), "Veg only: no egg or non-veg food in the group, top-up included");
  check(veg.results.every((r) => r.fix && r.fix.eat.length >= 1 && r.fix.eat.every((f) => (f.diet ?? "veg") === "veg")), "Veg only: every result still lists vegetarian foods");
}

console.log("\n7) one doctor line at most");
{
  const base = { why: "", eat: [], goEasy: [], supportOnly: true, leftOut: [], toppedUp: false, vegHidden: 0, variants: [], warnings: [], sources: [], direction: "high" as const };
  type Fix = Parameters<typeof doctorFor>[0];
  const notConcern = { ...base, help: { level: "not-a-concern" as const, sourceRefs: ["CLINICAL"] } } as unknown as Fix;
  check(doctorFor(notConcern, "soon") === null, "not a concern and soon: no doctor box");
  check(doctorFor(notConcern, "urgent")?.urgency === "urgent", "not a concern but urgent: one urgent line");
  const ownLine = { ...base, help: { level: "a-little" as const, sourceRefs: ["WHO"] }, doctor: { text: "Ask your doctor.", urgency: "routine" as const } };
  const d = doctorFor(ownLine as unknown as Fix, "urgent");
  check(d?.text === "Ask your doctor." && d.urgency === "urgent", "the entry's own line, raised to the analyzer's urgency");
  const noLine = { ...ownLine, doctor: undefined } as unknown as Fix;
  check(doctorFor(noLine, "soon")?.text === "Show this result to your doctor soon.", "no line of its own and soon: one plain line");
  check(doctorFor(noLine, "routine") === null, "no line of its own and routine: none");
}

console.log("\n8) classical passages");
{
  const pool = [{ quote: "Take walnuts with milk." }, { quote: "Many meals should be eaten with water and a handful of rice." }, { quote: "Sesame is praised." }];
  const nuts: FoodItem = { id: "nuts-handful", emoji: "x", name: "Walnuts, almonds and peanuts, a small handful", group: "protein", why: "", sourceRefs: [], role: "snack", searchTerms: ["walnut", "almond", "peanut"] };
  check(matchPassages(nuts, pool).length === 1, "a food matches by its own search terms (walnut), not by 'handful'");
  const plain: FoodItem = { id: "plain-water", emoji: "x", name: "Plain water through the day", group: "drink", why: "", sourceRefs: [], role: "drink" };
  check(matchPassages(plain, pool).length === 0, "generic words (plain, water, through) never match");
  const habit: FoodItem = { id: "sesame-habit", emoji: "x", name: "Sesame oil in small amounts", group: "herb", why: "", sourceRefs: [], role: "habit" };
  check(matchPassages(habit, pool).length === 0, "a habit gets no passage");
  const action: FoodItem = { id: "fast-sugar", emoji: "x", name: "15 g of fast sugar in water", group: "grain", why: "", sourceRefs: [], role: "action" };
  check(matchPassages(action, pool).length === 0, "a first-aid step gets no passage");
}

console.log(failed === 0 ? "\n✓ all nutrition view-model checks passed" : `\n✗ ${failed} nutrition view-model check(s) failed`);
process.exit(failed ? 1 : 0);
