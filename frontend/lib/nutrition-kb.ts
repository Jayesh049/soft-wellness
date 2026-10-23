/**
 * Healing-foods knowledge base — curated, evidence-grounded nutrition guidance
 * keyed by organ slug (matches src/report/organPanels.ts) and disease slug
 * (matches src/diseases/registry.ts).
 *
 * This is the always-on, offline backbone for the "Foods that may help" cards.
 * Each food carries `sourceRefs` (modern guidelines + classical Ayurveda texts)
 * so the card cites its sources even with no network. When the Ayurveda RAG
 * corpus is indexed, GET /api/nutrition/sources layers real quoted passages on
 * top — see frontend usage.
 *
 * Principle, not prescription: this is educational. Always review with a doctor.
 *
 * Every list passes through one age rule set (see "age rules" below) before a
 * surface shows it, so a child never sees honey under 1, whole nuts under 5,
 * tea or coffee, alcohol, or herbal preparations.
 */
import type { OrganReport, OrganReportEntry, DiseaseHit, ReportPatient, AgeBand } from "./types";

export type FoodGroup = "fruit" | "vegetable" | "grain" | "protein" | "drink" | "herb";

/** Indian convention: dairy counts as veg; eggs are their own class. */
export type FoodDiet = "veg" | "egg" | "nonveg";

export type FoodItem = {
  emoji: string;
  name: string;
  group: FoodGroup;
  /** One short line on why it helps (modern + Ayurvedic). */
  why: string;
  /** Source ids (see SOURCE_LABELS) backing this recommendation. */
  sourceRefs: string[];
  /** Dietary class — omitted means "veg" (plant/dairy). */
  diet?: FoodDiet;
  /** How to eat it — preparation, quantity, timing, anupana (Ayurvedic pairing). */
  howToEat?: string;
};

/** Resolved dietary class of a food (default veg). */
export function foodDiet(f: FoodItem): FoodDiet {
  return f.diet ?? "veg";
}

/** True when the food fits a vegetarian plate (dairy yes, eggs/meat no). */
export function isVegFood(f: FoodItem): boolean {
  return foodDiet(f) === "veg";
}

export type NutritionEntry = {
  eat: FoodItem[];
  goEasy: FoodItem[];
  note?: string;
};

/* ── source labels (modern guidelines + classical texts) ──────────────────── */
export const SOURCE_LABELS: Record<string, string> = {
  ADA: "ADA",
  "ICMR-NIN": "ICMR-NIN",
  WHO: "WHO",
  HARVARD: "Harvard",
  NIH: "NIH",
  MAYO: "Mayo Clinic",
  AAP: "AAP",
  charaka_samhita_sharma_1949: "Charaka Samhita",
  sushruta_samhita_bhishagratna_1907: "Sushruta Samhita",
  ashtanga_hridaya_vagbhata_sanskrit_1939: "Ashtanga Hridaya (Vagbhata)",
  bhavaprakasha_nighantu_1933: "Bhavaprakasha Nighantu",
  dhanvantari_nighantu_1896: "Dhanvantari Nighantu",
  raja_nighantu_1896: "Raja Nighantu"
};

export function sourceLabel(id: string): string {
  return SOURCE_LABELS[id] ?? id;
}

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

const ADA = "ADA";
const NIN = "ICMR-NIN";
const WHO = "WHO";
const HARV = "HARVARD";
const NIH = "NIH";
const AAP = "AAP";
const CHARAKA = "charaka_samhita_sharma_1949";
const SUSHRUTA = "sushruta_samhita_bhishagratna_1907";
const VAGBHATA = "ashtanga_hridaya_vagbhata_sanskrit_1939";
const BHAVA = "bhavaprakasha_nighantu_1933";
const DHANV = "dhanvantari_nighantu_1896";

/* ── fertility ────────────────────────────────────────────────────────────
 * Food patterns with evidence for semen quality: a Mediterranean-style diet
 * (vegetables, fruit, whole grains, legumes, nuts, fish) is linked with better
 * sperm counts and motility; processed meat, trans fats, sugary drinks, alcohol,
 * smoking and heat to the testes are linked with worse ones; zinc and selenium
 * are needed to make sperm. Herbal preparations are not foods: they appear only
 * in the note, as something to raise with a doctor, never as a meal and never
 * with a dose.                                                                */
export const FERTILITY_HERB_NOTE =
  "Herbal preparations such as ashwagandha, shatavari, kaunch beej (Mucuna, which contains L-DOPA) and safed musli are not foods and are not part of this plan: talk to your doctor before taking any of them.";

