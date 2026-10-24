/**
 * Nutrition matrix (DESIGN 8.3): every sample report through the real analyzer, then through the
 * one resolution function every food surface shares.
 *
 * Run:  node scripts/run-env-cmd.mjs npx tsx tests/test-nutrition-matrix.ts   (USE_PRODUCTION_DB=0)
 *
 * Reports: the shipped samples (frontend/public/test-reports/manifest.json), the de-identified
 * semen OCR text (data/report-gold), the children's fixtures (data/test-reports/children), the
 * inline cases of the nutrition audit and the synthetic texts in data/test-reports/nutrition
 * (patient ids only, no names). Each report goes through analyzeReportTextAsync, the function the
 * analyze route calls.
 *
 * For every result that needs attention, with Veg only off and on:
 *  - foods: at least 1, at least 3 from 6 months (2 with Veg only, or a vegetarian note);
 *    under 6 months exactly the milk item;
 *  - one help level of the four, with known sources; at most one doctor line; none for a result
 *    that is usually not a concern;
 *  - none of the banned strings ("0 foods", "Food is not the way to treat this result",
 *    "No specific food is known", "No meal plan is made for this result");
 *  - the Health Journal path (buildNutritionGroups), the Lab results dialog and /care/elements
 *    (the context from the analyzed rows) and Body Health Lab (the organ report's statuses) give
 *    the same foods in the same order, the same help level and the same doctor line;
 *  - the Lab results dialog's steps carry no analyzer food step and exactly one "When to see a
 *    doctor" step; the /care/elements text names the help level and the first food;
 *  - an organ's foods are the same on /care/foods, Body Health Lab and the journal group (by id,
 *    where the journal did not regroup the results, decision D7);
 *  - children: no food or supplement amount, weight-loss percentage or adult threshold in any
 *    shown text; pregnancy: no liver or herbal item; high potassium: no concentrated-potassium
 *    food; low sodium: no "water through the day"; a man sees no female-only words and a woman
 *    no male-only words in the hormone results, folate low and the reproductive group (A12).
 * The 9 synthetic texts added for this test must reach the results they were written for, unless
 * a key is listed in KNOWN_ANALYZER_GAPS with its reason. Results the lab printed HIGH or LOW that
 * the analyzer does not read (track R) are counted and listed, not failed.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { analyzeReportTextAsync } from "../src/report/analyzeReport.js";
import type { ElementOrganAnalysis, OrganReport, OrganReportEntry, ReportPatient } from "../frontend/lib/types.js";
import type { ResolvedElementFix } from "../frontend/lib/nutrition-elements.js";
import type { FoodItem, NutritionEntry } from "../frontend/lib/nutrition-kb.js";

/** The frontend package loads as CommonJS under tsx: read named exports, or `.default` for the interop shape. */
async function load<T>(path: string, probe: string): Promise<T> {
  const raw = (await import(path)) as Record<string, unknown>;
  return (probe in raw ? raw : (raw.default as Record<string, unknown>) ?? raw) as T;
}
const NE = await load<typeof import("../frontend/lib/nutrition-elements.js")>("../frontend/lib/nutrition-elements.js", "nutritionForElement");
const KB = await load<typeof import("../frontend/lib/nutrition-kb.js")>("../frontend/lib/nutrition-kb.js", "nutritionForReport");
const CTX = await load<typeof import("../frontend/lib/nutrition-context.js")>("../frontend/lib/nutrition-context.js", "nutritionContextFor");
const VM = await load<typeof import("../frontend/components/report/journal/nutrition-view-model.js")>(
  "../frontend/components/report/journal/nutrition-view-model.js",
  "buildNutritionGroups"
);
const SURF = await load<typeof import("../frontend/components/report/ElementFoods.js")>(
  "../frontend/components/report/ElementFoods.js",
  "reportNutritionContext"
);
const { nutritionForElement } = NE;
const { nutritionForReport, nutritionForOrgan, foodsSummaryText, helpText, SOURCES, MILK_ONLY, foodDiet } = KB;
const { nutritionContextFor, splitHowToFix } = CTX;
const { buildNutritionGroups } = VM;
const { reportNutritionContext, resultSteps, resultFixText, systemNameOf } = SURF;

