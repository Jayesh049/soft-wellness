/**
 * Element-level nutrition — for EACH lab marker, a researched reason *why* it is
 * low/high and the specific foods/fruits/vegetables/drinks (with sources) to
 * correct it. Keyed by `elementKey` (src/report/organPanels.ts) + direction.
 *
 * The cards render this under every marker row (always visible). Reuses the
 * FoodItem shape + source labels from ./nutrition-kb. Educational only.
 *
 * With the patient passed in, every answer goes through the same age rules as
 * the report-level plan (nutrition-kb.ts): milk only under 6 months, and no
 * honey, whole nuts, tea, alcohol or herbal preparations below their ages.
 */
import {
  MALE_FERTILITY,
  FERTILITY_HERB_NOTE,
  MILK_ONLY,
  ADULT_MONTHS,
  ageMonthsOf,
  foodsForAge,
  noteForAge,
  childNotes,
  type FoodItem
} from "./nutrition-kb";
import type { ReportPatient } from "./types";

const ADA = "ADA";
const NIN = "ICMR-NIN";
const WHO = "WHO";
const HARV = "HARVARD";
const NIH = "NIH";
const MAYO = "MAYO";
const CHARAKA = "charaka_samhita_sharma_1949";
const BHAVA = "bhavaprakasha_nighantu_1933";
const DHANV = "dhanvantari_nighantu_1896";

/**
 * Curated "how to eat" — preparation, quantity, timing and anupana (the
 * Ayurvedic pairing) per food. Keyed by the food's display name so the F()
 * factory can auto-attach it across every bundle. Grounded in classical
 * Ayurveda practice + modern nutrition; educational, not a prescription.
 */
const HOW_TO_EAT: Record<string, string> = {
  "Spinach & dark greens": "Serve lightly cooked or sautéed. Add lemon after cooking to improve plant-iron absorption.",
  Beetroot: "Serve boiled, roasted, or in a salad two to three times per week.",
  Pomegranate: "Use fresh seeds as a morning or daytime snack.",
  "Dates & jaggery": "Use dates as a small snack. Keep jaggery portions modest because it is still added sugar.",
  "Citrus / amla": "Serve fresh with an iron-rich meal; avoid prolonged cooking because vitamin C is heat-sensitive.",
  "Lean meat / liver":
    "Cook thoroughly and keep portions moderate; for a young child (from 6 months), mash or mince it finely. Liver may not suit pregnancy or some medical conditions.",
  Eggs: "Serve boiled, poached, or lightly cooked as part of breakfast or another balanced meal.",
  "Milk & curd": "Use milk or unsweetened curd as part of a meal or snack, according to tolerance.",
  Fish: "Choose steamed, baked, or grilled fish instead of deep-fried fish.",
  "Fortified cereals / nutritional yeast": "Check the label for vitamin B12 fortification and follow the serving size.",
  "Leafy greens": "Serve lightly cooked in dal, soup, or vegetables on most days.",
  "Beans & legumes": "Soak when appropriate and cook thoroughly; include as dal, beans, or a mixed meal.",
  "Citrus & berries": "Use fresh fruit as a snack or alongside a meal.",
  "Sunlight (10 to 20 min)": "Safe sun exposure varies by skin type, season, location, and medical advice.",
  "Fatty fish (salmon, sardine)": "Choose grilled, baked, or steamed fish in moderate portions.",
  "Egg yolk": "Serve well cooked as part of a balanced meal.",
  "Sun-exposed mushrooms": "Cook mushrooms thoroughly and use them in a meal.",
  "Fortified milk": "Check the label for vitamin D and calcium fortification and follow the serving size.",
  "Paneer / cheese": "Choose fresh paneer or a modest portion of cheese, preferably without deep frying.",
  "Sesame (til) & ragi": "Use sesame in meals and ragi as porridge, roti, or dosa.",
  "Drumstick & methi greens": "Cook in vegetables, dal, sambar, or soup.",
  "Oats / whole grains": "Use porridge, overnight oats, or minimally processed whole grains.",
  "Nuts (almond, walnut)": "Use a small unsalted handful as a snack or meal topping.",
  "Flax & chia seeds": "Use ground flaxseed or soaked chia in a modest daily serving.",
  Garlic: "Use in regular cooking; raw garlic may irritate the stomach in some people.",
  "Bitter gourd (karela)": "Use cooked bitter gourd as part of a balanced meal; do not replace diabetes treatment with juice.",
  "Fenugreek (methi)": "Use methi leaves in meals or a small amount of soaked seed if medically suitable.",
  "Jamun (black plum)": "Choose fresh seasonal fruit in a moderate portion.",
  "Barley & millets": "Use minimally processed barley or millet in roti, porridge, or mixed meals.",
  "Whole pulses / moong": "Soak when appropriate, cook thoroughly, and serve as dal or a mixed meal.",
  Turmeric: "Use as a culinary spice. Supplements need clinician review because they can interact with medicines.",
  "Amla (Indian gooseberry)": "Use fresh amla or an unsweetened preparation as part of a meal or snack.",
  "Green tea": "Use unsweetened between meals if tolerated; avoid excessive intake.",
  "Moong dal": "Serve well-cooked as a light dal, khichdi, or soup.",
  "Bottle gourd (lauki)": "Use cooked in soup or vegetables. Discard any bitter-tasting bottle gourd or its juice.",
  Apple: "Use one whole fruit with the peel when tolerated.",
  Berries: "Use a small serving of fresh or unsweetened frozen berries.",
  "Ginger, garlic, tulsi": "Use normal culinary amounts in meals or an unsweetened infusion.",
  "Ginger & tulsi": "Use as an unsweetened infusion if tolerated.",
  "Honey + warm water": "Honey is added sugar; keep the portion small and do not use it for children under one year.",
  "Turmeric milk": "Use a small culinary amount of turmeric in unsweetened milk if tolerated.",
  "Brahmi & turmeric": "Herbal preparations may interact with medicines; use only after qualified clinical review.",
  "Warm milk + nuts": "Use unsweetened milk with a small portion of unsalted nuts if tolerated.",
  "Coconut water": "Use a moderate serving only when potassium and fluid intake are not medically restricted.",
  Banana: "Use one small fruit as a snack when potassium intake is not restricted.",
  "Colorful vegetables": "Aim for a varied mix of lightly cooked vegetables across meals.",
  "Curd (probiotic)": "Choose fresh, unsweetened curd as part of a meal if tolerated."
};

