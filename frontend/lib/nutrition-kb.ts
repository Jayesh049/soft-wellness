/**
 * Healing-foods knowledge base: the nutrition data contract every food surface reads, the
 * sources, and the organ and report plans.
 *
 * Module layout (DESIGN sections 2 and 3):
 *   nutrition-bundles.ts   food data: evidence bundles, baby lists, everyday foods per body system
 *   nutrition-context.ts   the report context (age, pregnancy, kidneys, potassium, sodium, iron,
 *                          warfarin, diabetes), the age rules and the safety pipeline (applyContext)
 *   nutrition-elements.ts  the entry per test and direction (ELEMENT_FIX) and nutritionForElement,
 *                          the one resolution function every surface calls
 *   nutrition-kb.ts        this file: the types, help levels, sources, organ plans (buildOrganPlan)
 *                          and report plans; it re-exports the names that used to live here
 *
 * Every list a surface shows has passed the same pipeline, so a child never sees honey under 1,
 * whole nuts under 5, tea or coffee, alcohol or herbal preparations, and a report with weak
 * kidneys, high potassium, low sodium, high iron stores, warfarin, diabetes or a pregnancy gets
 * the same limits on every page. Educational, not a prescription: always review with a doctor.
 */
import type { OrganReport, OrganReportEntry, DiseaseHit, ReportPatient } from "./types";
import {
  MILK_ONLY,
  FIRST_FOODS,
  ORGAN_SUPPORT,
  organSupportFor,
  SUGAR,
  SUGAR_GOEASY,
  LIVER,
  LIVER_GOEASY,
  KIDNEY,
  KIDNEY_GOEASY,
  HEART,
  HEART_GOEASY,
  LIPID,
  LIPID_GOEASY
} from "./nutrition-bundles";
import {
  ageMonthsOf,
  ADULT_MONTHS,
  foodsForAge,
  noteForAge,
  childNotes,
  ageNoteFor,
  nutritionContextFor,
  entryForContext,
  foodsForContext,
  contextLinesFor,
  reportNutritionNotes,
  type NutritionContext,
  type NutritionContextRow
} from "./nutrition-context";
import { nutritionForElement, type DoctorLine } from "./nutrition-elements";

/* ── re-exports: these names moved to the files above; importers keep using nutrition-kb ── */
export {
  MILK_ONLY,
  FIRST_FOODS,
  FIRST_FOODS_NOTE,
  CHOKING_NOTE,
  CHILD_PORTION_NOTE,
  FERTILITY_HERB_NOTE,
  SEMEN_SHARED_NOTE,
  MALE_FERTILITY,
  ORGAN_SUPPORT,
  ORGAN_SYSTEM_NAME,
  organSupportFor
} from "./nutrition-bundles";
export {
  ADULT_MONTHS,
  AGE_RULES,
  HERBAL_PREPARATION,
  ageRuleHits,
  ageMonthsOf,
  foodsForAge,
  noteForAge,
  childNotes,
  ageNoteFor
} from "./nutrition-context";
export type { AgeRule } from "./nutrition-context";

/* ── foods ───────────────────────────────────────────────────────────────── */
export type FoodGroup = "fruit" | "vegetable" | "grain" | "protein" | "drink" | "herb";

/** Indian convention: dairy counts as veg; eggs are their own class. */
export type FoodDiet = "veg" | "egg" | "nonveg";

/** Where a food may appear in a meal plan. Only main, breakfast and snack fill meal slots. */
export type FoodRole = "main" | "breakfast" | "snack" | "drink" | "habit" | "action";

/** Safety tags read by the context rules in nutrition-context.ts. */
export type FoodTag =
  | "kHigh" // names a concentrated-potassium food: banana, orange or mosambi, potato, coconut water, juice, dried fruit
  | "kRich"
  | "pRich"
  | "highProtein"
  | "vitK"
  | "vitCWithMeal"
  | "ironBoost"
  | "liver"
  | "fish"
  | "nut"
  | "seed"
  | "juice"
  | "fluidPush"
  | "addedSugar"
  | "caffeine"
  | "herbal"
  | "adultOnly";

/**
 * A child rule on one food: hide it below an age, or show it adapted below an age (an adapted
 * text never carries an amount). Applies to eat and go-easy items. Rules are listed with the
 * smallest age first; for each field the first rule that applies wins.
 */
export type KidsRule = {
  underMonths: number;
  action: "hide" | "adapt";
  childName?: string;
  childHow?: string;
  childWhy?: string;
  rule: string;
  sourceRefs: string[];
};