const ROOT = join(import.meta.dirname ?? process.cwd(), "..");

let failed = 0;
let passed = 0;
const failures: string[] = [];
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) {
    passed++;
    return;
  }
  failed++;
  const line = `  FAIL ${msg}${got === undefined ? "" : ` (got ${JSON.stringify(got).slice(0, 300)})`}`;
  failures.push(line);
  console.error(line);
}

/* ── the reports ──────────────────────────────────────────────────────────── */
type Rep = { id: string; text: string; synthetic?: boolean };
const reports: Rep[] = [];
const manifest = JSON.parse(readFileSync(join(ROOT, "frontend/public/test-reports/manifest.json"), "utf8")) as Array<{ id: string; file: string }>;
for (const m of manifest) reports.push({ id: `sample ${m.id}`, text: readFileSync(join(ROOT, "frontend/public", m.file), "utf8") });
reports.push({ id: "gold semen-ocr-scanned", text: readFileSync(join(ROOT, "data/report-gold/semen-ocr-scanned.txt"), "utf8") });
for (const f of readdirSync(join(ROOT, "data/test-reports/children")).filter((f) => f.endsWith(".txt")).sort())
  reports.push({ id: `child ${f}`, text: readFileSync(join(ROOT, "data/test-reports/children", f), "utf8") });
