// One-off port (DESIGN 4.1, nutrition fix plan 2026-10-23): writes the bundle constants of
// frontend/lib/nutrition-bundles.ts, between its BEGIN GENERATED and END GENERATED lines, from the
// evidence:diet audit data copied into scripts/nutrition/evidence (data-bundles.cjs and the GE items
// of data-entries.cjs), with the hand annotations below (roles, tags, child versions, the DESIGN 4.1
// content edits). First written by the nut:contract builder; kept here so the port can be re-run.
// Usage (repo root):  node scripts/nutrition/port-bundles.cjs [--check]
//   --check  exits 1 when the file differs from what the script would write (nothing is written).
"use strict";
const { us, stripIdTag, slugId, q } = require("./lib.cjs");
const { classify, roleFor } = require("./classify.cjs");

const path = require("path");
const { writeRegion } = require("./lib.cjs");
const OUT = path.join(__dirname, "../../frontend/lib/nutrition-bundles.ts");
const CHECK = process.argv.includes("--check");
const { B } = require("./evidence/data-bundles.cjs");
const { GE } = require("./evidence/data-entries.cjs");

/* ── the kids constants of data-bundles.cjs, recognised by their rule text ── */
const KID_KIND = (k) =>
  /^Give nuts only/.test(k.rule) ? "NUTS"
  : /grind seeds/.test(k.rule) ? "SEEDS"
  : /cook vegetables soft/.test(k.rule) ? "RAW_VEG"
  : /^Not before 1 year/.test(k.rule) ? "DRINK"
  : /^No added salt/.test(k.rule) ? "SALT"
  : /^No added sugar/.test(k.rule) ? "SUGAR"
  : /^Children: 2 small servings/.test(k.rule) ? "FISH"
  : /^No tea or coffee/.test(k.rule) ? "TEA"
  : /^Cut grapes/.test(k.rule) ? "GRAPE"
  : /cow's milk is not the main drink/.test(k.rule) ? "MILK_DRINK"
  : (() => { throw new Error("unknown kids rule " + k.rule); })();

const KID_SRC = {
  NUTS: ["AAP_HONEY_NUTS", "AAP_SOLIDS"], SEEDS: ["AAP_SOLIDS"], RAW_VEG: ["AAP_SOLIDS"],
  DRINK: ["WHO_IYCF", "AAP_SOLIDS", "WHO_CF2023"], SALT: ["WHO_HD"], SUGAR: ["WHO_HD", "WHO_CF2023"],
  FISH: ["FDA_FISH"], TEA: ["CLINICAL"], GRAPE: ["AAP_SOLIDS"], MILK_DRINK: ["CLINICAL"]
};
const KID_RULE_TEXT = {
  NUTS: "Nuts only ground or as a smooth paste before 5 years; whole nuts can cause choking",
  SEEDS: "Seeds ground into food before 1 year, never whole",
  RAW_VEG: "Vegetables cooked soft and mashed before 1 year, no raw pieces",
  DRINK: "Under 6 months breast milk or formula only; from 6 months small sips of water with meals, no juice or coconut water before 1 year",
  SALT: "No added salt before 1 year",
  SUGAR: "No added sugar or sugary drinks before 2 years",
  FISH: "Children: 2 small servings a week of low-mercury fish (sardine, salmon, pomfret); never shark, swordfish or king mackerel",
  TEA: "No tea or coffee for children under 12 years",
  GRAPE: "Grapes and other round fruit cut into small pieces before 5 years",
  MILK_DRINK: "Before 1 year cow's milk is not the main drink; curd and milk in cooking are fine"
};
const KID_UNDER = { NUTS: 60, SEEDS: 12, RAW_VEG: 12, DRINK: 12, SALT: 12, SUGAR: 24, FISH: 144, TEA: 144, GRAPE: 60, MILK_DRINK: 12 };
const KID_HOW = {
  NUTS: "Ground into food or as a smooth paste; whole nuts can cause choking before 5 years.",
  SEEDS: "Ground into food; never whole seeds before 1 year.",
  RAW_VEG: "Cooked soft and mashed; no raw pieces before 1 year.",
  FISH: "2 small servings a week of low-mercury fish (sardine, salmon, pomfret); never shark, swordfish or king mackerel.",
  GRAPE: "Cut grapes and other round fruit into small pieces.",
  MILK_DRINK: "Before 1 year, use milk in cooking and curd; breast milk or formula stays the main drink."
};
const SIP_NAME = "Small sips of water with meals, from 6 months";
const SIP_HOW = "From 6 months, small sips with meals; breast milk or formula stays the main drink.";

