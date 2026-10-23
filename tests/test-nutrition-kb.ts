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
import type { NutritionEntry } from "../frontend/lib/nutrition-kb.js";
import type { OrganElementResult, OrganReport, OrganReportEntry, ReportPatient } from "../frontend/lib/types.js";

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

/* ── Age bands, fertility plan, risk labels ───────────────────────────────
 * The banned patterns below are written here on purpose, independent of the
 * rule table in nutrition-kb.ts, so the test checks the rule, not the code.
 * Sources: WHO (milk only to 6 months; no salt, sugar or honey in first
 * foods), AAP (no honey under 1, whole nuts choke under 5, no caffeine for
 * young children); alcohol, tobacco and herbal preparations never under 18. */
type Banned = { label: string; re: RegExp; unless?: RegExp; under: number; side: "both" | "eat" };
const BANNED: Banned[] = [
  { label: "honey", re: /\bhoney\b/i, under: 12, side: "both" },
  { label: "whole nuts", re: /\b(nuts?|almonds?|walnuts?|cashews?|peanuts?|pistachios?)\b/i, unless: /ground|butter|paste|powder/i, under: 60, side: "both" },
  { label: "tea or coffee", re: /\b(tea|coffee|caffeine)\b/i, under: 144, side: "both" },
  { label: "alcohol or tobacco", re: /\b(alcohol|beer|wine|tobacco)\b/i, under: 216, side: "both" },
  { label: "herbal preparation", re: /ashwagandha|shatavari|kaunch|mucuna|safed musli|brahmi|shankhpushpi|arjuna|chyawanprash/i, under: 216, side: "both" },
  { label: "added salt", re: /\bsalt\b/i, under: 12, side: "eat" },
  { label: "milk drink", re: /\b(turmeric|warm|fortified)\s+milk\b/i, under: 12, side: "eat" },
  { label: "herbal infusion", re: /\btulsi\b/i, under: 12, side: "both" }
];
const banned = (text: string, months: number, side: "eat" | "goEasy" | "note") =>
  BANNED.filter((b) => months < b.under && (b.side === "both" || side === "eat") && b.re.test(text) && !(b.unless && b.unless.test(text)));

const PATIENTS: Array<{ label: string; months: number | null; patient: ReportPatient }> = [
  { label: "newborn 5 days", months: 5 / 30.4375, patient: { ageDays: 5, ageBand: "newborn" } },
  { label: "infant 3 months", months: 91 / 30.4375, patient: { ageDays: 91, ageBand: "infant" } },
  { label: "infant 8 months", months: 243 / 30.4375, patient: { ageDays: 243, ageBand: "infant" } },
  { label: "toddler 2 years", months: 24, patient: { age: 2, ageBand: "toddler" } },
  { label: "child 4 years", months: 48, patient: { age: 4, ageBand: "child" } },
  { label: "child 8 years", months: 96, patient: { age: 8, ageBand: "child" } },
  { label: "adolescent 15 years", months: 180, patient: { age: 15, ageBand: "adolescent" } },
  { label: "adult 30 years", months: 360, patient: { age: 30, ageBand: "adult", sex: "M" } },
  { label: "age unknown", months: null, patient: { sex: "F" } }
];

const { ageMonthsOf, entryForAge, nutritionForOrgan, diseaseDisplayName, MALE_FERTILITY, MILK_ONLY } = kb;

/** One lab marker of a report, with only what the food rules read. */
function element(key: string, status: OrganElementResult["status"]): OrganElementResult {
  return { key, name: key, unit: "", normalText: "", whyNormalMatters: "", fixes: [], status, statusNote: "" };
}

console.log("\n4) age is read from the report header");
for (const p of PATIENTS) {
  const got = ageMonthsOf(p.patient);
  const ok = p.months === null ? got === null : got !== null && Math.abs(got - p.months) < 0.01;
  check(ok, `${p.label}: ${p.months === null ? "no age → null" : `${p.months.toFixed(1)} months`} (got ${got === null ? "null" : got.toFixed(1)})`);
}
check(ageMonthsOf({ ageBand: "infant" }) === 1, "band only (infant) → the band's lower edge, 1 month");
check(ageMonthsOf(null) === null, "no patient → null");