const M = "Age/Sex: 52 Years / Male\n";
const INLINE: Array<[string, string]> = [
  ["inline child 18m ALT", "Age: 18 Months  Sex: M\nSGPT (ALT) 60 U/L\nTotal Leucocyte Count 9000 /uL"],
  ["inline child 3y Hb 6", "Age: 3 Years  Sex: F\nHemoglobin 6.0 g/dL\nPlatelet Count 250000 /uL"],
  ["inline pregnancy t2 Hb 10.2", "Age/Sex: 28 Y / F\nClinical: 24 weeks pregnant (second trimester)\nHemoglobin 10.2 g/dL\nPlatelet Count 250000 /uL"],
  ["inline neonate Hb 9", "NEONATAL LABORATORY REPORT (synthetic)\nAge/Sex: 0 Y / M\nHemoglobin 9.0 g/dL\nPlatelet Count 250000 /uL 150000 - 450000"],
  ["inline sick child 8y no ranges", "Age/Sex: 8 Y / M\nSGPT (ALT) 450 U/L\nSGOT (AST) 380 U/L\nSerum Creatinine 4.5 mg/dL\nBlood Urea 180 mg/dL\nTSH 80 uIU/mL\nHemoglobin 9.0 g/dL"],
  ["inline infant 6w conjugated", "Age/Sex: 6 Weeks / F\nDirect Bilirubin 6.5 mg/dL 0.0 - 0.3\nGGT 400 U/L 10 - 160\nTotal Bilirubin 9 mg/dL 0.3 - 12"],
  ["inline infant 3m Hb 9.2", "Age/Sex: 3 Months / F\nHemoglobin 9.2 g/dL 9.5 - 14.0\nPlatelet Count 250000 /uL 150000 - 450000"],
  ["inline child 7y glucose low", "Age/Sex: 7 Y / F\nFasting Blood Glucose 2.0 mmol/L 3.9 - 5.6"],
  ["inline child 6y glucose 38", "Age/Sex: 6 Y / M\nFasting Blood Glucose 38 mg/dL 60 - 100"],
  ["inline adult hyperthyroid", M + "TSH 0.02 mIU/L 0.4 - 4.2\nFree T4 3.1 ng/dL 0.8 - 1.8"],
  ["inline adult potassium 6.1", M + "Potassium 6.1 mEq/L 3.5 - 5.1"],
  ["inline adult lymphocytes 48", M + "Lymphocytes 48 % 20 - 40"],
  ["inline adult folate low", M + "Serum Folate 2.1 ng/mL 3.38 - 20"],
  ["inline semen no age", "Semen analysis\nSperm Concentration 4.0 Million/ml >16\nTotal Motility 34% >42\nLiquefaction: 30 min"],
  // Review 2026-10-24 (clinical review's cases): children's hormones, a first-trimester pregnancy, CKD with high phosphorus.
  ["inline girl 7y puberty", "Age/Sex: 7 Y / F\nLH 6.2 mIU/mL 0.1 - 0.4\nFSH 6.8 mIU/mL 0.4 - 3.0\nEstradiol 45 pg/mL 0 - 20"],
  ["inline boy 10y puberty", "Age/Sex: 10 Y / M\nLH 9.8 mIU/mL 0.1 - 1.5\nFSH 7.2 mIU/mL 0.3 - 4.6\nTestosterone 210 ng/dL 7 - 130"],
  ["inline boy 15y low T", "Age/Sex: 15 Y / M\nTestosterone 120 ng/dL 300 - 1000\nLH 0.4 mIU/mL 1.7 - 8.6\nFSH 0.5 mIU/mL 1.5 - 12.4\nProlactin 40 ng/mL 4 - 15"],
  [
    "inline pregnancy t1 thyroid",
    "Age/Sex: 26 Y / F\nClinical: 10 weeks pregnant (first trimester)\nSerum Ferritin 8 ng/mL 15 - 150\nTSH 6.2 uIU/mL 0.4 - 4.0\nHemoglobin 9.6 g/dL 11 - 15\nFasting Blood Glucose 101 mg/dL 70 - 92"
  ],
  ["inline adult CKD phosphorus", M + "eGFR 25 mL/min/1.73m2 >90\nSerum Creatinine 3.1 mg/dL 0.7 - 1.3\nPotassium 4.9 mEq/L 3.5 - 5.1\nPhosphorus 5.9 mg/dL 2.5 - 4.5\nHemoglobin 9.8 g/dL 13 - 17"],
  ["inline child 4y lipids", "Age/Sex: 4 Y / M\nLDL Cholesterol 160 mg/dL < 110\nTotal Cholesterol 240 mg/dL < 170\nSGPT (ALT) 80 U/L 5 - 40"]
];
for (const [id, text] of INLINE) reports.push({ id, text });
for (const f of readdirSync(join(ROOT, "data/test-reports/nutrition")).filter((f) => f.endsWith(".txt")).sort())
  reports.push({ id: f.replace(/\.txt$/, ""), text: readFileSync(join(ROOT, "data/test-reports/nutrition", f), "utf8"), synthetic: true });

/** What each synthetic text added for this test is written to reach (key:direction). */
const REACH: Record<string, string[]> = {
  "syn-cbc-differential-absolute": [
    "monocytes:high", "eosinophils:high", "basophils:high", "absolute-neutrophils:low",
    "absolute-lymphocytes:high", "absolute-monocytes:high", "absolute-eosinophils:high", "absolute-basophils:high"
  ],
  "syn-thyroid-total-high": ["t3:high", "t4:high", "tsh:low"],
  "syn-thyroid-total-low": ["t3:low", "t4:low", "free-t3:low", "tsh:high"],
  "syn-abg-spo2-low": ["spo2:low"],
  "syn-iron-studies-high-capacity": ["iron-serum:low", "tibc:high", "uibc:high", "ferritin:low", "hemoglobin:low"],
  "syn-hormones-female-day21": ["progesterone:low", "dheas:high", "testosterone:high"],
  "syn-hormones-male": ["testosterone:low", "fsh:high", "lh:high", "prolactin:high", "estradiol:high"],
  "syn-pregnancy-diabetes": ["fasting-glucose:high", "hba1c:high", "hemoglobin:low"],
  "syn-child-8y-kidney": ["creatinine:high", "egfr:low", "potassium:high", "phosphorus:high", "hemoglobin:low"]
};
/** Keys a REACH file does not reach today, with the reason (shrinks as track R lands). Empty today. */
const KNOWN_ANALYZER_GAPS: Record<string, string> = {};