/** Eating pattern shared by the male and the general fertility plans. */
const FERTILITY_PATTERN_EAT: FoodItem[] = [
  { emoji: "🥗", name: "Vegetables and fruit at most meals", group: "vegetable", why: "the base of a Mediterranean-style pattern, which is linked with better sperm quality", sourceRefs: [HARV, NIH] },
  { emoji: "🌾", name: "Whole grains (millets, brown rice, whole wheat)", group: "grain", why: "fiber and B vitamins in place of refined flour", sourceRefs: [HARV] },
  { emoji: "🫘", name: "Legumes and dals", group: "protein", why: "plant protein, folate and zinc", sourceRefs: [NIN] },
  { emoji: "🌰", name: "Walnuts and mixed nuts (a small handful a day)", group: "protein", why: "in trials, adding nuts to the usual diet improved sperm count, vitality and motility", sourceRefs: [NIH] },
  { emoji: "🐟", name: "Oily fish twice a week (sardine, mackerel, salmon)", group: "protein", why: "omega-3 DHA is part of the sperm cell membrane", sourceRefs: [HARV, NIH], diet: "nonveg" },
  { emoji: "🌱", name: "Flax and chia seeds", group: "protein", why: "plant omega-3 for vegetarians", sourceRefs: [HARV] },
  { emoji: "🥬", name: "Dark leafy greens", group: "vegetable", why: "folate, which sperm production needs", sourceRefs: [NIN, NIH] },
  { emoji: "🍅", name: "Tomato, cooked", group: "vegetable", why: "lycopene, an antioxidant studied for semen quality", sourceRefs: [HARV, NIH] }
];

const FERTILITY_PATTERN_LIMIT: FoodItem[] = [
  { emoji: "🌭", name: "Processed and red meat (sausage, salami, bacon)", group: "protein", why: "processed meat is linked with lower sperm quality", sourceRefs: [HARV], diet: "nonveg" },
  { emoji: "🍟", name: "Trans fats and deep-fried food", group: "protein", why: "trans fat tracks with lower sperm count", sourceRefs: [HARV] },
  { emoji: "🥤", name: "Sugary drinks", group: "drink", why: "linked with poorer sperm motility", sourceRefs: [HARV] },
  { emoji: "🍺", name: "Alcohol", group: "drink", why: "lowers testosterone and sperm quality", sourceRefs: [WHO] },
  { emoji: "🚭", name: "Smoking and tobacco", group: "herb", why: "lowers sperm count, motility and normal forms", sourceRefs: [WHO] }
];

/** Male fertility (semen analysis): the pattern above plus zinc and selenium food sources. */
export const MALE_FERTILITY: NutritionEntry = {
  eat: [
    ...FERTILITY_PATTERN_EAT,
    { emoji: "🎃", name: "Pumpkin and sesame seeds", group: "protein", why: "among the richest plant sources of zinc, which is needed to make sperm", sourceRefs: [NIH] },
    { emoji: "🥛", name: "Milk and curd (low fat)", group: "protein", why: "zinc, protein and vitamin B12", sourceRefs: [NIN] },
    { emoji: "🥚", name: "Eggs", group: "protein", why: "zinc, selenium and vitamin D", sourceRefs: [NIH], diet: "egg" },
    { emoji: "🍄", name: "Mushrooms and sunflower seeds", group: "vegetable", why: "selenium, which protects sperm from oxidative damage", sourceRefs: [NIH] },
    { emoji: "🍊", name: "Citrus and amla", group: "fruit", why: "vitamin C protects sperm DNA from oxidative damage", sourceRefs: [NIN, NIH] }
  ],
  goEasy: [
    ...FERTILITY_PATTERN_LIMIT,
    { emoji: "🔥", name: "Heat to the testes (hot tubs, laptop on the lap, tight underwear)", group: "herb", why: "the testes work best a little cooler than the body", sourceRefs: [WHO] }
  ],
  note:
    "Aim for a healthy weight and regular activity. Sperm take about 3 months to mature, so a repeat test after about 3 months shows the effect of a change. " +
    FERTILITY_HERB_NOTE
};

/** Reproductive markers that are not a semen analysis (female or unknown sex): the same pattern, no male-only lines. */
const REPRODUCTIVE_HEALTH: NutritionEntry = {
  eat: [
    ...FERTILITY_PATTERN_EAT,
    { emoji: "🥛", name: "Milk and curd", group: "protein", why: "protein, calcium and vitamin B12", sourceRefs: [NIN] },
    { emoji: "🍊", name: "Citrus and amla", group: "fruit", why: "vitamin C and antioxidants", sourceRefs: [NIN] }
  ],
  goEasy: FERTILITY_PATTERN_LIMIT,
  note:
    "Aim for a healthy weight and regular activity. If you are planning a pregnancy, ask your doctor about folic acid. " +
    FERTILITY_HERB_NOTE
};

/** Semen-analysis markers (organPanels.ts reproductive panel). */
const SEMEN_KEY = /^(semen-|sperm-|total-sperm-count|total-motility|progressive-motility|non-progressive-motility|non-motile)/;