console.log("\n5) every organ and disease list, every age band: nothing below its age");
for (const p of PATIENTS) {
  const problems: string[] = [];
  const entries: Array<[string, NutritionEntry | null]> = [
    ...ORGAN_SLUGS.map((s): [string, NutritionEntry | null] => [`organ:${s}`, nutritionForOrganSlug(s, p.patient)]),
    ...FOOD_DISEASES.map((s): [string, NutritionEntry | null] => {
      const base = nutritionForDiseaseSlug(s);
      return [`disease:${s}`, base ? entryForAge(base, p.months) : null];
    })
  ];
  for (const [label, entry] of entries) {
    if (!entry) {
      problems.push(`${label}: no entry`);
      continue;
    }
    for (const f of entry.eat) for (const b of banned(f.name, p.months ?? 9999, "eat")) problems.push(`${label} eat "${f.name}" (${b.label})`);
    for (const f of entry.goEasy) for (const b of banned(f.name, p.months ?? 9999, "goEasy")) {
      // The baby lists name honey and whole nuts as warnings ("never before 1 year", "choking risk").
      if (/never before 1 year|choking risk/i.test(f.why)) continue;
      problems.push(`${label} limit "${f.name}" (${b.label})`);
    }
    if (entry.note) for (const b of banned(entry.note, p.months ?? 9999, "note")) {
      if (b.label === "honey" || b.label === "whole nuts" || b.label === "added salt") continue; // the feeding notes warn about these
      problems.push(`${label} note (${b.label})`);
    }
    if (p.months !== null && p.months < 6) {
      const onlyMilk = entry.eat.length === 1 && /breast milk|infant formula/i.test(entry.eat[0].name);
      if (!onlyMilk) problems.push(`${label}: not milk only under 6 months`);
    }
  }
  check(problems.length === 0, `${p.label}: ${entries.length} lists clean${problems.length ? ": " + problems.slice(0, 6).join("; ") : ""}`);
}
{
  const adult = PATIENTS.find((p) => p.label === "adult 30 years")!.patient;
  const unknown = PATIENTS.find((p) => p.label === "age unknown")!.patient;
  const same = ORGAN_SLUGS.every(
    (s) => nutritionForOrganSlug(s, adult) === nutritionForOrganSlug(s) && nutritionForOrganSlug(s, unknown) === nutritionForOrganSlug(s)
  );
  check(same, "an adult or an unknown age gets the lists unchanged");
}
{
  const fourYears = nutritionForOrganSlug("heart", { age: 4 });
  check(/choking/i.test(fourYears?.note ?? ""), "under 5: the note warns about whole nuts and choking");
  const lungs8m = nutritionForOrganSlug("lungs", { ageDays: 243 });
  check(!/honey/i.test(lungs8m?.eat.map((f) => f.name).join(" ") ?? ""), "8 months: no honey in the lungs foods");
  check(!/steam/i.test(lungs8m?.note ?? ""), "child: no steam inhalation note (scald risk)");
}

console.log("\n6) male fertility plan: foods only, herbs only as 'talk to your doctor', no dose");
{
  const all = [...MALE_FERTILITY.eat, ...MALE_FERTILITY.goEasy];
  const text = JSON.stringify(MALE_FERTILITY);
  const note = MALE_FERTILITY.note ?? "";
  check(MALE_FERTILITY.eat.every((f) => f.group !== "herb"), "no herb-group item in the eat list");
  check(!all.some((f) => /ashwagandha|shatavari|kaunch|mucuna|safed musli/i.test(f.name)), "no herbal preparation as a food or a limit item");
  check(!/bromelain/i.test(text), "no 'bromelain' (it is in pineapple, not banana)");
  check(!/\d\s*(mg|mcg|µg|iu)\b/i.test(text), "no dose (number + mg, mcg or IU) anywhere");
  check(/ashwagandha/i.test(note) && /talk to your doctor/i.test(note), "herbs named only in the note, with 'talk to your doctor'");
  check(/walnut/i.test(MALE_FERTILITY.eat.map((f) => f.name).join(" ")), "walnuts and nuts are in the plan");
  check(MALE_FERTILITY.eat.some((f) => /fish/i.test(f.name) && foodDiet(f) === "nonveg"), "oily fish, tagged non-veg");
  check(/zinc/i.test(text) && /selenium/i.test(text), "zinc and selenium food sources named");
  check(
    MALE_FERTILITY.goEasy.some((f) => /processed/i.test(f.name)) && MALE_FERTILITY.goEasy.some((f) => /alcohol/i.test(f.name)),
    "limits processed meat and alcohol"
  );
  auditEntry("MALE_FERTILITY", MALE_FERTILITY);
}

