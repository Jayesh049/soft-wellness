/**
 * Healing-foods knowledge base — curated, evidence-grounded nutrition guidance
 * keyed by organ slug (matches src/report/organPanels.ts) and disease slug
 * (matches src/diseases/registry.ts).
 *
 * This is the always-on, offline backbone for the "Foods that heal" cards.
 * Each food carries `sourceRefs` (modern guidelines + classical Ayurveda texts)
 * so the card cites its sources even with no network. When the Ayurveda RAG
 * corpus is indexed, GET /api/nutrition/sources layers real quoted passages on
 * top — see frontend usage.
 *
 * Principle, not prescription: this is educational. Always review with a doctor.
 */
import type { OrganReport, DiseaseHit } from "./types";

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
  "ICMR-NIN": "ICMR–NIN",
  WHO: "WHO",
  HARVARD: "Harvard",
  NIH: "NIH",
  MAYO: "Mayo Clinic",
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
  brain: "Brain & Nerves"
};

const ADA = "ADA";
const NIN = "ICMR-NIN";
const WHO = "WHO";
const HARV = "HARVARD";
const CHARAKA = "charaka_samhita_sharma_1949";
const SUSHRUTA = "sushruta_samhita_bhishagratna_1907";
const VAGBHATA = "ashtanga_hridaya_vagbhata_sanskrit_1939";
const BHAVA = "bhavaprakasha_nighantu_1933";
const DHANV = "dhanvantari_nighantu_1896";

/* ── per-organ foods (all 10 organ slugs) ─────────────────────────────────── */
const ORGAN: Record<string, NutritionEntry> = {
  liver: {
    eat: [
      { emoji: "🥬", name: "Leafy greens (spinach, methi)", group: "vegetable", why: "antioxidants ease liver fat & inflammation", sourceRefs: [HARV, CHARAKA] },
      { emoji: "🫛", name: "Green gram / moong dal", group: "protein", why: "light, easy-to-digest protein the liver loves", sourceRefs: [CHARAKA] },
      { emoji: "🌾", name: "Barley (yava)", group: "grain", why: "classical kapha- & fat-reducing grain", sourceRefs: [CHARAKA, VAGBHATA] },
      { emoji: "🫐", name: "Amla (Indian gooseberry)", group: "fruit", why: "vitamin C; supports liver detox", sourceRefs: [BHAVA] },
      { emoji: "🟡", name: "Turmeric", group: "herb", why: "curcumin lowers liver inflammation", sourceRefs: [DHANV] },
      { emoji: "🍵", name: "Green tea", group: "drink", why: "polyphenols reduce liver fat", sourceRefs: [HARV] }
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
      { emoji: "🍎", name: "Apple", group: "fruit", why: "low-potassium, fibre", sourceRefs: [NIN] },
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
      { emoji: "🌾", name: "Oats / whole grains", group: "grain", why: "soluble fibre lowers LDL", sourceRefs: [HARV] },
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
      { emoji: "🥒", name: "Bitter gourd (karela)", group: "vegetable", why: "classic blood-sugar lowering", sourceRefs: [CHARAKA, BHAVA] },
      { emoji: "🌱", name: "Fenugreek (methi)", group: "herb", why: "slows sugar absorption", sourceRefs: [CHARAKA] },
      { emoji: "🫛", name: "Whole pulses / moong", group: "protein", why: "low-GI protein + fibre", sourceRefs: [NIN] },
      { emoji: "🌾", name: "Barley & millets", group: "grain", why: "low-GI grains", sourceRefs: [CHARAKA] },
      { emoji: "🫐", name: "Jamun (black plum)", group: "fruit", why: "classical anti-diabetic fruit", sourceRefs: [BHAVA, DHANV] },
      { emoji: "🥬", name: "Leafy greens", group: "vegetable", why: "fibre steadies sugar", sourceRefs: [ADA] }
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
      { emoji: "🧂", name: "Iodised salt (in moderation)", group: "herb", why: "vegetarian iodine source", sourceRefs: [NIN, WHO] },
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
      { emoji: "🥬", name: "Colourful vegetables", group: "vegetable", why: "antioxidants for lung tissue", sourceRefs: [HARV] },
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
      { emoji: "🥦", name: "Colourful vegetables", group: "vegetable", why: "antioxidants & zinc", sourceRefs: [HARV] },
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
  }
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
      { emoji: "🌾", name: "Oats / whole grains", group: "grain", why: "fibre supports BP", sourceRefs: [NIN] },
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
      { emoji: "🌾", name: "Whole grains", group: "grain", why: "fibre, steady sugar", sourceRefs: [HARV] },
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

/* ── lookups ──────────────────────────────────────────────────────────────── */
export function nutritionForOrganSlug(slug?: string | null): NutritionEntry | null {
  if (!slug) return null;
  return ORGAN[slug] ?? null;
}

export function nutritionForDiseaseSlug(slug?: string | null): NutritionEntry | null {
  if (!slug) return null;
  return DISEASE[slug] ?? null;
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
};

/** Build the food plan for a whole report: top food-relevant diseases + organs with data. */
export function nutritionForReport(
  organReport?: OrganReport | null,
  detectedDiseases?: DiseaseHit[] | null
): ReportFoods {
  const byDisease: ReportFoods["byDisease"] = [];
  const seen = new Set<string>();
  for (const d of [...(detectedDiseases ?? [])].sort((a, b) => b.score - a.score)) {
    const entry = DISEASE[d.slug];
    if (entry && !seen.has(d.slug)) {
      seen.add(d.slug);
      // A risk range (ADA prediabetes) is labelled as one, never shown as the disease.
      byDisease.push({ slug: d.slug, name: d.tier === "risk" ? `${d.name} (risk range)` : d.name, entry });
    }
    if (byDisease.length >= 3) break;
  }
  const byOrgan: ReportFoods["byOrgan"] = [];
  for (const o of organReport?.organs ?? []) {
    if (!o.hasData) continue;
    const entry = ORGAN[o.organSlug];
    if (entry) byOrgan.push({ organSlug: o.organSlug, organName: o.organName || ORGAN_NAME[o.organSlug] || o.organSlug, entry });
  }
  return { byDisease, byOrgan };
}

/** Compact text summary of the top foods — used in the consult "share report" message. */
export function foodsSummaryText(food: ReportFoods): string {
  const primary = food.byDisease[0] ?? null;
  const organ = food.byOrgan[0] ?? null;
  const entry = primary?.entry ?? organ?.entry ?? null;
  if (!entry) return "";
  const label = primary?.name ?? organ?.organName ?? "your results";
  const eat = entry.eat.slice(0, 5).map((f) => `${f.emoji} ${f.name}`).join(", ");
  const easy = entry.goEasy.slice(0, 3).map((f) => `${f.emoji} ${f.name}`).join(", ");
  const lines = [`🍎 Foods that help (${label}):`, `Eat more: ${eat}`];
  if (easy) lines.push(`Go easy on: ${easy}`);
  if (entry.note) lines.push(entry.note);
  return lines.join("\n");
}