/* ── per-organ foods (all organ slugs) ────────────────────────────────────── */
const ORGAN: Record<string, NutritionEntry> = {
  liver: {
    eat: [
      { emoji: "🥬", name: "Leafy greens (spinach, methi)", group: "vegetable", why: "antioxidants ease liver fat & inflammation", sourceRefs: [HARV, CHARAKA] },
      { emoji: "🫛", name: "Green gram / moong dal", group: "protein", why: "light, easy-to-digest protein the liver loves", sourceRefs: [CHARAKA] },
      { emoji: "🌾", name: "Barley (yava)", group: "grain", why: "classical kapha- & fat-reducing grain", sourceRefs: [CHARAKA, VAGBHATA] },
      { emoji: "🫐", name: "Amla (Indian gooseberry)", group: "fruit", why: "vitamin C; traditionally used for the liver", sourceRefs: [BHAVA] },
      { emoji: "🟡", name: "Turmeric", group: "herb", why: "curcumin may ease liver inflammation", sourceRefs: [DHANV] },
      { emoji: "🍵", name: "Green tea", group: "drink", why: "polyphenols may help lower liver fat", sourceRefs: [HARV] }
    ],
    goEasy: [
      { emoji: "🍬", name: "Refined sugar & sweets", group: "grain", why: "drives fatty liver", sourceRefs: [ADA] },
      { emoji: "🍟", name: "Fried & oily food", group: "protein", why: "adds liver fat", sourceRefs: [HARV] },
      { emoji: "🍺", name: "Alcohol", group: "drink", why: "direct liver toxin", sourceRefs: [WHO] }
    ],
    note: "Liver loves bitter, astringent, light foods."
  },
  kidney: {
    eat: [
      { emoji: "💧", name: "Adequate water", group: "drink", why: "keeps filtration smooth", sourceRefs: [WHO] },
      { emoji: "🥒", name: "Bottle gourd (lauki)", group: "vegetable", why: "cooling, gentle diuretic", sourceRefs: [BHAVA] },
      { emoji: "🍎", name: "Apple", group: "fruit", why: "low-potassium, fiber", sourceRefs: [NIN] },
      { emoji: "🫐", name: "Berries", group: "fruit", why: "antioxidants, low potassium", sourceRefs: [HARV] },
      { emoji: "🌾", name: "Barley water", group: "drink", why: "classical mutrala (diuretic)", sourceRefs: [SUSHRUTA] }
    ],
    goEasy: [
      { emoji: "🧂", name: "Salt & pickles", group: "vegetable", why: "raises BP, strains kidney", sourceRefs: [WHO] },
      { emoji: "🥩", name: "Excess red meat/protein", group: "protein", why: "raises creatinine load", sourceRefs: [NIN], diet: "nonveg" },
      { emoji: "🥤", name: "Cola / phosphate drinks", group: "drink", why: "hard on kidneys", sourceRefs: [HARV] }
    ],
    note: "If your eGFR is low, ask your doctor about high-potassium foods."
  },
  heart: {
    eat: [
      { emoji: "🐟", name: "Fatty fish (omega-3)", group: "protein", why: "lowers triglycerides", sourceRefs: [HARV], diet: "nonveg" },
      { emoji: "🌱", name: "Flax & chia seeds", group: "protein", why: "plant omega-3 (ALA) for vegetarians", sourceRefs: [HARV] },
      { emoji: "🥜", name: "Nuts (almond, walnut)", group: "protein", why: "good fats raise HDL", sourceRefs: [HARV] },
      { emoji: "🌾", name: "Oats / whole grains", group: "grain", why: "soluble fiber can help lower LDL", sourceRefs: [HARV] },
      { emoji: "🥬", name: "Leafy greens", group: "vegetable", why: "nitrates & potassium for BP", sourceRefs: [NIN] },
      { emoji: "🧄", name: "Garlic", group: "herb", why: "supports cholesterol & BP", sourceRefs: [BHAVA] },
      { emoji: "🫒", name: "Olive oil", group: "protein", why: "unsaturated fat for the heart", sourceRefs: [HARV] }
    ],
    goEasy: [
      { emoji: "🍟", name: "Trans / fried fats", group: "protein", why: "raise LDL", sourceRefs: [WHO] },
      { emoji: "🧂", name: "Salt", group: "vegetable", why: "raises BP", sourceRefs: [WHO] },
      { emoji: "🍩", name: "Refined carbs & sweets", group: "grain", why: "raise triglycerides", sourceRefs: [ADA] }
    ],
    note: "Arjuna bark is a classical heart tonic — check with a vaidya/doctor first."
  },
  pancreas: {
    eat: [
      { emoji: "🥒", name: "Bitter gourd (karela)", group: "vegetable", why: "traditionally used to help steady blood sugar", sourceRefs: [CHARAKA, BHAVA] },
      { emoji: "🌱", name: "Fenugreek (methi)", group: "herb", why: "slows sugar absorption", sourceRefs: [CHARAKA] },
      { emoji: "🫛", name: "Whole pulses / moong", group: "protein", why: "low-GI protein and fiber", sourceRefs: [NIN] },
      { emoji: "🌾", name: "Barley & millets", group: "grain", why: "low-GI grains", sourceRefs: [CHARAKA] },
      { emoji: "🫐", name: "Jamun (black plum)", group: "fruit", why: "a classical fruit for steadier blood sugar", sourceRefs: [BHAVA, DHANV] },
      { emoji: "🥬", name: "Leafy greens", group: "vegetable", why: "fiber helps steady sugar", sourceRefs: [ADA] }
    ],
    goEasy: [
      { emoji: "🍚", name: "White rice & maida", group: "grain", why: "spikes blood sugar", sourceRefs: [ADA] },
      { emoji: "🍬", name: "Sugar & sweets", group: "grain", why: "raises HbA1c", sourceRefs: [ADA] },
      { emoji: "🥤", name: "Sugary drinks", group: "drink", why: "rapid glucose spike", sourceRefs: [WHO] }
    ],
    note: "Madhumeha care: bitter & astringent foods plus daily movement."
  },
  thyroid: {
    eat: [
      { emoji: "🥜", name: "Seeds & nuts (selenium)", group: "protein", why: "selenium supports the thyroid", sourceRefs: [HARV] },
      { emoji: "🐟", name: "Fish & seafood (iodine)", group: "protein", why: "iodine for hormone synthesis", sourceRefs: [NIN], diet: "nonveg" },
      { emoji: "🧂", name: "Iodized salt (in moderation)", group: "herb", why: "vegetarian iodine source", sourceRefs: [NIN, WHO] },
      { emoji: "🥛", name: "Dairy / curd", group: "protein", why: "iodine & vitamin D", sourceRefs: [NIN] },
      { emoji: "🫐", name: "Amla", group: "fruit", why: "vitamin C, rasayana", sourceRefs: [BHAVA] }
    ],
    goEasy: [
      { emoji: "🥦", name: "Excess raw cruciferous", group: "vegetable", why: "goitrogens — cook them well", sourceRefs: [HARV] },
      { emoji: "🧂", name: "Highly processed soy", group: "protein", why: "may affect absorption", sourceRefs: [HARV] }
    ],
    note: "Take thyroid medicine on an empty stomach, away from calcium/iron."
  },
  blood: {
    eat: [
      { emoji: "🥬", name: "Spinach & greens", group: "vegetable", why: "plant iron + folate", sourceRefs: [NIN] },
      { emoji: "🫘", name: "Beetroot", group: "vegetable", why: "folate & iron support", sourceRefs: [DHANV] },
      { emoji: "🍋", name: "Citrus / amla (vitamin C)", group: "fruit", why: "boosts iron absorption", sourceRefs: [NIN] },
      { emoji: "🌰", name: "Dates & jaggery", group: "fruit", why: "iron-rich classical foods", sourceRefs: [BHAVA] },
      { emoji: "🍎", name: "Pomegranate", group: "fruit", why: "classical raktavardhaka (blood-building)", sourceRefs: [BHAVA] }
    ],
    goEasy: [
      { emoji: "☕", name: "Tea/coffee with meals", group: "drink", why: "blocks iron absorption", sourceRefs: [NIN] }
    ],
    note: "Pair iron foods with vitamin C; don't drink tea right after meals."
  },
  lungs: {
    eat: [
      { emoji: "🍯", name: "Honey + warm water", group: "drink", why: "soothes the airways (classical)", sourceRefs: [VAGBHATA] },
      { emoji: "🫚", name: "Ginger & tulsi", group: "herb", why: "support breathing & immunity", sourceRefs: [BHAVA] },
      { emoji: "🥛", name: "Turmeric milk", group: "drink", why: "anti-inflammatory", sourceRefs: [DHANV] },
      { emoji: "🥬", name: "Colorful vegetables", group: "vegetable", why: "antioxidants for lung tissue", sourceRefs: [HARV] },
      { emoji: "🍊", name: "Citrus (vitamin C)", group: "fruit", why: "antioxidant defence", sourceRefs: [HARV] }
    ],
    goEasy: [
      { emoji: "🚬", name: "Smoking & smoke", group: "herb", why: "direct lung damage", sourceRefs: [WHO] },
      { emoji: "🧊", name: "Cold, mucus-forming food", group: "drink", why: "can aggravate kapha", sourceRefs: [VAGBHATA] }
    ],
    note: "Steam inhalation + pranayama help; avoid smoke exposure."
  },
  bone: {
    eat: [
      { emoji: "🥛", name: "Milk & curd", group: "protein", why: "calcium for bones", sourceRefs: [NIN] },
      { emoji: "🧀", name: "Paneer / cheese", group: "protein", why: "calcium + protein", sourceRefs: [NIN] },
      { emoji: "🌰", name: "Sesame (til) & ragi", group: "grain", why: "very calcium-rich (classical)", sourceRefs: [BHAVA] },
      { emoji: "🥬", name: "Greens (methi, drumstick)", group: "vegetable", why: "calcium & vitamin K", sourceRefs: [NIN] },
      { emoji: "🌞", name: "Sunlight + vitamin-D foods", group: "protein", why: "helps calcium absorption", sourceRefs: [WHO] }
    ],
    goEasy: [
      { emoji: "🥤", name: "Cola / phosphoric drinks", group: "drink", why: "leach calcium", sourceRefs: [HARV] },
      { emoji: "🧂", name: "Excess salt", group: "vegetable", why: "increases calcium loss", sourceRefs: [WHO] }
    ],
    note: "Weight-bearing exercise builds bone too."
  },
  immune: {
    eat: [
      { emoji: "🫐", name: "Amla & citrus", group: "fruit", why: "vitamin C boosts immunity", sourceRefs: [BHAVA] },
      { emoji: "🫚", name: "Ginger, garlic, tulsi", group: "herb", why: "classical immunity herbs", sourceRefs: [CHARAKA] },
      { emoji: "🟡", name: "Turmeric", group: "herb", why: "anti-inflammatory rasayana", sourceRefs: [DHANV] },
      { emoji: "🥦", name: "Colorful vegetables", group: "vegetable", why: "antioxidants and zinc", sourceRefs: [HARV] },
      { emoji: "🥛", name: "Curd (probiotic)", group: "protein", why: "gut immunity", sourceRefs: [NIN] },
      { emoji: "🥜", name: "Nuts & seeds (zinc)", group: "protein", why: "zinc for immune cells", sourceRefs: [HARV] }
    ],
    goEasy: [
      { emoji: "🍬", name: "Excess sugar", group: "grain", why: "blunts immune response", sourceRefs: [WHO] },
      { emoji: "🍟", name: "Ultra-processed food", group: "protein", why: "pro-inflammatory", sourceRefs: [HARV] }
    ],
    note: "Sleep + a rasayana (e.g. chyawanprash) support ojas (immunity)."
  },
  brain: {
    eat: [
      { emoji: "🐟", name: "Fatty fish (omega-3)", group: "protein", why: "DHA for brain & nerves", sourceRefs: [HARV], diet: "nonveg" },
      { emoji: "🌰", name: "Walnuts & almonds", group: "protein", why: "good fats, vitamin E", sourceRefs: [HARV] },
      { emoji: "🫐", name: "Berries", group: "fruit", why: "antioxidants protect neurons", sourceRefs: [HARV] },
      { emoji: "🥬", name: "Leafy greens", group: "vegetable", why: "folate & vitamin K", sourceRefs: [HARV] },
      { emoji: "🟢", name: "Brahmi & turmeric", group: "herb", why: "classical medhya (brain) herbs", sourceRefs: [CHARAKA] },
      { emoji: "🥛", name: "Warm milk + nuts", group: "drink", why: "classical nervine tonic", sourceRefs: [VAGBHATA] }
    ],
    goEasy: [
      { emoji: "🍬", name: "Sugar spikes", group: "grain", why: "harm focus & mood", sourceRefs: [HARV] },
      { emoji: "🍺", name: "Alcohol", group: "drink", why: "neurotoxin", sourceRefs: [WHO] }
    ],
    note: "Brahmi & shankhpushpi are classical medhya rasayanas — consult first."
  },
  reproductive: MALE_FERTILITY
};