console.log("\n7) the reproductive organ drives a food card (the /care/foods and Nutrition plans agree)");
{
  const semenOrgan: OrganReportEntry = {
    organSlug: "reproductive",
    organName: "Reproductive System",
    bodyRegion: "lower-abdomen",
    summary: "",
    hasData: true,
    overallStatus: "low",
    elements: [element("sperm-concentration", "low"), element("total-motility", "low")]
  };
  const semenReport = (patient?: ReportPatient): OrganReport => ({ organs: [semenOrgan], organsWithData: 1, totalMeasured: 2, patient });
  const food = nutritionForReport(semenReport({ sex: "M", age: 30 }), []);
  check(food.byOrgan.length === 1 && food.byOrgan[0].entry === MALE_FERTILITY, "a low semen analysis gets the male fertility card");
  const noSex = nutritionForReport(semenReport(), []);
  check(noSex.byOrgan[0]?.entry === MALE_FERTILITY, "sex not printed but a semen analysis: still the male plan");
  const female = nutritionForOrgan({ organSlug: "reproductive", elements: [element("testosterone", "high")] }, { sex: "F", age: 27 });
  check(
    !!female && !/testes/i.test(JSON.stringify(female)) && /talk to your doctor/i.test(female.note ?? ""),
    "a woman's reproductive markers get the general plan (no male-only lines)"
  );
  check(foodsSummaryText(food).includes("Walnuts"), "the consult share carries the fertility foods");
  const normalOrgan: OrganReportEntry = {
    ...semenOrgan,
    overallStatus: "normal",
    elements: semenOrgan.elements.map((e) => ({ ...e, status: "normal" as const }))
  };
  const allNormal = nutritionForReport({ organs: [normalOrgan], organsWithData: 1, totalMeasured: 2 }, []);
  check(allNormal.byOrgan.length === 0, "an organ with every value in range drives no 'personalised' card");
}

console.log("\n8) babies: milk only under 6 months, first foods from 6 to 11 months");
{
  const liverOnly = (patient: ReportPatient): OrganReport => ({ ...report, organs: [report.organs[0]], patient });
  const under6 = nutritionForReport(liverOnly({ ageDays: 60, ageBand: "infant" }), diseases);
  check(
    under6.byDisease.length === 0 && under6.byOrgan.length === 0 && under6.forAge?.entry === MILK_ONLY,
    "2 months: one plan, breast milk or formula only"
  );
  check(/breast milk/i.test(foodsSummaryText(under6)), "2 months: the share says breast milk or formula");
  const at8 = nutritionForReport(liverOnly({ ageDays: 243, ageBand: "infant" }), diseases);
  check(/first foods/i.test(at8.forAge?.title ?? ""), "8 months: the first-foods card comes first");
  const share = foodsSummaryText(at8);
  const eatLine = share.split("\n").find((l) => l.startsWith("Eat more")) ?? "";
  check(eatLine.length > 0 && !/honey|\btea\b|coffee|\bnuts?\b|walnut|almond/i.test(eatLine), "8 months: the share's 'Eat more' line has no honey, tea or nuts");
  check(!/\btea\b|alcohol|green tea/i.test(share), "8 months: no tea or alcohol anywhere in the share");
}

console.log("\n9) a risk range is labelled as one");
{
  const food = nutritionForReport(report, [{ slug: "diabetes", name: "Diabetes", score: 0.45, evidence: [], evidenceSnippets: [], tier: "risk" }]);
  check(food.byDisease[0]?.name === "Diabetes (risk range, not a diagnosis)", `risk-tier card labelled (${food.byDisease[0]?.name})`);
  check(diseaseDisplayName({ name: "Diabetes (risk range)", tier: "risk" }) === "Diabetes (risk range)", "an already-labelled name is not labelled twice");
  check(diseaseDisplayName({ name: "Diabetes" }) === "Diabetes", "a confirmed disease keeps its name");
  check(diseaseDisplayName({ name: "Liver disease (clinical)" }) === "Liver disease", "the analyzer's (clinical) tag is not shown");
  check(
    diseaseDisplayName({ name: "Diabetes risk (clinical)", tier: "risk" }) === "Diabetes risk (risk range, not a diagnosis)",
    "a risk-tier name has one bracket, not two"
  );
  // Found from lab values alone (no report words, so no text snippets): a lab finding, not a disease.
  check(
    diseaseDisplayName({ name: "Liver disease (clinical)", evidenceSnippets: [] }) === "Liver disease (lab finding)",
    "a lab-only liver finding is named a lab finding"
  );
  check(diseaseDisplayName({ name: "Liver disease (clinical)", evidenceSnippets: ["fatty liver"] }) === "Liver disease", "named in the report's words, it keeps its name");
  check(diseaseDisplayName({ name: "Heart disease risk (clinical)", evidenceSnippets: [] }) === "Heart disease risk", "a name that already says risk is not relabelled");
}