/* ── what a patient reads ─────────────────────────────────────────────────── */
const BANNED = [/\b0 foods\b/i, /Food is not the way to treat this result/i, /No specific food is known/i, /No meal plan is made for this result/i];
/** A food or supplement amount (not a lab threshold such as mg/dL), a weight-loss share or a per-kg dose. */
const CHILD_AMOUNT = [
  /\b\d+(?:\.\d+)?\s*(?:g|ml|mg|mcg|µg|IU|kcal|tablespoons?|teaspoons?)\b(?!\s*\/)/i,
  /\bg per kg\b/i,
  /percent of (?:your )?body weight/i
];
/**
 * Content for one sex only (A12): PCOS, the menstrual cycle, menopause and pregnancy advice for a
 * woman; sperm, testes and fatherhood for a man. A general list of causes that names pregnancy
 * ("from pregnancy needs") is information for anyone and is allowed.
 */
const FEMALE_ONLY = /PCOS|menstrua|\bcycle\b|menopaus|ovar|become pregnant|pregnancy test|planning a pregnancy|trying to conceive/i;
const MALE_ONLY = /sperm|semen|testes|testic|father/i;
const HORMONE_KEYS = new Set(["amh", "fsh", "lh", "estradiol", "progesterone", "prolactin", "testosterone", "dheas"]);
/* Review 2026-10-24: what the clinical review found reaching the wrong patient. */
/** Weight-loss advice: never in pregnancy (ADA Standards of Care, section 15). */
const WEIGHT_LOSS = /percent of (?:your )?body weight|\bweight loss (?:helps|if)\b|\blos(?:e|ing) extra weight\b|\baim to lose\b/i;
/** Dairy, nuts, seeds, dals, eggs and fish: with a high phosphorus each carries the dietitian note (KDIGO 2024). */
const PHOS_FOOD = /\b(milk|curd|buttermilk|chaas|lassi|paneer|cheese|nuts?|walnuts|almonds|peanuts|seeds|sesame|til|dals?|legumes|chana|rajma|eggs?|fish|sardine|mackerel|seafood)\b/i;
/** Greens and guava leave the list under a potassium limit (the warfarin "steady greens" line stays). */
const K_REVIEW_FOOD = /green leafy|leafy greens|including greens|guava/i;
/** A child's hormone result is read for age and puberty: no fertility or adult-cycle words. */
const CHILD_HORMONE_WORDS = /sperm|semen|testes|testic|father|fertility|\bcycle\b|menopaus|PCOS|ovar/i;

function foodTexts(f: FoodItem & { contextNotes?: string[] }): string[] {
  return [f.name, f.why, f.howToEat ?? "", ...(f.contextNotes ?? [])];
}
/** Every line a result's answer can put on screen. */
function fixTexts(fix: ResolvedElementFix): string[] {
  return [
    fix.why,
    fix.help ? helpText(fix.help) : "",
    fix.note ?? "",
    fix.sharedNote ?? "",
    fix.doctor?.text ?? "",
    ...(fix.askDoctor ?? []),
    fix.ageNote ?? "",
    fix.vegNote ?? "",
    ...fix.warnings,
    ...fix.leftOut.map((l) => l.text),
    ...fix.eat.flatMap(foodTexts),
    ...fix.goEasy.flatMap(foodTexts)
  ].filter(Boolean);
}
function entryTexts(e: NutritionEntry): string[] {
  return [e.note ?? "", ...e.eat.flatMap(foodTexts), ...e.goEasy.flatMap(foodTexts), ...(e.results ?? []).flatMap((r) => [helpText(r.help), r.doctor?.text ?? ""])].filter(Boolean);
}
const ids = (xs: readonly FoodItem[]) => xs.map((f) => f.id);
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");
const isNeed = (a: Pick<ElementOrganAnalysis, "status" | "flag">) =>
  a.status !== "informational" && (a.flag === "H" || a.flag === "L" || a.status === "low" || a.status === "high" || a.status === "abnormal");