const F = (
  emoji: string,
  name: string,
  group: FoodItem["group"],
  why: string,
  sourceRefs: string[],
  diet?: FoodItem["diet"]
): FoodItem => ({
  emoji,
  name,
  group,
  why,
  sourceRefs,
  ...(diet ? { diet } : {}),
  ...(HOW_TO_EAT[name] ? { howToEat: HOW_TO_EAT[name] } : {})
});

/* ── reusable nutrient bundles ────────────────────────────────────────────── */
const IRON_RAISE: FoodItem[] = [
  F("🥬", "Spinach & dark greens", "vegetable", "plant iron + folate", [NIN]),
  F("🫘", "Beetroot", "vegetable", "folate & iron support", [DHANV]),
  F("🍎", "Pomegranate", "fruit", "classical blood-builder (raktavardhaka)", [BHAVA]),
  F("🌰", "Dates & jaggery", "fruit", "iron-rich", [BHAVA]),
  F("🍋", "Citrus / amla", "fruit", "vitamin C boosts iron absorption", [NIN]),
  F("🍗", "Lean meat / liver", "protein", "heme iron, best absorbed", [NIH], "nonveg")
];
const IRON_GOEASY: FoodItem[] = [F("☕", "Tea/coffee with meals", "drink", "tannins block iron absorption", [NIN])];

const B12_FOLATE: FoodItem[] = [
  F("🥚", "Eggs", "protein", "vitamin B12 + protein", [NIH], "egg"),
  F("🥛", "Milk & curd", "protein", "B12 source", [NIH]),
  F("🐟", "Fish", "protein", "rich in B12", [NIH], "nonveg"),
  F("🌾", "Fortified cereals / nutritional yeast", "grain", "plant B12 for vegetarians", [NIH]),
  F("🥬", "Leafy greens", "vegetable", "folate", [NIN]),
  F("🫘", "Beans & legumes", "protein", "folate", [NIN]),
  F("🍊", "Citrus & berries", "fruit", "folate + vitamin C", [HARV])
];

const VIT_D: FoodItem[] = [
  F("🌞", "Sunlight (10 to 20 min)", "herb", "skin makes vitamin D", [WHO]),
  F("🐟", "Fatty fish (salmon, sardine)", "protein", "richest food source", [NIH], "nonveg"),
  F("🥚", "Egg yolk", "protein", "vitamin D", [NIH], "egg"),
  F("🍄", "Sun-exposed mushrooms", "vegetable", "plant vitamin D", [HARV]),
  F("🥛", "Fortified milk", "protein", "vitamin D + calcium", [NIN])
];

const CALCIUM: FoodItem[] = [
  F("🥛", "Milk & curd", "protein", "calcium", [NIN]),
  F("🧀", "Paneer / cheese", "protein", "calcium + protein", [NIN]),
  F("🌰", "Sesame (til) & ragi", "grain", "very calcium-rich (classical)", [BHAVA]),
  F("🥬", "Drumstick & methi greens", "vegetable", "calcium & vitamin K", [NIN]),
  F("🐟", "Small fish with bones", "protein", "calcium + vitamin D", [NIH], "nonveg")
];

const LIPID_LOWER: FoodItem[] = [
  F("🌾", "Oats / whole grains", "grain", "soluble fiber lowers LDL", [HARV]),
  F("🥜", "Nuts (almond, walnut)", "protein", "good fats", [HARV]),
  F("🐟", "Fatty fish (omega-3)", "protein", "lowers triglycerides", [HARV], "nonveg"),
  F("🌱", "Flax & chia seeds", "protein", "plant omega-3 (ALA)", [HARV]),
  F("🥬", "Leafy greens", "vegetable", "fiber & antioxidants", [NIN]),
  F("🧄", "Garlic", "herb", "supports cholesterol", [BHAVA])
];
const LIPID_GOEASY: FoodItem[] = [
  F("🍟", "Fried / trans fats", "protein", "raise LDL", [WHO]),
  F("🍬", "Refined carbs & sweets", "grain", "raise triglycerides", [ADA])
];