/* ── hand annotations, keyed "BUNDLE:index" (DESIGN 4.1) ── */
const OVR = {
  "IRON:3": { role: "habit", tags: ["vitCWithMeal"], name: "Amla, guava or lemon with the meal" },
  "IRON:4": { tags: ["kHigh", "ironBoost"], kidName: { NUTS: "Almonds and sesame seeds, ground into food" } },
  "IRON:6": { tags: ["ironBoost", "fish", "highProtein"], pregnancyFishOnly: true, extraKids: [{ under: 60, how: "Well cooked, mashed or minced finely.", rule: "Meat, fish and liver mashed or minced finely before 5 years; chunks can cause choking", src: ["WHO_CF2023", "AAP_SOLIDS"] }] },
  "B12:3": { extraKids: [{ under: 12, kind: "MILK_DRINK", name: "B12-fortified foods (fortified cereal, nutritional yeast labeled with B12)" }] },
  "FOLATE:0": { why: "Folate, which the body needs to make new cells, including blood cells." },
  "FOLATE:2": { tags: ["kHigh"] },
  "VITD:0": { kidName: { MILK_DRINK: "Vitamin D fortified curd or foods (check the label)" } },
  "LIPID:2": { childName: "Vegetables and fruit at every meal" },
  "LIPID:3": { kidName: { NUTS: "Nuts (almonds, walnuts, peanuts), ground or as a smooth paste" } },
  "LIPID:4": { emoji: "🫒", group: "herb", role: "habit", childHow: "Portions are set by the pediatrician." },
  "LIPID_GOEASY:3": { tags: ["addedSugar"], sugarGoEasy: true },
  "TG:4": { kidName: { NUTS: "Nuts, ground or as a smooth paste" } },
  "TG_GOEASY:0": { tags: ["addedSugar", "juice"], sugarGoEasy: true, limits: ["dates-and-jaggery"] },
  "HEART:3": { extraKids: [{ under: 12, name: "Plain curd", how: "Plain curd with meals, no salt." }] },
  "HEART:4": { kidName: { NUTS: "Unsalted nuts, ground or as a smooth paste" } },
  "HEART_GOEASY:0": { childHow: "Less salt for the whole family." },
  "SUGAR:2": { childHow: "Portions are set by the pediatrician." },
  "SUGAR:3": { name: "Whole fruit such as guava, apple or jamun, not juice" },
  "SUGAR:5": { kidName: { NUTS: "Nuts and seeds, ground or as a smooth paste" } },
  "SUGAR_GOEASY:0": { emoji: "🥤", tags: ["addedSugar", "juice", "caffeine"], sugarGoEasy: true, extraKids: [{ under: 144, name: "Sugary drinks and packaged juice" }] },
  "SUGAR_GOEASY:1": { tags: ["addedSugar"], sugarGoEasy: true, limits: ["dates-and-jaggery"] },
  "SUGAR_GOEASY:3": { tags: ["herbal"] },
  // Decision D12: adults get the ADA 15-15 first aid in ADA's words; children get the pediatrician line only.
  "HYPO:0": {
    role: "action", tags: ["addedSugar"],
    name: "15 g of fast-acting sugar when you feel low (about 4 teaspoons of sugar or glucose powder in water)",
    why: "First aid for low sugar: 15 g of fast-acting sugar, recheck in 15 minutes, repeat if still low, then eat a meal.",
    extraKids: [{ under: 216, name: "If your child has signs of low sugar, follow the pediatrician's plan and get care now", why: "First aid for a child follows the pediatrician's plan.", how: "Keep the pediatrician's written plan at hand." }]
  },
  "HYPO:1": { role: "habit" },
  "HYPO:3": { role: "snack", kidName: { NUTS: "A small snack between meals if meals are far apart (fruit, ground nuts or mashed chana)" } },
  "HYPO_GOEASY:2": { name: "Sweets or sweet drinks in place of a meal", tags: ["addedSugar"], sugarGoEasy: true },
  "LIVER:4": { kidName: { NUTS: "Nuts, ground or as a smooth paste" } },
  "LIVER:5": { role: "habit" },
  "LIVER_GOEASY:1": { tags: ["addedSugar", "juice"], sugarGoEasy: true },
  "LIVER_GOEASY:3": { tags: ["herbal"], extraKids: [{ under: 144, name: "Herbal liver tonics, detox products or turmeric pills" }] },
  "LIVER_LIGHT:0": { emoji: "🍲" },
  "LIVER_LIGHT_GOEASY:2": { tags: ["herbal"] },
  "PROTEIN:0": { childHow: "Portions are set by the pediatrician." },
  "PROTEIN:3": { kidName: { NUTS: "Nuts and seeds, ground or as a smooth paste" }, childHow: "Portions are set by the pediatrician." },
  "FLUIDS:0": { tags: ["fluidPush"], kidName: { DRINK: SIP_NAME }, kidHow: { DRINK: SIP_HOW } },
  "FLUIDS:1": { kidHide: ["DRINK"] },
  "FLUIDS:2": { name: "Water-rich fruit and vegetables (cucumber, watermelon, lauki)" },
  "FLUIDS:3": { emoji: "🍲" },
  "KIDNEY:4": { kidName: { DRINK: "Water as the pediatrician advises" }, kidHow: { DRINK: "Ask the pediatrician how much water to give." } },
  "KIDNEY_GOEASY:0": { childWhy: "Packaged snacks carry hidden salt." },
  "KIDNEY_GOEASY:1": { limits: ["light-salt-balanced-fluids"] },
  "KIDNEY_GOEASY:2": { emoji: "🍟", group: "protein" },
  "KIDNEY_GOEASY:3": { childWhy: "Children do not need protein powders or creatine." },
  "URIC:4": { tags: ["fluidPush"] },
  "URIC_GOEASY:1": { tags: ["liver"], limits: ["liver-small-portion", "lean-meat-liver"] },
  "URIC_GOEASY:2": { tags: ["juice", "addedSugar"] },
  "K_RAISE:0": { tags: ["kHigh"] },
  "K_RAISE:1": { tags: ["kHigh"] },
  "K_RAISE:2": { tags: ["kHigh"] },
  "K_RAISE:5": { tags: ["kHigh", "juice"], kidHide: ["DRINK"], extraKids: [{ under: 216, name: "Coconut water" }] },
  "K_LOWER_GOEASY:0": { limits: ["light-salt-balanced-fluids"] },
  "K_LOWER_GOEASY:2": { tags: ["juice"], limits: ["coconut-water", "raisins-almonds-and-sesame-seeds", "dates-and-jaggery"] },
  "K_LOWER_GOEASY:3": { limits: ["banana", "banana-and-potato", "tomato-potato-and-sweet-potato", "potato-and-sweet-potato", "light-salt-balanced-fluids"] },
  "NA_LOW_GOEASY:0": { emoji: "💧", group: "drink", tags: ["caffeine"], extraKids: [{ under: 216, name: "Large amounts of water beyond thirst" }], dropKids: ["TEA"] },
  "NA_LOW_GOEASY:1": { limits: ["light-salt-balanced-fluids"] },
  "THY_HYPO:0": { role: "habit", childName: "Iodized salt in family cooking, used lightly" },
  "THY_HYPO_GOEASY:0": { why: "ATA advises against iodine or kelp supplements; people with thyroid disease are more sensitive to excess iodine." },
  "THY_HYPO_GOEASY:1": { tags: ["caffeine"], extraKids: [{ under: 144, name: "Taking the thyroid tablet with calcium or iron tablets or soy" }] },
  "THY_HYPER:2": { emoji: "🥦", group: "vegetable", role: "main" },
  "THY_HYPER_GOEASY:1": { tags: ["caffeine"], dropKids: ["TEA"], extraKids: [{ under: 144, name: "Energy drinks" }] },
  "IMMUNE:0": { name: "Vegetables and fruit of many colours (amla, guava, capsicum, greens)" },
  "IMMUNE:3": { kidName: { NUTS: "Nuts and seeds (pumpkin seeds, sesame, peanuts), ground or as a smooth paste" } },
  "IMMUNE_GOEASY:0": { tags: ["addedSugar"], sugarGoEasy: true },
  "IMMUNE_GOEASY:2": { tags: ["herbal"] },
  "PLT_LOW:0": { tags: ["fluidPush"], kidName: { DRINK: SIP_NAME }, kidHow: { DRINK: "With fever, offer breast milk or formula more often and ask the pediatrician about ORS." } },
  // E05 and DESIGN 4.1: no herbal preparation in a list item name; the herbs are named in the why.
  "PLT_LOW_GOEASY:0": {
    tags: ["herbal"],
    name: "Herbal platelet remedies bought on your own",
    why: "Not foods (papaya leaf juice or extracts and others): evidence is from small trials with no proof of better recovery, and doses are not standard."
  },
  "INR:0": { role: "habit" },
  "INR:2": { name: "Fresh fruit (apple, guava, papaya)" },
  "INR_GOEASY:1": { tags: ["caffeine"], extraKids: [{ under: 144, name: "Sudden big changes in greens or cranberry juice" }] },
  "INR_GOEASY:2": { tags: ["herbal"] },
  "LUNG:0": { name: "Vegetables and fruit (amla, guava, greens)" },
  "LUNG:3": { kidName: { DRINK: SIP_NAME }, kidHow: { DRINK: SIP_HOW } },
  // A child does not smoke: the limit becomes smoke around the child (second-hand smoke harms young lungs).
  "LUNG_GOEASY:0": {
    extraKids: [{ under: 216, name: "Smoke around your child (cigarettes, bidi, wood or coal stoves)", why: "Smoke harms a child's lungs.", how: "Keep the home smoke-free; ventilate the kitchen." }]
  },
  "HIGH_CA:0": { tags: ["fluidPush"], kidName: { DRINK: SIP_NAME }, kidHow: { DRINK: SIP_HOW } },
  "IRON_OVER:1": { emoji: "☕", group: "drink", role: "drink", tags: ["caffeine"] },
  "IRON_OVER_GOEASY:3": { tags: ["liver"], limits: ["liver-small-portion", "lean-meat-liver"] },
  "MALE:3": { extraKids: [{ under: 60, kind: "NUTS", name: "Walnuts, almonds and peanuts, ground or as a smooth paste" }] },
  "MALE:5": { searchTerms: ["tomato"] },
  "MALE_GOEASY:2": { emoji: "🍟", group: "protein" },
  "MALE_GOEASY:4": { tags: ["herbal"] },
  "FEMALE_GOEASY:2": { name: "Herbal hormone or fertility products bought on your own", why: "Not foods (shatavari, ashwagandha and others); they can affect hormones and medicines.", tags: ["herbal"] },
  "BALANCED:0": { childName: "Vegetables and fruit at every meal" },
  "BALANCED:4": { kidName: { NUTS: "Nuts and seeds, ground or as a smooth paste" }, childHow: "Portions are set by the pediatrician." },
  "BALANCED_GOEASY:0": { childName: "Added salt and added sugar", tags: ["addedSugar"], dropKids: ["SALT", "SUGAR"] },
  "MUSCLE:3": { kidName: { NUTS: "Nuts and seeds, ground or as a smooth paste" } },
  "MAGNESIUM:0": { kidName: { NUTS: "Nuts and seeds (almonds, peanuts, pumpkin and sesame seeds), ground or as a smooth paste" } },
  "MAGNESIUM:4": { tags: ["kHigh"] },
  "VITA:0": { searchTerms: ["carrot", "pumpkin", "papaya", "mango"] },
  "VITB:2": { kidName: { NUTS: "Nuts and seeds (peanuts, sunflower seeds), ground or as a smooth paste" } },
  "VITB:3": { tags: ["kHigh"] },
  "PANCREAS_LIGHT:0": { emoji: "🍲" },
  "URINE:0": { tags: ["fluidPush"], kidName: { DRINK: SIP_NAME }, kidHow: { DRINK: SIP_HOW } },
  "URINE:1": { kidHide: ["DRINK"] },
  "URINE_GOEASY:1": { emoji: "🥤", extraKids: [{ under: 216, name: "Sugary drinks in place of water" }] }
};