/* ── per-disease foods (food-relevant registry slugs) ─────────────────────── */
const DISEASE: Record<string, NutritionEntry> = {
  diabetes: ORGAN.pancreas,
  "liver-disease": ORGAN.liver,
  "kidney-disease": ORGAN.kidney,
  "heart-disease": ORGAN.heart,
  hypertension: {
    eat: [
      { emoji: "🍌", name: "Banana & potassium fruits", group: "fruit", why: "potassium lowers BP", sourceRefs: [HARV] },
      { emoji: "🫘", name: "Beetroot", group: "vegetable", why: "dietary nitrates lower BP", sourceRefs: [HARV] },
      { emoji: "🥬", name: "Leafy greens", group: "vegetable", why: "nitrates relax vessels", sourceRefs: [HARV] },
      { emoji: "🧄", name: "Garlic", group: "herb", why: "mild BP-lowering", sourceRefs: [BHAVA] },
      { emoji: "🌾", name: "Oats / whole grains", group: "grain", why: "fiber supports blood pressure", sourceRefs: [NIN] },
      { emoji: "🥛", name: "Low-fat dairy", group: "protein", why: "part of the DASH pattern", sourceRefs: [HARV] }
    ],
    goEasy: [
      { emoji: "🧂", name: "Salt / pickles / papad", group: "vegetable", why: "raises BP", sourceRefs: [WHO] },
      { emoji: "🍟", name: "Fried & processed food", group: "protein", why: "sodium + bad fat", sourceRefs: [WHO] },
      { emoji: "☕", name: "Excess caffeine", group: "drink", why: "transient BP rise", sourceRefs: [HARV] }
    ],
    note: "DASH diet + keep salt under ~5 g/day (WHO)."
  },
  stroke: {
    eat: [
      { emoji: "🐟", name: "Fatty fish", group: "protein", why: "omega-3 protects vessels", sourceRefs: [HARV], diet: "nonveg" },
      { emoji: "🌱", name: "Flax & chia seeds", group: "protein", why: "plant omega-3 for vegetarians", sourceRefs: [HARV] },
      { emoji: "🥬", name: "Leafy greens & veg", group: "vegetable", why: "potassium & antioxidants", sourceRefs: [HARV] },
      { emoji: "🫐", name: "Berries & citrus", group: "fruit", why: "flavonoids protect arteries", sourceRefs: [HARV] },
      { emoji: "🌾", name: "Whole grains", group: "grain", why: "fiber, steady sugar", sourceRefs: [HARV] },
      { emoji: "🧄", name: "Garlic", group: "herb", why: "supports BP & cholesterol", sourceRefs: [DHANV] }
    ],
    goEasy: [
      { emoji: "🧂", name: "Salt", group: "vegetable", why: "raises BP & stroke risk", sourceRefs: [WHO] },
      { emoji: "🍟", name: "Trans fats", group: "protein", why: "clog arteries", sourceRefs: [WHO] },
      { emoji: "🍺", name: "Heavy alcohol", group: "drink", why: "raises stroke risk", sourceRefs: [WHO] }
    ],
    note: "A Mediterranean/DASH eating pattern lowers stroke risk."
  }
};