const HDL_RAISE: FoodItem[] = [
  F("🐟", "Fatty fish (omega-3)", "protein", "raises good (HDL) cholesterol", [HARV], "nonveg"),
  F("🌱", "Flax & chia seeds", "protein", "plant omega-3 raises HDL", [HARV]),
  F("🥜", "Nuts & seeds", "protein", "good fats", [HARV]),
  F("🫒", "Olive oil", "protein", "unsaturated fat", [HARV]),
  F("🥑", "Avocado", "fruit", "monounsaturated fat", [HARV])
];
const HDL_GOEASY: FoodItem[] = [
  F("🚬", "Smoking", "herb", "lowers HDL", [WHO]),
  F("🍬", "Refined carbs", "grain", "lower HDL", [ADA])
];

const SUGAR_LOWER: FoodItem[] = [
  F("🥒", "Bitter gourd (karela)", "vegetable", "traditionally used to help steady blood sugar", [CHARAKA, BHAVA]),
  F("🌱", "Fenugreek (methi)", "herb", "slows sugar absorption", [CHARAKA]),
  F("🫐", "Jamun (black plum)", "fruit", "a classical fruit for steadier blood sugar", [BHAVA, DHANV]),
  F("🌾", "Barley & millets", "grain", "low-GI grains", [CHARAKA]),
  F("🫛", "Whole pulses", "protein", "low-GI protein + fiber", [NIN])
];
const SUGAR_GOEASY: FoodItem[] = [
  F("🍚", "White rice & maida", "grain", "spike blood sugar", [ADA]),
  F("🍬", "Sugar & sweets", "grain", "raise HbA1c", [ADA]),
  F("🥤", "Sugary drinks", "drink", "rapid glucose spike", [WHO])
];

const LIVER_SOOTHE: FoodItem[] = [
  F("🥬", "Leafy greens", "vegetable", "ease liver fat & inflammation", [HARV]),
  F("🟡", "Turmeric", "herb", "curcumin may ease liver inflammation", [DHANV]),
  F("🫐", "Amla", "fruit", "vitamin C; traditionally used for the liver", [BHAVA]),
  F("🍵", "Green tea", "drink", "polyphenols may help lower liver fat", [HARV]),
  F("🫛", "Moong dal", "protein", "light, easy on the liver", [CHARAKA])
];
const LIVER_GOEASY: FoodItem[] = [
  F("🍺", "Alcohol", "drink", "harms liver cells", [WHO]),
  F("🍟", "Fried & oily food", "protein", "adds liver fat", [HARV]),
  F("🍬", "Sugar", "grain", "drives fatty liver", [ADA])
];

const KIDNEY_EASE: FoodItem[] = [
  F("💧", "Adequate water", "drink", "keeps filtration smooth", [WHO]),
  F("🥒", "Bottle gourd (lauki)", "vegetable", "cooling, gentle diuretic", [BHAVA]),
  F("🍎", "Apple", "fruit", "low-potassium, fiber", [NIN]),
  F("🫐", "Berries", "fruit", "antioxidants, low potassium", [HARV])
];
const KIDNEY_GOEASY: FoodItem[] = [
  F("🧂", "Salt & pickles", "vegetable", "raise BP, strain kidney", [WHO]),
  F("🥩", "Excess protein", "protein", "raises creatinine/urea load", [NIN], "nonveg")
];

const URIC_LOWER: FoodItem[] = [
  F("💧", "Plenty of water", "drink", "helps the kidneys clear uric acid", [WHO]),
  F("🍒", "Cherries & berries", "fruit", "lower uric acid", [HARV]),
  F("🍋", "Citrus / amla", "fruit", "vitamin C lowers urate", [NIH]),
  F("🥬", "Vegetables", "vegetable", "alkalizing, low purine", [NIN])
];
const URIC_GOEASY: FoodItem[] = [
  F("🥩", "Red & organ meat", "protein", "high purine", [NIH], "nonveg"),
  F("🍺", "Alcohol / beer", "drink", "raises uric acid", [WHO]),
  F("🥤", "Fructose drinks", "drink", "raise urate", [HARV])
];

const THYROID_HYPO: FoodItem[] = [
  F("🐟", "Fish & seafood (iodine)", "protein", "iodine for hormone synthesis", [NIN], "nonveg"),
  F("🧂", "Iodized salt (in moderation)", "herb", "vegetarian iodine source", [NIN, WHO]),
  F("🥜", "Brazil nuts & seeds (selenium)", "protein", "selenium supports thyroid", [HARV]),
  F("🥛", "Dairy / curd", "protein", "iodine & vitamin D", [NIN]),
  F("🫐", "Amla", "fruit", "vitamin C, rasayana", [BHAVA])
];
const THYROID_GOEASY: FoodItem[] = [F("🥦", "Excess raw cruciferous", "vegetable", "goitrogens: cook them", [HARV])];

const PROTEIN_ALBUMIN: FoodItem[] = [
  F("🥚", "Eggs", "protein", "complete protein", [NIH], "egg"),
  F("🫛", "Pulses & dal", "protein", "plant protein", [NIN]),
  F("🥛", "Milk & paneer", "protein", "protein + calcium", [NIN]),
  F("🫘", "Soy / tofu", "protein", "complete plant protein", [HARV]),
  F("🐟", "Fish / chicken", "protein", "lean protein", [NIH], "nonveg"),
  F("🌰", "Nuts & seeds", "protein", "protein + good fats", [HARV])
];