/* ── review 2026-10-24 (clinical and visual review of the nutrition change), merged into OVR ──
 * Potassium: green leafy vegetables (palak and the other greens are among the richest vegetable
 * sources of potassium) and guava (USDA FoodData Central 173044: 417 mg per 100 g raw, more than
 * banana's 358 mg, FDC 173944) leave the list when the potassium limit applies (step 7, kHigh),
 * and so does every item that names them; the non-starchy vegetable lists that only mention
 * greens among many, and the warfarin "steady greens" line, stay and carry the kidney note
 * (kRich). The kidney fruit is the lower-potassium set of K_LOWER. Sprouts are eaten cooked: FDA
 * advises children, pregnant women and people with diabetes not to eat raw sprouts. The MALE seeds
 * are ground before 1 year, as every other seed item. */
const REVIEW_OVR = {
  "IRON:0": { tags: ["kHigh"] },
  "FOLATE:0": { tags: ["kHigh"] },
  "CALCIUM:4": { tags: ["kHigh"] },
  "MAGNESIUM:3": { tags: ["kHigh"] },
  "VITA:1": { tags: ["kHigh"] },
  "PLT_LOW:1": { tags: ["kHigh"] },
  "LIVER:0": { tags: ["kHigh"] },
  "URIC:1": { tags: ["kHigh"] },
  "SUGAR:3": { tags: ["kHigh"] },
  "INR:2": { tags: ["kHigh"] },
  "IMMUNE:0": { tags: ["kHigh"] },
  "LUNG:0": { tags: ["kHigh"] },
  "IRON:3": { tags: ["kHigh"] },
  "SUGAR:0": { tags: ["kRich"] },
  "TG:2": { tags: ["kRich"] },
  "INR:0": { tags: ["kRich"] },
  "KIDNEY:1": { name: "Fresh fruit (apple, pear, pineapple), one or two a day" },
  "SUGAR:1": { how: "A bowl at each main meal; cook sprouts well, as raw sprouts can carry germs." },
  "MALE:4": { tags: ["seed"], extraKids: [{ under: 12, kind: "SEEDS" }] }
};
for (const [key, add] of Object.entries(REVIEW_OVR)) {
  const cur = OVR[key] || {};
  OVR[key] = { ...cur, ...add, tags: [...(cur.tags || []), ...(add.tags || [])], extraKids: [...(cur.extraKids || []), ...(add.extraKids || [])] };
}

