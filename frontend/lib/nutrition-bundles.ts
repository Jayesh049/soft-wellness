/**
 * Food data for every nutrition surface: the evidence bundles (DESIGN 4.1), the baby feeding
 * lists, the male fertility plan and the everyday foods of each body system (ORGAN_SUPPORT).
 *
 * This file is data only. It imports nothing at run time (types only), so every other
 * nutrition module can import it without an import cycle. The rules that hide or adapt a food
 * for a report (age, pregnancy, kidneys, potassium, fluids, iron, warfarin, diabetes, Veg only)
 * run in nutrition-context.ts and read the fields set here: `role`, `tags`, `kids`,
 * `pregnancy`, `ckdNote`, `warfarinNote`, `limits` and `searchTerms`.
 *
 * The bundles below were ported from the evidence:diet audit (2026-10-18, evidence/data-bundles.cjs)
 * with the content edits of DESIGN 4.1: the six mixed items rewritten without a concentrated-potassium
 * food, liver as its own iron item, the REPRO bundles, the renamed herbal and low-sugar go-easy
 * items, child versions of every adult amount, and no supplement amount anywhere. Source ids are
 * listed in SOURCES (nutrition-kb.ts). Educational only, not a prescription.
 */
import type { FoodItem, KidsRule, NutritionEntry } from "./nutrition-kb";

/* ── child rules of the evidence file (months); applied by step 4 of the pipeline ── */
const NUTS_KID: KidsRule = { underMonths: 60, action: "adapt", childHow: "Ground into food or as a smooth paste; whole nuts can cause choking before 5 years.", rule: "Nuts only ground or as a smooth paste before 5 years; whole nuts can cause choking", sourceRefs: ["AAP_HONEY_NUTS","AAP_SOLIDS"] };
const SEEDS_KID: KidsRule = { underMonths: 12, action: "adapt", childHow: "Ground into food; never whole seeds before 1 year.", rule: "Seeds ground into food before 1 year, never whole", sourceRefs: ["AAP_SOLIDS"] };
const RAW_VEG_KID: KidsRule = { underMonths: 12, action: "adapt", childHow: "Cooked soft and mashed; no raw pieces before 1 year.", rule: "Vegetables cooked soft and mashed before 1 year, no raw pieces", sourceRefs: ["AAP_SOLIDS"] };
const DRINK_KID: KidsRule = { underMonths: 12, action: "adapt", rule: "Under 6 months breast milk or formula only; from 6 months small sips of water with meals, no juice or coconut water before 1 year", sourceRefs: ["WHO_IYCF","AAP_SOLIDS","WHO_CF2023"] };
const SALT_KID: KidsRule = { underMonths: 12, action: "adapt", rule: "No added salt before 1 year", sourceRefs: ["WHO_HD"] };
const SUGAR_KID: KidsRule = { underMonths: 24, action: "adapt", rule: "No added sugar or sugary drinks before 2 years", sourceRefs: ["WHO_HD","WHO_CF2023"] };
const FISH_KID: KidsRule = { underMonths: 144, action: "adapt", childHow: "2 small servings a week of low-mercury fish (sardine, salmon, pomfret); never shark, swordfish or king mackerel.", rule: "Children: 2 small servings a week of low-mercury fish (sardine, salmon, pomfret); never shark, swordfish or king mackerel", sourceRefs: ["FDA_FISH"] };
const TEA_KID: KidsRule = { underMonths: 144, action: "adapt", rule: "No tea or coffee for children under 12 years", sourceRefs: ["CLINICAL"] };
const GRAPE_KID: KidsRule = { underMonths: 60, action: "adapt", childHow: "Cut grapes and other round fruit into small pieces.", rule: "Grapes and other round fruit cut into small pieces before 5 years", sourceRefs: ["AAP_SOLIDS"] };
const MILK_DRINK_KID: KidsRule = { underMonths: 12, action: "adapt", childHow: "Before 1 year, use milk in cooking and curd; breast milk or formula stays the main drink.", rule: "Before 1 year cow's milk is not the main drink; curd and milk in cooking are fine", sourceRefs: ["CLINICAL"] };

/* ── notes shown with a food only when the report context calls for them ── */
const FISH_PREG: NonNullable<FoodItem["pregnancy"]> = { action: "note", text: "In pregnancy or breastfeeding: 2 to 3 servings a week of low-mercury fish; avoid shark, swordfish, king mackerel, marlin, bigeye tuna.", sourceRefs: ["FDA_FISH"] };
const GREENS_WARF = "If you take warfarin, keep the amount of leafy greens steady from week to week instead of suddenly eating more or less.";
const PROT_CKD = "With kidney disease (CKD G3 to G5), adults keep protein near 0.8 g per kg body weight a day; do not go above 1.3 g per kg; children are not restricted.";
const P_CKD = "If your kidneys are weak (low eGFR), ask your dietitian about portions: dairy, nuts and dals carry phosphorus.";
const K_CKD = "If your kidneys are weak (low eGFR) or your potassium is high, ask your doctor or dietitian about this food first.";