/** Printed HIGH or LOW lines of a synthetic text ("Serum Iron: 34 ug/dL [LOW] ..."). */
function printedFlags(text: string): Array<{ label: string; flag: string }> {
  const out: Array<{ label: string; flag: string }> = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/\[(HIGH|LOW)\]/);
    if (m && line.includes(":")) out.push({ label: line.slice(0, line.indexOf(":")).trim(), flag: m[1]! });
  }
  return out;
}

/* ── the matrix ───────────────────────────────────────────────────────────── */
let resultCount = 0;
let reportCount = 0;
const printedNotRead: string[] = [];

for (const rep of reports) {
  const result = await analyzeReportTextAsync(rep.text);
  reportCount++;
  const analyses = (result.medicalAnalysis ?? []) as ElementOrganAnalysis[];
  const organReport = result.organReport as unknown as OrganReport;
  const patient: ReportPatient | null = (organReport?.patient as ReportPatient | undefined) ?? null;
  const session = { organReport, medicalAnalysis: analyses };
  const needs = analyses.filter(isNeed);
  const normals = analyses.filter((a) => !isNeed(a));
  const needKeys = new Set(needs.map((a) => `${a.elementKey}:${a.status === "abnormal" ? "high" : a.status}`));

  // The 9 texts written for this test reach what they were written for.
  for (const want of REACH[rep.id] ?? []) {
    const gap = KNOWN_ANALYZER_GAPS[`${rep.id} ${want}`];
    if (gap) console.log(`  known analyzer gap: ${rep.id} ${want} (${gap})`);
    else check(needKeys.has(want), `${rep.id}: ${want} reaches Needs attention`, [...needKeys]);
  }
  if (rep.synthetic) {
    const read = needs.map((a) => `${a.elementName} ${a.elementKey}`.toLowerCase());
    for (const p of printedFlags(rep.text)) {
      const word = p.label.toLowerCase().replace(/\(.*?\)/g, "").trim().split(/\s+/).filter((w) => w.length > 1);
      if (!read.some((r) => word.some((w) => r.includes(w)))) printedNotRead.push(`${rep.id}: ${p.label} [${p.flag}]`);
    }
  }
  if (!needs.length) continue;

  // One context per page: the journal's, Lab results' and the care pages' (all from the analyzed rows).
  const ctxSurface = reportNutritionContext(session);
  const ctxLabs = nutritionContextFor(analyses, patient);
  const months = ctxSurface.months;
  const page = buildNutritionGroups(needs, normals, patient);
  const pageVeg = buildNutritionGroups(needs, normals, patient, { vegOnly: true });
  const journalFix = new Map(page.groups.flatMap((g) => g.results.map((r) => [r.analysis.elementKey, r] as const)));
  const journalFixVeg = new Map(pageVeg.groups.flatMap((g) => g.results.map((r) => [r.analysis.elementKey, r] as const)));
  const organEl = new Map<string, OrganReportEntry["elements"][number]>();
  for (const o of organReport?.organs ?? []) for (const e of o.elements) if (e.status !== "not-found") organEl.set(e.key, e);

  const seen = new Set<string>();
  for (const a of needs) {
    if (seen.has(a.elementKey)) continue;
    seen.add(a.elementKey);
    resultCount++;
    const at = `${rep.id} ${a.elementKey} ${a.status}`;
    const j = journalFix.get(a.elementKey);
    const fix = j?.fix ?? null;
    check(Boolean(fix && fix.help), `${at}: the journal resolves it with a help level`);
    if (!fix || !fix.help) continue;

    // Foods for every result, help level, one doctor line.
    const min = months !== null && months < 6 ? 1 : 3;
    check(fix.eat.length >= min, `${at}: at least ${min} foods`, ids(fix.eat));
    if (months !== null && months < 6) check(sameSet(ids(fix.eat), ids(MILK_ONLY.eat)), `${at}: under 6 months, milk only`, ids(fix.eat));
    check(["a-lot", "a-little", "little-effect", "not-a-concern"].includes(fix.help.level), `${at}: a known help level`, fix.help.level);
    check(fix.help.sourceRefs.length > 0 && fix.help.sourceRefs.every((s) => s in SOURCES), `${at}: the help level cites known sources`, fix.help.sourceRefs);
    if (fix.help.level === "not-a-concern") check(!fix.doctor, `${at}: usually not a concern carries no doctor line`, fix.doctor);
    for (const t of fixTexts(fix)) for (const b of BANNED) check(!b.test(t), `${at}: no "${b.source}"`, t);

    // Veg only: never empty, egg and non-veg hidden.
    const jv = journalFixVeg.get(a.elementKey)?.fix;
    check(Boolean(jv && jv.eat.length >= 1), `${at}: Veg only still lists a food`);
    if (jv) {
      check(jv.eat.every((f) => foodDiet(f) === "veg"), `${at}: Veg only shows no egg or non-veg food`, ids(jv.eat.filter((f) => foodDiet(f) !== "veg")));
      if (months === null || months >= 6) check(jv.eat.length >= 2 || Boolean(jv.vegNote), `${at}: Veg only lists 2 foods or says why not`, ids(jv.eat));
    }

    // Agreement (A9): the Lab results dialog, /care/elements and Body Health Lab give the journal's answer.
    const labs = nutritionForElement(a.elementKey, a.status, patient, { ctx: ctxLabs });
    const care = nutritionForElement(a.elementKey, a.status, patient, { ctx: ctxSurface });
    const el = organEl.get(a.elementKey);
    const bhl = el ? nutritionForElement(a.elementKey, el.status, patient, { ctx: ctxSurface }) : null;
    for (const [name, other] of [["Lab results", labs], ["/care/elements", care], ["Body Health Lab", bhl]] as const) {
      if (!other) {
        check(name === "Body Health Lab", `${at}: ${name} resolves the result`);
        continue;
      }
      check(ids(other.eat).join("|") === ids(fix.eat).join("|"), `${at}: ${name} lists the journal's foods in the same order`, { journal: ids(fix.eat), [name]: ids(other.eat) });
      check(other.help?.level === fix.help.level && (other.help && helpText(other.help)) === helpText(fix.help), `${at}: ${name} shows the journal's help level`, other.help);
      check((other.doctor?.text ?? "") === (fix.doctor?.text ?? ""), `${at}: ${name} shows the journal's doctor line`, other.doctor);
    }
    const labsVeg = nutritionForElement(a.elementKey, a.status, patient, { ctx: ctxLabs, vegOnly: true });
    if (jv && labsVeg) check(ids(labsVeg.eat).join("|") === ids(jv.eat).join("|"), `${at}: with Veg only, Lab results lists the journal's foods`);

    // A11: the Lab results dialog and /care/elements never print an analyzer food step next to the app's foods.
    const steps = resultSteps(a.howToFix, labs, a.urgency);
    const split = splitHowToFix(a.howToFix ?? []);
    const shown = [...steps.care.slice(0, 3), ...(steps.doctor ? [steps.doctor] : [])];
    check(split.food.every((f) => !shown.includes(f)), `${at}: Lab results shows no analyzer food step`, split.food);
    check(shown.filter((s) => /^when to see a doctor/i.test(s)).length === (split.doctorTiming ? 1 : 0), `${at}: Lab results has one "When to see a doctor" step`, shown);
    check(!shown.some((s) => /jaggery|Iron-rich diet|Pair iron with vitamin C/i.test(s)), `${at}: Lab results shows none of the old food lines`, shown);
    if (j?.doctor || labs?.doctor) check(Boolean(steps.doctor), `${at}: Lab results carries the one doctor message`, steps);
    if (labs?.doctor) check(Boolean(steps.doctor?.includes(labs.doctor.text)), `${at}: the doctor message holds the app's doctor line`, steps.doctor);
    const careText = resultFixText(a.howToFix, care, a.urgency, systemNameOf(a.elementKey, a.organSlug));
    check(Boolean(care?.help) && careText.includes(helpText(care!.help!)), `${at}: /care/elements names the help level`, careText);
    check(Boolean(care?.eat[0]) && careText.includes(care!.eat[0]!.name), `${at}: /care/elements names the first food`, careText);
    if (care?.supportOnly) check(careText.includes("Everyday foods for your") && !careText.includes("Try:"), `${at}: /care/elements words little-effect foods as everyday foods (A5)`, careText);
    check(!/jaggery/i.test(careText) && split.food.every((f) => !careText.includes(f.replace(/\.$/, ""))), `${at}: /care/elements prints no analyzer food step`, careText);
    for (const b of BANNED) check(!b.test(careText), `${at}: /care/elements has no "${b.source}"`, careText);

    // Safety by report context (A6) and by sex (A12).
    const all = fixTexts(fix);
    if (months !== null && months < 216) {
      for (const t of all) for (const r of CHILD_AMOUNT) check(!r.test(t), `${at}: a child sees no amount (${r.source})`, t);
    }
    if (ctxSurface.pregnant) check(!fix.eat.some((f) => f.tags?.includes("liver") || f.tags?.includes("herbal")), `${at}: pregnancy shows no liver or herbal item`, ids(fix.eat));
    if (ctxSurface.potassiumLimit) check(!fix.eat.some((f) => f.tags?.includes("kHigh")), `${at}: high potassium shows no concentrated-potassium food`, ids(fix.eat));
    if (ctxSurface.sodiumLow) check(!fix.eat.some((f) => f.tags?.includes("fluidPush")), `${at}: low sodium shows no "water through the day"`, ids(fix.eat));
    const sexScoped = HORMONE_KEYS.has(a.elementKey) || (a.elementKey === "folate" && a.status === "low") || a.organSlug === "reproductive";
    if (sexScoped && ctxSurface.sex === "M") for (const t of all) check(!FEMALE_ONLY.test(t), `${at}: a man sees no female-only words`, t);
    if (sexScoped && ctxSurface.sex === "F") for (const t of all) check(!MALE_ONLY.test(t), `${at}: a woman sees no male-only words`, t);
    // Review 2026-10-24: pregnancy, phosphorus, potassium and a child's hormone results.
    if (ctxSurface.pregnant) {
      for (const t of all) check(!WEIGHT_LOSS.test(t), `${at}: pregnancy shows no weight-loss advice`, t);
      if (a.elementKey === "fasting-glucose" && a.status === "high") check(!/126 mg\/dL/.test(fix.doctor?.text ?? ""), `${at}: pregnancy reads glucose against the pregnancy limit`, fix.doctor);
      if (a.elementKey === "tsh" && a.status === "high") {
        check(!fix.goEasy.some((f) => /iodine/i.test(f.name)), `${at}: pregnancy is not told to avoid iodine supplements`, ids(fix.goEasy));
        check(fix.doctor?.urgency === "soon" || fix.doctor?.urgency === "urgent", `${at}: a pregnancy's high TSH goes to the doctor soon`, fix.doctor);
      }
    }
    if (ctxSurface.phosphorusHigh && (months === null || months >= 6)) {
      for (const f of fix.eat) {
        if (PHOS_FOOD.test(f.name) && !/breast milk/i.test(f.name)) check(Boolean(f.contextNotes?.some((n) => /phosphorus is high/i.test(n))), `${at}: a phosphorus-rich food carries the phosphorus note`, f.name);
      }
    }
    if (ctxSurface.potassiumLimit) check(!fix.eat.some((f) => K_REVIEW_FOOD.test(f.name) && !/steady/i.test(f.name)), `${at}: a potassium limit shows no greens or guava`, ids(fix.eat));
    if (months !== null && months < 216 && HORMONE_KEYS.has(a.elementKey)) for (const t of all) check(!CHILD_HORMONE_WORDS.test(t), `${at}: a child's hormone result has no fertility or adult-cycle words`, t);
  }

  // Organ plans: /care/foods, Body Health Lab and the journal group agree (by id) where the grouping is the same.
  const food = nutritionForReport(organReport, (result.detectedDiseases ?? null) as never, { ctx: ctxSurface });
  const cards = food.byDisease.length + food.byOrgan.length + (food.forAge ? 1 : 0);
  check(cards > 0, `${rep.id}: /care/foods shows a food plan (never "No food plan yet")`);
  for (const t of food.byOrgan.flatMap((o) => entryTexts(o.entry))) for (const b of BANNED) check(!b.test(t), `${rep.id}: /care/foods has no "${b.source}"`, t);
  for (const o of organReport?.organs ?? []) {
    const flagged = o.elements.filter((e) => e.status === "low" || e.status === "high");
    if (!flagged.length) continue;
    const bhl = nutritionForOrgan(o, patient, { ctx: ctxSurface });
    const card = food.byOrgan.find((c) => c.organSlug === o.organSlug)?.entry;
    // Under 6 months /care/foods shows one card, milk only, whatever the report says.
    if (months !== null && months < 6) {
      check(Boolean(food.forAge) && sameSet(ids(food.forAge!.entry.eat), ids(MILK_ONLY.eat)), `${rep.id}: under 6 months /care/foods shows milk only`);
      continue;
    }
    check(Boolean(card), `${rep.id} ${o.organSlug}: /care/foods has the organ's card`);
    if (!bhl || !card) continue;
    check(sameSet(ids(card.eat), ids(bhl.eat)), `${rep.id} ${o.organSlug}: /care/foods and Body Health Lab list the same foods`);
    check(bhl.eat.length >= (months !== null && months < 6 ? 1 : 3), `${rep.id} ${o.organSlug}: Body Health Lab lists foods`, ids(bhl.eat));
    check((bhl.results ?? []).length === flagged.length, `${rep.id} ${o.organSlug}: every result says how much diet can help`, bhl.results?.map((r) => r.key));
    for (const r of bhl.results ?? []) {
      const own = journalFix.get(r.key)?.fix;
      if (own?.help) check(r.help.level === own.help.level, `${rep.id} ${r.key}: the organ card's help level is the result's`, r.help);
    }
    const group = page.groups.find((g) => g.slug === o.organSlug);
    if (group && !group.regrouped && sameSet(group.results.map((r) => r.analysis.elementKey), flagged.map((e) => e.key))) {
      check(sameSet(ids(group.plan.eat), ids(bhl.eat)), `${rep.id} ${o.organSlug}: the journal group lists the organ card's foods`, { journal: ids(group.plan.eat), organ: ids(bhl.eat) });
      check(sameSet(ids(group.plan.goEasy), ids(bhl.goEasy)), `${rep.id} ${o.organSlug}: the journal group has the organ card's limits`);
    }
    if (ctxSurface.sex === "M" && o.organSlug === "reproductive") for (const t of entryTexts(bhl)) check(!FEMALE_ONLY.test(t), `${rep.id}: a man's reproductive card has no female-only words`, t);
    if (ctxSurface.sex === "F" && o.organSlug === "reproductive") for (const t of entryTexts(bhl)) check(!MALE_ONLY.test(t), `${rep.id}: a woman's reproductive card has no male-only words`, t);
  }

  // The consult share says how much diet can help each result.
  const share = foodsSummaryText(food);
  check(share.length > 0, `${rep.id}: the consult share lists foods`);
  for (const b of BANNED) check(!b.test(share), `${rep.id}: the consult share has no "${b.source}"`, share);
  for (const o of food.byOrgan) for (const r of o.entry.results ?? []) check(share.includes(`How much diet can help: ${r.name}`), `${rep.id}: the share names ${r.name}`);
}

console.log(`\n${reportCount} reports, ${resultCount} results needing attention, ${passed} checks passed, ${failed} failed.`);
if (printedNotRead.length) {
  console.log(`\nKnown analyzer gaps (track R), counted and not failed: ${printedNotRead.length} printed HIGH or LOW lines not read:`);
  for (const p of printedNotRead) console.log(`  - ${p}`);
}
if (failed) {
  console.error(`\n${failed} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll nutrition matrix checks passed.");