/* The kidney notes, as the evidence writes them (step 8 shows one when the kidneys are weak). */
const K_CKD_TEXT = "If your kidneys are weak (low eGFR) or your potassium is high, ask your doctor or dietitian about this food first.";
const P_CKD_TEXT = "If your kidneys are weak (low eGFR), ask your dietitian about portions: dairy, nuts and dals carry phosphorus.";
/** Review 2026-10-24: every dairy, nut, seed, dal, egg and fish food carries the phosphorus tag (KDIGO 2024). */
const PHOS_RICH = /\b(milk|curd|buttermilk|chaas|lassi|paneer|cheese|nuts?|walnuts|almonds|peanuts|seeds|sesame|til|dals?|legumes|chana|rajma|eggs?|fish|sardine|mackerel|seafood)\b/i;

/* Texture before 1 year (AAP and WHO 2023): whole legumes and hard raw fruit are choking risks. */
const LEGUME_TEXTURE = /\b(dals?|chana|rajma|legumes|sprouts)\b/i;
const FRUIT_TEXTURE = /\b(fruit|apple|pear|guava|amla|jamun)\b/i;
const TEXTURE_RULE = {
  LEGUME: {
    childHow: "Cooked very soft and mashed; no whole chana, rajma or sprouts before 1 year.",
    rule: "Dals and legumes cooked very soft and mashed before 1 year; whole chana, rajma or sprouts can cause choking"
  },
  FRUIT: {
    childHow: "Soft fruit mashed; hard fruit (apple, pear, guava) cooked soft or finely grated before 1 year.",
    rule: "Fruit mashed, grated or cooked soft before 1 year; hard raw pieces can cause choking"
  }
};

/* ── canonical ids for near-duplicates (DESIGN 4.1) ── */
function canonicalId(name) {
  if (/^(nuts\b|walnuts, almonds and peanuts)/i.test(name) && !/^nuts and seeds/i.test(name)) return "nuts-handful";
  if (/^nuts and seeds/i.test(name)) return "nuts-and-seeds";
  if (/^(plain water through the day|water through the day|plenty of water)$/i.test(name)) return "water-through-day";
  if (/^coconut water \(adults\)$/i.test(name)) return "coconut-water";
  if (/^green leafy vegetables/i.test(name) && !/dals|steady/i.test(name)) return "green-leafy-vegetables";
  return slugId(name);
}