/** A short "Traditional use" line from a classical text, shown under the guideline reason (decision D8). */
export type TraditionalUse = { text: string; sourceRefs: string[] };

export type FoodItem = {
  /** Canonical id ("coconut-water", "nuts-handful"): dedupe and clash checks use it, never the name. */
  id: string;
  emoji: string;
  name: string;
  group: FoodGroup;
  /** One short line on why it helps (the guideline reason). */
  why: string;
  /** Source ids (see SOURCES) backing this recommendation. */
  sourceRefs: string[];
  /** Dietary class: omitted means "veg" (plant or dairy). */
  diet?: FoodDiet;
  /** How to eat it: preparation, amount, timing. */
  howToEat?: string;
  /** Required on eat items; absent on go-easy items. */
  role?: FoodRole;
  tags?: FoodTag[];
  kids?: KidsRule[];
  /** Pregnancy: hide the food, or show a note with it. */
  pregnancy?: { action: "hide" | "note"; text: string; sourceRefs: string[] };
  /** Shown only when the report says the kidneys are weak, or phosphorus or potassium is high. */
  ckdNote?: string;
  /** Shown only when the report has a PT/INR row. */
  warfarinNote?: string;
  /** Go-easy items only: ids of eat foods this limit covers (the cross-result clash rule). */
  limits?: string[];
  /** Single food words for the classical passage match; absent on habit and action items. */
  searchTerms?: string[];
  /** Decision D8: a short classical "Traditional use" line, after the guideline reason. */
  traditionalUse?: TraditionalUse;
};

/** Resolved dietary class of a food (default veg). */
export function foodDiet(f: FoodItem): FoodDiet {
  return f.diet ?? "veg";
}

/** True when the food fits a vegetarian plate (dairy yes, eggs and meat no). */
export function isVegFood(f: FoodItem): boolean {
  return foodDiet(f) === "veg";
}

/* ── how much diet can help (decision D1: four labels) ───────────────────── */
export type HelpLevel = "a-lot" | "a-little" | "little-effect" | "not-a-concern";

export const HELP_LEVEL_TEXT: Record<HelpLevel, string> = {
  "a-lot": "Diet can help a lot",
  "a-little": "Diet can help a little",
  "little-effect": "Diet has little effect on this result; it is treated by your doctor",
  "not-a-concern": "Diet has little effect on this result; it is usually not a concern on its own"
};

/** Sort order for lists (a-lot first, not-a-concern last). */
export const HELP_LEVEL_RANK: Record<HelpLevel, number> = { "a-lot": 0, "a-little": 1, "little-effect": 2, "not-a-concern": 3 };

/** `text` replaces HELP_LEVEL_TEXT[level] where the result can be a normal body change (DESIGN 4.2). */
export type HelpInfo = { level: HelpLevel; sourceRefs: string[]; text?: string };

/** The words of a help level as shown: the entry's own text, else the label of its level. */
export function helpText(help: HelpInfo): string {
  return help.text ?? HELP_LEVEL_TEXT[help.level];
}

/** True for "little effect" and "not a concern": the list is everyday foods that support the body system. */
export function isSupportOnly(help: HelpInfo | null | undefined): boolean {
  return help?.level === "little-effect" || help?.level === "not-a-concern";
}

/* ── sources (DESIGN Appendix C, decision D9) ────────────────────────────── */
/**
 * read: the page was fetched and read; partly: landing page read, wording from a search snippet;
 * search: search snippet only; unreachable: could not be opened; clinical: clinical reasoning,
 * no source checked; classical: a classical Ayurveda text; general: a general reference with no
 * specific page checked (the ids used before the evidence audit).
 */
export type SourceStatus = "read" | "partly" | "search" | "unreachable" | "clinical" | "classical" | "general";
export type SourceMeta = { label: string; title?: string; url?: string; status: SourceStatus };

export const CLINICAL_SOURCE_LABEL = "Clinical reasoning, not yet checked against a guideline";

export const SOURCE_STATUS_TEXT: Record<SourceStatus, string> = {
  read: "Read from the source",
  partly: "Partly read; some wording comes from a search summary",
  search: "From a search summary only, not the full source",
  unreachable: "The source could not be opened; not yet checked",
  clinical: CLINICAL_SOURCE_LABEL,
  classical: "Classical Ayurveda text",
  general: "General reference; no specific page was checked"
};