/* ── age rules ─────────────────────────────────────────────────────────────
 * One rule set for every diet surface (journal Nutrition and Lab Results,
 * /care/foods and /care/elements, Body Health Lab, the consult share). A rule
 * hides a food, by name, below an age: "both" hides it from the eat and the
 * limit lists, "eat" only from the eat list (a child may still be told to go
 * easy on salt).
 *   WHO: breast milk or infant formula only to 6 months; from 6 months soft,
 *        iron-rich first foods with no added salt, sugar or honey (WHO 2023
 *        guideline on complementary feeding).
 *   AAP: no honey before 1 year (infant botulism); whole nuts are a choking
 *        risk under 5; caffeine is not for young children.
 *   Alcohol, tobacco and herbal preparations never appear under 18.
 * A report with no age keeps the adult lists, and the surfaces say so.        */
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
  { label: "herbal infusion", pattern: /\btulsi\b/i, hiddenUnderMonths: 12, side: "both" }
];

/** True when the rule matches this text (ground nuts and nut butters are the safe way to give nuts). */
export function ageRuleHits(rule: AgeRule, text: string): boolean {
  if (!rule.pattern.test(text)) return false;
  if (rule.pattern === WHOLE_NUT && GROUND_NUT.test(text)) return false;
  return true;
}