/* ── searchTerms: single food words that appear in the name (DESIGN 4.1) ── */
const VOCAB = [
  "palak", "methi", "chaulai", "drumstick", "sarson", "dal", "dals", "legumes", "rajma", "chana", "masoor", "soy", "moong",
  "millet", "millets", "bajra", "ragi", "wheat", "oats", "barley", "jowar", "amla", "guava", "orange", "lemon", "mosambi",
  "citrus", "raisins", "almonds", "sesame", "til", "eggs", "egg", "chicken", "fish", "meat", "liver", "milk", "curd",
  "buttermilk", "chaas", "lassi", "paneer", "cheese", "yeast", "atta", "rice", "mushrooms", "mackerel", "sardine",
  "salmon", "walnuts", "peanuts", "nuts", "mustard", "groundnut", "olive", "lauki", "tori", "bhindi", "cabbage", "beans",
  "jamun", "apple", "pear", "papaya", "pomegranate", "kiwi", "cucumber", "watermelon", "khichdi", "roti", "poha", "sooji",
  "idli", "pumpkin", "sunflower", "flax", "tomato", "potato", "banana", "coconut", "pineapple", "grapes", "capsicum",
  "cauliflower", "broccoli", "carrot", "mango", "ghee", "sprouts", "tofu", "spinach", "seafood", "seeds"
];
const SINGULAR = { dals: "dal", millets: "millet", raisins: "raisin", almonds: "almond", eggs: "egg", mushrooms: "mushroom", walnuts: "walnut", peanuts: "peanut", nuts: "nut", beans: "bean", grapes: "grape", sprouts: "sprout", legumes: "legume", seeds: "seed" };
function searchTermsFor(name, role) {
  if (role === "habit" || role === "action") return undefined;
  const words = name.toLowerCase().match(/[a-z]+/g) || [];
  const out = [];
  for (const w of words) {
    if (!VOCAB.includes(w)) continue;
    const t = SINGULAR[w] || w;
    if (!out.includes(t)) out.push(t);
    if (out.length === 4) break;
  }
  if (!out.length) {
    if (/vegetable/i.test(name)) out.push("vegetable");
    else if (/fruit/i.test(name)) out.push("fruit");
    else if (/grain/i.test(name)) out.push("grain");
    else if (/water|fluid|soup/i.test(name)) out.push(/soup/i.test(name) ? "soup" : "water");
  }
  return out.length ? out : undefined;
}

/* ── the extras of one evidence item ── */
let FISH_TEXT = "";
function extrasFor(it) {
  const tags = new Set();
  let ckdNote, warfarinNote, pregnancy;
  if (it.warfarin) { tags.add("vitK"); warfarinNote = us(stripIdTag(it.warfarin)); }
  if (it.ckd) {
    if (/^If your kidneys are weak \(low eGFR\) or your potassium is high/.test(it.ckd)) tags.add("kRich");
    else if (/^If your kidneys are weak \(low eGFR\), ask your dietitian/.test(it.ckd)) tags.add("pRich");
    else if (/^With kidney disease/.test(it.ckd)) tags.add("highProtein");
    ckdNote = us(stripIdTag(it.ckd));
  }
  if (it.pregnancy) {
    const fishPart = it.pregnancy.match(/In pregnancy or breastfeeding:[^()]*\(FDA_FISH\)\./);
    if (fishPart) {
      tags.add("fish");
      pregnancy = { action: "note", text: us(stripIdTag(fishPart[0])), sourceRefs: ["FDA_FISH"] };
      FISH_TEXT = pregnancy.text;
    }
  }
  for (const k of it.kids || []) {
    const kind = KID_KIND(k);
    if (kind === "NUTS") tags.add("nut");
    if (kind === "SEEDS") tags.add("seed");
    if (kind === "SUGAR") tags.add("addedSugar");
    if (kind === "TEA") tags.add("caffeine");
  }
  return { tags, ckdNote, warfarinNote, pregnancy };
}

/** KidsRule list for one item: evidence constants first, then the 4.1 additions (most specific first). */
function kidsFor(key, it, side, ovr) {
  const rules = [];
  const drop = new Set(ovr.dropKids || []);
  for (const extra of ovr.extraKids || []) {
    if (extra.under < 60 || extra.kind) rules.push(mkExtra(extra));
  }
  for (const k of it.kids || []) {
    const kind = KID_KIND(k);
    if (drop.has(kind)) continue;
    const r = { underMonths: KID_UNDER[kind], action: "adapt", rule: KID_RULE_TEXT[kind], sourceRefs: KID_SRC[kind] };
    const hide =
      (ovr.kidHide || []).includes(kind) ||
      (side === "eat" && (kind === "SALT" || kind === "SUGAR" || kind === "TEA")) ||
      (side === "goEasy" && kind === "TEA") ||
      (kind === "DRINK" && side === "eat" && !(ovr.kidName && ovr.kidName.DRINK));
    if (hide) r.action = "hide";
    else {
      if (ovr.kidName && ovr.kidName[kind]) r.childName = ovr.kidName[kind];
      if (ovr.kidHow && ovr.kidHow[kind]) r.childHow = ovr.kidHow[kind];
      else if (KID_HOW[kind]) r.childHow = KID_HOW[kind];
      if (kind === "SUGAR" && side === "goEasy") r.childHow = "No added sugar or sugary drinks before 2 years.";
      if (kind === "SALT" && side === "goEasy") r.childHow = "No added salt before 1 year.";
    }
    rules.push(r);
  }
  for (const extra of ovr.extraKids || []) {
    if (!(extra.under < 60 || extra.kind)) rules.push(mkExtra(extra));
  }
  if (ovr.childName || ovr.childHow || ovr.childWhy) {
    rules.push({
      underMonths: 216, action: "adapt",
      ...(ovr.childName ? { childName: ovr.childName } : {}),
      ...(ovr.childHow ? { childHow: ovr.childHow } : {}),
      ...(ovr.childWhy ? { childWhy: ovr.childWhy } : {}),
      rule: "No adult amounts for a child: portions are set by the pediatrician",
      sourceRefs: ["CLINICAL"]
    });
  }
  // Review 2026-10-24: whole legumes and hard raw fruit get a texture rule before 1 year, unless a
  // rule for that age already says how to give the food.
  const shown = us(ovr.name || it.name);
  const texture = side !== "eat" ? null : LEGUME_TEXTURE.test(shown) ? TEXTURE_RULE.LEGUME : FRUIT_TEXTURE.test(shown) ? TEXTURE_RULE.FRUIT : null;
  if (texture && !rules.some((r) => r.underMonths <= 12 && r.childHow)) {
    rules.push({ underMonths: 12, action: "adapt", childHow: texture.childHow, rule: texture.rule, sourceRefs: ["AAP_SOLIDS", "WHO_CF2023"] });
  }
  // Order by age limit, smallest first, so the most specific rule applies first.
  rules.sort((a, b) => a.underMonths - b.underMonths);
  return rules.length ? rules : undefined;
  function mkExtra(extra) {
    const kind = extra.kind;
    return {
      underMonths: extra.under, action: "adapt",
      ...(extra.name ? { childName: extra.name } : {}),
      ...(extra.how ? { childHow: extra.how } : kind && KID_HOW[kind] ? { childHow: KID_HOW[kind] } : {}),
      ...(extra.why ? { childWhy: extra.why } : {}),
      rule: extra.rule || (kind ? KID_RULE_TEXT[kind] : extra.under === 216 ? "Shown in a child's form under 18 years" : `Shown in a child's form under ${extra.under} months`),
      sourceRefs: extra.src || (kind ? KID_SRC[kind] : ["CLINICAL"])
    };
  }
}