console.log("\n10) an organ plan follows the direction of the abnormal value (Phase 5b review)");
{
  const organ = (organSlug: string, elements: OrganElementResult[]): OrganReportEntry => ({
    organSlug,
    organName: ORGAN_NAME[organSlug] ?? organSlug,
    bodyRegion: "upper-abdomen",
    summary: "",
    hasData: true,
    overallStatus: elements.some((e) => e.status === "high") ? "high" : "low",
    elements
  });
  const adult: ReportPatient = { age: 45, ageBand: "adult", sex: "M" };
  const NEUTRAL = kb.NO_ORGAN_PLAN_NOTE;

  const hypo = nutritionForOrgan(organ("pancreas", [element("fasting-glucose", "low")]), adult);
  check(!!hypo && hypo.note === NEUTRAL, "low glucose: the neutral entry, not the diabetes plan");
  check(!/karela|bitter gourd|methi|fenugreek|jamun/i.test(JSON.stringify(hypo)) && !hypo?.goEasy.some((f) => /sugar/i.test(f.name)), "no sugar-lowering foods and no 'go easy on sugar' for a low glucose");
  const high = nutritionForOrgan(organ("pancreas", [element("fasting-glucose", "high")]), adult);
  check(/bitter gourd/i.test(JSON.stringify(high)), "a high glucose keeps the pancreas plan");

  const hyper = nutritionForOrgan(organ("thyroid", [element("tsh", "low"), element("free-t4", "high")]), adult);
  check(!!hyper && hyper.note === NEUTRAL && !/iodine|iodised|thyroid medicine/i.test(JSON.stringify(hyper)), "hyperthyroid (TSH low, FT4 high): no iodine foods and no thyroid-medicine note");
  const hypoT = nutritionForOrgan(organ("thyroid", [element("tsh", "high")]), adult);
  check(/iodine/i.test(JSON.stringify(hypoT)), "a high TSH keeps the thyroid plan");

  const poly = nutritionForOrgan(organ("blood", [element("hemoglobin", "high")]), adult);
  check(poly?.note === NEUTRAL, "a high haemoglobin does not get the iron-building plan");
  const lowNa = nutritionForOrgan(organ("kidney", [element("sodium", "low")]), adult);
  check(lowNa?.note === NEUTRAL && !/adequate water/i.test(JSON.stringify(lowNa)), "a low sodium does not get 'adequate water'");
  const kid = nutritionForOrgan(organ("pancreas", [element("fasting-glucose", "low")]), { age: 6, ageBand: "child" });
  check(kid?.note?.startsWith(NEUTRAL) === true && !/karela|bitter gourd/i.test(JSON.stringify(kid)), "a child's low glucose: the neutral entry too, with the child notes");

  // The consult share and /care/foods read the whole report.
  const report: OrganReport = { organs: [organ("pancreas", [element("fasting-glucose", "low")])], organsWithData: 1, totalMeasured: 1, patient: adult };
  const share = foodsSummaryText(nutritionForReport(report, []));
  check(!/karela|bitter gourd|methi|sugar & sweets|sugary drinks/i.test(share), "the consult share for a low glucose names no diabetes foods");

  // A disease plan reuses its organ's plan, so it follows the same direction check:
  // /care/foods showed the kidney plan under "Chronic kidney disease" while the
  // Kidneys card said that plan did not fit this report.
  const kidneyReport: OrganReport = {
    organs: [organ("kidney", [element("creatinine", "high"), element("sodium", "low")])],
    organsWithData: 1,
    totalMeasured: 2,
    patient: adult
  };
  const kidneyFood = nutritionForReport(kidneyReport, [{ slug: "kidney-disease", name: "Chronic kidney disease (clinical)", score: 0.9, evidence: [], evidenceSnippets: ["end-stage renal disease"] }]);
  check(kidneyFood.byDisease[0]?.entry.note === NEUTRAL && kidneyFood.byOrgan[0]?.entry.note === NEUTRAL, "the kidney disease card and the Kidneys card show the same neutral entry");
  const plainKidney = nutritionForReport({ ...kidneyReport, organs: [organ("kidney", [element("creatinine", "high")])] }, [{ slug: "kidney-disease", name: "Chronic kidney disease", score: 0.9, evidence: [], evidenceSnippets: ["ckd"] }]);
  check(plainKidney.byDisease[0]?.entry.note !== NEUTRAL, "with every kidney result the way the plan was written for, the disease card keeps the plan");
}

console.log("\n11) a baby whose age is printed '0 Y' (infant band, no exact age) gets milk only");
{
  const food = nutritionForReport({ organs: [report.organs[0]], organsWithData: 1, totalMeasured: 1, patient: { ageBand: "infant", sex: "M" } }, diseases);
  check(food.forAge?.entry === MILK_ONLY && food.byOrgan.length === 0 && food.byDisease.length === 0, "the band's first month is used: breast milk or formula only");
}

console.log(failed === 0 ? "\n✓ all nutrition-KB checks passed" : `\n✗ ${failed} nutrition-KB check(s) failed`);
process.exit(failed ? 1 : 0);