/** Adult notes that do not fit a child: steam inhalation (scald risk) and adult amounts. */
const ADULT_ONLY_NOTE = /\bsteam\b|\d\s*g\/day|\bmg\b/i;

export const FIRST_FOODS_NOTE =
  "From 6 months, keep breastfeeding and add soft, mashed, iron-rich foods several times a day; no added salt, sugar or honey before 1 year (WHO).";
export const CHOKING_NOTE =
  "For a child under 5, give nuts only ground or as a smooth paste, and cut grapes and other round foods small: whole nuts can cause choking (AAP).";
export const CHILD_PORTION_NOTE = "For a child, portions and any supplement are set by the pediatrician.";

/** Under 6 months: breast milk or infant formula only (WHO). */
export const MILK_ONLY: NutritionEntry = {
  eat: [
    { emoji: "🍼", name: "Breast milk or infant formula only", group: "drink", why: "all the food and drink a baby needs for the first 6 months", sourceRefs: [WHO] }
  ],
  goEasy: [
    { emoji: "🍯", name: "Honey, in any amount", group: "drink", why: "never before 1 year: it can cause infant botulism", sourceRefs: [AAP] },
    { emoji: "💧", name: "Water, juice or other drinks", group: "drink", why: "not needed under 6 months, and they take the place of milk", sourceRefs: [WHO] },
    { emoji: "🥛", name: "Cow's milk as a drink", group: "drink", why: "not suitable as the main drink before 1 year", sourceRefs: [WHO] }
  ],
  note:
    "Under 6 months a baby needs only breast milk or infant formula (WHO). Food is not used to correct a lab value at this age: the pediatrician decides the next step."
};

/** 6 to 11 months: first foods alongside breast milk (WHO 2023 complementary feeding). */
export const FIRST_FOODS: NutritionEntry = {
  eat: [
    { emoji: "🤱", name: "Breast milk, still the main drink", group: "drink", why: "keep breastfeeding alongside first foods", sourceRefs: [WHO] },
    { emoji: "🫛", name: "Mashed dal and legumes", group: "protein", why: "iron and protein in a soft texture", sourceRefs: [WHO] },
    { emoji: "🥣", name: "Soft cereal porridge (ragi, rice, oats)", group: "grain", why: "energy in a texture a baby can manage", sourceRefs: [WHO, NIN] },
    { emoji: "🥕", name: "Mashed vegetables and fruit", group: "vegetable", why: "vitamins and new tastes every day", sourceRefs: [WHO] },
    { emoji: "🥚", name: "Well-cooked mashed egg", group: "protein", why: "iron, protein and choline", sourceRefs: [WHO], diet: "egg" },
    { emoji: "🍗", name: "Finely minced meat or fish, well cooked", group: "protein", why: "the best-absorbed iron", sourceRefs: [WHO], diet: "nonveg" }
  ],
  goEasy: [
    { emoji: "🍯", name: "Honey", group: "drink", why: "never before 1 year: it can cause infant botulism", sourceRefs: [AAP] },
    { emoji: "🧂", name: "Added salt and sugar", group: "vegetable", why: "not needed before 1 year", sourceRefs: [WHO] },
    { emoji: "🥤", name: "Juice and sugary drinks", group: "drink", why: "they fill a small stomach without nutrition", sourceRefs: [WHO] },
    { emoji: "🥜", name: "Whole nuts and hard round foods", group: "protein", why: "a choking risk: give nuts ground or as a smooth paste", sourceRefs: [AAP] }
  ],
  note: FIRST_FOODS_NOTE
};