const PLATELET_RAISE: FoodItem[] = [
  F("🍈", "Papaya (incl. leaf juice)", "fruit", "supports platelet recovery", [NIH]),
  F("🥬", "Leafy greens", "vegetable", "folate & vitamin K", [NIN]),
  F("🍎", "Pomegranate", "fruit", "blood-building", [BHAVA]),
  F("🎃", "Pumpkin", "vegetable", "vitamin A supports platelets", [HARV])
];

const IMMUNE_ANTI: FoodItem[] = [
  F("🫐", "Amla & citrus", "fruit", "vitamin C", [BHAVA]),
  F("🫚", "Ginger, garlic, tulsi", "herb", "classical immunity herbs", [CHARAKA]),
  F("🟡", "Turmeric", "herb", "anti-inflammatory", [DHANV]),
  F("🥦", "Colorful vegetables", "vegetable", "antioxidants and zinc", [HARV]),
  F("🥛", "Curd (probiotic)", "protein", "gut immunity", [NIN])
];

const POTASSIUM_RAISE: FoodItem[] = [
  F("🍌", "Banana", "fruit", "potassium-rich", [HARV]),
  F("🥥", "Coconut water", "drink", "natural potassium", [NIN]),
  F("🍊", "Orange", "fruit", "potassium + vitamin C", [HARV]),
  F("🥔", "Potato & sweet potato", "vegetable", "potassium", [NIN])
];

/* ── Semen parameters ─────────────────────────────────────────────────────
 * The foods are the male fertility plan from nutrition-kb.ts (MALE_FERTILITY):
 * a Mediterranean-style pattern with zinc and selenium sources, and the limit
 * list (processed meat, trans fats, sugary drinks, alcohol, smoking, heat).
 * Herbal preparations (ashwagandha, shatavari, kaunch beej, safed musli) are
 * not foods: they appear only in the note, as something to raise with a
 * doctor, never in a food list or a meal plan, and never with a dose.
 *
 * Spermatogenesis takes about 74 days plus transit, so a diet change shows up
 * on a repeat test after about 3 months, not sooner.                          */

const GENERIC_MAINTAIN: FoodItem[] = [
  F("🥗", "Balanced plate", "vegetable", "half veg/fruit, whole grains, protein", [HARV]),
  F("🥬", "Vegetables & fruit", "vegetable", "vitamins, minerals, fiber", [NIN]),
  F("💧", "Water & whole foods", "drink", "keep it steady", [WHO])
];

/* ── element fix table ────────────────────────────────────────────────────── */
export type ElementFix = { why: string; eat: FoodItem[]; goEasy?: FoodItem[]; note?: string; sources?: string[] };
export type ElementFixSet = { low?: ElementFix; high?: ElementFix; maintain?: ElementFix };
export type ResolvedElementFix = ElementFix & { direction: "low" | "high" | "maintain" };

const MEDICAL_NOTE = (why: string): ElementFix => ({ why, eat: [], note: "This is treated medically, not mainly by diet. Discuss it with your doctor." });