function emitItem(key, it, side) {
  const ovr = OVR[key] || {};
  const name = us(ovr.name || it.name);
  const cls = classify(it.name, side);
  const emoji = ovr.emoji || cls.emoji;
  const group = ovr.group || cls.group;
  const role = side === "eat" ? ovr.role || roleFor(it.name, cls) : undefined;
  const ex = extrasFor(it);
  for (const t of ovr.tags || []) ex.tags.add(t);
  // Review 2026-10-24: a food to eat with a potassium or phosphorus tag carries the kidney note.
  if (side === "eat") {
    if (ex.tags.has("kRich") && !ex.ckdNote) ex.ckdNote = K_CKD_TEXT;
    if (PHOS_RICH.test(name) && !ex.tags.has("pRich")) {
      ex.tags.add("pRich");
      if (!ex.ckdNote) ex.ckdNote = P_CKD_TEXT;
    }
  }
  if (ovr.pregnancyFishOnly && ex.pregnancy) ex.pregnancy = { ...ex.pregnancy };
  const kids = kidsFor(key, it, side, ovr);
  const o = {
    id: canonicalId(name),
    emoji,
    name,
    group,
    why: us(ovr.why || it.why),
    howToEat: us(ovr.how || it.how),
    sourceRefs: it.source,
    ...(it.diet && it.diet !== "veg" ? { diet: it.diet } : {}),
    ...(role ? { role } : {}),
    ...(ex.tags.size ? { tags: [...ex.tags] } : {}),
    ...(kids ? { kids } : {}),
    ...(ex.pregnancy ? { pregnancy: ex.pregnancy } : {}),
    ...(ex.ckdNote ? { ckdNote: ex.ckdNote } : {}),
    ...(ex.warfarinNote ? { warfarinNote: ex.warfarinNote } : {}),
    ...(ovr.limits ? { limits: ovr.limits } : {})
  };
  if (side === "eat") {
    const st = ovr.searchTerms || searchTermsFor(name, role);
    if (st) o.searchTerms = st;
    const trad = TRADITIONAL.find((t) => t.match(o));
    if (trad) o.traditionalUse = trad.name;
  }
  return o;
}

/* ── decision D8: a short "Traditional use" line after the guideline reason, where a classical
 * book in the app's evidence passages (data/organ-evidence/*.json, the "Where this is written"
 * passages) names the food in a diet. Each line says only what the passage says; one line per
 * food. Passages: Sen Gupta 1901 chunk 388 (diet after bleeding: soups of moong, masoor and
 * chana, goat's milk, pomegranate, amla), chunk 398 (diet in consumption: moong soup, goat-meat
 * broth, wheat or barley chapatis), chunk 537 (soups of small fish and goat meat); Sushruta
 * Samhita volume 3 chunk 528 (wheat and barley in cough). ── */
const SENGUPTA = "ayurvedic_system_sengupta_1901";
const SUSHRUTA = "sushruta_samhita_vol3_bhishagratna_1916";
const TRADITIONAL = [
  {
    name: "TRAD_DALS",
    text: "A classical Ayurveda book gives soups of moong, masoor and chana dal in its diets after bleeding and in long illness.",
    sourceRefs: [SENGUPTA],
    match: (o) => /^dals?\b/i.test(o.name) && /\b(moong|masoor|chana)\b/i.test(o.name)
  },
  {
    name: "TRAD_POMEGRANATE_AMLA",
    text: "A classical Ayurveda book includes pomegranate and amla in its diet for recovery after bleeding.",
    sourceRefs: [SENGUPTA],
    match: (o) => /\b(pomegranate|amla)\b/i.test(o.name)
  },
  {
    name: "TRAD_WHEAT_BARLEY",
    text: "Classical Ayurveda books give wheat and barley as easy grains in long illness and in cough.",
    sourceRefs: [SENGUPTA, SUSHRUTA],
    match: (o) => /\b(wheat|barley)\b/i.test(o.name)
  },
  {
    name: "TRAD_FISH_MEAT_SOUP",
    text: "A classical Ayurveda book gives soups of small fish and goat meat as nourishing food in long illness.",
    sourceRefs: [SENGUPTA],
    match: (o) => ["chicken-fish-or-lean-meat", "chicken-fish-or-meat", "fish-or-chicken"].includes(o.id)
  }
];