export const IRON: FoodItem[] = [
  {
    id: "green-leafy-vegetables", emoji: "🥬", name: "Green leafy vegetables (palak, methi, chaulai, drumstick leaves)", group: "vegetable", role: "main",
    why: "Plant iron and folate, which the body uses to make red blood cells.",
    howToEat: "Cook lightly in dal or sabzi on most days; add lemon or amla at the same meal so more iron is absorbed.",
    sourceRefs: ["MLP_IRON"], tags: ["vitK"], kids: [RAW_VEG_KID], warfarinNote: GREENS_WARF, searchTerms: ["palak","methi","chaulai","drumstick"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes (rajma, chana, masoor, soy)", group: "protein", role: "main",
    why: "Plant iron with protein.",
    howToEat: "A bowl of dal or chana every day; soak and cook well.",
    sourceRefs: ["MLP_IRON","IJMR_DGI"], searchTerms: ["dal","legume","rajma","chana"]
  },
  {
    id: "millets-and-whole-grains", emoji: "🌾", name: "Millets and whole grains (bajra, ragi, whole wheat, oats)", group: "grain", role: "main",
    why: "Whole grains and millet carry more iron than polished rice or maida.",
    howToEat: "Bajra or ragi roti or porridge in place of maida.",
    sourceRefs: ["MLP_IRON"], searchTerms: ["millet","bajra","ragi","wheat"]
  },
  {
    id: "amla-guava-or-lemon-with-the-meal", emoji: "🍋", name: "Amla, guava or lemon with the meal", group: "fruit", role: "habit",
    why: "Vitamin C at the same meal helps the body absorb the iron in plant foods.",
    howToEat: "Eat the fruit with lunch or dinner, or squeeze lemon over dal and greens.",
    sourceRefs: ["MLP_IRON"], tags: ["vitCWithMeal"]
  },
  {
    id: "raisins-almonds-and-sesame-seeds", emoji: "🍇", name: "Raisins, almonds and sesame seeds", group: "fruit", role: "snack",
    why: "Small extra amounts of plant iron.",
    howToEat: "A few raisins or a small handful of nuts and seeds a day.",
    sourceRefs: ["MLP_IRON"], tags: ["nut","seed","kHigh","ironBoost"], kids: [SEEDS_KID, { ...NUTS_KID, childName: "Almonds and sesame seeds, ground into food" }], searchTerms: ["raisin","almond","sesame","seed"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Iron (mostly in the yolk) and protein.",
    howToEat: "Boiled or as bhurji a few times a week.",
    sourceRefs: ["MLP_IRON"], searchTerms: ["egg"]
  },
  {
    id: "chicken-fish-or-lean-meat", emoji: "🍗", name: "Chicken, fish or lean meat", group: "protein", role: "main", diet: "nonveg",
    why: "Heme iron, the form the body absorbs best; it also helps absorb plant iron eaten at the same meal.",
    howToEat: "Small, well-cooked portions a few times a week.",
    sourceRefs: ["MLP_IRON"], tags: ["fish","ironBoost","highProtein"], kids: [{ underMonths: 24, action: "adapt", childHow: "Well cooked, mashed or minced finely.", rule: "Shown in a child's form under 24 months", sourceRefs: ["CLINICAL"] }, FISH_KID], pregnancy: FISH_PREG, searchTerms: ["chicken","fish","meat"]
  },
  {
    id: "liver-small-portion", emoji: "🍗", name: "Liver (chicken or goat), a small portion once a week", group: "protein", role: "main", diet: "nonveg",
    why: "Heme iron, the form the body absorbs best; liver is also very rich in vitamin A, so once a week is enough.",
    howToEat: "A small, well-cooked portion once a week.",
    sourceRefs: ["MLP_IRON","CLINICAL"], tags: ["ironBoost","liver","highProtein"], kids: [{ underMonths: 24, action: "adapt", childHow: "Well cooked and mashed.", rule: "Shown in a child's form under 24 months", sourceRefs: ["WHO_CF2023"] }], pregnancy: {"action":"hide","text":"Liver is left out in pregnancy because it is very high in vitamin A.","sourceRefs":["CLINICAL"]}, searchTerms: ["liver","chicken","goat"]
  }
];

export const IRON_GOEASY: FoodItem[] = [
  {
    id: "tea-or-coffee-with-meals", emoji: "☕", name: "Tea or coffee with meals", group: "drink",
    why: "Tea binds iron and lowers how much the body absorbs.",
    howToEat: "Keep tea and coffee at least an hour away from meals.",
    sourceRefs: ["MLP_IRON","NIN_TEA"], tags: ["caffeine"], kids: [{ ...TEA_KID, action: "hide" }]
  }
];

export const B12: FoodItem[] = [
  {
    id: "milk", emoji: "🥛", name: "Milk", group: "protein", role: "breakfast",
    why: "Natural vitamin B12 for vegetarians.",
    howToEat: "Two to three cups of milk or milk foods spread across the day.",
    sourceRefs: ["MLP_B12","IJMR_DGI"], kids: [MILK_DRINK_KID], searchTerms: ["milk"]
  },
  {
    id: "curd-buttermilk", emoji: "🥛", name: "Curd, buttermilk (chaas) or lassi without sugar", group: "protein", role: "breakfast",
    why: "Vitamin B12 and protein that fit every meal.",
    howToEat: "A bowl of curd or a glass of chaas with lunch or dinner.",
    sourceRefs: ["MLP_B12"], searchTerms: ["curd","buttermilk","chaas","lassi"]
  },
  {
    id: "paneer-and-cheese", emoji: "🥛", name: "Paneer and cheese", group: "protein", role: "breakfast",
    why: "More vitamin B12 and protein.",
    howToEat: "In sabzi or as a snack in modest portions.",
    sourceRefs: ["MLP_B12"], searchTerms: ["paneer","cheese"]
  },
  {
    id: "b12-fortified-foods", emoji: "🥛", name: "B12-fortified foods (fortified cereal, fortified milk, nutritional yeast labeled with B12)", group: "protein", role: "breakfast",
    why: "Plant foods have no vitamin B12 unless it is added.",
    howToEat: "Check the label for vitamin B12 and follow the serving size.",
    sourceRefs: ["MLP_B12"], kids: [{ ...MILK_DRINK_KID, childName: "B12-fortified foods (fortified cereal, nutritional yeast labeled with B12)" }], searchTerms: ["milk","yeast"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Vitamin B12 and protein.",
    howToEat: "Boiled or as bhurji a few times a week.",
    sourceRefs: ["MLP_B12"], searchTerms: ["egg"]
  },
  {
    id: "fish", emoji: "🐟", name: "Fish", group: "protein", role: "main", diet: "nonveg",
    why: "Rich in vitamin B12.",
    howToEat: "Steamed, grilled or in curry, not deep-fried.",
    sourceRefs: ["MLP_B12"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish"]
  },
  {
    id: "chicken-or-meat", emoji: "🍗", name: "Chicken or meat", group: "protein", role: "main", diet: "nonveg",
    why: "Vitamin B12 and protein.",
    howToEat: "Small, well-cooked portions.",
    sourceRefs: ["MLP_B12"], searchTerms: ["chicken","meat"]
  }
];

export const FOLATE: FoodItem[] = [
  {
    id: "green-leafy-vegetables", emoji: "🥬", name: "Green leafy vegetables (palak, methi, sarson, chaulai)", group: "vegetable", role: "main",
    why: "Folate, which the body needs to make new cells, including blood cells.",
    howToEat: "Cook lightly; long boiling loses folate.",
    sourceRefs: ["MLP_FOLATE"], tags: ["vitK"], kids: [RAW_VEG_KID], warfarinNote: GREENS_WARF, searchTerms: ["palak","methi","sarson","chaulai"]
  },
  {
    id: "dals-chana-rajma-and-other-legumes", emoji: "🫘", name: "Dals, chana, rajma and other legumes", group: "protein", role: "main",
    why: "Folate with protein and fiber.",
    howToEat: "A bowl every day.",
    sourceRefs: ["MLP_FOLATE"], searchTerms: ["dal","chana","rajma","legume"]
  },
  {
    id: "orange-mosambi-and-other-citrus-fruit", emoji: "🍊", name: "Orange, mosambi and other citrus fruit", group: "fruit", role: "snack",
    why: "Folate and vitamin C.",
    howToEat: "Whole fruit, not juice.",
    sourceRefs: ["MLP_FOLATE","ADA_SOC"], tags: ["kHigh"], searchTerms: ["orange","mosambi","citrus"]
  },
  {
    id: "folic-acid-fortified-atta-cereal-or-rice", emoji: "🌾", name: "Folic-acid fortified atta, cereal or rice (check the label)", group: "grain", role: "main",
    why: "Added folic acid.",
    howToEat: "Check the label; use in place of unfortified flour.",
    sourceRefs: ["MLP_FOLATE"], searchTerms: ["atta","rice"]
  }
];

export const VITD: FoodItem[] = [
  {
    id: "vitamin-d-fortified-milk-or-curd", emoji: "🥛", name: "Vitamin D fortified milk or curd (check the label)", group: "protein", role: "breakfast",
    why: "Few foods have vitamin D naturally; fortified milk is a reliable source.",
    howToEat: "Check the label for vitamin D; two cups a day.",
    sourceRefs: ["MLP_VITD"], kids: [{ ...MILK_DRINK_KID, childName: "Vitamin D fortified curd or foods (check the label)" }], searchTerms: ["milk","curd"]
  },
  {
    id: "mushrooms-exposed-to-sunlight-or-uv-light", emoji: "🍄", name: "Mushrooms exposed to sunlight or UV light", group: "vegetable", role: "main",
    why: "Mushrooms make vitamin D when exposed to UV light.",
    howToEat: "Keep store mushrooms in the sun for a while before cooking, or buy UV-treated ones.",
    sourceRefs: ["MLP_VITD"], searchTerms: ["mushroom"]
  },
  {
    id: "cheese-and-paneer", emoji: "🥛", name: "Cheese and paneer", group: "protein", role: "breakfast",
    why: "Small amounts of vitamin D with calcium.",
    howToEat: "Modest portions in meals.",
    sourceRefs: ["MLP_VITD"], searchTerms: ["cheese","paneer"]
  },
  {
    id: "egg-yolk", emoji: "🥚", name: "Egg yolk", group: "protein", role: "breakfast", diet: "egg",
    why: "Small amounts of vitamin D.",
    howToEat: "Whole eggs a few times a week.",
    sourceRefs: ["MLP_VITD"], searchTerms: ["egg"]
  },
  {
    id: "fatty-fish", emoji: "🐟", name: "Fatty fish (mackerel or bangda, sardine or mathi, salmon)", group: "protein", role: "main", diet: "nonveg",
    why: "The richest food source of vitamin D.",
    howToEat: "Grilled, baked or in curry twice a week.",
    sourceRefs: ["MLP_VITD"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish","mackerel","sardine","salmon"]
  }
];

export const CALCIUM: FoodItem[] = [
  {
    id: "milk-curd-and-buttermilk", emoji: "🥛", name: "Milk, curd and buttermilk", group: "protein", role: "breakfast",
    why: "The main calcium source in an Indian diet.",
    howToEat: "Two to three servings a day.",
    sourceRefs: ["IJMR_DGI","MLP_VITD"], kids: [MILK_DRINK_KID], searchTerms: ["milk","curd","buttermilk"]
  },
  {
    id: "paneer-and-cheese", emoji: "🥛", name: "Paneer and cheese", group: "protein", role: "breakfast",
    why: "Calcium and protein.",
    howToEat: "Modest portions in sabzi or snacks.",
    sourceRefs: ["IJMR_DGI"], searchTerms: ["paneer","cheese"]
  },
  {
    id: "ragi", emoji: "🌾", name: "Ragi (finger millet)", group: "grain", role: "main",
    why: "One of the richest grain sources of calcium.",
    howToEat: "Ragi roti, dosa or porridge a few times a week.",
    sourceRefs: ["NIN_IFCT"], searchTerms: ["ragi","millet"]
  },
  {
    id: "sesame-seeds", emoji: "🌱", name: "Sesame seeds (til)", group: "protein", role: "snack",
    why: "Very rich in calcium.",
    howToEat: "A spoon of roasted til in chutney or on sabzi; grind for young children.",
    sourceRefs: ["NIN_IFCT"], tags: ["seed"], kids: [SEEDS_KID], searchTerms: ["sesame","seed","til"]
  },
  {
    id: "green-leafy-vegetables", emoji: "🥬", name: "Green leafy vegetables (drumstick leaves, methi, chaulai)", group: "vegetable", role: "main",
    why: "Calcium plus other minerals.",
    howToEat: "Cooked in dal or sabzi.",
    sourceRefs: ["NIN_IFCT"], tags: ["vitK"], kids: [RAW_VEG_KID], warfarinNote: GREENS_WARF, searchTerms: ["drumstick","methi","chaulai"]
  },
  {
    id: "small-fish-eaten-with-bones", emoji: "🐟", name: "Small fish eaten with bones (sardine or mathi)", group: "protein", role: "main", diet: "nonveg",
    why: "Calcium from the soft bones, plus vitamin D.",
    howToEat: "Curried or grilled, eaten whole.",
    sourceRefs: ["MLP_VITD"], kids: [FISH_KID], searchTerms: ["fish","sardine"]
  }
];

export const LIPID: FoodItem[] = [
  {
    id: "oats-barley-and-whole-grains", emoji: "🌾", name: "Oats, barley and whole grains (jowar, bajra, whole wheat)", group: "grain", role: "main",
    why: "Soluble fiber helps lower LDL; whole grains in place of refined flour.",
    howToEat: "Oats or dalia for breakfast; whole-grain roti in place of maida.",
    sourceRefs: ["AHA2021","NHLBI_DASH"], searchTerms: ["oats","barley","jowar","bajra"]
  },
  {
    id: "dals-chana-rajma-and-soy", emoji: "🫘", name: "Dals, chana, rajma and soy", group: "protein", role: "main",
    why: "Plant protein in place of fatty meat.",
    howToEat: "A bowl of dal or chana every day.",
    sourceRefs: ["AHA2021","NHLBI_DASH"], searchTerms: ["dal","chana","rajma","soy"]
  },
  {
    id: "vegetables-and-fruit-at-least-400-g-a-day", emoji: "🥦", name: "Vegetables and fruit, at least 400 g a day", group: "vegetable", role: "main",
    why: "Fiber and potassium with no saturated fat.",
    howToEat: "Half the plate vegetables; whole fruit as snacks.",
    sourceRefs: ["WHO_HD","AHA2021"], kids: [{ underMonths: 216, action: "adapt", childName: "Vegetables and fruit at every meal", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }], searchTerms: ["vegetable"]
  },
  {
    id: "nuts-handful", emoji: "🥜", name: "Nuts (almonds, walnuts, peanuts), a small handful", group: "protein", role: "snack",
    why: "Unsaturated fats and fiber.",
    howToEat: "A small unsalted handful a day, not fried or salted.",
    sourceRefs: ["AHA2021","NHLBI_DASH"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "Nuts (almonds, walnuts, peanuts), ground or as a smooth paste" }], searchTerms: ["nut","almond","walnut","peanut"]
  },
  {
    id: "mustard-groundnut-rice-bran-or-other-liquid", emoji: "🫒", name: "Mustard, groundnut, rice bran or other liquid plant oils, in small amounts", group: "herb", role: "habit",
    why: "Unsaturated fat in place of ghee, butter, vanaspati, coconut and palm oil.",
    howToEat: "Measure oil; about 25 to 30 g a day in total for the family member.",
    sourceRefs: ["AHA2021","WHO_HD","IJMR_DGI"], kids: [{ underMonths: 216, action: "adapt", childHow: "Portions are set by the pediatrician.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "low-fat-milk-and-curd", emoji: "🥛", name: "Low-fat milk and curd", group: "protein", role: "breakfast",
    why: "Protein and calcium with less saturated fat.",
    howToEat: "Toned or double-toned milk and curd.",
    sourceRefs: ["NHLBI_DASH","AHA2021"], searchTerms: ["milk","curd"]
  },
  {
    id: "fish-twice-a-week-not-fried", emoji: "🐟", name: "Fish twice a week, not fried", group: "protein", role: "main", diet: "nonveg",
    why: "Fish in place of red and processed meat.",
    howToEat: "Grilled, steamed or in curry.",
    sourceRefs: ["AHA2021"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish"]
  }
];

export const LIPID_GOEASY: FoodItem[] = [
  {
    id: "vanaspati-and-fried-or-bakery-snacks", emoji: "🍟", name: "Vanaspati and fried or bakery snacks", group: "protein",
    why: "Trans fat raises LDL; WHO says avoid industrial trans fat.",
    howToEat: "Avoid; read labels for hydrogenated fat.",
    sourceRefs: ["WHO_HD","AHA2021"]
  },
  {
    id: "ghee-butter-cream-coconut-and-palm-oil", emoji: "🍟", name: "Ghee, butter, cream, coconut and palm oil", group: "protein",
    why: "Saturated fat raises LDL; keep under 10 percent of energy.",
    howToEat: "Use small amounts only.",
    sourceRefs: ["WHO_HD","AHA2021"]
  },
  {
    id: "processed-meat", emoji: "🍟", name: "Processed meat (sausage, salami, bacon)", group: "protein", diet: "nonveg",
    why: "Most strongly linked with heart disease.",
    howToEat: "Avoid.",
    sourceRefs: ["AHA2021"]
  },
  {
    id: "sweets-and-sugary-drinks", emoji: "🥤", name: "Sweets and sugary drinks", group: "drink",
    why: "Added sugar raises triglycerides and weight.",
    howToEat: "Keep for rare occasions.",
    sourceRefs: ["AHA2021","WHO_HD"], tags: ["addedSugar"], kids: [{ ...SUGAR_KID, childHow: "No added sugar or sugary drinks before 2 years." }]
  }
];

export const TG: FoodItem[] = [
  {
    id: "whole-grains-and-millets-in-place-of-white-rice", emoji: "🌾", name: "Whole grains and millets in place of white rice and maida", group: "grain", role: "main",
    why: "Refined starch and sugar push triglycerides up; whole grains less so.",
    howToEat: "Measured portions of roti, brown rice, jowar or bajra.",
    sourceRefs: ["ADA_SOC","AHA2021"], searchTerms: ["millet","rice"]
  },
  {
    id: "dals-chana-and-rajma", emoji: "🫘", name: "Dals, chana and rajma", group: "protein", role: "main",
    why: "Protein and fiber that keep meals steady.",
    howToEat: "A bowl at lunch and dinner.",
    sourceRefs: ["ADA_SOC","AHA2021"], searchTerms: ["dal","chana","rajma"]
  },
  {
    id: "non-starchy-vegetables", emoji: "🥦", name: "Non-starchy vegetables (lauki, tori, bhindi, cabbage, beans, greens)", group: "vegetable", role: "main",
    why: "Fill the plate with few calories.",
    howToEat: "Half the plate.",
    sourceRefs: ["ADA_SOC"], searchTerms: ["lauki","tori","bhindi","cabbage"]
  },
  {
    id: "whole-fruit-not-juice", emoji: "🍎", name: "Whole fruit, not juice", group: "fruit", role: "snack",
    why: "Fiber slows the sugar; juice does not.",
    howToEat: "One or two pieces a day.",
    sourceRefs: ["ADA_SOC","WHO_CF2023"], searchTerms: ["fruit"]
  },
  {
    id: "nuts-handful", emoji: "🥜", name: "Nuts, a small handful", group: "protein", role: "snack",
    why: "Unsaturated fats in place of fried snacks.",
    howToEat: "Unsalted, not fried.",
    sourceRefs: ["AHA2021"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "Nuts, ground or as a smooth paste" }], searchTerms: ["nut"]
  },
  {
    id: "fish-twice-a-week-not-fried", emoji: "🐟", name: "Fish twice a week, not fried", group: "protein", role: "main", diet: "nonveg",
    why: "Fish in place of red and processed meat; fish fats are known to lower triglycerides.",
    howToEat: "Grilled, steamed or in curry.",
    sourceRefs: ["AHA2021","CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish"]
  }
];

export const TG_GOEASY: FoodItem[] = [
  {
    id: "sugar-sweets-sugary-drinks-and-packaged-juice", emoji: "🥤", name: "Sugar, sweets, sugary drinks and packaged juice", group: "drink",
    why: "Added sugar is the biggest food driver of high triglycerides.",
    howToEat: "Cut down hard; water instead of sweet drinks.",
    sourceRefs: ["ADA_SOC","AHA2021","WHO_HD"], tags: ["addedSugar","juice"], kids: [{ ...SUGAR_KID, childHow: "No added sugar or sugary drinks before 2 years." }], limits: ["dates-and-jaggery"]
  },
  {
    id: "white-rice-maida-and-other-refined-grains-in-big", emoji: "🌾", name: "White rice, maida and other refined grains in big portions", group: "grain",
    why: "Large refined-starch portions raise triglycerides.",
    howToEat: "Smaller portions, mixed with dal and vegetables.",
    sourceRefs: ["ADA_SOC"]
  },
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "Alcohol raises triglycerides; AHA advises not to start and to limit.",
    howToEat: "Avoid or keep very low.",
    sourceRefs: ["AHA2021","CLINICAL"]
  }
];

export const HEART: FoodItem[] = [
  {
    id: "vegetables-and-fruit-of-many-kinds", emoji: "🥦", name: "Vegetables and fruit of many kinds", group: "vegetable", role: "main",
    why: "The base of every heart-healthy pattern.",
    howToEat: "Half the plate; whole fruit as snacks.",
    sourceRefs: ["AHA2021","WHO_HD"], searchTerms: ["vegetable"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Fiber in place of refined flour.",
    howToEat: "Whole-wheat roti, jowar, bajra, brown rice.",
    sourceRefs: ["AHA2021","NHLBI_DASH"], searchTerms: ["millet"]
  },
  {
    id: "dals-chana-and-rajma", emoji: "🫘", name: "Dals, chana and rajma", group: "protein", role: "main",
    why: "Plant protein in place of fatty meat.",
    howToEat: "Every day.",
    sourceRefs: ["AHA2021"], searchTerms: ["dal","chana","rajma"]
  },
  {
    id: "low-fat-curd-or-buttermilk-without-salt", emoji: "🥛", name: "Low-fat curd or buttermilk without salt", group: "protein", role: "breakfast",
    why: "Protein and calcium, part of the DASH pattern.",
    howToEat: "With lunch or dinner.",
    sourceRefs: ["NHLBI_DASH"], kids: [{ underMonths: 12, action: "adapt", childName: "Plain curd", childHow: "Plain curd with meals, no salt.", rule: "Shown in a child's form under 12 months", sourceRefs: ["CLINICAL"] }], searchTerms: ["curd","buttermilk"]
  },
  {
    id: "nuts-handful", emoji: "🥜", name: "Nuts, a small unsalted handful", group: "protein", role: "snack",
    why: "Unsaturated fats.",
    howToEat: "Unsalted, not fried.",
    sourceRefs: ["AHA2021","NHLBI_DASH"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "Unsalted nuts, ground or as a smooth paste" }], searchTerms: ["nut"]
  },
  {
    id: "fish-not-fried", emoji: "🐟", name: "Fish, not fried", group: "protein", role: "main", diet: "nonveg",
    why: "Fish twice a week in place of red and processed meat.",
    howToEat: "Grilled, steamed or in a light curry.",
    sourceRefs: ["AHA2021"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish"]
  }
];

export const HEART_GOEASY: FoodItem[] = [
  {
    id: "salt-pickles-papad-and-packaged-salty-snacks", emoji: "🧂", name: "Salt, pickles, papad and packaged salty snacks", group: "herb",
    why: "Salt raises blood pressure and fluid load on the heart.",
    howToEat: "Under 5 g salt a day in total.",
    sourceRefs: ["WHO_HD","NHLBI_DASH","AHA2021"], kids: [{ underMonths: 216, action: "adapt", childHow: "Less salt for the whole family.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "vanaspati-fried-food-ghee-and-butter-in-large", emoji: "🍟", name: "Vanaspati, fried food, ghee and butter in large amounts", group: "protein",
    why: "Trans and saturated fats harm the arteries.",
    howToEat: "Small amounts of liquid plant oil instead.",
    sourceRefs: ["WHO_HD","AHA2021"]
  },
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "AHA: do not start; drinkers limit it.",
    howToEat: "Avoid.",
    sourceRefs: ["AHA2021"]
  }
];

export const SUGAR: FoodItem[] = [
  {
    id: "non-starchy-vegetables", emoji: "🥦", name: "Non-starchy vegetables (lauki, tori, bhindi, cabbage, beans, methi and other greens), half the plate", group: "vegetable", role: "main",
    why: "Fill the plate with fiber and few carbohydrates.",
    howToEat: "Half of lunch and dinner plates.",
    sourceRefs: ["ADA_SOC"], kids: [RAW_VEG_KID], searchTerms: ["lauki","tori","bhindi","cabbage"]
  },
  {
    id: "dals-chana-rajma-and-sprouts", emoji: "🫘", name: "Dals, chana, rajma and sprouts", group: "protein", role: "main",
    why: "Protein and fiber that slow the rise in blood sugar.",
    howToEat: "A bowl at each main meal.",
    sourceRefs: ["ADA_SOC"], searchTerms: ["dal","chana","rajma","sprout"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets (jowar, bajra, ragi, brown rice, whole wheat) in measured portions", group: "grain", role: "main",
    why: "High-fiber carbohydrates in place of white rice and maida.",
    howToEat: "Fixed portion, for example 2 small rotis; at least 14 g fiber per 1000 kcal.",
    sourceRefs: ["ADA_SOC"], kids: [{ underMonths: 216, action: "adapt", childHow: "Portions are set by the pediatrician.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }], searchTerms: ["millet","jowar","bajra","ragi"]
  },
  {
    id: "whole-fruit-such-as-guava-apple-or-jamun-not", emoji: "🍎", name: "Whole fruit such as guava, apple or jamun, not juice", group: "fruit", role: "snack",
    why: "Whole fruit has fiber; juice raises sugar fast.",
    howToEat: "One piece at a time, between meals.",
    sourceRefs: ["ADA_SOC"], searchTerms: ["guava","apple","jamun"]
  },
  {
    id: "curd-paneer-or-buttermilk-without-sugar", emoji: "🥛", name: "Curd, paneer or buttermilk without sugar", group: "protein", role: "breakfast",
    why: "Protein that steadies the meal.",
    howToEat: "With lunch or dinner.",
    sourceRefs: ["ADA_SOC"], searchTerms: ["curd","paneer","buttermilk"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds, a small handful", group: "protein", role: "snack",
    why: "Plant protein and good fats.",
    howToEat: "Unsalted, as a snack.",
    sourceRefs: ["ADA_SOC"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "Nuts and seeds, ground or as a smooth paste" }], searchTerms: ["nut","seed"]
  },
  {
    id: "eggs-fish-or-chicken-not-fried", emoji: "🥚", name: "Eggs, fish or chicken, not fried", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Lean protein.",
    howToEat: "Boiled, grilled or in curry.",
    sourceRefs: ["ADA_SOC"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish","chicken"]
  }
];

export const SUGAR_GOEASY: FoodItem[] = [
  {
    id: "sugary-drinks-packaged-juice-and-sweetened-tea", emoji: "🥤", name: "Sugary drinks, packaged juice and sweetened tea or coffee", group: "drink",
    why: "They raise blood sugar fastest; ADA advises water instead.",
    howToEat: "Water, plain buttermilk or unsweetened tea.",
    sourceRefs: ["ADA_SOC"], tags: ["addedSugar","juice","caffeine"], kids: [{ ...SUGAR_KID, childHow: "No added sugar or sugary drinks before 2 years." }, { underMonths: 144, action: "adapt", childName: "Sugary drinks and packaged juice", rule: "Shown in a child's form under 144 months", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "sweets-mithai-and-added-sugar-or-jaggery", emoji: "🍬", name: "Sweets, mithai and added sugar or jaggery", group: "grain",
    why: "Added sugar raises glucose and HbA1c.",
    howToEat: "Keep for rare occasions, small portions.",
    sourceRefs: ["ADA_SOC","WHO_HD"], tags: ["addedSugar"], kids: [{ ...SUGAR_KID, childHow: "No added sugar or sugary drinks before 2 years." }], limits: ["dates-and-jaggery"]
  },
  {
    id: "white-rice-maida-and-other-refined-grains-in-big", emoji: "🌾", name: "White rice, maida and other refined grains in big portions", group: "grain",
    why: "Refined grains raise sugar quickly.",
    howToEat: "Smaller portions mixed with dal and vegetables.",
    sourceRefs: ["ADA_SOC"]
  },
  {
    id: "herbal-or-spice-supplements-for-sugar", emoji: "💊", name: "Herbal or spice supplements for sugar (cinnamon, karela or methi capsules)", group: "herb",
    why: "ADA does not recommend herb or spice supplements to lower sugar.",
    howToEat: "Use methi and karela as vegetables only; ask before any supplement.",
    sourceRefs: ["ADA_SOC"], tags: ["herbal"]
  }
];

export const HYPO: FoodItem[] = [
  {
    id: "15-g-of-fast-sugar-when-you-feel-low", emoji: "🍬", name: "15 g of fast sugar when you feel low (about 1 tablespoon, or 4 teaspoons, of sugar or glucose powder in water)", group: "grain", role: "action",
    why: "This is the first-aid step for low sugar: 15 g fast carbohydrate, recheck in 15 minutes, repeat if still low.",
    howToEat: "Keep glucose or sugar with you; follow with a meal or snack once you feel better.",
    sourceRefs: ["ADA_HYPO"], tags: ["addedSugar"], kids: [{ underMonths: 216, action: "adapt", childName: "If your child has signs of low sugar, follow the pediatrician's plan and get care now", childHow: "Keep the pediatrician's written plan at hand.", childWhy: "First aid for a child follows the pediatrician's plan.", rule: "Shown in a child's form under 18 years", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "regular-meals-with-whole-grains", emoji: "🍽️", name: "Regular meals with whole grains (roti, rice, poha, oats)", group: "grain", role: "habit",
    why: "Steady carbohydrate through the day prevents dips.",
    howToEat: "Do not skip meals, especially on diabetes medicines.",
    sourceRefs: ["ADA_HYPO","CLINICAL"]
  },
  {
    id: "dal-curd-or-paneer-with-each-meal", emoji: "🫘", name: "Dal, curd or paneer with each meal", group: "protein", role: "main",
    why: "Protein slows the meal and keeps sugar steady for longer.",
    howToEat: "At every main meal.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","curd","paneer"]
  },
  {
    id: "a-small-snack-between-meals-if-meals-are-far", emoji: "🍽️", name: "A small snack between meals if meals are far apart (fruit with a few nuts, chana)", group: "grain", role: "snack",
    why: "Bridges long gaps.",
    howToEat: "Mid-morning and evening.",
    sourceRefs: ["CLINICAL"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "A small snack between meals if meals are far apart (fruit, ground nuts or mashed chana)" }], searchTerms: ["nut","chana"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Protein for a steadier breakfast.",
    howToEat: "Boiled or as an omelette with roti.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  }
];

export const HYPO_GOEASY: FoodItem[] = [
  {
    id: "alcohol-especially-on-an-empty-stomach", emoji: "🍺", name: "Alcohol, especially on an empty stomach", group: "drink",
    why: "Alcohol can cause low sugar hours later in people on diabetes medicines.",
    howToEat: "Avoid, or only with food after asking your doctor.",
    sourceRefs: ["ADA_SOC"]
  },
  {
    id: "skipping-or-delaying-meals", emoji: "🍽️", name: "Skipping or delaying meals", group: "grain",
    why: "The commonest food cause of low sugar.",
    howToEat: "Eat at regular times.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "sweets-or-sweet-drinks-in-place-of-a-meal", emoji: "🥤", name: "Sweets or sweet drinks in place of a meal", group: "drink",
    why: "A fast rise can be followed by a fall (reactive low sugar).",
    howToEat: "Pair any sweet food with a meal.",
    sourceRefs: ["CLINICAL"], tags: ["addedSugar"], kids: [{ ...SUGAR_KID, childHow: "No added sugar or sugary drinks before 2 years." }]
  }
];

export const LIVER: FoodItem[] = [
  {
    id: "vegetables-and-leafy-greens-at-every-meal", emoji: "🥦", name: "Vegetables and leafy greens at every meal", group: "vegetable", role: "main",
    why: "The base of the Mediterranean-like diet EASL advises for fatty liver.",
    howToEat: "Half the plate.",
    sourceRefs: ["EASL2024","WHO_HD"], tags: ["vitK"], warfarinNote: GREENS_WARF, searchTerms: ["vegetable"]
  },
  {
    id: "dals-chana-and-other-legumes", emoji: "🫘", name: "Dals, chana and other legumes", group: "protein", role: "main",
    why: "Plant protein in place of fatty and processed meat.",
    howToEat: "Every day.",
    sourceRefs: ["EASL2024"], searchTerms: ["dal","chana","legume"]
  },
  {
    id: "whole-grains-and-millets-in-place-of-maida-white", emoji: "🌾", name: "Whole grains and millets in place of maida, white bread and biscuits", group: "grain", role: "main",
    why: "Better diet quality and fewer ultra-processed foods.",
    howToEat: "Whole-wheat roti, jowar, bajra, brown rice in measured portions.",
    sourceRefs: ["EASL2024"], searchTerms: ["millet"]
  },
  {
    id: "whole-fresh-fruit-not-juice", emoji: "🍎", name: "Whole fresh fruit, not juice", group: "fruit", role: "snack",
    why: "EASL advises avoiding sugar-sweetened drinks; whole fruit keeps the fiber.",
    howToEat: "One or two pieces a day.",
    sourceRefs: ["EASL2024"], searchTerms: ["fruit"]
  },
  {
    id: "nuts-handful", emoji: "🥜", name: "Nuts, a small handful", group: "protein", role: "snack",
    why: "Part of the Mediterranean-like pattern.",
    howToEat: "Unsalted, not fried.",
    sourceRefs: ["EASL2024"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "Nuts, ground or as a smooth paste" }], searchTerms: ["nut"]
  },
  {
    id: "plant-oils-in-small-amounts", emoji: "🫒", name: "Plant oils in small amounts (mustard, groundnut, olive)", group: "herb", role: "habit",
    why: "In place of ghee, butter and vanaspati.",
    howToEat: "Measure the oil; avoid deep frying.",
    sourceRefs: ["EASL2024","AHA2021"]
  },
  {
    id: "fish-not-fried", emoji: "🐟", name: "Fish, not fried", group: "protein", role: "main", diet: "nonveg",
    why: "Part of the Mediterranean-like pattern.",
    howToEat: "Grilled, steamed or in curry.",
    sourceRefs: ["EASL2024"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish"]
  }
];

export const LIVER_GOEASY: FoodItem[] = [
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "EASL: people with a fatty or damaged liver should not drink; stop completely with advanced fibrosis or cirrhosis.",
    howToEat: "Stop.",
    sourceRefs: ["EASL2024"]
  },
  {
    id: "sugary-drinks-packaged-juice-and-sweets", emoji: "🥤", name: "Sugary drinks, packaged juice and sweets", group: "drink",
    why: "Sugar-sweetened drinks drive liver fat; EASL advises avoiding them.",
    howToEat: "Water or plain buttermilk instead.",
    sourceRefs: ["EASL2024"], tags: ["addedSugar","juice"], kids: [{ ...SUGAR_KID, childHow: "No added sugar or sugary drinks before 2 years." }]
  },
  {
    id: "ultra-processed-packaged-snacks-fried-food-and", emoji: "🍟", name: "Ultra-processed packaged snacks, fried food and bakery items", group: "protein",
    why: "EASL advises limiting ultra-processed food.",
    howToEat: "Home-cooked food most days.",
    sourceRefs: ["EASL2024"]
  },
  {
    id: "herbal-liver-tonics-detox-products-turmeric-or", emoji: "💊", name: "Herbal liver tonics, detox products, turmeric or green tea extract pills", group: "herb",
    why: "EASL says herbal products and supplements cannot be recommended for fatty liver; some extracts can harm the liver.",
    howToEat: "Turmeric only as a cooking spice; ask before any product.",
    sourceRefs: ["EASL2024","CLINICAL"], tags: ["herbal"], kids: [{ underMonths: 144, action: "adapt", childName: "Herbal liver tonics, detox products or turmeric pills", rule: "Shown in a child's form under 144 months", sourceRefs: ["CLINICAL"] }]
  }
];

export const LIVER_LIGHT: FoodItem[] = [
  {
    id: "dal-khichdi-rice-and-soft-roti", emoji: "🍲", name: "Dal khichdi, rice and soft roti", group: "protein", role: "main",
    why: "Light, easily digested meals while the doctor finds the cause.",
    howToEat: "Small regular meals; do not fast.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","khichdi","rice","roti"]
  },
  {
    id: "cooked-vegetables", emoji: "🥦", name: "Cooked vegetables (lauki, tori, carrot, pumpkin)", group: "vegetable", role: "main",
    why: "Light vegetables with little fat.",
    howToEat: "Steamed or lightly cooked with little oil.",
    sourceRefs: ["CLINICAL","WHO_HD"], searchTerms: ["lauki","tori","carrot","pumpkin"]
  },
  {
    id: "fresh-fruit", emoji: "🍎", name: "Fresh fruit", group: "fruit", role: "snack",
    why: "Vitamins and fluid.",
    howToEat: "Whole fruit through the day.",
    sourceRefs: ["WHO_HD"], searchTerms: ["fruit"]
  },
  {
    id: "curd-or-buttermilk", emoji: "🥛", name: "Curd or buttermilk", group: "protein", role: "breakfast",
    why: "Easy protein.",
    howToEat: "With meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["curd","buttermilk"]
  },
  {
    id: "boiled-eggs-or-steamed-fish", emoji: "🥚", name: "Boiled eggs or steamed fish", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein without much fat.",
    howToEat: "Boiled or steamed, not fried.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish"]
  }
];

export const LIVER_LIGHT_GOEASY: FoodItem[] = [
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "Strains the liver further.",
    howToEat: "Stop until the doctor reviews.",
    sourceRefs: ["EASL2024"]
  },
  {
    id: "fried-and-very-fatty-food", emoji: "🍟", name: "Fried and very fatty food", group: "protein",
    why: "Fat is hard to digest when bile flow is poor.",
    howToEat: "Little oil, no deep frying.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "herbal-remedies-and-liver-tonics", emoji: "💊", name: "Herbal remedies and liver tonics", group: "herb",
    why: "No proven benefit and some can harm the liver.",
    howToEat: "Ask your doctor first.",
    sourceRefs: ["EASL2024","CLINICAL"], tags: ["herbal"]
  }
];

export const PROTEIN: FoodItem[] = [
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes (moong, masoor, chana, rajma)", group: "protein", role: "main",
    why: "The main protein for Indian vegetarians.",
    howToEat: "About 85 g dry pulses a day for an adult, spread over meals.",
    sourceRefs: ["IJMR_DGI"], tags: ["highProtein"], kids: [{ underMonths: 216, action: "adapt", childHow: "Portions are set by the pediatrician.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }], ckdNote: PROT_CKD, searchTerms: ["dal","legume","moong","masoor"]
  },
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Good-quality protein with calcium.",
    howToEat: "Two to three servings a day.",
    sourceRefs: ["IJMR_DGI"], tags: ["pRich"], kids: [MILK_DRINK_KID], ckdNote: P_CKD, searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "soy-chunks-or-tofu", emoji: "🫘", name: "Soy chunks or tofu", group: "protein", role: "main",
    why: "Complete plant protein.",
    howToEat: "In curry or pulao a few times a week.",
    sourceRefs: ["AHA2021"], searchTerms: ["soy","tofu"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds, a small handful", group: "protein", role: "snack",
    why: "Protein with good fats.",
    howToEat: "About 35 g a day.",
    sourceRefs: ["IJMR_DGI"], tags: ["nut","seed"], kids: [SEEDS_KID, { ...NUTS_KID, childName: "Nuts and seeds, ground or as a smooth paste" }, { underMonths: 216, action: "adapt", childHow: "Portions are set by the pediatrician.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }], searchTerms: ["nut","seed"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Complete, easily digested protein.",
    howToEat: "One or two a day if you eat eggs.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  },
  {
    id: "fish-or-chicken", emoji: "🐟", name: "Fish or chicken", group: "protein", role: "main", diet: "nonveg",
    why: "Lean animal protein; DGI 2024 allows part of the pulses to be replaced by animal foods.",
    howToEat: "Small, well-cooked portions.",
    sourceRefs: ["IJMR_DGI"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish","chicken"]
  }
];

export const PROTEIN_GOEASY: FoodItem[] = [
  {
    id: "protein-powders-and-supplements", emoji: "💊", name: "Protein powders and supplements", group: "herb",
    why: "ICMR-NIN 2024 advises against protein supplements for most people; in kidney disease they add load.",
    howToEat: "Food first; ask your doctor.",
    sourceRefs: ["IJMR_DGI","KDIGO2024"]
  }
];

export const FLUIDS: FoodItem[] = [
  {
    id: "water-through-day", emoji: "💧", name: "Plain water through the day", group: "drink", role: "drink",
    why: "This result often reflects too little water in the body.",
    howToEat: "Small amounts often; more in hot weather or with fever, unless your doctor limits fluids.",
    sourceRefs: ["ADA_SOC","CLINICAL"], tags: ["fluidPush"], kids: [{ ...DRINK_KID, childName: "Small sips of water with meals, from 6 months", childHow: "From 6 months, small sips with meals; breast milk or formula stays the main drink." }], searchTerms: ["water"]
  },
  {
    id: "buttermilk", emoji: "🥛", name: "Buttermilk (chaas) or lemon water without sugar", group: "drink", role: "drink",
    why: "Fluid with a little taste, no added sugar.",
    howToEat: "One or two glasses a day.",
    sourceRefs: ["ADA_SOC"], kids: [{ ...DRINK_KID, action: "hide" }], searchTerms: ["buttermilk","chaas","lemon"]
  },
  {
    id: "water-rich-fruit-and-vegetables", emoji: "🍉", name: "Water-rich fruit and vegetables (cucumber, watermelon, lauki)", group: "fruit", role: "snack",
    why: "Extra fluid from food.",
    howToEat: "As snacks and salads.",
    sourceRefs: ["CLINICAL"], kids: [RAW_VEG_KID, GRAPE_KID], searchTerms: ["cucumber","watermelon","lauki"]
  },
  {
    id: "home-made-dal-soups-and-khichdi", emoji: "🍲", name: "Home-made dal, soups and khichdi", group: "protein", role: "main",
    why: "Fluid with food.",
    howToEat: "With meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","khichdi"]
  }
];

export const KIDNEY: FoodItem[] = [
  {
    id: "vegetables", emoji: "🥦", name: "Vegetables (lauki, tori, cabbage, cauliflower, beans, cucumber)", group: "vegetable", role: "main",
    why: "KDIGO advises more plant foods and fewer ultra-processed foods in kidney disease.",
    howToEat: "If your potassium is high, cut, boil, drain and then cook them.",
    sourceRefs: ["KDIGO2024"], kids: [RAW_VEG_KID], searchTerms: ["lauki","tori","cabbage","cauliflower"]
  },
  {
    id: "fresh-fruit", emoji: "🍎", name: "Fresh fruit (apple, pear, guava), one or two a day", group: "fruit", role: "snack",
    why: "Plant foods; fresh fruit has less absorbable potassium than juice or processed food.",
    howToEat: "Whole fruit, not juice.",
    sourceRefs: ["KDIGO2024"], tags: ["kRich"], ckdNote: K_CKD, searchTerms: ["apple","pear","guava"]
  },
  {
    id: "dals-and-legumes-in-measured-portions", emoji: "🫘", name: "Dals and legumes in measured portions", group: "protein", role: "main",
    why: "Plant protein in the amount your doctor sets.",
    howToEat: "A measured bowl a day.",
    sourceRefs: ["KDIGO2024"], tags: ["highProtein"], ckdNote: PROT_CKD, searchTerms: ["dal","legume"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets (roti, rice, jowar)", group: "grain", role: "main",
    why: "Energy and fiber from plant foods.",
    howToEat: "Usual portions.",
    sourceRefs: ["KDIGO2024"], searchTerms: ["millet","roti","rice","jowar"]
  },
  {
    id: "water-as-your-doctor-advises", emoji: "💧", name: "Water as your doctor advises", group: "drink", role: "drink",
    why: "Enough fluid matters, but advanced kidney or heart disease may need a limit.",
    howToEat: "Ask your doctor how much a day.",
    sourceRefs: ["CLINICAL"], kids: [{ ...DRINK_KID, childName: "Water as the pediatrician advises", childHow: "Ask the pediatrician how much water to give." }], searchTerms: ["water"]
  },
  {
    id: "eggs-fish-or-chicken-in-small-portions", emoji: "🥚", name: "Eggs, fish or chicken in small portions", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein without going over the limit.",
    howToEat: "Small portions, not daily large meat meals.",
    sourceRefs: ["KDIGO2024"], tags: ["highProtein","fish"], kids: [FISH_KID], pregnancy: FISH_PREG, ckdNote: PROT_CKD, searchTerms: ["egg","fish","chicken"]
  }
];

export const KIDNEY_GOEASY: FoodItem[] = [
  {
    id: "salt-pickles-papad-and-packaged-snacks", emoji: "🧂", name: "Salt, pickles, papad and packaged snacks", group: "herb",
    why: "KDIGO: under 2 g sodium (5 g salt) a day in kidney disease.",
    howToEat: "Cook with little salt; no salt at the table.",
    sourceRefs: ["KDIGO2024","WHO_HD"], kids: [{ underMonths: 216, action: "adapt", childWhy: "Packaged snacks carry hidden salt.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "light-salt-low-sodium-salt-and-salt-substitutes", emoji: "🧂", name: "Light salt, low-sodium salt and salt substitutes", group: "herb",
    why: "They are made with potassium chloride, which is risky when the kidneys are weak.",
    howToEat: "Avoid unless your doctor says yes.",
    sourceRefs: ["KDIGO2024"], limits: ["light-salt-balanced-fluids"]
  },
  {
    id: "ultra-processed-and-packaged-foods-cola", emoji: "🍟", name: "Ultra-processed and packaged foods, cola", group: "protein",
    why: "They carry hidden sodium, potassium and phosphate additives.",
    howToEat: "Fresh, home-cooked food.",
    sourceRefs: ["KDIGO2024","CLINICAL"]
  },
  {
    id: "protein-powders-creatine-and-very-large-meat", emoji: "💊", name: "Protein powders, creatine and very large meat portions", group: "herb", diet: "nonveg",
    why: "KDIGO: avoid high protein (over 1.3 g per kg a day); creatine supplements also raise creatinine.",
    howToEat: "Food protein in normal portions.",
    sourceRefs: ["KDIGO2024","CLINICAL"], kids: [{ underMonths: 216, action: "adapt", childWhy: "Children do not need protein powders or creatine.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }]
  }
];

export const URIC: FoodItem[] = [
  {
    id: "low-fat-milk-and-curd", emoji: "🥛", name: "Low-fat milk and curd", group: "protein", role: "breakfast",
    why: "Low-purine protein.",
    howToEat: "Daily.",
    sourceRefs: ["CLINICAL"], searchTerms: ["milk","curd"]
  },
  {
    id: "vegetables-of-all-kinds-including-greens", emoji: "🥦", name: "Vegetables of all kinds, including greens", group: "vegetable", role: "main",
    why: "Vegetables do not raise gout risk even when they contain purines.",
    howToEat: "Half the plate.",
    sourceRefs: ["CLINICAL"], searchTerms: ["vegetable"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Low-purine staples.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["millet"]
  },
  {
    id: "dals-and-legumes-in-normal-portions", emoji: "🫘", name: "Dals and legumes in normal portions", group: "protein", role: "main",
    why: "Plant protein in place of red and organ meat.",
    howToEat: "A bowl a day.",
    sourceRefs: ["ACR_GOUT2020","CLINICAL"], searchTerms: ["dal","legume"]
  },
  {
    id: "water-through-day", emoji: "💧", name: "Plenty of water", group: "drink", role: "drink",
    why: "Helps the kidneys pass uric acid and lowers stone risk.",
    howToEat: "Through the day, unless your doctor limits fluids.",
    sourceRefs: ["CLINICAL"], tags: ["fluidPush"], searchTerms: ["water"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Low-purine animal protein.",
    howToEat: "One a day.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  }
];

export const URIC_GOEASY: FoodItem[] = [
  {
    id: "beer-and-spirits", emoji: "🍺", name: "Beer and spirits", group: "drink",
    why: "ACR: limit alcohol in gout.",
    howToEat: "Avoid.",
    sourceRefs: ["ACR_GOUT2020"]
  },
  {
    id: "organ-meat-red-meat-and-shellfish", emoji: "🍗", name: "Organ meat, red meat and shellfish", group: "protein", diet: "nonveg",
    why: "ACR: limit purine intake.",
    howToEat: "Avoid organ meat; small portions of others.",
    sourceRefs: ["ACR_GOUT2020"], tags: ["liver"], limits: ["liver-small-portion","lean-meat-liver"]
  },
  {
    id: "sugary-drinks-and-packaged-fruit-juice", emoji: "🥤", name: "Sugary drinks and packaged fruit juice", group: "drink",
    why: "ACR: limit high-fructose corn syrup; fructose raises uric acid.",
    howToEat: "Water instead.",
    sourceRefs: ["ACR_GOUT2020"], tags: ["juice","addedSugar"]
  },
  {
    id: "vitamin-c-pills-to-lower-uric-acid", emoji: "💊", name: "Vitamin C pills to lower uric acid", group: "herb",
    why: "ACR conditionally advises against adding vitamin C supplements for gout.",
    howToEat: "Fruit is fine; skip the pills unless your doctor advises.",
    sourceRefs: ["ACR_GOUT2020"]
  }
];

export const K_RAISE: FoodItem[] = [
  {
    id: "banana", emoji: "🍌", name: "Banana", group: "fruit", role: "snack",
    why: "A potassium-rich fruit.",
    howToEat: "One a day.",
    sourceRefs: ["WHO_HD","CLINICAL"], tags: ["kRich","kHigh"], ckdNote: K_CKD, searchTerms: ["banana"]
  },
  {
    id: "orange-or-mosambi", emoji: "🍊", name: "Orange or mosambi", group: "fruit", role: "snack",
    why: "Potassium and vitamin C.",
    howToEat: "Whole fruit.",
    sourceRefs: ["WHO_HD","CLINICAL"], tags: ["kRich","kHigh"], ckdNote: K_CKD, searchTerms: ["orange","mosambi"]
  },
  {
    id: "tomato-potato-and-sweet-potato", emoji: "🍅", name: "Tomato, potato and sweet potato", group: "vegetable", role: "main",
    why: "Potassium-rich vegetables.",
    howToEat: "In sabzi or curry.",
    sourceRefs: ["WHO_HD","CLINICAL"], tags: ["kRich","kHigh"], ckdNote: K_CKD, searchTerms: ["tomato","potato"]
  },
  {
    id: "dals-rajma-and-chana", emoji: "🫘", name: "Dals, rajma and chana", group: "protein", role: "main",
    why: "Potassium with protein.",
    howToEat: "A bowl a day.",
    sourceRefs: ["CLINICAL"], tags: ["kRich"], ckdNote: K_CKD, searchTerms: ["dal","rajma","chana"]
  },
  {
    id: "spinach-and-other-greens", emoji: "🥬", name: "Spinach and other greens", group: "vegetable", role: "main",
    why: "Potassium-rich.",
    howToEat: "Cooked in dal or sabzi.",
    sourceRefs: ["CLINICAL"], tags: ["vitK","kRich"], ckdNote: K_CKD, warfarinNote: GREENS_WARF, searchTerms: ["spinach"]
  },
  {
    id: "coconut-water", emoji: "🥥", name: "Coconut water (adults)", group: "drink", role: "drink",
    why: "Potassium-rich drink.",
    howToEat: "One glass; not for babies under 1.",
    sourceRefs: ["CLINICAL"], tags: ["kRich","kHigh","juice"], kids: [{ ...DRINK_KID, action: "hide" }, { underMonths: 216, action: "adapt", childName: "Coconut water", rule: "Shown in a child's form under 18 years", sourceRefs: ["CLINICAL"] }], ckdNote: K_CKD, searchTerms: ["coconut"]
  },
  {
    id: "fish-or-chicken", emoji: "🐟", name: "Fish or chicken", group: "protein", role: "main", diet: "nonveg",
    why: "Potassium with protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish","chicken"]
  }
];

export const K_LOWER: FoodItem[] = [
  {
    id: "lower-potassium-fruit", emoji: "🍎", name: "Lower-potassium fruit (apple, pear, pineapple, grapes)", group: "fruit", role: "snack",
    why: "Fresh fruit lower in potassium in place of banana, orange and coconut water.",
    howToEat: "One small serving at a time.",
    sourceRefs: ["KDIGO2024","CLINICAL"], kids: [GRAPE_KID], searchTerms: ["apple","pear","pineapple","grape"]
  },
  {
    id: "lower-potassium-vegetables", emoji: "🥦", name: "Lower-potassium vegetables (lauki, tori, cabbage, cauliflower, capsicum, beans), boiled and drained", group: "vegetable", role: "main",
    why: "Boiling in plenty of water and draining removes part of the potassium.",
    howToEat: "Cut small, boil, throw the water away, then cook.",
    sourceRefs: ["KDIGO2024","CLINICAL"], kids: [RAW_VEG_KID], searchTerms: ["lauki","tori","cabbage","cauliflower"]
  },
  {
    id: "rice-roti-poha-or-sooji", emoji: "🌾", name: "Rice, roti, poha or sooji", group: "grain", role: "main",
    why: "Staples low in potassium.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["rice","roti","poha","sooji"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Protein lower in potassium than meat, dals or milk.",
    howToEat: "Boiled or as an omelette.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  }
];

export const K_LOWER_GOEASY: FoodItem[] = [
  {
    id: "light-salt-low-sodium-salt-and-salt-substitutes", emoji: "🧂", name: "Light salt, low-sodium salt and salt substitutes", group: "herb",
    why: "Made with potassium chloride: a hidden potassium load.",
    howToEat: "Avoid.",
    sourceRefs: ["KDIGO2024"], limits: ["light-salt-balanced-fluids"]
  },
  {
    id: "packaged-and-processed-foods", emoji: "🍟", name: "Packaged and processed foods", group: "protein",
    why: "KDIGO: limit foods rich in absorbable potassium, mainly processed foods with potassium additives.",
    howToEat: "Fresh home-cooked food.",
    sourceRefs: ["KDIGO2024"]
  },
  {
    id: "coconut-water-fruit-juice-and-dried-fruit", emoji: "🥤", name: "Coconut water, fruit juice and dried fruit", group: "drink",
    why: "Concentrated potassium.",
    howToEat: "Avoid while potassium is high.",
    sourceRefs: ["KDIGO2024","CLINICAL"], tags: ["juice"], limits: ["coconut-water","raisins-almonds-and-sesame-seeds","dates-and-jaggery"]
  },
  {
    id: "banana-potato-tomato-puree-and-large-portions-of", emoji: "🍌", name: "Banana, potato, tomato puree and large portions of dal or rajma", group: "fruit",
    why: "High-potassium foods.",
    howToEat: "Smaller portions; ask your dietitian.",
    sourceRefs: ["CLINICAL"], limits: ["banana","banana-and-potato","tomato-potato-and-sweet-potato","potato-and-sweet-potato","light-salt-balanced-fluids"]
  }
];

export const ELECTRO: FoodItem[] = [
  {
    id: "home-cooked-dal-rice-and-roti-with-your-usual", emoji: "🫘", name: "Home-cooked dal, rice and roti with your usual salt (unless you were told to cut salt)", group: "protein", role: "main",
    why: "Normal meals keep sodium and fluids steady.",
    howToEat: "Regular meals; no crash diets.",
    sourceRefs: ["CLINICAL"], kids: [{ ...SALT_KID, action: "hide" }], searchTerms: ["dal","rice","roti"]
  },
  {
    id: "curd-or-buttermilk", emoji: "🥛", name: "Curd or buttermilk", group: "protein", role: "breakfast",
    why: "Fluid and protein.",
    howToEat: "With meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["curd","buttermilk"]
  },
  {
    id: "cooked-vegetables", emoji: "🥦", name: "Cooked vegetables", group: "vegetable", role: "main",
    why: "Minerals and fiber.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], kids: [RAW_VEG_KID], searchTerms: ["vegetable"]
  },
  {
    id: "fresh-fruit", emoji: "🍎", name: "Fresh fruit", group: "fruit", role: "snack",
    why: "Fluid and minerals.",
    howToEat: "Whole fruit.",
    sourceRefs: ["CLINICAL"], tags: ["kRich"], ckdNote: K_CKD, searchTerms: ["fruit"]
  },
  {
    id: "eggs-or-chicken", emoji: "🥚", name: "Eggs or chicken", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg","chicken"]
  }
];

export const NA_LOW_GOEASY: FoodItem[] = [
  {
    id: "large-amounts-of-water-tea-or-beer-beyond-thirst", emoji: "💧", name: "Large amounts of water, tea or beer beyond thirst", group: "drink",
    why: "Too much fluid dilutes blood sodium; treatment often includes limiting water.",
    howToEat: "Drink to thirst unless your doctor sets an amount.",
    sourceRefs: ["MLP_HYPONA"], tags: ["caffeine"], kids: [{ underMonths: 216, action: "adapt", childName: "Large amounts of water beyond thirst", rule: "Shown in a child's form under 18 years", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "light-salt-low-sodium-salt-and-salt-substitutes", emoji: "🧂", name: "Light salt, low-sodium salt and salt substitutes", group: "herb",
    why: "Less sodium and added potassium chloride: wrong for a low sodium.",
    howToEat: "Avoid.",
    sourceRefs: ["KDIGO2024"], limits: ["light-salt-balanced-fluids"]
  },
  {
    id: "salt-tablets-or-a-lot-of-extra-salt-on-your-own", emoji: "💊", name: "Salt tablets or a lot of extra salt on your own", group: "herb",
    why: "Low sodium is treated by its cause; MedlinePlus does not advise eating more salt.",
    howToEat: "Only if your doctor advises.",
    sourceRefs: ["MLP_HYPONA"]
  }
];

export const THY_HYPO: FoodItem[] = [
  {
    id: "iodized-salt-for-cooking-within-5-g-a-day", emoji: "🧂", name: "Iodized salt for cooking, within 5 g a day", group: "herb", role: "habit",
    why: "Iodine is needed to make thyroid hormone; iodized salt is the main source.",
    howToEat: "Use iodized salt, not more of it.",
    sourceRefs: ["ATA_IODINE","WHO_HD"], kids: [{ ...SALT_KID, action: "hide" }, { underMonths: 216, action: "adapt", childName: "Iodized salt in family cooking, used lightly", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "milk-and-curd", emoji: "🥛", name: "Milk and curd", group: "protein", role: "breakfast",
    why: "A dietary iodine source.",
    howToEat: "Two servings a day.",
    sourceRefs: ["ATA_IODINE"], kids: [MILK_DRINK_KID], searchTerms: ["milk","curd"]
  },
  {
    id: "dals-whole-grains-and-vegetables", emoji: "🫘", name: "Dals, whole grains and vegetables", group: "protein", role: "main",
    why: "Fiber eases the constipation an underactive thyroid causes.",
    howToEat: "At every meal.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal"]
  },
  {
    id: "cabbage-cauliflower-and-broccoli-cooked", emoji: "🥦", name: "Cabbage, cauliflower and broccoli, cooked", group: "vegetable", role: "main",
    why: "Fine to eat when cooked and when iodine intake is enough.",
    howToEat: "Cooked, in usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["cabbage","cauliflower","broccoli"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Protein with some iodine and selenium.",
    howToEat: "A few times a week.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  },
  {
    id: "fish-and-seafood", emoji: "🐟", name: "Fish and seafood", group: "protein", role: "main", diet: "nonveg",
    why: "A dietary iodine source.",
    howToEat: "Twice a week.",
    sourceRefs: ["ATA_IODINE"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish","seafood"]
  }
];

export const THY_HYPO_GOEASY: FoodItem[] = [
  {
    id: "iodine-kelp-or-seaweed-supplements", emoji: "💊", name: "Iodine, kelp or seaweed supplements", group: "herb",
    why: "ATA advises against iodine or kelp supplements; people with thyroid disease are more sensitive to excess iodine.",
    howToEat: "Avoid unless your doctor prescribes.",
    sourceRefs: ["ATA_IODINE"]
  },
  {
    id: "taking-the-thyroid-tablet-with-calcium-or-iron", emoji: "💊", name: "Taking the thyroid tablet with calcium or iron tablets, soy or coffee", group: "herb",
    why: "These can reduce how much of the tablet is absorbed.",
    howToEat: "Take the tablet on an empty stomach; keep calcium and iron tablets at least 4 hours apart; ask your doctor about timing.",
    sourceRefs: ["ATA_HYPO","CLINICAL"], tags: ["caffeine"], kids: [{ underMonths: 144, action: "adapt", childName: "Taking the thyroid tablet with calcium or iron tablets or soy", rule: "Shown in a child's form under 144 months", sourceRefs: ["CLINICAL"] }]
  }
];

export const THY_HYPER: FoodItem[] = [
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Calcium for bones, which an overactive thyroid weakens.",
    howToEat: "Two to three servings a day.",
    sourceRefs: ["CLINICAL"], kids: [MILK_DRINK_KID], searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "ragi-and-sesame", emoji: "🌾", name: "Ragi and sesame", group: "grain", role: "main",
    why: "Calcium-rich plant foods.",
    howToEat: "Ragi roti or porridge; til in chutney.",
    sourceRefs: ["NIN_IFCT"], tags: ["seed"], kids: [SEEDS_KID], searchTerms: ["ragi","sesame"]
  },
  {
    id: "fruit-and-vegetables", emoji: "🥦", name: "Fruit and vegetables", group: "vegetable", role: "main",
    why: "Vitamins and fiber.",
    howToEat: "At every meal.",
    sourceRefs: ["WHO_HD"], searchTerms: ["vegetable"]
  },
  {
    id: "dals-and-whole-grains", emoji: "🫘", name: "Dals and whole grains", group: "protein", role: "main",
    why: "Energy and protein to stop weight loss.",
    howToEat: "Regular, filling meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal"]
  },
  {
    id: "eggs-or-fish", emoji: "🥚", name: "Eggs or fish", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish"]
  }
];

export const THY_HYPER_GOEASY: FoodItem[] = [
  {
    id: "kelp-seaweed-and-iodine-supplements", emoji: "💊", name: "Kelp, seaweed and iodine supplements", group: "herb",
    why: "Extra iodine can worsen an overactive thyroid.",
    howToEat: "Avoid; iodized salt in normal amounts is fine.",
    sourceRefs: ["ATA_IODINE"]
  },
  {
    id: "lots-of-tea-coffee-and-energy-drinks", emoji: "☕", name: "Lots of tea, coffee and energy drinks", group: "drink",
    why: "Caffeine adds to a fast heartbeat and tremor.",
    howToEat: "Cut down until treated.",
    sourceRefs: ["CLINICAL"], tags: ["caffeine"], kids: [{ underMonths: 144, action: "adapt", childName: "Energy drinks", rule: "Shown in a child's form under 144 months", sourceRefs: ["CLINICAL"] }]
  }
];

export const IMMUNE: FoodItem[] = [
  {
    id: "vegetables-and-fruit-of-many-colors", emoji: "🥦", name: "Vegetables and fruit of many colors (amla, guava, capsicum, greens)", group: "vegetable", role: "main",
    why: "Vitamin C and other nutrients the immune system uses.",
    howToEat: "At every meal.",
    sourceRefs: ["WHO_HD","CLINICAL"], kids: [RAW_VEG_KID], searchTerms: ["amla","guava","capsicum"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Protein to build immune cells.",
    howToEat: "Every day.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","legume"]
  },
  {
    id: "curd-or-buttermilk", emoji: "🥛", name: "Curd or buttermilk", group: "protein", role: "breakfast",
    why: "Protein and live cultures.",
    howToEat: "With meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["curd","buttermilk"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds (pumpkin seeds, sesame, peanuts)", group: "protein", role: "snack",
    why: "Zinc, which immune cells need.",
    howToEat: "A small handful.",
    sourceRefs: ["CLINICAL"], tags: ["nut","seed"], kids: [SEEDS_KID, { ...NUTS_KID, childName: "Nuts and seeds (pumpkin seeds, sesame, peanuts), ground or as a smooth paste" }], searchTerms: ["nut","seed","pumpkin","sesame"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Energy while the body fights illness.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["millet"]
  },
  {
    id: "eggs-fish-or-chicken-well-cooked", emoji: "🥚", name: "Eggs, fish or chicken, well cooked", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein, zinc and vitamin B12.",
    howToEat: "Well cooked, freshly made.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish","chicken"]
  }
];

export const IMMUNE_GOEASY: FoodItem[] = [
  {
    id: "ultra-processed-food-and-sweets", emoji: "🍬", name: "Ultra-processed food and sweets", group: "grain",
    why: "Displace the foods that support recovery.",
    howToEat: "Home-cooked food.",
    sourceRefs: ["WHO_HD"], tags: ["addedSugar"], kids: [{ ...SUGAR_KID, childHow: "No added sugar or sugary drinks before 2 years." }]
  },
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "Weakens the immune response.",
    howToEat: "Avoid while unwell.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "remedies-such-as-kadha-herbal-or-ayurvedic-pills", emoji: "💊", name: "Remedies such as kadha, herbal or ayurvedic pills taken in place of treatment", group: "herb",
    why: "Spices in cooking are fine, but they do not treat an infection.",
    howToEat: "Ask your doctor before any remedy.",
    sourceRefs: ["CLINICAL"], tags: ["herbal"]
  }
];

export const LOW_COUNT_GOEASY: FoodItem[] = [
  {
    id: "raw-unwashed-or-street-food-raw-sprouts-and", emoji: "⚠️", name: "Raw, unwashed or street food, raw sprouts and unboiled milk", group: "vegetable",
    why: "With a low white count, food infections are more likely.",
    howToEat: "Freshly cooked hot food, boiled milk, washed and peeled fruit.",
    sourceRefs: ["CLINICAL"]
  }
];

export const PLT_LOW: FoodItem[] = [
  {
    id: "plenty-of-fluids-water-ors-soups", emoji: "💧", name: "Plenty of fluids: water, ORS, soups", group: "drink", role: "drink",
    why: "In fever and dengue, staying hydrated is the main food step.",
    howToEat: "Small amounts often; more with fever.",
    sourceRefs: ["CLINICAL"], tags: ["fluidPush"], kids: [{ ...DRINK_KID, childName: "Small sips of water with meals, from 6 months", childHow: "With fever, offer breast milk or formula more often and ask the pediatrician about ORS." }], searchTerms: ["soup"]
  },
  {
    id: "green-leafy-vegetables-and-dals", emoji: "🥬", name: "Green leafy vegetables and dals", group: "vegetable", role: "main",
    why: "Folate, needed to make blood cells.",
    howToEat: "Daily.",
    sourceRefs: ["MLP_FOLATE"], tags: ["vitK"], warfarinNote: GREENS_WARF, searchTerms: ["dal"]
  },
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Vitamin B12 for blood-cell production.",
    howToEat: "Daily.",
    sourceRefs: ["MLP_B12"], kids: [MILK_DRINK_KID], searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "fresh-fruit-including-ripe-papaya-pomegranate", emoji: "🍎", name: "Fresh fruit, including ripe papaya, pomegranate and kiwi", group: "fruit", role: "snack",
    why: "Fluids and vitamins; the fruit itself is fine to eat.",
    howToEat: "Whole fruit.",
    sourceRefs: ["CLINICAL"], searchTerms: ["papaya","pomegranate","kiwi"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Vitamin B12 and protein.",
    howToEat: "Well cooked.",
    sourceRefs: ["MLP_B12"], searchTerms: ["egg"]
  }
];

export const PLT_LOW_GOEASY: FoodItem[] = [
  {
    id: "papaya-leaf-juice-or-extracts-and-other-herbal", emoji: "💊", name: "Papaya leaf juice or extracts and other herbal platelet remedies", group: "herb",
    why: "Not a food: evidence is from small trials with no proof of better recovery, and doses are not standard.",
    howToEat: "Ask your doctor; never in place of care.",
    sourceRefs: ["PAPAYA_SR"], tags: ["herbal"]
  },
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "Can lower platelets further.",
    howToEat: "Avoid.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "painkillers-such-as-aspirin-or-ibuprofen-without", emoji: "💊", name: "Painkillers such as aspirin or ibuprofen without asking", group: "herb",
    why: "They raise bleeding risk (not a food, but often taken with fever).",
    howToEat: "Ask your doctor what to take for fever.",
    sourceRefs: ["CLINICAL"]
  }
];

export const INR: FoodItem[] = [
  {
    id: "green-leafy-vegetables", emoji: "🥬", name: "Green leafy vegetables (palak, methi, sarson, cabbage) in a steady amount each week", group: "vegetable", role: "habit",
    why: "Vitamin K changes how warfarin works; the goal is the same amount every week, not none.",
    howToEat: "Keep a similar number of servings each week; do not suddenly add or stop greens.",
    sourceRefs: ["MLP_WARFARIN"]
  },
  {
    id: "dal-rice-roti-and-cooked-vegetables-as-usual", emoji: "🫘", name: "Dal, rice, roti and cooked vegetables as usual", group: "protein", role: "main",
    why: "A steady everyday diet keeps the INR steady.",
    howToEat: "Avoid crash diets or big changes.",
    sourceRefs: ["MLP_WARFARIN"], searchTerms: ["dal","rice","roti"]
  },
  {
    id: "fresh-fruit", emoji: "🍎", name: "Fresh fruit (apple, guava, papaya)", group: "fruit", role: "snack",
    why: "Everyday fruit; it does not change INR much.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["apple","guava","papaya"]
  },
  {
    id: "curd-and-milk", emoji: "🥛", name: "Curd and milk", group: "protein", role: "breakfast",
    why: "Everyday protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["curd","milk"]
  },
  {
    id: "eggs-fish-or-chicken", emoji: "🥚", name: "Eggs, fish or chicken", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Everyday protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg","fish","chicken"]
  }
];

export const INR_GOEASY: FoodItem[] = [
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "MedlinePlus: do not drink alcohol while taking warfarin.",
    howToEat: "Avoid.",
    sourceRefs: ["MLP_WARFARIN"]
  },
  {
    id: "sudden-big-changes-in-greens-green-tea-or", emoji: "☕", name: "Sudden big changes in greens, green tea or cranberry juice", group: "drink",
    why: "These can shift the INR.",
    howToEat: "Keep them steady.",
    sourceRefs: ["MLP_WARFARIN"], tags: ["caffeine"], kids: [{ underMonths: 144, action: "adapt", childName: "Sudden big changes in greens or cranberry juice", rule: "Shown in a child's form under 144 months", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "new-supplements-herbal-teas-fish-oil-turmeric", emoji: "💊", name: "New supplements, herbal teas, fish oil, turmeric, ginger or garlic pills", group: "herb",
    why: "Can change how warfarin works.",
    howToEat: "Ask before starting any.",
    sourceRefs: ["MLP_WARFARIN"], tags: ["herbal"]
  }
];

export const LUNG: FoodItem[] = [
  {
    id: "vegetables-and-fruit", emoji: "🥦", name: "Vegetables and fruit (amla, guava, greens)", group: "vegetable", role: "main",
    why: "Vitamins for the lungs and immune system.",
    howToEat: "At every meal.",
    sourceRefs: ["WHO_HD","CLINICAL"], searchTerms: ["amla","guava"]
  },
  {
    id: "dal-curd-and-paneer", emoji: "🫘", name: "Dal, curd and paneer", group: "protein", role: "main",
    why: "Protein to keep breathing muscles strong.",
    howToEat: "At each meal.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","curd","paneer"]
  },
  {
    id: "whole-grains-in-small-frequent-meals", emoji: "🌾", name: "Whole grains in small, frequent meals", group: "grain", role: "main",
    why: "Large meals press on the lungs and make breathing harder.",
    howToEat: "Five small meals instead of three large ones.",
    sourceRefs: ["CLINICAL"], searchTerms: ["grain"]
  },
  {
    id: "warm-water-and-soups", emoji: "💧", name: "Warm water and soups", group: "drink", role: "drink",
    why: "Fluids loosen mucus.",
    howToEat: "Through the day unless fluids are limited.",
    sourceRefs: ["CLINICAL"], kids: [{ ...DRINK_KID, childName: "Small sips of water with meals, from 6 months", childHow: "From 6 months, small sips with meals; breast milk or formula stays the main drink." }], searchTerms: ["soup"]
  },
  {
    id: "eggs-or-fish", emoji: "🥚", name: "Eggs or fish", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Easy protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish"]
  }
];

export const LUNG_GOEASY: FoodItem[] = [
  {
    id: "smoking-bidi-and-smoke-from-wood-or-coal-stoves", emoji: "🚭", name: "Smoking, bidi and smoke from wood or coal stoves", group: "herb",
    why: "Directly harms the lungs.",
    howToEat: "Stop; ventilate the kitchen.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "very-large-heavy-meals", emoji: "🍽️", name: "Very large, heavy meals", group: "grain",
    why: "Make breathlessness worse.",
    howToEat: "Small, frequent meals.",
    sourceRefs: ["CLINICAL"]
  }
];

export const HIGH_CA: FoodItem[] = [
  {
    id: "water-through-day", emoji: "💧", name: "Water through the day", group: "drink", role: "drink",
    why: "Enough fluid helps the kidneys clear calcium.",
    howToEat: "Unless your doctor limits fluids.",
    sourceRefs: ["CLINICAL"], tags: ["fluidPush"], kids: [{ ...DRINK_KID, childName: "Small sips of water with meals, from 6 months", childHow: "From 6 months, small sips with meals; breast milk or formula stays the main drink." }], searchTerms: ["water"]
  },
  {
    id: "vegetables-and-fruit", emoji: "🥦", name: "Vegetables and fruit", group: "vegetable", role: "main",
    why: "Everyday foods for the kidneys and bones.",
    howToEat: "At every meal.",
    sourceRefs: ["WHO_HD"], searchTerms: ["vegetable"]
  },
  {
    id: "dals-and-whole-grains", emoji: "🫘", name: "Dals and whole grains", group: "protein", role: "main",
    why: "Everyday staples.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal"]
  },
  {
    id: "milk-and-curd-in-normal-amounts", emoji: "🥛", name: "Milk and curd in normal amounts", group: "protein", role: "breakfast",
    why: "Do not cut dietary calcium on your own: the cause is usually a gland or a supplement, not food.",
    howToEat: "Usual one or two servings unless your doctor says otherwise.",
    sourceRefs: ["CLINICAL"], searchTerms: ["milk","curd"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Everyday protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  }
];

export const HIGH_CA_GOEASY: FoodItem[] = [
  {
    id: "calcium-and-vitamin-d-supplements-and-calcium", emoji: "💊", name: "Calcium and vitamin D supplements, and calcium antacids", group: "herb",
    why: "Too much vitamin D from supplements raises blood calcium.",
    howToEat: "Stop and ask your doctor.",
    sourceRefs: ["MLP_VITD","CLINICAL"]
  }
];

export const IRON_OVER: FoodItem[] = [
  {
    id: "vegetables-dals-and-whole-grains", emoji: "🥦", name: "Vegetables, dals and whole grains", group: "vegetable", role: "main",
    why: "Plant iron is absorbed less than meat iron.",
    howToEat: "Make these the base of meals.",
    sourceRefs: ["MLP_IRON"], searchTerms: ["dal"]
  },
  {
    id: "tea-with-meals-if-you-already-drink-tea", emoji: "☕", name: "Tea with meals, if you already drink tea", group: "drink", role: "drink",
    why: "Black tea binds iron in the meal; here that helps.",
    howToEat: "A cup with meals is fine for adults.",
    sourceRefs: ["MLP_IRON"], tags: ["caffeine"], kids: [{ ...TEA_KID, action: "hide" }]
  },
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Everyday protein low in iron.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "fresh-fruit", emoji: "🍎", name: "Fresh fruit", group: "fruit", role: "snack",
    why: "Everyday fruit; no need to avoid it.",
    howToEat: "Whole fruit, not with iron-rich meat meals in large amounts.",
    sourceRefs: ["CLINICAL"], searchTerms: ["fruit"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Protein with little absorbable iron.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  }
];

export const IRON_OVER_GOEASY: FoodItem[] = [
  {
    id: "iron-tablets-iron-tonics-and-iron-fortified", emoji: "💊", name: "Iron tablets, iron tonics and iron-fortified supplements", group: "herb",
    why: "With iron overload the treatment includes a low-iron diet and no iron supplements.",
    howToEat: "Stop unless your doctor says otherwise.",
    sourceRefs: ["MLP_IRON","MLP_HEMOCHROM"]
  },
  {
    id: "vitamin-c-supplements-with-meals", emoji: "💊", name: "Vitamin C supplements with meals", group: "herb",
    why: "Vitamin C raises iron absorption.",
    howToEat: "Skip the pills; fruit is fine.",
    sourceRefs: ["MLP_IRON","CLINICAL"]
  },
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "Worsens liver damage from iron.",
    howToEat: "Avoid.",
    sourceRefs: ["MLP_HEMOCHROM"]
  },
  {
    id: "red-meat-and-liver-in-large-amounts", emoji: "🍗", name: "Red meat and liver in large amounts", group: "protein", diet: "nonveg",
    why: "Heme iron is absorbed best.",
    howToEat: "Small portions, not often.",
    sourceRefs: ["MLP_IRON"], tags: ["liver"], limits: ["liver-small-portion","lean-meat-liver"]
  }
];

export const MALE: FoodItem[] = [
  {
    id: "vegetables-and-fruit-at-most-meals", emoji: "🥦", name: "Vegetables and fruit at most meals", group: "vegetable", role: "main",
    why: "A diet rich in plants is linked with better sperm quality in observational studies.",
    howToEat: "Half the plate; fruit as snacks.",
    sourceRefs: ["CLINICAL","WHO_HD"], searchTerms: ["vegetable"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets (bajra, ragi, whole wheat, brown rice)", group: "grain", role: "main",
    why: "In place of refined flour, as part of a healthy weight.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["millet","bajra","ragi","wheat"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Plant protein, folate and zinc.",
    howToEat: "A bowl a day.",
    sourceRefs: ["MLP_FOLATE"], searchTerms: ["dal","legume"]
  },
  {
    id: "nuts-handful", emoji: "🥜", name: "Walnuts, almonds and peanuts, a small handful", group: "protein", role: "snack",
    why: "In one trial, adding mixed nuts to the diet improved sperm count, vitality and motility.",
    howToEat: "About a small handful a day.",
    sourceRefs: ["CLINICAL"], kids: [{ ...NUTS_KID, childName: "Walnuts, almonds and peanuts, ground or as a smooth paste" }], searchTerms: ["walnut","almond","peanut"]
  },
  {
    id: "pumpkin-sunflower-and-flax-seeds", emoji: "🌱", name: "Pumpkin, sunflower and flax seeds", group: "protein", role: "snack",
    why: "Zinc and plant omega-3.",
    howToEat: "A spoon a day on salad, raita or dalia.",
    sourceRefs: ["CLINICAL"], searchTerms: ["pumpkin","sunflower","flax","seed"]
  },
  {
    id: "cooked-tomato-and-other-red-or-orange-vegetables", emoji: "🍅", name: "Cooked tomato and other red or orange vegetables", group: "vegetable", role: "main",
    why: "Lycopene and other antioxidants.",
    howToEat: "In sabzi and curry.",
    sourceRefs: ["CLINICAL"], searchTerms: ["tomato","orange"]
  },
  {
    id: "milk-and-curd", emoji: "🥛", name: "Milk and curd", group: "protein", role: "breakfast",
    why: "Protein, zinc and vitamin B12.",
    howToEat: "Daily.",
    sourceRefs: ["MLP_B12"], searchTerms: ["milk","curd"]
  },
  {
    id: "eggs-or-oily-fish", emoji: "🥚", name: "Eggs or oily fish (sardine, mackerel)", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Zinc, selenium and omega-3.",
    howToEat: "Eggs a few times a week; fish twice a week, not fried.",
    sourceRefs: ["MLP_B12","CLINICAL"], searchTerms: ["egg","fish","sardine","mackerel"]
  }
];

export const MALE_GOEASY: FoodItem[] = [
  {
    id: "smoking-and-tobacco", emoji: "🚭", name: "Smoking and tobacco", group: "herb",
    why: "EAU: counsel men to stop; smoking harms sperm.",
    howToEat: "Stop.",
    sourceRefs: ["EAU2025"]
  },
  {
    id: "heavy-alcohol", emoji: "🍺", name: "Heavy alcohol (more than 2 drinks a day)", group: "drink",
    why: "Heavy drinking lowers testosterone; EAU advises cutting high intake.",
    howToEat: "Keep well below 2 drinks a day, or stop.",
    sourceRefs: ["EAU2025"]
  },
  {
    id: "processed-meat-fried-food-and-sugary-drinks", emoji: "🍟", name: "Processed meat, fried food and sugary drinks", group: "protein", diet: "nonveg",
    why: "Linked with poorer semen quality and with weight gain; obesity harms sperm.",
    howToEat: "Rarely.",
    sourceRefs: ["EAU2025","CLINICAL"]
  },
  {
    id: "testosterone-or-bodybuilding-steroids", emoji: "💊", name: "Testosterone or bodybuilding steroids", group: "herb",
    why: "EAU: do not use testosterone in men wishing to be fathers; it stops sperm production.",
    howToEat: "Stop and tell your doctor.",
    sourceRefs: ["EAU2025"]
  },
  {
    id: "antioxidant-or-herbal-fertility-supplements", emoji: "💊", name: "Antioxidant or herbal fertility supplements bought on your own", group: "herb",
    why: "EAU does not recommend antioxidants routinely; herbs such as ashwagandha or kaunch beej are not foods.",
    howToEat: "Ask your doctor first.",
    sourceRefs: ["EAU2025"], tags: ["herbal"]
  }
];

export const FEMALE: FoodItem[] = [
  {
    id: "vegetables-and-fruit-at-every-meal", emoji: "🥦", name: "Vegetables and fruit at every meal", group: "vegetable", role: "main",
    why: "The base of a healthy pattern for hormones and weight.",
    howToEat: "Half the plate.",
    sourceRefs: ["WHO_HD","PCOS2023"], searchTerms: ["vegetable"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Steadier blood sugar, which matters in PCOS.",
    howToEat: "In place of maida and white bread.",
    sourceRefs: ["PCOS2023","ADA_SOC"], searchTerms: ["millet"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Protein, iron and folate.",
    howToEat: "Daily.",
    sourceRefs: ["MLP_FOLATE","MLP_IRON"], searchTerms: ["dal","legume"]
  },
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Calcium and protein.",
    howToEat: "Two to three servings a day.",
    sourceRefs: ["IJMR_DGI"], searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds, a small handful", group: "protein", role: "snack",
    why: "Good fats and minerals.",
    howToEat: "Unsalted.",
    sourceRefs: ["IJMR_DGI"], tags: ["nut"], kids: [NUTS_KID], searchTerms: ["nut","seed"]
  },
  {
    id: "eggs-or-fish", emoji: "🥚", name: "Eggs or fish", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein, iron and vitamin B12.",
    howToEat: "Usual portions.",
    sourceRefs: ["MLP_B12"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish"]
  }
];

export const FEMALE_GOEASY: FoodItem[] = [
  {
    id: "sugary-drinks-sweets-and-ultra-processed-snacks", emoji: "🥤", name: "Sugary drinks, sweets and ultra-processed snacks", group: "drink",
    why: "Weight gain worsens hormone problems such as PCOS.",
    howToEat: "Rarely.",
    sourceRefs: ["PCOS2023","WHO_HD"]
  },
  {
    id: "alcohol-and-smoking", emoji: "🍺", name: "Alcohol and smoking", group: "drink",
    why: "Harm fertility and pregnancy.",
    howToEat: "Avoid, especially when planning a pregnancy.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "herbal-hormone-or-fertility-products-bought-on", emoji: "💊", name: "Herbal hormone or fertility products bought on your own", group: "herb",
    why: "Not foods (shatavari, ashwagandha and others); they can affect hormones and medicines.",
    howToEat: "Ask your doctor first.",
    sourceRefs: ["CLINICAL"], tags: ["herbal"]
  }
];

export const BALANCED: FoodItem[] = [
  {
    id: "vegetables-and-fruit-at-least-400-g-a-day", emoji: "🥦", name: "Vegetables and fruit, at least 400 g a day", group: "vegetable", role: "main",
    why: "The base of a healthy diet.",
    howToEat: "Half the plate.",
    sourceRefs: ["WHO_HD","IJMR_DGI"], kids: [{ underMonths: 216, action: "adapt", childName: "Vegetables and fruit at every meal", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }], searchTerms: ["vegetable"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Fiber and energy.",
    howToEat: "In place of refined flour.",
    sourceRefs: ["WHO_HD"], searchTerms: ["millet"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Protein for vegetarians.",
    howToEat: "Daily.",
    sourceRefs: ["IJMR_DGI"], searchTerms: ["dal","legume"]
  },
  {
    id: "milk-and-curd", emoji: "🥛", name: "Milk and curd", group: "protein", role: "breakfast",
    why: "Protein and calcium.",
    howToEat: "Two to three servings a day.",
    sourceRefs: ["IJMR_DGI"], kids: [MILK_DRINK_KID], searchTerms: ["milk","curd"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds, a small handful", group: "protein", role: "snack",
    why: "Good fats.",
    howToEat: "About 35 g a day.",
    sourceRefs: ["IJMR_DGI"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "Nuts and seeds, ground or as a smooth paste" }, { underMonths: 216, action: "adapt", childHow: "Portions are set by the pediatrician.", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }], searchTerms: ["nut","seed"]
  },
  {
    id: "eggs-fish-or-chicken", emoji: "🥚", name: "Eggs, fish or chicken", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein, iron and vitamin B12.",
    howToEat: "Usual portions.",
    sourceRefs: ["IJMR_DGI"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish","chicken"]
  }
];

export const BALANCED_GOEASY: FoodItem[] = [
  {
    id: "salt-over-5-g-a-day-added-sugar-over-25-g-a-day", emoji: "🧂", name: "Salt over 5 g a day, added sugar over 25 g a day", group: "herb",
    why: "WHO and ICMR-NIN limits.",
    howToEat: "Cook with less; skip sweets most days.",
    sourceRefs: ["WHO_HD","IJMR_DGI"], tags: ["addedSugar"], kids: [{ underMonths: 216, action: "adapt", childName: "Added salt and added sugar", rule: "No adult amounts for a child: portions are set by the pediatrician", sourceRefs: ["CLINICAL"] }]
  },
  {
    id: "vanaspati-and-ultra-processed-foods", emoji: "🍟", name: "Vanaspati and ultra-processed foods", group: "protein",
    why: "Trans fat and hidden salt and sugar.",
    howToEat: "Home-cooked food.",
    sourceRefs: ["WHO_HD"]
  }
];

export const MUSCLE: FoodItem[] = [
  {
    id: "dals-chana-and-rajma", emoji: "🫘", name: "Dals, chana and rajma", group: "protein", role: "main",
    why: "Protein to keep muscles strong.",
    howToEat: "A bowl at each main meal.",
    sourceRefs: ["IJMR_DGI"], searchTerms: ["dal","chana","rajma"]
  },
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Protein.",
    howToEat: "Two to three servings a day.",
    sourceRefs: ["IJMR_DGI"], searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "soy-chunks-or-tofu", emoji: "🫘", name: "Soy chunks or tofu", group: "protein", role: "main",
    why: "Complete plant protein.",
    howToEat: "A few times a week.",
    sourceRefs: ["AHA2021"], searchTerms: ["soy","tofu"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds", group: "protein", role: "snack",
    why: "Protein and energy.",
    howToEat: "A small handful.",
    sourceRefs: ["IJMR_DGI"], tags: ["nut"], kids: [{ ...NUTS_KID, childName: "Nuts and seeds, ground or as a smooth paste" }], searchTerms: ["nut","seed"]
  },
  {
    id: "eggs-fish-or-chicken", emoji: "🥚", name: "Eggs, fish or chicken", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Easily used protein.",
    howToEat: "Usual portions.",
    sourceRefs: ["IJMR_DGI"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish","chicken"]
  }
];

export const MAGNESIUM: FoodItem[] = [
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds (almonds, peanuts, pumpkin and sesame seeds)", group: "protein", role: "snack",
    why: "Rich in magnesium.",
    howToEat: "A small handful a day.",
    sourceRefs: ["CLINICAL"], tags: ["nut","seed"], kids: [SEEDS_KID, { ...NUTS_KID, childName: "Nuts and seeds (almonds, peanuts, pumpkin and sesame seeds), ground or as a smooth paste" }], searchTerms: ["nut","seed","almond","peanut"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Magnesium is lost when grains are refined.",
    howToEat: "In place of maida.",
    sourceRefs: ["CLINICAL"], searchTerms: ["millet"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Magnesium with protein.",
    howToEat: "Daily.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","legume"]
  },
  {
    id: "green-leafy-vegetables", emoji: "🥬", name: "Green leafy vegetables", group: "vegetable", role: "main",
    why: "Magnesium.",
    howToEat: "Cooked daily.",
    sourceRefs: ["CLINICAL"], tags: ["vitK"], warfarinNote: GREENS_WARF, searchTerms: ["vegetable"]
  },
  {
    id: "banana", emoji: "🍌", name: "Banana", group: "fruit", role: "snack",
    why: "Some magnesium and potassium.",
    howToEat: "One a day.",
    sourceRefs: ["CLINICAL"], tags: ["kRich","kHigh"], ckdNote: K_CKD, searchTerms: ["banana"]
  }
];

export const ZINC: FoodItem[] = [
  {
    id: "pumpkin-and-sesame-seeds", emoji: "🌱", name: "Pumpkin and sesame seeds", group: "protein", role: "snack",
    why: "Among the richest plant sources of zinc.",
    howToEat: "A spoon a day.",
    sourceRefs: ["CLINICAL"], tags: ["seed"], kids: [SEEDS_KID], searchTerms: ["pumpkin","sesame","seed"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Zinc with protein.",
    howToEat: "Daily; soaking and sprouting improve absorption.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","legume"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Zinc.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], searchTerms: ["millet"]
  },
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Zinc and protein.",
    howToEat: "Daily.",
    sourceRefs: ["CLINICAL"], searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Zinc.",
    howToEat: "A few times a week.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  },
  {
    id: "chicken-fish-or-meat", emoji: "🍗", name: "Chicken, fish or meat", group: "protein", role: "main", diet: "nonveg",
    why: "The best-absorbed zinc.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], pregnancy: FISH_PREG, searchTerms: ["chicken","fish","meat"]
  }
];

export const VITA: FoodItem[] = [
  {
    id: "orange-and-yellow-vegetables-and-fruit", emoji: "🥕", name: "Orange and yellow vegetables and fruit (carrot, pumpkin, papaya, mango)", group: "vegetable", role: "main",
    why: "Beta-carotene, which the body turns into vitamin A.",
    howToEat: "Daily.",
    sourceRefs: ["CLINICAL"], searchTerms: ["orange","carrot","pumpkin","papaya"]
  },
  {
    id: "green-leafy-vegetables", emoji: "🥬", name: "Green leafy vegetables", group: "vegetable", role: "main",
    why: "Beta-carotene.",
    howToEat: "Cooked with a little oil.",
    sourceRefs: ["CLINICAL"], tags: ["vitK"], warfarinNote: GREENS_WARF, searchTerms: ["vegetable"]
  },
  {
    id: "milk-curd-and-ghee-in-small-amounts", emoji: "🥛", name: "Milk, curd and ghee in small amounts", group: "protein", role: "breakfast",
    why: "Vitamin A in dairy fat.",
    howToEat: "Daily.",
    sourceRefs: ["CLINICAL"], searchTerms: ["milk","curd","ghee"]
  },
  {
    id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", diet: "egg",
    why: "Vitamin A in the yolk.",
    howToEat: "A few times a week.",
    sourceRefs: ["CLINICAL"], searchTerms: ["egg"]
  },
  {
    id: "fish", emoji: "🐟", name: "Fish", group: "protein", role: "main", diet: "nonveg",
    why: "Vitamin A.",
    howToEat: "Twice a week.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["fish"]
  }
];

export const VITB: FoodItem[] = [
  {
    id: "whole-grains-millets-and-hand-pounded-or", emoji: "🌾", name: "Whole grains, millets and hand-pounded or parboiled rice", group: "grain", role: "main",
    why: "B vitamins (thiamine, B6) are lost when grains are polished.",
    howToEat: "In place of maida and polished rice.",
    sourceRefs: ["CLINICAL"], searchTerms: ["millet","rice"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Thiamine and B6.",
    howToEat: "Daily.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","legume"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds (peanuts, sunflower seeds)", group: "protein", role: "snack",
    why: "Thiamine and B6.",
    howToEat: "A small handful.",
    sourceRefs: ["CLINICAL"], tags: ["nut","seed"], kids: [SEEDS_KID, { ...NUTS_KID, childName: "Nuts and seeds (peanuts, sunflower seeds), ground or as a smooth paste" }], searchTerms: ["nut","seed","peanut","sunflower"]
  },
  {
    id: "banana-and-potato", emoji: "🍌", name: "Banana and potato", group: "fruit", role: "snack",
    why: "Vitamin B6.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], tags: ["kRich","kHigh"], ckdNote: K_CKD, searchTerms: ["banana","potato"]
  },
  {
    id: "eggs-fish-or-chicken", emoji: "🥚", name: "Eggs, fish or chicken", group: "protein", role: "breakfast", diet: "nonveg",
    why: "B6 and B12.",
    howToEat: "Usual portions.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish","chicken"]
  }
];

export const PANCREAS_LIGHT: FoodItem[] = [
  {
    id: "light-low-fat-meals-dal-khichdi-rice-roti-idli", emoji: "🍲", name: "Light, low-fat meals: dal khichdi, rice, roti, idli", group: "grain", role: "main",
    why: "Rest the pancreas while the cause is found.",
    howToEat: "Small regular meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["dal","khichdi","rice","roti"]
  },
  {
    id: "cooked-vegetables-with-little-oil", emoji: "🥦", name: "Cooked vegetables with little oil", group: "vegetable", role: "main",
    why: "Light and nourishing.",
    howToEat: "Steamed or lightly cooked.",
    sourceRefs: ["CLINICAL"], searchTerms: ["vegetable"]
  },
  {
    id: "fresh-fruit", emoji: "🍎", name: "Fresh fruit", group: "fruit", role: "snack",
    why: "Fluid and vitamins.",
    howToEat: "Whole fruit.",
    sourceRefs: ["CLINICAL"], searchTerms: ["fruit"]
  },
  {
    id: "curd-or-buttermilk", emoji: "🥛", name: "Curd or buttermilk (low fat)", group: "protein", role: "breakfast",
    why: "Easy protein.",
    howToEat: "With meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["curd","buttermilk"]
  },
  {
    id: "boiled-eggs-or-steamed-fish", emoji: "🥚", name: "Boiled eggs or steamed fish", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein with little fat.",
    howToEat: "Not fried.",
    sourceRefs: ["CLINICAL"], tags: ["fish"], pregnancy: FISH_PREG, searchTerms: ["egg","fish"]
  }
];

export const PANCREAS_GOEASY: FoodItem[] = [
  {
    id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
    why: "A main cause of pancreatitis.",
    howToEat: "Stop.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "fried-and-very-fatty-food", emoji: "🍟", name: "Fried and very fatty food", group: "protein",
    why: "Fat stimulates the pancreas.",
    howToEat: "Little oil.",
    sourceRefs: ["CLINICAL"]
  }
];

export const URINE: FoodItem[] = [
  {
    id: "water-through-day", emoji: "💧", name: "Water through the day", group: "drink", role: "drink",
    why: "Enough fluid keeps urine dilute and flushes the urinary tract.",
    howToEat: "Enough that urine is pale yellow, unless your doctor limits fluids.",
    sourceRefs: ["CLINICAL"], tags: ["fluidPush"], kids: [{ ...DRINK_KID, childName: "Small sips of water with meals, from 6 months", childHow: "From 6 months, small sips with meals; breast milk or formula stays the main drink." }], searchTerms: ["water"]
  },
  {
    id: "buttermilk-or-lemon-water-without-sugar", emoji: "🥛", name: "Buttermilk or lemon water without sugar", group: "drink", role: "drink",
    why: "Extra fluid.",
    howToEat: "One or two glasses a day.",
    sourceRefs: ["CLINICAL"], kids: [{ ...DRINK_KID, action: "hide" }], searchTerms: ["buttermilk","lemon"]
  },
  {
    id: "vegetables-and-fruit", emoji: "🥦", name: "Vegetables and fruit", group: "vegetable", role: "main",
    why: "Everyday foods for the kidneys.",
    howToEat: "At every meal.",
    sourceRefs: ["WHO_HD"], searchTerms: ["vegetable"]
  },
  {
    id: "curd", emoji: "🥛", name: "Curd", group: "protein", role: "breakfast",
    why: "Everyday protein.",
    howToEat: "With meals.",
    sourceRefs: ["CLINICAL"], searchTerms: ["curd"]
  }
];

export const URINE_GOEASY: FoodItem[] = [
  {
    id: "holding-urine-for-long", emoji: "🚽", name: "Holding urine for long", group: "herb",
    why: "Not a food, but it raises the risk of infection.",
    howToEat: "Pass urine regularly.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "sugary-drinks-and-alcohol-in-place-of-water", emoji: "🥤", name: "Sugary drinks and alcohol in place of water", group: "drink",
    why: "Not a substitute for water.",
    howToEat: "Water first.",
    sourceRefs: ["CLINICAL"], kids: [{ underMonths: 216, action: "adapt", childName: "Sugary drinks in place of water", rule: "Shown in a child's form under 18 years", sourceRefs: ["CLINICAL"] }]
  }
];

export const REPRO: FoodItem[] = [
  {
    id: "vegetables-and-fruit-at-every-meal", emoji: "🥦", name: "Vegetables and fruit at every meal", group: "vegetable", role: "main",
    why: "The base of a healthy eating pattern.",
    howToEat: "Half the plate.",
    sourceRefs: ["WHO_HD"], searchTerms: ["vegetable"]
  },
  {
    id: "whole-grains-and-millets", emoji: "🌾", name: "Whole grains and millets", group: "grain", role: "main",
    why: "Steady energy and fiber.",
    howToEat: "In place of maida and white bread.",
    sourceRefs: ["WHO_HD","ADA_SOC"], searchTerms: ["millet"]
  },
  {
    id: "dals-and-legumes", emoji: "🫘", name: "Dals and legumes", group: "protein", role: "main",
    why: "Protein, iron and folate.",
    howToEat: "Daily.",
    sourceRefs: ["MLP_FOLATE","MLP_IRON"], searchTerms: ["dal","legume"]
  },
  {
    id: "milk-curd-and-paneer", emoji: "🥛", name: "Milk, curd and paneer", group: "protein", role: "breakfast",
    why: "Calcium and protein.",
    howToEat: "Two to three servings a day.",
    sourceRefs: ["IJMR_DGI"], searchTerms: ["milk","curd","paneer"]
  },
  {
    id: "nuts-and-seeds", emoji: "🥜", name: "Nuts and seeds, a small handful", group: "protein", role: "snack",
    why: "Good fats and minerals.",
    howToEat: "Unsalted.",
    sourceRefs: ["IJMR_DGI"], tags: ["nut"], kids: [NUTS_KID], searchTerms: ["nut","seed"]
  },
  {
    id: "eggs-or-fish", emoji: "🥚", name: "Eggs or fish", group: "protein", role: "breakfast", diet: "nonveg",
    why: "Protein, iron and vitamin B12.",
    howToEat: "Usual portions.",
    sourceRefs: ["MLP_B12"], tags: ["fish"], kids: [FISH_KID], pregnancy: FISH_PREG, searchTerms: ["egg","fish"]
  }
];

export const REPRO_GOEASY: FoodItem[] = [
  {
    id: "sugary-drinks-sweets-and-ultra-processed-snacks", emoji: "🥤", name: "Sugary drinks, sweets and ultra-processed snacks", group: "drink",
    why: "Extra weight upsets hormones in men and women.",
    howToEat: "Rarely.",
    sourceRefs: ["WHO_HD","CLINICAL"]
  },
  {
    id: "alcohol-and-smoking", emoji: "🍺", name: "Alcohol and smoking", group: "drink",
    why: "They harm fertility in men and women.",
    howToEat: "Avoid, especially when planning a pregnancy.",
    sourceRefs: ["CLINICAL"]
  },
  {
    id: "herbal-hormone-or-fertility-products-bought-on", emoji: "💊", name: "Herbal hormone or fertility products bought on your own", group: "herb",
    why: "Not foods (shatavari, ashwagandha and others); they can affect hormones and medicines.",
    howToEat: "Ask your doctor first.",
    sourceRefs: ["CLINICAL"], tags: ["herbal"]
  }
];

/** The inline go-easy items of the evidence entries (data-entries.cjs GE), by their evidence name. */
export const GE = {
  ironNoTest: {
      id: "iron-tablets-or-iron-tonics-without-a-blood-test", emoji: "💊", name: "Iron tablets or iron tonics without a blood test", group: "herb",
      why: "This result is not iron deficiency; extra iron can build up, for example in thalassemia.",
      howToEat: "Only if a ferritin test shows low iron.",
      sourceRefs: ["CLINICAL"]
    },
  alcohol: {
      id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink",
      why: "Lowers folate and enlarges red cells; harms the liver.",
      howToEat: "Avoid or keep very low.",
      sourceRefs: ["CLINICAL"]
    },
  smoking: {
      id: "smoking-and-tobacco", emoji: "🚭", name: "Smoking and tobacco", group: "herb",
      why: "Raises hemoglobin and fibrinogen and harms the heart and lungs.",
      howToEat: "Stop.",
      sourceRefs: ["CLINICAL"]
    },
  saltySnacks: {
      id: "packaged-salty-snacks-pickles-and-papad", emoji: "🍟", name: "Packaged salty snacks, pickles and papad", group: "protein",
      why: "Extra salt makes thirst and dehydration worse.",
      howToEat: "Cut down; drink water.",
      sourceRefs: ["WHO_HD"]
    },
  sugaryNotWater: {
      id: "sugary-drinks-or-alcohol-in-place-of-water", emoji: "🥤", name: "Sugary drinks or alcohol in place of water", group: "drink",
      why: "They do not rehydrate as well as water.",
      howToEat: "Water first.",
      sourceRefs: ["ADA_SOC","CLINICAL"], kids: [{ underMonths: 216, action: "adapt", childName: "Sugary drinks in place of water", rule: "Shown in a child's form under 18 years", sourceRefs: ["CLINICAL"] }]
    },
  mulethi: {
      id: "liquorice", emoji: "🌿", name: "Liquorice (mulethi) in large amounts", group: "herb",
      why: "Can lower potassium and raise blood pressure.",
      howToEat: "Avoid as a regular remedy.",
      sourceRefs: ["CLINICAL"], tags: ["herbal"]
    },
  bakingSoda: {
      id: "baking-soda", emoji: "💊", name: "Baking soda (soda bicarbonate) as a home remedy, frequent antacids", group: "herb",
      why: "They add bicarbonate to the blood.",
      howToEat: "Avoid; ask your doctor about acidity.",
      sourceRefs: ["CLINICAL"]
    },
  phosAdditives: {
      id: "cola-processed-cheese-and-packaged-foods-with", emoji: "🥤", name: "Cola, processed cheese and packaged foods with phosphate additives", group: "drink",
      why: "Added phosphates are almost fully absorbed.",
      howToEat: "Fresh home-cooked food.",
      sourceRefs: ["CLINICAL"]
    },
  dairyNutsBeyond: {
      id: "large-amounts-of-milk-paneer-nuts-and-dals", emoji: "🥛", name: "Large amounts of milk, paneer, nuts and dals beyond your dietitian's portions", group: "protein",
      why: "These carry phosphorus.",
      howToEat: "Keep to the portions you are given.",
      sourceRefs: ["KDIGO2024","CLINICAL"], kids: [{ ...NUTS_KID, childName: "Large portions of milk, paneer and dals beyond the dietitian's plan" }]
    },
  phosAntacid: {
      id: "aluminum-or-magnesium-antacids-used-often", emoji: "💊", name: "Aluminum or magnesium antacids used often", group: "herb",
      why: "They bind phosphorus in the gut.",
      howToEat: "Ask your doctor before regular use.",
      sourceRefs: ["CLINICAL"]
    },
  cola: {
      id: "cola-and-other-phosphate-rich-soft-drinks", emoji: "🥤", name: "Cola and other phosphate-rich soft drinks", group: "drink",
      why: "Phosphate pulls against calcium balance.",
      howToEat: "Water or buttermilk instead.",
      sourceRefs: ["CLINICAL"]
    },
  b12Pills: {
      id: "b12-tablets-or-injections-beyond-what-was", emoji: "💊", name: "B12 tablets or injections beyond what was prescribed", group: "herb",
      why: "The usual reason for a high B12.",
      howToEat: "Ask your doctor whether to stop.",
      sourceRefs: ["CLINICAL"]
    },
  folicPills: {
      id: "folic-acid-tablets-above-the-prescribed-dose", emoji: "💊", name: "Folic acid tablets above the prescribed dose", group: "herb",
      why: "High folic acid can hide a low B12.",
      howToEat: "Take only the dose your doctor prescribed.",
      sourceRefs: ["MLP_FOLATE"]
    },
  overcookGreens: {
      id: "overcooking-greens-for-a-long-time", emoji: "🍳", name: "Overcooking greens for a long time", group: "vegetable",
      why: "Long boiling destroys folate.",
      howToEat: "Cook lightly.",
      sourceRefs: ["CLINICAL"]
    },
  suppGeneric: {
      id: "vitamin-or-mineral-supplements-taken-without-a", emoji: "💊", name: "Vitamin or mineral supplements taken without a test", group: "herb",
      why: "Supplements are the usual cause of a high vitamin or mineral level.",
      howToEat: "Show your doctor every supplement you take.",
      sourceRefs: ["MLP_VITD","CLINICAL"]
    },
  magAntacid: {
      id: "magnesium-antacids-laxatives-and-supplements", emoji: "💊", name: "Magnesium antacids, laxatives and supplements", group: "herb",
      why: "The usual cause of a high magnesium, especially with weak kidneys.",
      howToEat: "Stop and ask your doctor.",
      sourceRefs: ["CLINICAL"]
    },
  fishOilEtc: {
      id: "new-supplements-such-as-fish-oil-turmeric-ginger", emoji: "💊", name: "New supplements such as fish oil, turmeric, ginger or ginkgo pills", group: "herb",
      why: "Some affect bleeding.",
      howToEat: "Ask before taking.",
      sourceRefs: ["CLINICAL"], tags: ["herbal"]
    },
  heavyExercise: {
      id: "very-hard-exercise-in-the-2-days-before-the-test", emoji: "🏋️", name: "Very hard exercise in the 2 days before the test", group: "herb",
      why: "Raises muscle enzymes such as CK.",
      howToEat: "Rest before a repeat test.",
      sourceRefs: ["CLINICAL"]
    },
  heparinNote: {
      id: "herbal-blood-thinners", emoji: "💊", name: "Herbal blood thinners (high-dose garlic, ginger, ginkgo pills)", group: "herb",
      why: "Can add to bleeding risk.",
      howToEat: "Ask your doctor.",
      sourceRefs: ["CLINICAL"], tags: ["herbal"]
    }
} satisfies Record<string, FoodItem>;

/* ── baby feeding (moved here unchanged from nutrition-kb.ts; nutrition-kb re-exports them) ── */
export const FIRST_FOODS_NOTE =
  "From 6 months, keep breastfeeding and add soft, mashed, iron-rich foods several times a day; no added salt, sugar or honey before 1 year (WHO).";
export const CHOKING_NOTE =
  "For a child under 5, give nuts only ground or as a smooth paste, and cut grapes and other round foods small: whole nuts can cause choking (AAP).";
export const CHILD_PORTION_NOTE = "For a child, portions and any supplement are set by the pediatrician.";

/** Under 6 months: breast milk or infant formula only (WHO). */
export const MILK_ONLY: NutritionEntry = {
  eat: [
    { id: "breast-milk-or-formula", emoji: "🍼", name: "Breast milk or infant formula only", group: "drink", role: "drink", why: "all the food and drink a baby needs for the first 6 months", sourceRefs: ["WHO"] }
  ],
  goEasy: [
    { id: "honey", emoji: "🍯", name: "Honey, in any amount", group: "drink", why: "never before 1 year: it can cause infant botulism", sourceRefs: ["AAP"] },
    { id: "water-juice-or-other-drinks", emoji: "💧", name: "Water, juice or other drinks", group: "drink", why: "not needed under 6 months, and they take the place of milk", sourceRefs: ["WHO"] },
    { id: "cow-s-milk-as-a-drink", emoji: "🥛", name: "Cow's milk as a drink", group: "drink", why: "not suitable as the main drink before 1 year", sourceRefs: ["WHO"] }
  ],
  note:
    "Under 6 months a baby needs only breast milk or infant formula (WHO). Food is not used to correct a lab value at this age: the pediatrician decides the next step."
};

/** 6 to 11 months: first foods alongside breast milk (WHO 2023 complementary feeding). */
export const FIRST_FOODS: NutritionEntry = {
  eat: [
    { id: "breast-milk-main-drink", emoji: "🤱", name: "Breast milk, still the main drink", group: "drink", role: "drink", why: "keep breastfeeding alongside first foods", sourceRefs: ["WHO"] },
    { id: "mashed-dal-and-legumes", emoji: "🫛", name: "Mashed dal and legumes", group: "protein", role: "main", why: "iron and protein in a soft texture", sourceRefs: ["WHO"], searchTerms: ["dal", "legume"] },
    { id: "soft-cereal-porridge", emoji: "🥣", name: "Soft cereal porridge (ragi, rice, oats)", group: "grain", role: "breakfast", why: "energy in a texture a baby can manage", sourceRefs: ["WHO", "ICMR-NIN"], searchTerms: ["ragi", "rice", "oats"] },
    { id: "mashed-vegetables-and-fruit", emoji: "🥕", name: "Mashed vegetables and fruit", group: "vegetable", role: "main", why: "vitamins and new tastes every day", sourceRefs: ["WHO"], searchTerms: ["vegetable", "fruit"] },
    { id: "well-cooked-mashed-egg", emoji: "🥚", name: "Well-cooked mashed egg", group: "protein", role: "breakfast", why: "iron, protein and choline", sourceRefs: ["WHO"], diet: "egg", searchTerms: ["egg"] },
    {
      id: "finely-minced-meat-or-fish", emoji: "🍗", name: "Finely minced meat or fish, well cooked", group: "protein", role: "main", why: "the best-absorbed iron", sourceRefs: ["WHO"], diet: "nonveg",
      tags: ["ironBoost", "fish"], searchTerms: ["meat", "fish"]
    }
  ],
  goEasy: [
    { id: "honey", emoji: "🍯", name: "Honey", group: "drink", why: "never before 1 year: it can cause infant botulism", sourceRefs: ["AAP"] },
    { id: "added-salt-and-sugar", emoji: "🧂", name: "Added salt and sugar", group: "vegetable", why: "not needed before 1 year", sourceRefs: ["WHO"] },
    { id: "juice-and-sugary-drinks", emoji: "🥤", name: "Juice and sugary drinks", group: "drink", why: "they fill a small stomach without nutrition", sourceRefs: ["WHO"] },
    { id: "whole-nuts-and-hard-round-foods", emoji: "🥜", name: "Whole nuts and hard round foods", group: "protein", why: "a choking risk: give nuts ground or as a smooth paste", sourceRefs: ["AAP"] }
  ],
  note: FIRST_FOODS_NOTE
};

/* ── fertility (moved here unchanged from nutrition-kb.ts; the semen entries still use it) ──
 * Food patterns with evidence for semen quality: a Mediterranean-style diet is linked with
 * better sperm counts and motility; processed meat, trans fats, sugary drinks, alcohol, smoking
 * and heat to the testes with worse ones; zinc and selenium are needed to make sperm. Herbal
 * preparations are not foods: they appear only in a note, as something to raise with a doctor,
 * never as a meal and never with a dose. */
export const FERTILITY_HERB_NOTE =
  "Herbal preparations such as ashwagandha, shatavari, kaunch beej (Mucuna, which contains L-DOPA) and safed musli are not foods and are not part of this plan: talk to your doctor before taking any of them.";

/** The note every semen result shares, shown once per body system (DESIGN 4.2: MALE_NOTE, then the herb note). */
export const SEMEN_SHARED_NOTE =
  "Sperm take about 3 months to form, so changes show on a repeat test after about 3 months. EAU recommends counseling on weight, activity, smoking and alcohol; the links between foods and sperm come from observational studies and small trials. " +
  FERTILITY_HERB_NOTE;

const FERTILITY_PATTERN_EAT: FoodItem[] = [
  { id: "vegetables-and-fruit-at-most-meals", emoji: "🥗", name: "Vegetables and fruit at most meals", group: "vegetable", role: "main", why: "the base of a Mediterranean-style pattern, which is linked with better sperm quality", sourceRefs: ["HARVARD", "NIH"] },
  { id: "whole-grains", emoji: "🌾", name: "Whole grains (millets, brown rice, whole wheat)", group: "grain", role: "main", why: "fiber and B vitamins in place of refined flour", sourceRefs: ["HARVARD"] },
  { id: "legumes-and-dals", emoji: "🫘", name: "Legumes and dals", group: "protein", role: "main", why: "plant protein, folate and zinc", sourceRefs: ["ICMR-NIN"] },
  { id: "nuts-handful", emoji: "🌰", name: "Walnuts and mixed nuts (a small handful a day)", group: "protein", role: "snack", tags: ["nut"], why: "in trials, adding nuts to the usual diet improved sperm count, vitality and motility", sourceRefs: ["NIH"] },
  { id: "oily-fish-twice-a-week", emoji: "🐟", name: "Oily fish twice a week (sardine, mackerel, salmon)", group: "protein", role: "main", tags: ["fish"], why: "omega-3 DHA is part of the sperm cell membrane", sourceRefs: ["HARVARD", "NIH"], diet: "nonveg" },
  { id: "flax-and-chia-seeds", emoji: "🌱", name: "Flax and chia seeds", group: "protein", role: "snack", tags: ["seed"], why: "plant omega-3 for vegetarians", sourceRefs: ["HARVARD"] },
  { id: "dark-leafy-greens", emoji: "🥬", name: "Dark leafy greens", group: "vegetable", role: "main", tags: ["vitK"], why: "folate, which sperm production needs", sourceRefs: ["ICMR-NIN", "NIH"] },
  { id: "tomato-cooked", emoji: "🍅", name: "Tomato, cooked", group: "vegetable", role: "main", why: "lycopene, an antioxidant studied for semen quality", sourceRefs: ["HARVARD", "NIH"] }
];

const FERTILITY_PATTERN_LIMIT: FoodItem[] = [
  { id: "processed-and-red-meat", emoji: "🌭", name: "Processed and red meat (sausage, salami, bacon)", group: "protein", why: "processed meat is linked with lower sperm quality", sourceRefs: ["HARVARD"], diet: "nonveg" },
  { id: "trans-fats-and-deep-fried-food", emoji: "🍟", name: "Trans fats and deep-fried food", group: "protein", why: "trans fat tracks with lower sperm count", sourceRefs: ["HARVARD"] },
  { id: "sugary-drinks", emoji: "🥤", name: "Sugary drinks", group: "drink", tags: ["addedSugar"], why: "linked with poorer sperm motility", sourceRefs: ["HARVARD"] },
  { id: "alcohol", emoji: "🍺", name: "Alcohol", group: "drink", why: "lowers testosterone and sperm quality", sourceRefs: ["WHO"] },
  { id: "smoking-and-tobacco", emoji: "🚭", name: "Smoking and tobacco", group: "herb", why: "lowers sperm count, motility and normal forms", sourceRefs: ["WHO"] }
];

/** Male fertility (semen analysis): the pattern above plus zinc and selenium food sources. */
export const MALE_FERTILITY: NutritionEntry = {
  eat: [
    ...FERTILITY_PATTERN_EAT,
    { id: "pumpkin-and-sesame-seeds", emoji: "🎃", name: "Pumpkin and sesame seeds", group: "protein", role: "snack", tags: ["seed"], why: "among the richest plant sources of zinc, which is needed to make sperm", sourceRefs: ["NIH"] },
    { id: "milk-and-curd-low-fat", emoji: "🥛", name: "Milk and curd (low fat)", group: "protein", role: "breakfast", tags: ["pRich"], why: "zinc, protein and vitamin B12", sourceRefs: ["ICMR-NIN"] },
    { id: "eggs", emoji: "🥚", name: "Eggs", group: "protein", role: "breakfast", why: "zinc, selenium and vitamin D", sourceRefs: ["NIH"], diet: "egg" },
    { id: "mushrooms-and-sunflower-seeds", emoji: "🍄", name: "Mushrooms and sunflower seeds", group: "vegetable", role: "main", why: "selenium, which protects sperm from oxidative damage", sourceRefs: ["NIH"] },
    { id: "citrus-and-amla", emoji: "🍊", name: "Citrus and amla", group: "fruit", role: "snack", why: "vitamin C protects sperm DNA from oxidative damage", sourceRefs: ["ICMR-NIN", "NIH"] }
  ],
  goEasy: [
    ...FERTILITY_PATTERN_LIMIT,
    { id: "heat-to-the-testes", emoji: "🔥", name: "Heat to the testes (hot tubs, laptop on the lap, tight underwear)", group: "herb", why: "the testes work best a little cooler than the body", sourceRefs: ["WHO"] }
  ],
  note:
    "Aim for a healthy weight and regular activity. Sperm take about 3 months to mature, so a repeat test after about 3 months shows the effect of a change. " +
    FERTILITY_HERB_NOTE
};

/* ── everyday foods of each body system (DESIGN 4.3): the top-up and the plan for an organ with
 * no out-of-range result. The reproductive system follows the sex on the report. ── */

/** The body system in plain words, for "Everyday foods for your <system>". */
export const ORGAN_SYSTEM_NAME: Record<string, string> = {
  liver: "liver",
  kidney: "kidneys",
  heart: "heart",
  pancreas: "blood sugar",
  thyroid: "thyroid",
  blood: "blood",
  lungs: "lungs",
  bone: "bones",
  immune: "immune system",
  brain: "brain and nerves",
  reproductive: "reproductive system"
};

const BALANCED_SUPPORT: NutritionEntry = { eat: BALANCED, goEasy: BALANCED_GOEASY };
const MALE_SUPPORT: NutritionEntry = { eat: MALE, goEasy: MALE_GOEASY };
const FEMALE_SUPPORT: NutritionEntry = { eat: FEMALE, goEasy: FEMALE_GOEASY };

export const ORGAN_SUPPORT: Record<string, NutritionEntry> = {
  liver: { eat: LIVER_LIGHT, goEasy: LIVER_LIGHT_GOEASY },
  kidney: { eat: KIDNEY, goEasy: KIDNEY_GOEASY },
  heart: { eat: HEART, goEasy: HEART_GOEASY },
  pancreas: { eat: SUGAR, goEasy: SUGAR_GOEASY },
  thyroid: BALANCED_SUPPORT,
  blood: BALANCED_SUPPORT,
  lungs: { eat: LUNG, goEasy: LUNG_GOEASY },
  bone: { eat: CALCIUM, goEasy: [] },
  immune: { eat: IMMUNE, goEasy: IMMUNE_GOEASY },
  brain: BALANCED_SUPPORT,
  reproductive: { eat: REPRO, goEasy: REPRO_GOEASY }
};

/**
 * The everyday foods of a body system for this report: MALE for a man (or a semen analysis with no
 * sex printed), FEMALE for a woman, REPRO when the sex is not known. An unknown organ gets BALANCED.
 */
export function organSupportFor(organSlug: string | null | undefined, sex: "M" | "F" | null | undefined): NutritionEntry {
  if (organSlug === "reproductive") return sex === "M" ? MALE_SUPPORT : sex === "F" ? FEMALE_SUPPORT : ORGAN_SUPPORT.reproductive;
  return (organSlug ? ORGAN_SUPPORT[organSlug] : undefined) ?? BALANCED_SUPPORT;
}

/** Shown in place of plain water when the kidneys are weak or the heart is failing (step 9). */
export const WATER_AS_ADVISED: FoodItem = KIDNEY.find((f) => f.id === "water-as-your-doctor-advises") ?? KIDNEY[0];

/** The last resort of step 14: never a blank food list. */
export const HOME_COOKED: FoodItem = {
  id: "home-cooked-meals",
  emoji: "🍲",
  name: "Home-cooked meals your doctor or dietitian approves",
  group: "grain",
  role: "main",
  why: "No food on this app's list fits every limit on your report.",
  howToEat: "Ask your dietitian to plan meals around your results.",
  sourceRefs: ["CLINICAL"]
};