export const ELEMENT_FIX: Record<string, ElementFixSet> = {
  // ── Liver ──
  alt: { high: { why: "Raised ALT usually means liver-cell stress, from fatty liver, alcohol, medicines or viral hepatitis.", eat: LIVER_SOOTHE, goEasy: LIVER_GOEASY } },
  ast: { high: { why: "Raised AST points to liver (or muscle) cell injury, for example from fatty liver, alcohol or medication.", eat: LIVER_SOOTHE, goEasy: LIVER_GOEASY } },
  alp: { high: { why: "High ALP can come from the liver/bile ducts or growing/repairing bone.", eat: LIVER_SOOTHE, goEasy: LIVER_GOEASY } },
  ggt: { high: { why: "High GGT tracks alcohol intake and bile-duct/fatty-liver stress.", eat: LIVER_SOOTHE, goEasy: LIVER_GOEASY } },
  bilirubin: { high: { why: "High bilirubin means the liver is clearing it slowly, or red cells are breaking down faster.", eat: LIVER_SOOTHE, goEasy: LIVER_GOEASY } },
  "direct-bilirubin": { high: { why: "High direct (conjugated) bilirubin suggests bile flow is obstructed or the liver is inflamed.", eat: LIVER_SOOTHE, goEasy: LIVER_GOEASY } },
  "indirect-bilirubin": { high: { why: "High indirect bilirubin often means faster red-cell breakdown or Gilbert's syndrome.", eat: IRON_RAISE, goEasy: LIVER_GOEASY } },
  albumin: {
    low: { why: "Low albumin comes from low protein intake, liver disease, inflammation or kidney loss.", eat: PROTEIN_ALBUMIN },
    high: { why: "High albumin usually means dehydration: drink more water.", eat: [F("💧", "Water & fluids", "drink", "rehydrate", [WHO]), F("🥥", "Coconut water", "drink", "rehydrates with natural electrolytes", [NIN])] }
  },
  "total-protein": { low: { why: "Low total protein reflects poor protein intake, malabsorption or liver/kidney loss.", eat: PROTEIN_ALBUMIN } },

  // ── Kidney ──
  creatinine: { high: { why: "High creatinine means the kidneys are filtering less well, often from diabetes, high blood pressure, dehydration or substances that harm the kidneys.", eat: KIDNEY_EASE, goEasy: KIDNEY_GOEASY } },
  egfr: { low: { why: "Low eGFR means reduced kidney filtration, usually from long-standing diabetes or high blood pressure.", eat: KIDNEY_EASE, goEasy: KIDNEY_GOEASY, note: "If eGFR is low, ask your doctor about potassium/protein limits." } },
  urea: { high: { why: "High urea (BUN) comes from dehydration, high protein intake or reduced kidney clearance.", eat: KIDNEY_EASE, goEasy: KIDNEY_GOEASY } },
  "uric-acid": { high: { why: "High uric acid builds up from purine-rich food, alcohol, fructose or reduced excretion (gout risk).", eat: URIC_LOWER, goEasy: URIC_GOEASY } },

  // ── Electrolytes ──
  sodium: {
    low: { why: "Low sodium often reflects fluid balance, certain medicines or kidney/hormone causes.", eat: [F("🧂", "Light salt + balanced fluids", "vegetable", "restore balance gently", [WHO]), F("🥥", "Coconut water", "drink", "electrolytes", [NIN])], note: "Don't over-drink plain water; review medicines with your doctor." },
    high: { why: "High sodium usually means dehydration or too much salt.", eat: [F("💧", "Water", "drink", "rehydrate", [WHO]), F("🥬", "Fresh vegetables & fruit", "vegetable", "potassium balances sodium", [NIN])], goEasy: [F("🧂", "Salt, pickles, papad", "vegetable", "cut added salt", [WHO])] }
  },
  potassium: {
    low: { why: "Low potassium comes from vomiting/diarrhea, diuretics or low intake.", eat: POTASSIUM_RAISE },
    high: { why: "High potassium can come from kidney issues or some blood pressure medicines, and it needs care.", eat: [F("🍎", "Apple & berries", "fruit", "lower-potassium fruit", [NIN]), F("🍚", "White rice & refined grains", "grain", "low-potassium staple while levels settle", [NIN])], goEasy: [F("🍌", "Banana, coconut water, potato", "fruit", "high in potassium: limit", [WHO])], note: "High potassium can affect the heart. Confirm with your doctor." }
  },
  chloride: { low: MEDICAL_NOTE("Chloride shifts with hydration and acid-base balance."), high: MEDICAL_NOTE("Chloride shifts with hydration and acid-base balance.") },
  bicarbonate: { low: MEDICAL_NOTE("Low bicarbonate reflects acid-base balance (metabolic acidosis)."), high: MEDICAL_NOTE("High bicarbonate reflects acid-base balance.") },
  phosphorus: {
    low: { why: "Low phosphorus comes from poor intake, vitamin-D deficiency or malabsorption.", eat: [F("🥛", "Dairy", "protein", "phosphorus + calcium", [NIN]), F("🌰", "Nuts & seeds", "protein", "phosphorus", [HARV]), F("🫛", "Beans & lentils", "protein", "phosphorus", [NIN])] },
    high: { why: "High phosphorus usually relates to reduced kidney clearance.", eat: KIDNEY_EASE, goEasy: [F("🥤", "Cola & processed food", "drink", "added phosphates", [HARV])] }
  },

  // ── Heart / lipids ──
  ldl: { high: { why: "High LDL ('bad' cholesterol) comes from saturated/trans fat, refined carbs, low fiber, low activity or genetics.", eat: LIPID_LOWER, goEasy: LIPID_GOEASY } },
  "total-cholesterol": { high: { why: "High total cholesterol reflects diet (saturated fat), weight, activity and genetics.", eat: LIPID_LOWER, goEasy: LIPID_GOEASY } },
  hdl: { low: { why: "Low HDL ('good' cholesterol) comes from inactivity, smoking, excess refined carbs or extra weight.", eat: HDL_RAISE, goEasy: HDL_GOEASY } },
  triglycerides: { high: { why: "High triglycerides come from sugar/refined carbs, alcohol, excess calories or uncontrolled diabetes.", eat: LIPID_LOWER, goEasy: SUGAR_GOEASY } },
  "lipoprotein-a": { high: { why: "Lipoprotein(a) is largely genetic; a heart-healthy diet still helps overall risk.", eat: LIPID_LOWER, goEasy: LIPID_GOEASY, note: "Lp(a) is mostly inherited: focus on overall heart risk with your doctor." } },
  homocysteine: { high: { why: "High homocysteine usually means low B12, folate or B6.", eat: [...B12_FOLATE, F("🍌", "Banana (vitamin B6)", "fruit", "vitamin B6", [HARV])] } },
  troponin: { high: MEDICAL_NOTE("Raised troponin signals heart-muscle injury. This is an urgent medical issue, not a diet matter.") },
  bnp: { high: MEDICAL_NOTE("High BNP/NT-proBNP reflects heart strain. It is managed medically, not by diet.") },

  // ── Pancreas / sugar ──
  "fasting-glucose": { high: { why: "High fasting glucose means insulin isn't keeping morning sugar in range (prediabetes/diabetes).", eat: SUGAR_LOWER, goEasy: SUGAR_GOEASY } },
  hba1c: { high: { why: "High HbA1c reflects high average blood glucose over about 3 months, from insulin resistance or diabetes.", eat: SUGAR_LOWER, goEasy: SUGAR_GOEASY } },
  "post-prandial-glucose": { high: { why: "High post-meal glucose means meals raise sugar too much, often from refined carbs and large portions.", eat: SUGAR_LOWER, goEasy: SUGAR_GOEASY } },
  "fasting-insulin": { high: { why: "High fasting insulin signals insulin resistance: the body needs more insulin to manage sugar.", eat: SUGAR_LOWER, goEasy: SUGAR_GOEASY } },
  "c-peptide": { high: { why: "High C-peptide tracks high insulin output (insulin resistance).", eat: SUGAR_LOWER, goEasy: SUGAR_GOEASY } },

  // ── Thyroid ──
  tsh: {
    high: { why: "High TSH means an underactive thyroid (hypothyroid): the body asks for more hormone.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY, note: "Take thyroid medicine on an empty stomach, away from calcium/iron." },
    low: { why: "Low TSH means an overactive thyroid (hyperthyroid).", eat: [F("🥬", "Calcium & antioxidant greens", "vegetable", "support bones during hyperthyroid", [NIN]), F("🥛", "Dairy", "protein", "calcium", [NIN])], goEasy: [F("🧂", "Excess iodine / kelp", "protein", "can worsen hyperthyroid", [NIH])], note: "Hyperthyroid needs medical treatment; diet only supports it." }
  },
  t4: { low: { why: "Low T4 reflects an underactive thyroid.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  t3: { low: { why: "Low T3 reflects an underactive thyroid or illness.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  "free-t4": { low: { why: "Low free T4 reflects an underactive thyroid.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  "free-t3": { low: { why: "Low free T3 reflects an underactive thyroid or illness.", eat: THYROID_HYPO, goEasy: THYROID_GOEASY } },
  "anti-tpo": { high: { why: "High anti-TPO means the immune system is targeting the thyroid (autoimmune thyroiditis).", eat: IMMUNE_ANTI, goEasy: THYROID_GOEASY, note: "Autoimmune thyroid is managed medically; anti-inflammatory foods support overall health." } },

  // ── Blood / CBC ──
  hemoglobin: { low: { why: "Low hemoglobin (anemia) is usually iron, vitamin B12 or folate deficiency, or blood loss (periods, GI).", eat: IRON_RAISE, goEasy: IRON_GOEASY } },
  hematocrit: { low: { why: "Low hematocrit goes with anemia, from iron, B12 or folate deficiency or blood loss.", eat: IRON_RAISE, goEasy: IRON_GOEASY } },
  rbc: { low: { why: "Low red-cell count reflects anemia, from nutrient deficiency or blood loss.", eat: IRON_RAISE, goEasy: IRON_GOEASY } },
  mch: { low: { why: "Low MCH tracks iron-deficiency anemia (paler, low-hemoglobin cells).", eat: IRON_RAISE, goEasy: IRON_GOEASY } },
  mcv: {
    low: { why: "Low MCV (small red cells) points to iron deficiency or thalassemia trait.", eat: IRON_RAISE, goEasy: IRON_GOEASY },
    high: { why: "High MCV (large red cells) points to vitamin B12/folate deficiency, alcohol or thyroid.", eat: B12_FOLATE, goEasy: [F("🍺", "Alcohol", "drink", "raises MCV", [WHO])] }
  },
  "rdw-cv": { high: { why: "High RDW means red cells vary in size, often from an early or mixed deficiency of iron, B12 or folate.", eat: [...IRON_RAISE.slice(0, 4), ...B12_FOLATE.slice(0, 2)], goEasy: IRON_GOEASY } },
  platelets: {
    low: { why: "Low platelets can follow viral infection (e.g. dengue), B12/folate deficiency, or immune/marrow causes.", eat: PLATELET_RAISE, note: "Very low platelets or bleeding needs urgent medical care." },
    high: { why: "High platelets often follow infection/inflammation or iron deficiency.", eat: IMMUNE_ANTI }
  },
  wbc: {
    low: { why: "Low white cells (leukopenia) can follow viral infection, some medicines or nutrient deficiency.", eat: [...IMMUNE_ANTI, F("🥚", "Eggs & protein foods", "protein", "build immune cells", [NIH], "egg")], note: "Persistent low WBC needs a doctor's review." },
    high: { why: "High white cells usually mean the body is fighting an infection or inflammation.", eat: IMMUNE_ANTI, note: "High WBC usually signals infection. See a doctor for the cause." }
  },
  neutrophils: { high: MEDICAL_NOTE("High neutrophils usually mean a bacterial infection or stress response."), low: MEDICAL_NOTE("Low neutrophils can follow viral illness or some medicines.") },
  lymphocytes: { high: MEDICAL_NOTE("High lymphocytes often mean a viral infection."), low: MEDICAL_NOTE("Low lymphocytes can follow infection, stress or steroids.") },
  monocytes: { high: MEDICAL_NOTE("High monocytes can follow chronic infection or inflammation.") },
  eosinophils: { high: { why: "High eosinophils usually mean allergy, asthma or a parasite.", eat: IMMUNE_ANTI, note: "If persistent, check for allergy/parasite with a doctor." } },
  basophils: { high: MEDICAL_NOTE("High basophils are uncommon, usually from allergy or inflammation.") },

  // ── Clotting ──
  "pt-inr": { high: MEDICAL_NOTE("A high INR means slower clotting, often from warfarin dosing. Keep vitamin-K foods steady, don't suddenly change them."), low: MEDICAL_NOTE("Low INR means faster clotting. Discuss dosing with your doctor.") },
  aptt: { high: MEDICAL_NOTE("A prolonged aPTT relates to clotting factors or heparin, a medical matter.") },
  fibrinogen: { high: MEDICAL_NOTE("High fibrinogen reflects inflammation; low can affect clotting. Both are medical matters.") },

  // ── Oxygen ──
  spo2: { low: { why: "Low SpO₂ means blood oxygen is low, from a breathing or lung issue (or anemia).", eat: IRON_RAISE, note: "Low oxygen needs prompt medical attention." } },

  // ── Bone / vitamins ──
  calcium: {
    low: { why: "Low calcium comes from low intake, vitamin-D deficiency, or parathyroid/kidney issues.", eat: CALCIUM },
    high: { why: "High calcium can come from the parathyroid gland, vitamin-D excess or other causes.", eat: [F("💧", "Plenty of water", "drink", "helps clear excess calcium", [WHO]), F("🍉", "Watermelon & hydrating fruit", "fruit", "fluid-rich, helps flushing", [NIN])], note: "High calcium needs a doctor to find the cause." }
  },
  "vitamin-d": { low: { why: "Low vitamin D comes from little sun exposure, darker skin, low intake or malabsorption.", eat: VIT_D } },
  "vitamin-b12": { low: { why: "Low B12 comes from low animal-food intake (vegetarian/vegan), or poor absorption (age, metformin, pernicious anemia).", eat: B12_FOLATE, note: "Strict vegetarians often need a B12 supplement. Ask your doctor." } },
  folate: { low: { why: "Low folate comes from too few greens/legumes, alcohol, or pregnancy demands.", eat: B12_FOLATE } },

  // ── Inflammation / infection ──
  crp: { high: { why: "High CRP signals inflammation or infection somewhere in the body.", eat: IMMUNE_ANTI, goEasy: [F("🍟", "Ultra-processed food", "protein", "pro-inflammatory", [HARV])], note: "Markedly high CRP points to infection or inflammation. See a doctor." } },
  esr: { high: { why: "High ESR is a non-specific sign of inflammation or infection.", eat: IMMUNE_ANTI, note: "ESR alone isn't a diagnosis. Review the cause with a doctor." } },
  procalcitonin: { high: MEDICAL_NOTE("High procalcitonin suggests a bacterial infection, an urgent medical matter.") },
  ferritin: {
    low: { why: "Low ferritin means low iron stores, the earliest sign of iron deficiency.", eat: IRON_RAISE, goEasy: IRON_GOEASY },
    high: { why: "High ferritin can mean inflammation or iron overload.", eat: IMMUNE_ANTI, note: "Persistently high ferritin needs a doctor to check for iron overload." }
  }
};

/* maintain notes for the most-viewed markers (normal rows) */
const MAINTAIN: Record<string, ElementFix> = {
  hemoglobin: { why: "It is in range: keep iron and B12/folate steady.", eat: IRON_RAISE.slice(0, 4) },
  ldl: { why: "It is in range: keep fiber up and saturated fat low.", eat: LIPID_LOWER.slice(0, 3) },
  hba1c: { why: "Blood sugar is in range: keep low-GI meals and movement.", eat: SUGAR_LOWER.slice(0, 3) },
  "vitamin-d": { why: "It is in range: keep some sun and vitamin-D foods.", eat: VIT_D.slice(0, 3) },
  calcium: { why: "It is in range: keep calcium foods coming.", eat: CALCIUM.slice(0, 3) }
};

/* ── Semen parameters ─────────────────────────────────────────────────────
 * Built from MALE_FERTILITY, with a per-marker "why" and the retest horizon.
 * Only the `low` direction is defined: for every semen parameter higher is
 * better, so there is no "high" case to correct. Round cells (pyospermia) and
 * pH are medical matters, not diet ones.                                     */
const RETEST = "Sperm take about 3 months to mature, so repeat the test after about 3 months, not sooner.";

const shukraFix = (why: string, note?: string): ElementFixSet => ({
  low: {
    why,
    eat: MALE_FERTILITY.eat,
    goEasy: MALE_FERTILITY.goEasy,
    note: [note, RETEST, FERTILITY_HERB_NOTE].filter(Boolean).join(" ")
  },
  maintain: { why: "It is within the WHO reference limit. Keep the same diet and habits going.", eat: MALE_FERTILITY.eat.slice(0, 6) }
});

Object.assign(ELEMENT_FIX, {
  "sperm-concentration": shukraFix(
    "Low concentration (oligozoospermia) means fewer sperm per milliliter. Ayurveda calls this kshina shukra (depleted shukra dhatu). Modern studies link a Mediterranean-style diet with zinc, folate, selenium and antioxidants to better sperm quality.",
    "Heat, smoking, alcohol and untreated varicocele are the biggest reversible causes."
  ),
  "total-sperm-count": shukraFix(
    "Total count is concentration × volume, so it reflects overall production by the testes. The same eating pattern applies, along with sleep and stress control that support the hormones driving production."
  ),
  "total-motility": shukraFix(
    "Low motility (asthenozoospermia) means fewer sperm are moving. Motility depends on energy and is harmed by oxidative stress, so antioxidant-rich foods (lycopene, vitamin C and E) and omega-3 fats support it."
  ),
  "progressive-motility": shukraFix(
    "Progressive motility is forward, straight-line movement: the movement that actually reaches the egg, and the most fertility-relevant of the motility measures. The same antioxidant-rich eating pattern supports it.",
    "This is the number to watch on the repeat test."
  ),
  "sperm-morphology": shukraFix(
    "Low normal forms (teratozoospermia) means more sperm are abnormally shaped. Shape is set during maturation, so it is the slowest parameter to change and the most sensitive to oxidative damage and heat."
  ),
  "sperm-vitality": shukraFix(
    "Vitality is the share of sperm that are alive. Low vitality with low motility points to oxidative stress or a genital-tract infection worth ruling out."
  ),
  "semen-volume": shukraFix(
    "Low volume (hypospermia) usually reflects hydration, a short abstinence period, or an incomplete collection before it reflects anything structural.",
    "Check that the sample was complete and that 2 to 5 days of abstinence were kept."
  ),
  "semen-round-cells": {
    high: MEDICAL_NOTE(
      "Many round cells in semen (pyospermia, also called leukocytospermia) suggest an infection or inflammation in the genital tract, which can harm sperm. Food does not correct it: see your doctor or andrologist, who may test for infection."
    )
  },
  "semen-ph": {
    low: MEDICAL_NOTE("An acidic semen pH can point to a blockage of the ducts that carry seminal fluid. It needs a doctor's review, not a diet change."),
    high: MEDICAL_NOTE("An alkaline semen pH can go with an infection of the prostate or seminal vesicles. It needs a doctor's review, not a diet change.")
  }
});

const GENERIC: ElementFix = { why: "This result is in range.", eat: GENERIC_MAINTAIN };

/**
 * An out-of-range marker with no food plan of its own. Saying "healthy range"
 * or "it's healthy" here (the maintain text) was wrong for a high or low value.
 */
const NO_SPECIFIC_FOODS: ElementFix = {
  why: "No specific food is known to correct this result. Keep a balanced plate and review the result with your doctor.",
  eat: GENERIC_MAINTAIN
};

function withSources(fix: ElementFix, direction: ResolvedElementFix["direction"]): ResolvedElementFix {
  const set = new Set<string>(fix.sources ?? []);
  for (const f of [...fix.eat, ...(fix.goEasy ?? [])]) f.sourceRefs.forEach((s) => set.add(s));
  return { ...fix, direction, sources: [...set] };
}

type ElementStatusInput = "low" | "normal" | "high" | "abnormal" | "informational" | "not-found";

/**
 * Resolve the per-element guidance for a marker + its status. Always returns
 * something usable (specific entry when available, else a maintain/generic note)
 * so every row can render. With the patient, the answer is made fit for the
 * patient's age; without one (or an adult, or an unknown age) it is unchanged.
 */
export function nutritionForElement(
  elementKey: string,
  status: ElementStatusInput,
  patient?: ReportPatient | null
): ResolvedElementFix | null {
  const fix = resolveElementFix(elementKey, status);
  return fix ? fixForAge(fix, ageMonthsOf(patient)) : null;
}

/** The age rules applied to one marker's answer. Under 6 months the only food is milk. */
function fixForAge(fix: ResolvedElementFix, months: number | null): ResolvedElementFix {
  if (months === null || months >= ADULT_MONTHS) return fix;
  if (months < 6) {
    const hasFoods = fix.eat.length > 0;
    return withSources(
      {
        why: fix.why,
        eat: hasFoods ? MILK_ONLY.eat : [],
        goEasy: hasFoods ? MILK_ONLY.goEasy : [],
        // A medical note (no foods) stays: it says the doctor treats this.
        note: [hasFoods ? undefined : fix.note, MILK_ONLY.note].filter(Boolean).join(" ")
      },
      fix.direction
    );
  }
  const note = [noteForAge(fix.note, months), ...childNotes(months)].filter(Boolean).join(" ");
  return withSources(
    {
      why: fix.why,
      eat: foodsForAge(fix.eat, months, "eat"),
      goEasy: foodsForAge(fix.goEasy ?? [], months, "goEasy"),
      note
    },
    fix.direction
  );
}

function resolveElementFix(elementKey: string, status: ElementStatusInput): ResolvedElementFix | null {
  if (!elementKey || status === "not-found") return null;
  const set = ELEMENT_FIX[elementKey];
  // No reference range exists for this marker, so there is nothing to correct
  // and nothing to "maintain". Saying "this marker is in a healthy range" here
  // was wrong — we cannot know that.
  if (status === "informational") {
    return withSources(
      {
        why:
          "This test is reported for information only: it has no reference range, " +
          "so it cannot be labeled low or high. Review it with your doctor alongside " +
          "the other results.",
        eat: []
      },
      "maintain"
    );
  }
  // An out-of-range value with no plan for its direction gets the neutral
  // "no specific food" answer, never the "it's healthy" maintain text.
  if (status === "low") return set?.low ? withSources(set.low, "low") : withSources(NO_SPECIFIC_FOODS, "maintain");
  if (status === "high") return set?.high ? withSources(set.high, "high") : withSources(NO_SPECIFIC_FOODS, "maintain");
  if (status === "abnormal") {
    if (set?.high) return withSources(set.high, "high");
    if (set?.low) return withSources(set.low, "low");
    return withSources(NO_SPECIFIC_FOODS, "maintain");
  }
  // normal
  return withSources(set?.maintain ?? MAINTAIN[elementKey] ?? GENERIC, "maintain");
}