function lit(o, indent) {
  // A compact, readable object literal (keys unquoted).
  const parts = Object.entries(o).map(([k, v]) => `${k}: ${val(v, indent + 2)}`);
  const one = `{ ${parts.join(", ")} }`;
  if (one.length + indent <= 160) return one;
  return `{\n${parts.map((p) => " ".repeat(indent + 2) + p).join(",\n")}\n${" ".repeat(indent)}}`;
}
function val(v, indent) {
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x === "string")) return `[${v.map(q).join(", ")}]`;
    const one = `[${v.map((x) => lit(x, indent + 2)).join(", ")}]`;
    if (one.length + indent <= 160 && !one.includes("\n")) return one;
    return `[\n${v.map((x) => " ".repeat(indent + 2) + lit(x, indent + 2)).join(",\n")}\n${" ".repeat(indent)}]`;
  }
  if (v && typeof v === "object") return lit(v, indent);
  return q(v);
}

/* ── build ── */
const ITEMS = {};
for (const [bundle, items] of Object.entries(B)) {
  const side = /GOEASY/.test(bundle) ? "goEasy" : "eat";
  const out = items.map((it, i) => emitItem(`${bundle}:${i}`, it, side));
  if (bundle === "IRON") out.push(LIVER_ITEM());
  ITEMS[bundle] = out;
}
// REPRO and REPRO_GOEASY (DESIGN 4.1): FEMALE with whys that do not name PCOS.
ITEMS.REPRO = ITEMS.FEMALE.map((it) =>
  it.id === "whole-grains-and-millets" ? { ...it, why: "Steady energy and fiber.", sourceRefs: ["WHO_HD", "ADA_SOC"] }
  : it.id === "vegetables-and-fruit-at-every-meal" ? { ...it, why: "The base of a healthy eating pattern.", sourceRefs: ["WHO_HD"] }
  : it
);
ITEMS.REPRO_GOEASY = ITEMS.FEMALE_GOEASY.map((it) =>
  it.id === "sugary-drinks-sweets-and-ultra-processed-snacks" ? { ...it, why: "Extra weight upsets hormones in men and women.", sourceRefs: ["WHO_HD", "CLINICAL"] }
  : it.id === "alcohol-and-smoking" ? { ...it, why: "They harm fertility in men and women." }
  : it
);

function LIVER_ITEM() {
  return {
    id: "liver-small-portion", emoji: "🍗", name: "Liver (chicken or goat), a small portion once a week", group: "protein",
    why: "Heme iron, the form the body absorbs best; liver is also very rich in vitamin A, so once a week is enough.",
    howToEat: "A small, well-cooked portion once a week.", sourceRefs: ["MLP_IRON", "CLINICAL"], diet: "nonveg", role: "main",
    tags: ["ironBoost", "liver", "highProtein"],
    kids: [{ underMonths: 60, action: "adapt", childHow: "Well cooked and mashed.", rule: "Meat, fish and liver mashed or minced finely before 5 years; chunks can cause choking", sourceRefs: ["WHO_CF2023", "AAP_SOLIDS"] }],
    pregnancy: { action: "hide", text: "Liver is left out in pregnancy because it is very high in vitamin A.", sourceRefs: ["CLINICAL"] },
    searchTerms: ["liver", "chicken", "goat"]
  };
}

/* GE inline go-easy items of data-entries.cjs */
const GE_OVR = {
  sugaryNotWater: { emoji: "🥤", extraKids: [{ under: 216, name: "Sugary drinks in place of water" }] },
  mulethi: { tags: ["herbal"] },
  dairyNutsBeyond: { emoji: "🥛", group: "protein", extraKids: [{ under: 60, kind: "NUTS", name: "Large portions of milk, paneer and dals beyond the dietitian's plan" }] },
  folicPills: { how: "Take only the dose your doctor prescribed." },
  fishOilEtc: { tags: ["herbal"] },
  heparinNote: { tags: ["herbal"] },
  cola: { emoji: "🥤" },
  phosAdditives: { emoji: "🥤" }
};
const GE_OUT = {};
for (const [k, it] of Object.entries(GE)) {
  const ovr = GE_OVR[k] || {};
  OVR[`GE:${k}`] = ovr;
  const o = emitItem(`GE:${k}`, it, "goEasy");
  if (ovr.how) o.howToEat = ovr.how;
  GE_OUT[k] = o;
}