const BAND_FLOOR_MONTHS: Record<AgeBand, number> = {
  newborn: 0,
  infant: 1,
  toddler: 12,
  child: 36,
  adolescent: 120,
  adult: ADULT_MONTHS
};

/**
 * Age in months from the report header: days when printed, else years, else the
 * lower edge of the age band (the safer side). Null when the report shows no age.
 */
export function ageMonthsOf(patient?: ReportPatient | null): number | null {
  if (!patient) return null;
  const { ageDays, age, ageBand } = patient;
  if (typeof ageDays === "number" && Number.isFinite(ageDays) && ageDays >= 0) return ageDays / 30.4375;
  if (typeof age === "number" && Number.isFinite(age) && age >= 0) return age * 12;
  if (ageBand && ageBand in BAND_FLOOR_MONTHS) return BAND_FLOOR_MONTHS[ageBand];
  return null;
}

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

/** Drop the foods a child of this age should not be offered. Adults and unknown ages pass through. */
export function foodsForAge(items: FoodItem[], months: number | null, side: "eat" | "goEasy"): FoodItem[] {
  if (months === null || months >= ADULT_MONTHS) return items;
  return items.filter(
    (f) =>
      !AGE_RULES.some(
        (r) => months < r.hiddenUnderMonths && (r.side === "both" || side === "eat") && ageRuleHits(r, f.name)
      )
  );
}

/** Keep a note only when nothing in it is off limits for this age. */
export function noteForAge(note: string | undefined, months: number | null): string | undefined {
  if (!note || months === null || months >= ADULT_MONTHS) return note;
  if (ADULT_ONLY_NOTE.test(note)) return undefined;
  const blocked = AGE_RULES.some((r) => r.side === "both" && months < r.hiddenUnderMonths && ageRuleHits(r, note));
  return blocked ? undefined : note;
}

/** The notes every list for a child carries. */
export function childNotes(months: number | null): string[] {
  if (months === null || months >= ADULT_MONTHS) return [];
  const out: string[] = [];
  if (months < 12) out.push(FIRST_FOODS_NOTE);
  if (months < 60) out.push(CHOKING_NOTE);
  out.push(CHILD_PORTION_NOTE);
  return out;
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

/* ── which results each organ plan is written for ────────────────────────────
 * The organ plans above are written for one direction of their markers: the
 * pancreas plan lowers a high sugar, the thyroid plan supports an underactive
 * thyroid (high TSH, low T4/T3), the blood plan builds iron for anaemia. Given
 * a result in the other direction (low glucose, a low TSH with a high FT4, a
 * high haemoglobin) the plan would advise the opposite of what the value
 * needs, so the neutral entry below is shown instead. Markers not listed are
 * not judged by direction here; the per-marker answers (nutrition-elements.ts)
 * always follow the value's own direction.                                    */
const ORGAN_WRITTEN_FOR: Record<string, { high?: string[]; low?: string[] }> = {
  liver: { high: ["alt", "ast", "alp", "ggt", "bilirubin", "direct-bilirubin", "indirect-bilirubin"] },
  kidney: { high: ["creatinine", "urea", "bun", "uric-acid", "potassium", "sodium"], low: ["egfr"] },
  heart: { high: ["ldl", "triglycerides", "total-cholesterol", "lipoprotein-a", "homocysteine"], low: ["hdl"] },
  pancreas: { high: ["fasting-glucose", "hba1c", "post-prandial-glucose", "fasting-insulin", "c-peptide"] },
  thyroid: { high: ["tsh"], low: ["t4", "t3", "free-t4", "free-t3"] },
  blood: { low: ["hemoglobin", "rbc", "hematocrit", "mcv", "mch"] },
  bone: { low: ["calcium", "vitamin-d", "phosphorus"] }
};

/** Shown in place of an organ plan written for the opposite result. */
export const NO_ORGAN_PLAN_NOTE =
  "Some of these results point in different directions, so one food list does not fit them all. Ask your doctor or a dietitian what to eat. The food tips for each test follow that test's own result.";

const NO_ORGAN_PLAN: NutritionEntry = {
  eat: [
    { emoji: "🥗", name: "Balanced plate, regular meals", group: "vegetable", why: "half vegetables and fruit, whole grains and protein, while the doctor reviews the result", sourceRefs: [HARV] },
    { emoji: "🥬", name: "Vegetables and fruit", group: "vegetable", why: "vitamins, minerals and fiber", sourceRefs: [NIN] }
  ],
  goEasy: [],
  note: NO_ORGAN_PLAN_NOTE
};

/** True when an out-of-range marker of the organ is in the direction its plan was not written for. */
function organPlanContradicted(organ: Pick<OrganReportEntry, "organSlug" | "elements">): boolean {
  const written = ORGAN_WRITTEN_FOR[organ.organSlug];
  if (!written) return false;
  return organ.elements.some(
    (e) => (e.status === "low" && written.high?.includes(e.key)) || (e.status === "high" && written.low?.includes(e.key))
  );
}

/* ── lookups ──────────────────────────────────────────────────────────────── */
/** The organ's foods; with a patient, made fit for the patient's age. */
export function nutritionForOrganSlug(slug?: string | null, patient?: ReportPatient | null): NutritionEntry | null {
  if (!slug) return null;
  const entry = ORGAN[slug] ?? null;
  return entry ? entryForAge(entry, ageMonthsOf(patient)) : null;
}

/**
 * The foods for one organ of a report. The reproductive panel holds both a
 * semen analysis and female hormones, so the male plan is chosen only for a
 * man or a semen analysis; anyone else gets the general fertility plan. An
 * organ plan written for the opposite result (low glucose, hyperthyroidism) is
 * replaced by a neutral entry. Every surface that shows an organ's foods
 * (/care/foods, the consult share, Body Health Lab, the organ steps) reads
 * this, so they all follow the direction of the abnormal value.
 */
export function nutritionForOrgan(
  organ: Pick<OrganReportEntry, "organSlug" | "elements">,
  patient?: ReportPatient | null
): NutritionEntry | null {
  let entry = ORGAN[organ.organSlug] ?? null;
  if (entry && organPlanContradicted(organ)) entry = NO_ORGAN_PLAN;
  if (organ.organSlug === "reproductive") {
    const semen = organ.elements.some((e) => SEMEN_KEY.test(e.key) && e.status !== "not-found");
    entry = patient?.sex === "M" || (semen && patient?.sex !== "F") ? MALE_FERTILITY : REPRODUCTIVE_HEALTH;
  }
  return entry ? entryForAge(entry, ageMonthsOf(patient)) : null;
}

/** The organ whose plan a disease reuses (DISEASE above), so both follow the same direction check. */
const DISEASE_ORGAN: Record<string, string> = {
  diabetes: "pancreas",
  "liver-disease": "liver",
  "kidney-disease": "kidney",
  "heart-disease": "heart"
};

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
  return [...set];
}

