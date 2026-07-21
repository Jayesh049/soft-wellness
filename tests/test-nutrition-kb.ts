/**
 * Coverage tests for the healing-foods knowledge base (frontend/lib/nutrition-kb.ts).
 * Run:  npx tsx tests/test-nutrition-kb.ts
 *
 * Guarantees the "Foods that heal" cards always render with real content:
 *  - every organ slug has ≥1 "eat" food,
 *  - every food-relevant disease slug has ≥1 "eat" food,
 *  - every food carries an emoji and at least one source reference,
 *  - the report aggregator + share-summary helpers produce output.
 *
 * The KB lives in the frontend package (no "type":"module"), so it loads as CJS
 * under tsx — we use a dynamic import and fall back to `.default` to read its
 * exports regardless of the interop shape.
 */
type Kb = typeof import("../frontend/lib/nutrition-kb.js");

const raw = (await import("../frontend/lib/nutrition-kb.js")) as any;
const kb: Kb = raw.ORGAN_NAME ? raw : raw.default ?? raw;

const {
  ORGAN_NAME,
  SOURCE_LABELS,
  nutritionForOrganSlug,
  nutritionForDiseaseSlug,
  nutritionForReport,
  foodsSummaryText,
  entrySourceRefs
} = kb;

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) {
    console.log(`  ok    ${msg}`);
  } else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const ORGAN_SLUGS = Object.keys(ORGAN_NAME);
const FOOD_DISEASES = ["diabetes", "heart-disease", "kidney-disease", "liver-disease", "hypertension", "stroke"];

function hasEmoji(s: string): boolean {
  return /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}]/u.test(s);
}

const foodDiet = (kb as any).foodDiet as (f: any) => "veg" | "egg" | "nonveg";
const NONVEG_NAME = /\b(fish|seafood|meat|chicken|mutton|liver|prawn)\b/i;
const EGG_NAME = /\begg/i;

function auditEntry(label: string, entry: ReturnType<Kb["nutritionForOrganSlug"]>) {
  check(!!entry, `${label}: entry exists`);
  if (!entry) return;
  check(entry.eat.length >= 1, `${label}: has ≥1 "eat" food (${entry.eat.length})`);
  const all = [...entry.eat, ...entry.goEasy];
  const badEmoji = all.filter((f) => !hasEmoji(f.emoji)).map((f) => f.name);
  check(badEmoji.length === 0, `${label}: every food has an emoji${badEmoji.length ? " — missing: " + badEmoji.join(", ") : ""}`);
  const badSrc = all.filter((f) => !f.sourceRefs || f.sourceRefs.length === 0).map((f) => f.name);
  check(badSrc.length === 0, `${label}: every food has ≥1 source${badSrc.length ? " — missing: " + badSrc.join(", ") : ""}`);
  const unknown = entrySourceRefs(entry).filter((s) => !SOURCE_LABELS[s]);
  check(unknown.length === 0, `${label}: all source ids have labels${unknown.length ? " — unknown: " + unknown.join(", ") : ""}`);
  // Diet integrity: meat/fish must be tagged nonveg, eggs tagged egg, and a
  // vegetarian must always have ≥2 healing foods to eat.
  const untagged = all.filter((f) => NONVEG_NAME.test(f.name) && foodDiet(f) !== "nonveg").map((f) => f.name);
  check(untagged.length === 0, `${label}: meat/fish tagged nonveg${untagged.length ? " — " + untagged.join(", ") : ""}`);
  const badEgg = all.filter((f) => EGG_NAME.test(f.name) && foodDiet(f) === "veg").map((f) => f.name);
  check(badEgg.length === 0, `${label}: egg foods tagged egg${badEgg.length ? " — " + badEgg.join(", ") : ""}`);
  const vegCount = entry.eat.filter((f) => foodDiet(f) === "veg").length;
  check(vegCount >= 2, `${label}: ≥2 veg "eat" foods (${vegCount})`);
}

console.log("\n1) every organ slug has a foods entry");
for (const slug of ORGAN_SLUGS) auditEntry(`organ:${slug}`, nutritionForOrganSlug(slug));

console.log("\n2) every food-relevant disease has a foods entry");
for (const slug of FOOD_DISEASES) auditEntry(`disease:${slug}`, nutritionForDiseaseSlug(slug));

console.log("\n3) report aggregator + share summary");
const report = {
  organs: [
    { organSlug: "liver", organName: "Liver", bodyRegion: "upper-abdomen" as const, summary: "", elements: [], hasData: true, overallStatus: "high" as const },
    { organSlug: "pancreas", organName: "Blood sugar", bodyRegion: "upper-abdomen" as const, summary: "", elements: [], hasData: true, overallStatus: "high" as const }
  ],
  organsWithData: 2,
  totalMeasured: 6
};
const diseases = [
  { slug: "diabetes", name: "Diabetes", score: 0.9, evidence: [], evidenceSnippets: [] },
  { slug: "liver-disease", name: "Liver disease", score: 0.7, evidence: [], evidenceSnippets: [] }
];
const food = nutritionForReport(report, diseases);
check(food.byDisease.length >= 1, `report → byDisease has entries (${food.byDisease.length})`);
check(food.byOrgan.length >= 1, `report → byOrgan has entries (${food.byOrgan.length})`);
const summary = foodsSummaryText(food);
check(summary.includes("🍎") && summary.toLowerCase().includes("eat more"), "foodsSummaryText produces a shareable block");
check(foodsSummaryText(nutritionForReport(null, null)) === "", "empty report → empty summary");

console.log(failed === 0 ? "\n✓ all nutrition-KB checks passed" : `\n✗ ${failed} nutrition-KB check(s) failed`);
process.exit(failed ? 1 : 0);