/* ── emit compact TypeScript: shared constants for repeated rules and notes ── */
const KID_CONST = {};
for (const kind of Object.keys(KID_UNDER)) KID_CONST[kind] = kind + "_KID";
function kidRuleCode(r) {
  const kind = Object.keys(KID_RULE_TEXT).find((k) => KID_RULE_TEXT[k] === r.rule);
  if (kind) {
    const base = { underMonths: KID_UNDER[kind], action: "adapt", ...(KID_HOW[kind] ? { childHow: KID_HOW[kind] } : {}) };
    const diff = [];
    if (r.action !== base.action) diff.push(`action: ${q(r.action)}`);
    if (r.childName) diff.push(`childName: ${q(r.childName)}`);
    if ((r.childHow || undefined) !== (base.childHow || undefined)) diff.push(r.childHow ? `childHow: ${q(r.childHow)}` : "childHow: undefined");
    if (r.childWhy) diff.push(`childWhy: ${q(r.childWhy)}`);
    return diff.length ? `{ ...${KID_CONST[kind]}, ${diff.join(", ")} }` : KID_CONST[kind];
  }
  const f = [`underMonths: ${r.underMonths}`, `action: ${q(r.action)}`];
  if (r.childName) f.push(`childName: ${q(r.childName)}`);
  if (r.childHow) f.push(`childHow: ${q(r.childHow)}`);
  if (r.childWhy) f.push(`childWhy: ${q(r.childWhy)}`);
  f.push(`rule: ${q(r.rule)}`, `sourceRefs: ${JSON.stringify(r.sourceRefs)}`);
  return `{ ${f.join(", ")} }`;
}
const NOTE_CONST = new Map();
function noteCode(text, name) {
  for (const [k, v] of NOTE_CONST) if (v === text) return k;
  NOTE_CONST.set(name, text);
  return name;
}
function itemCode(o) {
  const head = [`id: ${q(o.id)}`, `emoji: ${q(o.emoji)}`, `name: ${q(o.name)}`, `group: ${q(o.group)}`];
  if (o.role) head.push(`role: ${q(o.role)}`);
  if (o.diet) head.push(`diet: ${q(o.diet)}`);
  const tail = [`sourceRefs: ${JSON.stringify(o.sourceRefs)}`];
  if (o.tags) tail.push(`tags: ${JSON.stringify(o.tags)}`);
  if (o.kids) tail.push(`kids: [${o.kids.map(kidRuleCode).join(", ")}]`);
  if (o.pregnancy) tail.push(o.pregnancy.action === "note" && /low-mercury fish/.test(o.pregnancy.text) ? "pregnancy: FISH_PREG" : `pregnancy: ${JSON.stringify(o.pregnancy)}`);
  if (o.ckdNote) tail.push(`ckdNote: ${noteCode(o.ckdNote, /protein near/.test(o.ckdNote) ? "PROT_CKD" : /dairy, nuts and dals/.test(o.ckdNote) ? "P_CKD" : "K_CKD")}`);
  if (o.warfarinNote) tail.push(`warfarinNote: ${noteCode(o.warfarinNote, "GREENS_WARF")}`);
  if (o.limits) tail.push(`limits: ${JSON.stringify(o.limits)}`);
  if (o.searchTerms) tail.push(`searchTerms: ${JSON.stringify(o.searchTerms)}`);
  if (o.traditionalUse) tail.push(`traditionalUse: ${o.traditionalUse}`);
  const NL = "\n";
  return [
    "  {",
    "    " + head.join(", ") + ",",
    `    why: ${q(o.why)},`,
    `    howToEat: ${q(o.howToEat)},`,
    "    " + tail.join(", "),
    "  }"
  ].join(NL);
}
const NL = "\n";
let ts = "";
for (const [bundle, items] of Object.entries(ITEMS)) {
  ts += `export const ${bundle}: FoodItem[] = [${NL}${items.map(itemCode).join("," + NL)}${NL}];${NL}${NL}`;
}
ts +=
  `/** The inline go-easy items of the evidence entries (data-entries.cjs GE), by their evidence name. */${NL}export const GE = {${NL}` +
  Object.entries(GE_OUT)
    .map(([k, o]) => "  " + k + ": " + itemCode(o).trimStart().split(NL).join(NL + "  "))
    .join("," + NL) +
  `${NL}} satisfies Record<string, FoodItem>;${NL}`;
let header = `/* ── child rules of the evidence file (months); applied by step 4 of the pipeline ── */${NL}`;
for (const kind of Object.keys(KID_UNDER)) {
  header += `const ${KID_CONST[kind]}: KidsRule = { underMonths: ${KID_UNDER[kind]}, action: "adapt", ${KID_HOW[kind] ? "childHow: " + q(KID_HOW[kind]) + ", " : ""}rule: ${q(KID_RULE_TEXT[kind])}, sourceRefs: ${JSON.stringify(KID_SRC[kind])} };${NL}`;
}
header += `${NL}/* ── decision D8: "Traditional use" lines from the classical passages (see port-bundles.cjs) ── */${NL}`;
for (const t of TRADITIONAL) header += `const ${t.name}: NonNullable<FoodItem["traditionalUse"]> = { text: ${q(t.text)}, sourceRefs: ${JSON.stringify(t.sourceRefs)} };${NL}`;
header += `${NL}/* ── notes shown with a food only when the report context calls for them ── */${NL}`;
header += `const FISH_PREG: NonNullable<FoodItem["pregnancy"]> = { action: "note", text: ${q(FISH_TEXT)}, sourceRefs: ["FDA_FISH"] };${NL}`;
for (const [k, v] of NOTE_CONST) header += `const ${k} = ${q(v)};${NL}`;
ts = header + NL + ts;
const changed = writeRegion(OUT, ts, CHECK);
console.log(CHECK ? (changed ? "DIFFERS: nutrition-bundles.ts is not what the port writes" : "nutrition-bundles.ts matches the port") : changed ? "wrote nutrition-bundles.ts" : "nutrition-bundles.ts unchanged");
if (CHECK && changed) process.exitCode = 1;
const n = Object.values(ITEMS).reduce((s, a) => s + a.length, 0);
console.log("bundles", Object.keys(ITEMS).length, "items", n, "GE", Object.keys(GE_OUT).length);
if (new RegExp("[" + String.fromCharCode(0x2013, 0x2014) + "]").test(ts)) console.log("WARNING: long dash in output");
const byId = {};
for (const items of Object.values(ITEMS)) for (const o of items) (byId[o.id] ||= new Set()).add(o.diet || "veg");
for (const [id, s] of Object.entries(byId)) if (s.size > 1) console.log("id with two diets:", id, [...s]);
module.exports = { ITEMS, GE_OUT };