export type ReportFoods = {
  byDisease: Array<{ slug: string; name: string; entry: NutritionEntry }>;
  byOrgan: Array<{ organSlug: string; organName: string; entry: NutritionEntry }>;
  /** Feeding for a baby's age, shown first: milk only under 6 months, first foods from 6 to 11 months. */
  forAge?: { title: string; entry: NutritionEntry } | null;
};

/** An organ drives a food plan only when one of its values is out of range (as the journal Nutrition tab does). */
function organNeedsCare(o: OrganReportEntry): boolean {
  if (!o.hasData) return false;
  if (o.overallStatus === "low" || o.overallStatus === "high") return true;
  return o.elements.some((e) => e.status === "low" || e.status === "high");
}

/**
 * Build the food plan for a whole report: the top food-relevant diseases and
 * the organs with an out-of-range value, every list fit for the patient's age.
 */
export function nutritionForReport(
  organReport?: OrganReport | null,
  detectedDiseases?: DiseaseHit[] | null
): ReportFoods {
  const patient = organReport?.patient ?? null;
  const months = ageMonthsOf(patient);
  // A baby under 6 months has one plan whatever the report says: milk only.
  if (months !== null && months < 6) {
    return { byDisease: [], byOrgan: [], forAge: { title: "Feeding under 6 months", entry: MILK_ONLY } };
  }
  const forAge = months !== null && months < 12 ? { title: "First foods, 6 to 11 months", entry: FIRST_FOODS } : null;

  const byDisease: ReportFoods["byDisease"] = [];
  const seen = new Set<string>();
  for (const d of [...(detectedDiseases ?? [])].sort((a, b) => b.score - a.score)) {
    let entry = DISEASE[d.slug];
    // A disease plan is its organ's plan: when this report's results for that organ
    // point the other way, it gets the same neutral entry the organ card shows.
    const organ = organReport?.organs.find((o) => o.organSlug === DISEASE_ORGAN[d.slug]);
    if (entry && organ && organPlanContradicted(organ)) entry = NO_ORGAN_PLAN;
    if (entry && !seen.has(d.slug)) {
      seen.add(d.slug);
      byDisease.push({ slug: d.slug, name: diseaseDisplayName(d), entry: entryForAge(entry, months) });
    }
    if (byDisease.length >= 3) break;
  }
  const byOrgan: ReportFoods["byOrgan"] = [];
  for (const o of organReport?.organs ?? []) {
    if (!organNeedsCare(o)) continue;
    const entry = nutritionForOrgan(o, patient);
    if (entry) byOrgan.push({ organSlug: o.organSlug, organName: o.organName || ORGAN_NAME[o.organSlug] || o.organSlug, entry });
  }
  return { byDisease, byOrgan, forAge };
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
  return lines.join("\n");
}