export const SOURCES: Record<string, SourceMeta> = {
  // Evidence audit, 2026-10-18 (evidence.json sources).
  WHO_HD: { label: "WHO healthy diet", title: "WHO Healthy diet fact sheet", url: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet", status: "read" },
  WHO_IYCF: { label: "WHO infant feeding", title: "WHO Infant and young child feeding fact sheet", url: "https://www.who.int/news-room/fact-sheets/detail/infant-and-young-child-feeding", status: "read" },
  WHO_CF2023: { label: "WHO complementary feeding 2023", title: "WHO guideline for complementary feeding of infants and young children 6 to 23 months (2023)", url: "https://www.who.int/publications/i/item/9789240081864", status: "partly" },
  NIN_DGI2024: { label: "ICMR-NIN guidelines 2024", title: "ICMR-NIN Dietary Guidelines for Indians 2024", url: "https://www.nin.res.in/dietaryguidelines/pdfjs/locale/DGI24thJune2024fin.pdf", status: "unreachable" },
  IJMR_DGI: { label: "ICMR-NIN 2024 (IJMR review)", title: "IJMR review: Dietary guidelines across countries compared to the Dietary Guidelines for Indians 2024", url: "https://ijmr.org.in/dietary-guidelines-across-different-countries-comparisons-to-dietary-guidelines-for-indians-2024/", status: "read" },
  NIN_TEA: { label: "ICMR-NIN tea advice (press report)", title: "Press report of ICMR-NIN 2024 advice on tea and coffee (Onmanorama, 17 May 2024)", url: "https://onmanorama.com/lifestyle/health/2024/05/17/coffee-before-after-food-icmr.html", status: "search" },
  NIN_IFCT: { label: "Indian food composition tables", title: "ICMR-NIN Indian Food Composition Tables 2017", url: "https://www.nin.res.in/", status: "unreachable" },
  NIH_ODS: { label: "NIH supplement fact sheets", title: "NIH Office of Dietary Supplements fact sheets", url: "https://ods.od.nih.gov/factsheets/list-all/", status: "unreachable" },
  MLP_IRON: { label: "MedlinePlus: iron", title: "NIH MedlinePlus: Iron in diet", url: "https://medlineplus.gov/ency/article/002422.htm", status: "read" },
  MLP_B12: { label: "MedlinePlus: vitamin B12", title: "NIH MedlinePlus: Vitamin B12", url: "https://medlineplus.gov/ency/article/002403.htm", status: "read" },
  MLP_FOLATE: { label: "MedlinePlus: folic acid", title: "NIH MedlinePlus: Folic acid in diet", url: "https://medlineplus.gov/ency/article/002408.htm", status: "read" },
  MLP_VITD: { label: "MedlinePlus: vitamin D", title: "NIH MedlinePlus: Vitamin D", url: "https://medlineplus.gov/ency/article/002405.htm", status: "read" },
  MLP_WARFARIN: { label: "MedlinePlus: warfarin", title: "NIH MedlinePlus: Taking warfarin", url: "https://medlineplus.gov/ency/patientinstructions/000292.htm", status: "read" },
  MLP_HYPONA: { label: "MedlinePlus: low sodium", title: "NIH MedlinePlus: Hyponatremia (low blood sodium)", url: "https://medlineplus.gov/ency/article/000394.htm", status: "read" },
  MLP_HEMOCHROM: { label: "MedlinePlus: hemochromatosis", title: "NIH MedlinePlus Genetics: Hereditary hemochromatosis", url: "https://medlineplus.gov/genetics/condition/hereditary-hemochromatosis/", status: "read" },
  NHLBI_DASH: { label: "NHLBI DASH plan", title: "NIH NHLBI: DASH eating plan", url: "https://www.nhlbi.nih.gov/education/dash-eating-plan", status: "read" },
  AHA2021: { label: "AHA 2021", title: "AHA 2021 Dietary Guidance to Improve Cardiovascular Health (Circulation 2021;144:e472), via the ACC Ten Points to Remember summary", url: "https://www.acc.org/latest-in-cardiology/ten-points-to-remember/2021/11/23/19/45/2021-dietary-guidance-to-improve", status: "read" },
  ADA_SOC: { label: "ADA Standards of Care 2026", title: "ADA Standards of Care in Diabetes 2026, Section 5 (Diabetes Care 2026;49 Suppl 1)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC12690188/", status: "read" },
  ADA_HYPO: { label: "ADA low blood sugar", title: "ADA hypoglycemia infographic based on the Standards of Care 2025", url: "https://professional.diabetes.org/sites/dpro/files/2025-05/hypoglycemia-hcp-5-27-25.pdf", status: "read" },
  KDIGO2024: { label: "KDIGO 2024", title: "KDIGO 2024 Clinical Practice Guideline for CKD (Kidney Int 2024;105 Suppl 4S)", url: "https://kdigo.org/wp-content/uploads/2026/04/KDIGO-2024-CKD-Guideline.pdf", status: "read" },
  EASL2024: { label: "EASL 2024", title: "EASL-EASD-EASO 2024 Clinical Practice Guidelines on MASLD (J Hepatol 2024)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11519095/", status: "read" },
  ATA_IODINE: { label: "ATA: excess iodine", title: "American Thyroid Association statement on the potential risks of excess iodine", url: "https://www.thyroid.org/ata-statement-on-the-potential-risks-of-excess-iodine-ingestion-and-exposure/", status: "read" },
  ATA_HYPO: { label: "ATA: hypothyroidism", title: "American Thyroid Association: Hypothyroidism", url: "https://www.thyroid.org/hypothyroidism/", status: "read" },
  ATA_BROCHURE: { label: "ATA: iodine deficiency", title: "American Thyroid Association: Iodine deficiency brochure", url: "https://www.thyroid.org/iodine-deficiency/", status: "unreachable" },
  AAP_SOLIDS: { label: "AAP: starting solids", title: "AAP HealthyChildren: Starting solid foods", url: "https://www.healthychildren.org/English/ages-stages/baby/feeding-nutrition/Pages/Starting-Solid-Foods.aspx", status: "read" },
  AAP_HONEY_NUTS: { label: "AAP: honey and nuts", title: "AAP HealthyChildren: Botulism and toddler snack pages (search snippets)", url: "https://www.healthychildren.org/English/health-issues/conditions/infections/Pages/Botulism.aspx", status: "search" },
  EAU2025: { label: "EAU 2025", title: "EAU Guidelines on Sexual and Reproductive Health, Male infertility chapter", url: "https://uroweb.org/guidelines/sexual-and-reproductive-health/chapter/male-infertility", status: "read" },
  AUA_ASRM: { label: "AUA/ASRM", title: "AUA/ASRM Guideline: Diagnosis and Treatment of Infertility in Men", url: "https://www.auanet.org/guidelines-and-quality/guidelines/male-infertility", status: "partly" },
  FDA_GRAPEFRUIT: { label: "FDA: grapefruit and medicines", title: "US FDA: Grapefruit juice and some drugs don't mix", url: "https://www.fda.gov/consumers/consumer-updates/grapefruit-juice-and-some-drugs-dont-mix", status: "read" },
  FDA_FISH: { label: "FDA: eating fish", title: "US FDA/EPA: Advice about eating fish", url: "https://www.fda.gov/food/consumers/advice-about-eating-fish", status: "read" },
  ACR_GOUT2020: { label: "ACR gout 2020", title: "2020 ACR Guideline for the Management of Gout (via search snippets and RheumNow)", url: "https://rheumnow.com/content/new-acr-guidelines-gout-management", status: "search" },
  PCOS2023: { label: "PCOS guideline 2023", title: "2023 International Evidence-based Guideline for PCOS (search snippets)", url: "https://pubmed.ncbi.nlm.nih.gov/37983875/", status: "search" },
  PAPAYA_SR: { label: "Papaya extract review 2019", title: "Carica papaya extract in dengue: systematic review and meta-analysis (2019)", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6788024/", status: "search" },
  OCC_SPO2: { label: "Open Critical Care: SpO2", title: "Open Critical Care: Does anemia interfere with pulse oximeter accuracy?", url: "https://opencriticalcare.org/faq/does-anemia-interfere-with-pulse-oximeter-accuracy/", status: "search" },
  USDA_MIRROR: { label: "USDA food data (via a mirror)", title: "USDA FoodData Central values seen through third-party mirrors (not verified on fdc.nal.usda.gov)", url: "https://getfoodfacts.com/food/beets-raw-2685576", status: "search" },
  CLINICAL: { label: CLINICAL_SOURCE_LABEL, title: "Clinical reasoning; a clinician should confirm it before release", status: "clinical" },
  // The ids used before the evidence audit (legacy content and the Resources page).
  ADA: { label: "ADA", status: "general" },
  "ICMR-NIN": { label: "ICMR-NIN", status: "general" },
  WHO: { label: "WHO", status: "general" },
  HARVARD: { label: "Harvard", status: "general" },
  NIH: { label: "NIH", status: "general" },
  MAYO: { label: "Mayo Clinic", status: "general" },
  AAP: { label: "AAP", status: "general" },
  charaka_samhita_sharma_1949: { label: "Charaka Samhita", status: "classical" },
  sushruta_samhita_bhishagratna_1907: { label: "Sushruta Samhita", status: "classical" },
  ashtanga_hridaya_vagbhata_sanskrit_1939: { label: "Ashtanga Hridaya (Vagbhata)", status: "classical" },
  bhavaprakasha_nighantu_1933: { label: "Bhavaprakasha Nighantu", status: "classical" },
  dhanvantari_nighantu_1896: { label: "Dhanvantari Nighantu", status: "classical" },
  raja_nighantu_1896: { label: "Raja Nighantu", status: "classical" },
  // The classical books behind the "Traditional use" lines (decision D8; data/organ-evidence passages).
  ayurvedic_system_sengupta_1901: { label: "The Ayurvedic System of Medicine (Sen Gupta, 1901)", status: "classical" },
  sushruta_samhita_vol3_bhishagratna_1916: { label: "Sushruta Samhita, volume 3 (Bhishagratna, 1916)", status: "classical" }
};

/** id to label, built from SOURCES (ResourcesView and the nutrition tests read it). */
export const SOURCE_LABELS: Record<string, string> = Object.fromEntries(Object.entries(SOURCES).map(([id, m]) => [id, m.label]));

export function sourceLabel(id: string): string {
  return SOURCE_LABELS[id] ?? id;
}

export function sourceMeta(id: string): SourceMeta | undefined {
  return SOURCES[id];
}

/** The plain words for a source's status ("Clinical reasoning, not yet checked against a guideline"). */
export function sourceStatusText(id: string): string | undefined {
  const m = SOURCES[id];
  return m ? SOURCE_STATUS_TEXT[m.status] : undefined;
}

/** True when every source is clinical reasoning: never show such a claim as guideline-backed (D9). */
export function isClinicalOnly(sourceRefs: readonly string[]): boolean {
  return sourceRefs.length > 0 && sourceRefs.every((s) => SOURCES[s]?.status === "clinical");
}

/* ── organ and report plans ──────────────────────────────────────────────── */
/** One result behind an organ plan: what the "How much diet can help" rows show. */
export type OrganPlanResult = { key: string; name: string; direction: "low" | "high"; help: HelpInfo; doctor?: DoctorLine };

export type NutritionEntry = {
  eat: FoodItem[];
  goEasy: FoodItem[];
  note?: string;
  /** The out-of-range results this plan was built for (organ plans only). */
  results?: OrganPlanResult[];
  /** True when every result is "little effect" or "not a concern": word the list as support. */
  supportOnly?: boolean;
};

/** Display names for the organ slugs used in the report. */
export const ORGAN_NAME: Record<string, string> = {
  liver: "Liver",
  kidney: "Kidneys",
  heart: "Heart",
  pancreas: "Blood sugar (Pancreas)",
  thyroid: "Thyroid",
  blood: "Blood",
  lungs: "Lungs",
  bone: "Bones",
  immune: "Immunity",
  brain: "Brain & Nerves",
  reproductive: "Reproductive health"
};

/** Foods of several lists in order, each id once (the first one wins). */
function unionById(...lists: ReadonlyArray<readonly FoodItem[]>): FoodItem[] {
  const seen = new Set<string>();
  const out: FoodItem[] = [];
  for (const list of lists) for (const f of list) if (!seen.has(f.id)) {
    seen.add(f.id);
    out.push(f);
  }
  return out;
}

/* ── per-disease foods (food-relevant registry slugs), DESIGN 4.3 ── */
const HEART_DISEASE: NutritionEntry = { eat: unionById(HEART, LIPID), goEasy: unionById(HEART_GOEASY, LIPID_GOEASY) };
const DISEASE: Record<string, NutritionEntry> = {
  diabetes: { eat: SUGAR, goEasy: SUGAR_GOEASY },
  "liver-disease": { eat: LIVER, goEasy: LIVER_GOEASY },
  "kidney-disease": { eat: KIDNEY, goEasy: KIDNEY_GOEASY },
  "heart-disease": HEART_DISEASE,
  hypertension: { eat: HEART, goEasy: HEART_GOEASY, note: "The DASH eating plan (NHLBI) and less salt lower blood pressure." },
  stroke: HEART_DISEASE
};

/** The organ whose everyday foods top up a disease plan. */
const DISEASE_ORGAN: Record<string, string> = {
  diabetes: "pancreas",
  "liver-disease": "liver",
  "kidney-disease": "kidney",
  "heart-disease": "heart",
  hypertension: "heart",
  stroke: "heart"
};

/** True for anyone under 18 by the report's printed age. */
export function isChildPatient(patient?: ReportPatient | null): boolean {
  const months = ageMonthsOf(patient);
  return months !== null && months < ADULT_MONTHS;
}

/** The age for display: as printed when the report gave it, else counted from the parsed age. */
export function patientAgeText(patient?: ReportPatient | null): string | null {
  if (!patient) return null;
  if (patient.ageText?.trim()) return patient.ageText.trim();
  const months = ageMonthsOf(patient);
  if (months === null) return null;
  if (months < 1) {
    const days = Math.round(months * 30.4375);
    return `${days} ${days === 1 ? "day" : "days"}`;
  }
  if (months < 24) {
    const m = Math.floor(months);
    return `${m} ${m === 1 ? "month" : "months"}`;
  }
  return `${Math.floor(months / 12)} years`;
}

/** An entry made fit for the age: milk only under 6 months, filtered lists and child notes under 18. */
export function entryForAge(entry: NutritionEntry, months: number | null): NutritionEntry {
  if (months === null || months >= ADULT_MONTHS) return entry;
  if (months < 6) return MILK_ONLY;
  const notes = [noteForAge(entry.note, months), ...childNotes(months)].filter((n): n is string => Boolean(n));
  return {
    eat: foodsForAge(entry.eat, months, "eat"),
    goEasy: foodsForAge(entry.goEasy, months, "goEasy"),
    note: notes.join(" ")
  };
}

function isOutOfRange(status: string): boolean {
  return status === "low" || status === "high" || status === "abnormal";
}

export type OrganPlanOptions = { ctx?: NutritionContext; vegOnly?: boolean };

/** A food's family in an organ plan: its first search word ("dal", "egg", "curd"), else its own id. */
const familyOf = (f: FoodItem): string => f.searchTerms?.[0] ?? f.id;
/** A measured portion or a kidney note: the version a kidney report keeps when two share a family. */
const kidneyAware = (f: FoodItem): boolean => Boolean(f.tags?.some((t) => t === "highProtein" || t === "kRich"));

/**
 * One food per family (review 2026-10-24): two results' lists often hold near-copies of a food
 * with different portions ("Dals and legumes in measured portions" and "... in normal portions").
 * With weak kidneys the kidney-aware version wins, else the first id in alphabetical order, so
 * every surface keeps the same food whatever order its results come in.
 */
function onePerFamily(foods: readonly FoodItem[], kidney: boolean): FoodItem[] {
  const out: FoodItem[] = [];
  const at = new Map<string, number>();
  const better = (f: FoodItem, cur: FoodItem) => {
    const aware = kidney ? Number(kidneyAware(f)) - Number(kidneyAware(cur)) : 0;
    return aware !== 0 ? aware > 0 : f.id < cur.id;
  };
  for (const f of foods) {
    const i = at.get(familyOf(f));
    if (i === undefined) {
      at.set(familyOf(f), out.length);
      out.push(f);
    } else if (better(f, out[i]!)) out[i] = f;
  }
  return out;
}

/**
 * The one organ-plan builder (DESIGN 4.3). Resolves each out-of-range result with
 * nutritionForElement and the same context, so the group foods obey the same limits as each
 * result's own list: eat is the union of the resolved lists by id in result order (the first
 * wins), one food per family (onePerFamily); from 6 months it is topped up to at least 4 foods from the body system's everyday foods
 * (FIRST_FOODS from 6 to 11 months) through the same safety steps; under 6 months it is exactly
 * the milk item and is never topped up. go-easy is the union by id; `note` holds the distinct
 * shared notes, the report's context lines and the child's age note, each once.
 */
export function buildOrganPlan(
  results: ReadonlyArray<NutritionContextRow>,
  organSlug: string,
  patient?: ReportPatient | null,
  opts: OrganPlanOptions = {}
): NutritionEntry {
  const ctx = opts.ctx ?? nutritionContextFor(results, patient);
  const months = ctx.months;
  const planResults: OrganPlanResult[] = [];
  const eatLists: FoodItem[][] = [];
  const goEasyLists: FoodItem[][] = [];
  const notes: string[] = [];
  const addNote = (n?: string) => {
    if (n && !notes.includes(n)) notes.push(n);
  };
  for (const r of results) {
    const key = r.elementKey ?? r.key;
    if (!key || !isOutOfRange(r.status)) continue;
    const fix = nutritionForElement(key, r.status as "low" | "high" | "abnormal", patient, { ctx, vegOnly: opts.vegOnly, organSlug });
    if (!fix || !fix.help || fix.informational) continue;
    planResults.push({
      key,
      name: r.elementName ?? r.name ?? key,
      direction: fix.direction === "low" ? "low" : "high",
      help: fix.help,
      ...(fix.doctor ? { doctor: fix.doctor } : {})
    });
    eatLists.push(fix.eat);
    goEasyLists.push(fix.goEasy);
    addNote(fix.sharedNote);
    for (const w of fix.warnings) addNote(w);
  }
  const supportOnly = planResults.length === 0 || planResults.every((r) => isSupportOnly(r.help));
  if (months !== null && months < 6) {
    return { eat: MILK_ONLY.eat, goEasy: MILK_ONLY.goEasy, note: MILK_ONLY.note, results: planResults, supportOnly };
  }
  let eat = onePerFamily(unionById(...eatLists), ctx.kidney);
  let goEasy = unionById(...goEasyLists);
  if (planResults.length === 0) {
    const support = organSupportFor(organSlug, ctx.sex);
    eat = foodsForContext(support.eat, "eat", ctx, { vegOnly: opts.vegOnly });
    goEasy = foodsForContext(support.goEasy, "goEasy", ctx, { vegOnly: opts.vegOnly });
    for (const line of contextLinesFor(ctx, eat)) addNote(line);
  }
  if (eat.length < 4) {
    const candidates = months !== null && months < 12 ? FIRST_FOODS.eat : organSupportFor(organSlug, ctx.sex).eat;
    const seen = new Set(eat.map((f) => f.id));
    const families = new Set(eat.map(familyOf));
    for (const f of foodsForContext(candidates, "eat", ctx, { vegOnly: opts.vegOnly })) {
      if (eat.length >= 4) break;
      if (seen.has(f.id) || families.has(familyOf(f))) continue;
      seen.add(f.id);
      families.add(familyOf(f));
      eat = [...eat, f];
    }
  }
  addNote(ageNoteFor(months));
  return { eat, goEasy, ...(notes.length ? { note: notes.join(" ") } : {}), results: planResults, supportOnly };
}

/* ── lookups ──────────────────────────────────────────────────────────────── */
/**
 * The everyday foods of a body system (ORGAN_SUPPORT; REPRO for the reproductive slug whatever the
 * sex), made fit for the patient's age. An adult or an unknown age gets the very same object.
 */
export function nutritionForOrganSlug(slug?: string | null, patient?: ReportPatient | null): NutritionEntry | null {
  if (!slug) return null;
  const entry = ORGAN_SUPPORT[slug] ?? null;
  return entry ? entryForAge(entry, ageMonthsOf(patient)) : null;
}

/**
 * The foods for one organ of a report: buildOrganPlan over the organ's out-of-range values. The
 * reproductive system follows the sex (a semen analysis with no sex printed counts as male).
 * Every surface that shows an organ's foods (/care/foods, the consult share, Body Health Lab, the
 * organ steps) reads this, so they all follow the direction of each result.
 */
export function nutritionForOrgan(
  organ: Pick<OrganReportEntry, "organSlug" | "elements">,
  patient?: ReportPatient | null,
  opts: OrganPlanOptions = {}
): NutritionEntry | null {
  if (!organ.organSlug) return null;
  return buildOrganPlan(organ.elements, organ.organSlug, patient, opts);
}

export function nutritionForDiseaseSlug(slug?: string | null): NutritionEntry | null {
  if (!slug) return null;
  return DISEASE[slug] ?? null;
}

/**
 * A risk range (ADA prediabetes) is labelled as one, never shown as the disease.
 * The analyzer's "(clinical)" tag (which rule set found it) is not shown, so a
 * name never carries two brackets. A condition found from lab values alone (no
 * words in the report name it, so no text snippets) is a "lab finding", as
 * anemia and thyroid already are: two raised liver enzymes are not "Liver disease".
 */
export function diseaseDisplayName(
  d: Pick<DiseaseHit, "name" | "tier"> & Partial<Pick<DiseaseHit, "evidenceSnippets">>
): string {
  const name = d.name.replace(/\s*\(clinical\)\s*$/i, "").trim() || d.name;
  if (d.tier === "risk") return /risk range/i.test(name) ? name : `${name} (risk range, not a diagnosis)`;
  if (d.evidenceSnippets?.length === 0 && !/\brisk\b|lab finding/i.test(name)) return `${name} (lab finding)`;
  return name;
}

/** All distinct source ids referenced by an entry (for a citation strip). */
export function entrySourceRefs(entry: NutritionEntry): string[] {
  const set = new Set<string>();
  for (const f of [...entry.eat, ...entry.goEasy]) f.sourceRefs.forEach((s) => set.add(s));
  for (const r of entry.results ?? []) r.help.sourceRefs.forEach((s) => set.add(s));
  return [...set];
}

export type ReportFoods = {
  byDisease: Array<{ slug: string; name: string; entry: NutritionEntry }>;
  byOrgan: Array<{ organSlug: string; organName: string; entry: NutritionEntry }>;
  /** Feeding for a baby's age, shown first: milk only under 6 months, first foods from 6 to 11 months. */
  forAge?: { title: string; entry: NutritionEntry } | null;
  /** Report-level lines shown once (pregnancy, warfarin), from reportNutritionNotes. */
  notes?: string[];
};

/** An organ drives a food plan only when one of its values is out of range (as the journal Nutrition tab does). */
export function organNeedsCare(o: OrganReportEntry): boolean {
  if (!o.hasData) return false;
  if (o.overallStatus === "low" || o.overallStatus === "high") return true;
  return o.elements.some((e) => e.status === "low" || e.status === "high");
}

export type ReportPlanOptions = { ctx?: NutritionContext; vegOnly?: boolean };

/**
 * Build the food plan for a whole report: the top food-relevant diseases and the organs with an
 * out-of-range value, every list passed through the report's context (built from the organ
 * report when not given).
 */
export function nutritionForReport(
  organReport?: OrganReport | null,
  detectedDiseases?: DiseaseHit[] | null,
  opts: ReportPlanOptions = {}
): ReportFoods {
  const patient = organReport?.patient ?? null;
  const rows = (organReport?.organs ?? []).flatMap((o) => o.elements);
  const ctx = opts.ctx ?? nutritionContextFor(rows, patient);
  const months = ctx.months;
  const notes = reportNutritionNotes(ctx);
  // A baby under 6 months has one plan whatever the report says: milk only.
  if (months !== null && months < 6) {
    return { byDisease: [], byOrgan: [], forAge: { title: "Feeding under 6 months", entry: MILK_ONLY }, notes };
  }
  const forAge = months !== null && months < 12 ? { title: "First foods, 6 to 11 months", entry: FIRST_FOODS } : null;

  const byDisease: ReportFoods["byDisease"] = [];
  const seen = new Set<string>();
  for (const d of [...(detectedDiseases ?? [])].sort((a, b) => b.score - a.score)) {
    const entry = DISEASE[d.slug];
    if (entry && !seen.has(d.slug)) {
      seen.add(d.slug);
      byDisease.push({
        slug: d.slug,
        name: diseaseDisplayName(d),
        entry: entryForContext(entry, ctx, { vegOnly: opts.vegOnly, organSlug: DISEASE_ORGAN[d.slug] })
      });
    }
    if (byDisease.length >= 3) break;
  }
  const byOrgan: ReportFoods["byOrgan"] = [];
  for (const o of organReport?.organs ?? []) {
    if (!organNeedsCare(o)) continue;
    const entry = nutritionForOrgan(o, patient, { ctx, vegOnly: opts.vegOnly });
    if (entry) byOrgan.push({ organSlug: o.organSlug, organName: o.organName || ORGAN_NAME[o.organSlug] || o.organSlug, entry });
  }
  return { byDisease, byOrgan, forAge, notes };
}

/** Compact text summary of the top foods, used in the consult "share report" message. */
export function foodsSummaryText(food: ReportFoods): string {
  const base = food.forAge ?? null;
  const primary = food.byDisease[0] ?? null;
  const organ = food.byOrgan[0] ?? null;
  const entry = base?.entry ?? primary?.entry ?? organ?.entry ?? null;
  if (!entry) return "";
  const label = base?.title ?? primary?.name ?? organ?.organName ?? "your results";
  const eat = entry.eat.slice(0, 5).map((f) => `${f.emoji} ${f.name}`).join(", ");
  const easy = entry.goEasy.slice(0, 3).map((f) => `${f.emoji} ${f.name}`).join(", ");
  const lines = [`🍎 Foods that help (${label}):`, `Eat more: ${eat}`];
  if (easy) lines.push(`Go easy on: ${easy}`);
  if (entry.note) lines.push(entry.note);
  // The report's safety lines (pregnancy, warfarin), as /care/foods shows them once.
  for (const n of food.notes ?? []) lines.push(n);
  for (const o of food.byOrgan) {
    for (const r of o.entry.results ?? []) lines.push(`How much diet can help: ${r.name} (${helpText(r.help)})`);
  }
  return lines.join("\n");
}
