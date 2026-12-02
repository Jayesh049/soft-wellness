// Food bundles for the evidence:diet audit. Each food: name, diet (veg = plant or dairy,
// egg, nonveg), why (plain words), how, source ids, and optional child, pregnancy, CKD
// and warfarin notes. Child rules use months.
const NUTS_KID = { under: 60, rule: "Give nuts only ground or as a smooth paste before 5 years (whole nuts are a choking risk)", source: ["AAP_HONEY_NUTS", "AAP_SOLIDS"] };
const SEEDS_KID = { under: 12, rule: "Before 1 year, grind seeds into food; never whole", source: ["AAP_SOLIDS"] };
const RAW_VEG_KID = { under: 12, rule: "Before 1 year, cook vegetables soft and mash them; no raw pieces", source: ["AAP_SOLIDS"] };
const DRINK_KID = { under: 12, rule: "Not before 1 year: under 6 months breast milk or formula only; from 6 months small sips of water with meals, no juice or coconut water", source: ["WHO_IYCF", "AAP_SOLIDS", "WHO_CF2023"] };
const SALT_KID = { under: 12, rule: "No added salt before 1 year", source: ["WHO_HD"] };
const SUGAR_KID = { under: 24, rule: "No added sugar or sugary drinks for children under 2", source: ["WHO_HD", "WHO_CF2023"] };
const FISH_KID = { under: 144, rule: "Children: 2 small servings a week of low-mercury fish (sardine, salmon, pomfret); never shark, swordfish or king mackerel", source: ["FDA_FISH"] };
const TEA_KID = { under: 144, rule: "No tea or coffee for children (app rule: under 12 years)", source: ["CLINICAL"] };
const GRAPE_KID = { under: 60, rule: "Cut grapes and other round fruit into small pieces before 5 years", source: ["AAP_SOLIDS"] };
const MILK_DRINK_KID = { under: 12, rule: "Before 1 year, cow's milk is not the main drink; curd and milk in cooking are fine", source: ["CLINICAL"] };

const FISH_PREG = "In pregnancy or breastfeeding: 2 to 3 servings a week of low-mercury fish; avoid shark, swordfish, king mackerel, marlin, bigeye tuna (FDA_FISH).";
const LIVER_PREG = "Avoid liver and liver products in pregnancy (very high vitamin A) (CLINICAL).";
const GREENS_WARF = "If you take warfarin, keep the amount of leafy greens steady from week to week instead of suddenly eating more or less (MLP_WARFARIN).";
const K_CKD = "If your kidneys are weak (low eGFR) or your potassium is high, ask your doctor or dietitian about this food first (KDIGO2024 PP 3.3.2, 3.11.5.2).";
const P_CKD = "If your kidneys are weak (low eGFR), ask your dietitian about portions: dairy, nuts and dals carry phosphorus (KDIGO2024 PP 3.3.2).";
const PROT_CKD = "With kidney disease (CKD G3 to G5), adults keep protein near 0.8 g per kg body weight a day; do not go above 1.3 g per kg; children are not restricted (KDIGO2024 Rec 3.3.1.1, PP 3.3.1.1, PP 3.3.1.4).";

const f = (name, diet, why, how, source, extra = {}) => ({ name, diet, veg: diet === "veg", why, how, source, ...extra });

const B = {};

B.IRON = [
  f("Green leafy vegetables (palak, methi, chaulai, drumstick leaves)", "veg", "Plant iron and folate, which the body uses to make red blood cells.", "Cook lightly in dal or sabzi on most days; add lemon or amla at the same meal so more iron is absorbed.", ["MLP_IRON"], { warfarin: GREENS_WARF, kids: [RAW_VEG_KID] }),
  f("Dals and legumes (rajma, chana, masoor, soy)", "veg", "Plant iron with protein.", "A bowl of dal or chana every day; soak and cook well.", ["MLP_IRON", "IJMR_DGI"]),
  f("Millets and whole grains (bajra, ragi, whole wheat, oats)", "veg", "Whole grains and millet carry more iron than polished rice or maida.", "Bajra or ragi roti or porridge in place of maida.", ["MLP_IRON"]),
  f("Amla, guava, orange or lemon with the meal", "veg", "Vitamin C at the same meal helps the body absorb the iron in plant foods.", "Eat the fruit with lunch or dinner, or squeeze lemon over dal and greens.", ["MLP_IRON"]),
  f("Raisins, almonds and sesame seeds", "veg", "Small extra amounts of plant iron.", "A few raisins or a small handful of nuts and seeds a day.", ["MLP_IRON"], { kids: [NUTS_KID, SEEDS_KID] }),
  f("Eggs", "egg", "Iron (mostly in the yolk) and protein.", "Boiled or as bhurji a few times a week.", ["MLP_IRON"]),
  f("Chicken, fish or lean meat", "nonveg", "Heme iron, the form the body absorbs best; it also helps absorb plant iron eaten at the same meal.", "Small, well-cooked portions a few times a week.", ["MLP_IRON"], { pregnancy: LIVER_PREG + " " + FISH_PREG, kids: [FISH_KID] })
];
B.IRON_GOEASY = [
  f("Tea or coffee with meals", "veg", "Tea binds iron and lowers how much the body absorbs.", "Keep tea and coffee at least an hour away from meals.", ["MLP_IRON", "NIN_TEA"], { kids: [TEA_KID] })
];

B.B12 = [
  f("Milk", "veg", "Natural vitamin B12 for vegetarians.", "Two to three cups of milk or milk foods spread across the day.", ["MLP_B12", "IJMR_DGI"], { kids: [MILK_DRINK_KID] }),
  f("Curd, buttermilk (chaas) or lassi without sugar", "veg", "Vitamin B12 and protein that fit every meal.", "A bowl of curd or a glass of chaas with lunch or dinner.", ["MLP_B12"]),
  f("Paneer and cheese", "veg", "More vitamin B12 and protein.", "In sabzi or as a snack in modest portions.", ["MLP_B12"]),
  f("B12-fortified foods (fortified cereal, fortified milk, nutritional yeast labelled with B12)", "veg", "Plant foods have no vitamin B12 unless it is added.", "Check the label for vitamin B12 and follow the serving size.", ["MLP_B12"]),
  f("Eggs", "egg", "Vitamin B12 and protein.", "Boiled or as bhurji a few times a week.", ["MLP_B12"]),
  f("Fish", "nonveg", "Rich in vitamin B12.", "Steamed, grilled or in curry, not deep-fried.", ["MLP_B12"], { pregnancy: FISH_PREG, kids: [FISH_KID] }),
  f("Chicken or meat", "nonveg", "Vitamin B12 and protein.", "Small, well-cooked portions.", ["MLP_B12"])
];

B.FOLATE = [
  f("Green leafy vegetables (palak, methi, sarson, chaulai)", "veg", "Folate, which the body needs to make new cells, including blood cells and sperm.", "Cook lightly; long boiling loses folate.", ["MLP_FOLATE"], { warfarin: GREENS_WARF, kids: [RAW_VEG_KID] }),
  f("Dals, chana, rajma and other legumes", "veg", "Folate with protein and fibre.", "A bowl every day.", ["MLP_FOLATE"]),
  f("Orange, mosambi and other citrus fruit", "veg", "Folate and vitamin C.", "Whole fruit, not juice.", ["MLP_FOLATE", "ADA_SOC"]),
  f("Folic-acid fortified atta, cereal or rice (check the label)", "veg", "Added folic acid.", "Check the label; use in place of unfortified flour.", ["MLP_FOLATE"])
];

B.VITD = [
  f("Vitamin D fortified milk or curd (check the label)", "veg", "Few foods have vitamin D naturally; fortified milk is a reliable source.", "Check the label for vitamin D; two cups a day.", ["MLP_VITD"], { kids: [MILK_DRINK_KID] }),
  f("Mushrooms exposed to sunlight or UV light", "veg", "Mushrooms make vitamin D when exposed to UV light.", "Keep store mushrooms in the sun for a while before cooking, or buy UV-treated ones.", ["MLP_VITD"]),
  f("Cheese and paneer", "veg", "Small amounts of vitamin D with calcium.", "Modest portions in meals.", ["MLP_VITD"]),
  f("Egg yolk", "egg", "Small amounts of vitamin D.", "Whole eggs a few times a week.", ["MLP_VITD"]),
  f("Fatty fish (mackerel or bangda, sardine or mathi, salmon)", "nonveg", "The richest food source of vitamin D.", "Grilled, baked or in curry twice a week.", ["MLP_VITD"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];

B.CALCIUM = [
  f("Milk, curd and buttermilk", "veg", "The main calcium source in an Indian diet.", "Two to three servings a day.", ["IJMR_DGI", "MLP_VITD"], { kids: [MILK_DRINK_KID] }),
  f("Paneer and cheese", "veg", "Calcium and protein.", "Modest portions in sabzi or snacks.", ["IJMR_DGI"]),
  f("Ragi (finger millet)", "veg", "One of the richest grain sources of calcium.", "Ragi roti, dosa or porridge a few times a week.", ["NIN_IFCT"]),
  f("Sesame seeds (til)", "veg", "Very rich in calcium.", "A spoon of roasted til in chutney or on sabzi; grind for young children.", ["NIN_IFCT"], { kids: [SEEDS_KID] }),
  f("Green leafy vegetables (drumstick leaves, methi, chaulai)", "veg", "Calcium plus other minerals.", "Cooked in dal or sabzi.", ["NIN_IFCT"], { warfarin: GREENS_WARF, kids: [RAW_VEG_KID] }),
  f("Small fish eaten with bones (sardine or mathi)", "nonveg", "Calcium from the soft bones, plus vitamin D.", "Curried or grilled, eaten whole.", ["MLP_VITD"], { kids: [FISH_KID] })
];

B.LIPID = [
  f("Oats, barley and whole grains (jowar, bajra, whole wheat)", "veg", "Soluble fibre helps lower LDL; whole grains in place of refined flour.", "Oats or dalia for breakfast; whole-grain roti in place of maida.", ["AHA2021", "NHLBI_DASH"]),
  f("Dals, chana, rajma and soy", "veg", "Plant protein in place of fatty meat.", "A bowl of dal or chana every day.", ["AHA2021", "NHLBI_DASH"]),
  f("Vegetables and fruit, at least 400 g a day", "veg", "Fibre and potassium with no saturated fat.", "Half the plate vegetables; whole fruit as snacks.", ["WHO_HD", "AHA2021"]),
  f("Nuts (almonds, walnuts, peanuts), a small handful", "veg", "Unsaturated fats and fibre.", "A small unsalted handful a day, not fried or salted.", ["AHA2021", "NHLBI_DASH"], { kids: [NUTS_KID] }),
  f("Mustard, groundnut, rice bran or other liquid plant oils, in small amounts", "veg", "Unsaturated fat in place of ghee, butter, vanaspati, coconut and palm oil.", "Measure oil; about 25 to 30 g a day in total for the family member.", ["AHA2021", "WHO_HD", "IJMR_DGI"]),
  f("Low-fat milk and curd", "veg", "Protein and calcium with less saturated fat.", "Toned or double-toned milk and curd.", ["NHLBI_DASH", "AHA2021"]),
  f("Fish twice a week, not fried", "nonveg", "Fish in place of red and processed meat.", "Grilled, steamed or in curry.", ["AHA2021"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.LIPID_GOEASY = [
  f("Vanaspati and fried or bakery snacks", "veg", "Trans fat raises LDL; WHO says avoid industrial trans fat.", "Avoid; read labels for hydrogenated fat.", ["WHO_HD", "AHA2021"]),
  f("Ghee, butter, cream, coconut and palm oil", "veg", "Saturated fat raises LDL; keep under 10 percent of energy.", "Use small amounts only.", ["WHO_HD", "AHA2021"]),
  f("Processed meat (sausage, salami, bacon)", "nonveg", "Most strongly linked with heart disease.", "Avoid.", ["AHA2021"]),
  f("Sweets and sugary drinks", "veg", "Added sugar raises triglycerides and weight.", "Keep for rare occasions.", ["AHA2021", "WHO_HD"], { kids: [SUGAR_KID] })
];

B.TG = [
  f("Whole grains and millets in place of white rice and maida", "veg", "Refined starch and sugar push triglycerides up; whole grains less so.", "Measured portions of roti, brown rice, jowar or bajra.", ["ADA_SOC", "AHA2021"]),
  f("Dals, chana and rajma", "veg", "Protein and fibre that keep meals steady.", "A bowl at lunch and dinner.", ["ADA_SOC", "AHA2021"]),
  f("Non-starchy vegetables (lauki, tori, bhindi, cabbage, beans, greens)", "veg", "Fill the plate with few calories.", "Half the plate.", ["ADA_SOC"]),
  f("Whole fruit, not juice", "veg", "Fibre slows the sugar; juice does not.", "One or two pieces a day.", ["ADA_SOC", "WHO_CF2023"]),
  f("Nuts, a small handful", "veg", "Unsaturated fats in place of fried snacks.", "Unsalted, not fried.", ["AHA2021"], { kids: [NUTS_KID] }),
  f("Fish twice a week, not fried", "nonveg", "Fish in place of red and processed meat; fish fats are known to lower triglycerides.", "Grilled, steamed or in curry.", ["AHA2021", "CLINICAL"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.TG_GOEASY = [
  f("Sugar, sweets, sugary drinks and packaged juice", "veg", "Added sugar is the biggest food driver of high triglycerides.", "Cut down hard; water instead of sweet drinks.", ["ADA_SOC", "AHA2021", "WHO_HD"], { kids: [SUGAR_KID] }),
  f("White rice, maida and other refined grains in big portions", "veg", "Large refined-starch portions raise triglycerides.", "Smaller portions, mixed with dal and vegetables.", ["ADA_SOC"]),
  f("Alcohol", "veg", "Alcohol raises triglycerides; AHA advises not to start and to limit.", "Avoid or keep very low.", ["AHA2021", "CLINICAL"])
];

B.HEART = [
  f("Vegetables and fruit of many kinds", "veg", "The base of every heart-healthy pattern.", "Half the plate; whole fruit as snacks.", ["AHA2021", "WHO_HD"]),
  f("Whole grains and millets", "veg", "Fibre in place of refined flour.", "Whole-wheat roti, jowar, bajra, brown rice.", ["AHA2021", "NHLBI_DASH"]),
  f("Dals, chana and rajma", "veg", "Plant protein in place of fatty meat.", "Every day.", ["AHA2021"]),
  f("Low-fat curd or buttermilk without salt", "veg", "Protein and calcium, part of the DASH pattern.", "With lunch or dinner.", ["NHLBI_DASH"]),
  f("Nuts, a small unsalted handful", "veg", "Unsaturated fats.", "Unsalted, not fried.", ["AHA2021", "NHLBI_DASH"], { kids: [NUTS_KID] }),
  f("Fish, not fried", "nonveg", "Fish twice a week in place of red and processed meat.", "Grilled, steamed or in a light curry.", ["AHA2021"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.HEART_GOEASY = [
  f("Salt, pickles, papad and packaged salty snacks", "veg", "Salt raises blood pressure and fluid load on the heart.", "Under 5 g salt a day in total.", ["WHO_HD", "NHLBI_DASH", "AHA2021"]),
  f("Vanaspati, fried food, ghee and butter in large amounts", "veg", "Trans and saturated fats harm the arteries.", "Small amounts of liquid plant oil instead.", ["WHO_HD", "AHA2021"]),
  f("Alcohol", "veg", "AHA: do not start; drinkers limit it.", "Avoid.", ["AHA2021"])
];

B.SUGAR = [
  f("Non-starchy vegetables (lauki, tori, bhindi, cabbage, beans, methi and other greens), half the plate", "veg", "Fill the plate with fibre and few carbohydrates.", "Half of lunch and dinner plates.", ["ADA_SOC"], { kids: [RAW_VEG_KID] }),
  f("Dals, chana, rajma and sprouts", "veg", "Protein and fibre that slow the rise in blood sugar.", "A bowl at each main meal.", ["ADA_SOC"]),
  f("Whole grains and millets (jowar, bajra, ragi, brown rice, whole wheat) in measured portions", "veg", "High-fibre carbohydrates in place of white rice and maida.", "Fixed portion, for example 2 small rotis; at least 14 g fibre per 1000 kcal.", ["ADA_SOC"]),
  f("Whole fruit such as guava, apple, orange or jamun, not juice", "veg", "Whole fruit has fibre; juice raises sugar fast.", "One piece at a time, between meals.", ["ADA_SOC"]),
  f("Curd, paneer or buttermilk without sugar", "veg", "Protein that steadies the meal.", "With lunch or dinner.", ["ADA_SOC"]),
  f("Nuts and seeds, a small handful", "veg", "Plant protein and good fats.", "Unsalted, as a snack.", ["ADA_SOC"], { kids: [NUTS_KID] }),
  f("Eggs, fish or chicken, not fried", "nonveg", "Lean protein.", "Boiled, grilled or in curry.", ["ADA_SOC"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.SUGAR_GOEASY = [
  f("Sugary drinks, packaged juice and sweetened tea or coffee", "veg", "They raise blood sugar fastest; ADA advises water instead.", "Water, plain buttermilk or unsweetened tea.", ["ADA_SOC"], { kids: [SUGAR_KID] }),
  f("Sweets, mithai and added sugar or jaggery", "veg", "Added sugar raises glucose and HbA1c.", "Keep for rare occasions, small portions.", ["ADA_SOC", "WHO_HD"], { kids: [SUGAR_KID] }),
  f("White rice, maida and other refined grains in big portions", "veg", "Refined grains raise sugar quickly.", "Smaller portions mixed with dal and vegetables.", ["ADA_SOC"]),
  f("Herbal or spice supplements for sugar (cinnamon, karela or methi capsules)", "veg", "ADA does not recommend herb or spice supplements to lower sugar.", "Use methi and karela as vegetables only; ask before any supplement.", ["ADA_SOC"])
];

B.HYPO = [
  f("15 g of fast sugar when you feel low (about 1 tablespoon, or 4 teaspoons, of sugar or glucose powder in water)", "veg", "This is the first-aid step for low sugar: 15 g fast carbohydrate, recheck in 15 minutes, repeat if still low.", "Keep glucose or sugar with you; follow with a meal or snack once you feel better.", ["ADA_HYPO"]),
  f("Regular meals with whole grains (roti, rice, poha, oats)", "veg", "Steady carbohydrate through the day prevents dips.", "Do not skip meals, especially on diabetes medicines.", ["ADA_HYPO", "CLINICAL"]),
  f("Dal, curd or paneer with each meal", "veg", "Protein slows the meal and keeps sugar steady for longer.", "At every main meal.", ["CLINICAL"]),
  f("A small snack between meals if meals are far apart (fruit with a few nuts, chana)", "veg", "Bridges long gaps.", "Mid-morning and evening.", ["CLINICAL"], { kids: [NUTS_KID] }),
  f("Eggs", "egg", "Protein for a steadier breakfast.", "Boiled or as an omelette with roti.", ["CLINICAL"])
];
B.HYPO_GOEASY = [
  f("Alcohol, especially on an empty stomach", "veg", "Alcohol can cause low sugar hours later in people on diabetes medicines.", "Avoid, or only with food after asking your doctor.", ["ADA_SOC"]),
  f("Skipping or delaying meals", "veg", "The commonest food cause of low sugar.", "Eat at regular times.", ["CLINICAL"]),
  f("Sugary drinks on their own", "veg", "A fast rise can be followed by a fall (reactive low sugar).", "Pair any sweet food with a meal.", ["CLINICAL"], { kids: [SUGAR_KID] })
];

B.LIVER = [
  f("Vegetables and leafy greens at every meal", "veg", "The base of the Mediterranean-like diet EASL advises for fatty liver.", "Half the plate.", ["EASL2024", "WHO_HD"], { warfarin: GREENS_WARF }),
  f("Dals, chana and other legumes", "veg", "Plant protein in place of fatty and processed meat.", "Every day.", ["EASL2024"]),
  f("Whole grains and millets in place of maida, white bread and biscuits", "veg", "Better diet quality and fewer ultra-processed foods.", "Whole-wheat roti, jowar, bajra, brown rice in measured portions.", ["EASL2024"]),
  f("Whole fresh fruit, not juice", "veg", "EASL advises avoiding sugar-sweetened drinks; whole fruit keeps the fibre.", "One or two pieces a day.", ["EASL2024"]),
  f("Nuts, a small handful", "veg", "Part of the Mediterranean-like pattern.", "Unsalted, not fried.", ["EASL2024"], { kids: [NUTS_KID] }),
  f("Plant oils in small amounts (mustard, groundnut, olive)", "veg", "In place of ghee, butter and vanaspati.", "Measure the oil; avoid deep frying.", ["EASL2024", "AHA2021"]),
  f("Fish, not fried", "nonveg", "Part of the Mediterranean-like pattern.", "Grilled, steamed or in curry.", ["EASL2024"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.LIVER_GOEASY = [
  f("Alcohol", "veg", "EASL: people with a fatty or damaged liver should not drink; stop completely with advanced fibrosis or cirrhosis.", "Stop.", ["EASL2024"]),
  f("Sugary drinks, packaged juice and sweets", "veg", "Sugar-sweetened drinks drive liver fat; EASL advises avoiding them.", "Water or plain buttermilk instead.", ["EASL2024"], { kids: [SUGAR_KID] }),
  f("Ultra-processed packaged snacks, fried food and bakery items", "veg", "EASL advises limiting ultra-processed food.", "Home-cooked food most days.", ["EASL2024"]),
  f("Herbal liver tonics, detox products, turmeric or green tea extract pills", "veg", "EASL says herbal products and supplements cannot be recommended for fatty liver; some extracts can harm the liver.", "Turmeric only as a cooking spice; ask before any product.", ["EASL2024", "CLINICAL"])
];

B.LIVER_LIGHT = [
  f("Dal khichdi, rice and soft roti", "veg", "Light, easily digested meals while the doctor finds the cause.", "Small regular meals; do not fast.", ["CLINICAL"]),
  f("Cooked vegetables (lauki, tori, carrot, pumpkin)", "veg", "Light vegetables with little fat.", "Steamed or lightly cooked with little oil.", ["CLINICAL", "WHO_HD"]),
  f("Fresh fruit", "veg", "Vitamins and fluid.", "Whole fruit through the day.", ["WHO_HD"]),
  f("Curd or buttermilk", "veg", "Easy protein.", "With meals.", ["CLINICAL"]),
  f("Boiled eggs or steamed fish", "nonveg", "Protein without much fat.", "Boiled or steamed, not fried.", ["CLINICAL"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.LIVER_LIGHT_GOEASY = [
  f("Alcohol", "veg", "Strains the liver further.", "Stop until the doctor reviews.", ["EASL2024"]),
  f("Fried and very fatty food", "veg", "Fat is hard to digest when bile flow is poor.", "Little oil, no deep frying.", ["CLINICAL"]),
  f("Herbal remedies and liver tonics", "veg", "No proven benefit and some can harm the liver.", "Ask your doctor first.", ["EASL2024", "CLINICAL"])
];

B.PROTEIN = [
  f("Dals and legumes (moong, masoor, chana, rajma)", "veg", "The main protein for Indian vegetarians.", "About 85 g dry pulses a day for an adult, spread over meals.", ["IJMR_DGI"], { ckd: PROT_CKD }),
  f("Milk, curd and paneer", "veg", "Good-quality protein with calcium.", "Two to three servings a day.", ["IJMR_DGI"], { ckd: P_CKD, kids: [MILK_DRINK_KID] }),
  f("Soy chunks or tofu", "veg", "Complete plant protein.", "In curry or pulao a few times a week.", ["AHA2021"]),
  f("Nuts and seeds, a small handful", "veg", "Protein with good fats.", "About 35 g a day.", ["IJMR_DGI"], { kids: [NUTS_KID, SEEDS_KID] }),
  f("Eggs", "egg", "Complete, easily digested protein.", "One or two a day if you eat eggs.", ["CLINICAL"]),
  f("Fish or chicken", "nonveg", "Lean animal protein; DGI 2024 allows part of the pulses to be replaced by animal foods.", "Small, well-cooked portions.", ["IJMR_DGI"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.PROTEIN_GOEASY = [
  f("Protein powders and supplements", "veg", "ICMR-NIN 2024 advises against protein supplements for most people; in kidney disease they add load.", "Food first; ask your doctor.", ["IJMR_DGI", "KDIGO2024"])
];

B.FLUIDS = [
  f("Plain water through the day", "veg", "This result often reflects too little water in the body.", "Small amounts often; more in hot weather or with fever, unless your doctor limits fluids.", ["ADA_SOC", "CLINICAL"], { kids: [DRINK_KID] }),
  f("Buttermilk (chaas) or lemon water without sugar", "veg", "Fluid with a little taste, no added sugar.", "One or two glasses a day.", ["ADA_SOC"], { kids: [DRINK_KID] }),
  f("Water-rich fruit and vegetables (cucumber, watermelon, orange, tomato)", "veg", "Extra fluid from food.", "As snacks and salads.", ["CLINICAL"], { kids: [RAW_VEG_KID, GRAPE_KID] }),
  f("Home-made dal, soups and khichdi", "veg", "Fluid with food.", "With meals.", ["CLINICAL"])
];

B.KIDNEY = [
  f("Vegetables (lauki, tori, cabbage, cauliflower, beans, cucumber)", "veg", "KDIGO advises more plant foods and fewer ultra-processed foods in kidney disease.", "If your potassium is high, cut, boil, drain and then cook them.", ["KDIGO2024"], { kids: [RAW_VEG_KID] }),
  f("Fresh fruit (apple, pear, guava), one or two a day", "veg", "Plant foods; fresh fruit has less absorbable potassium than juice or processed food.", "Whole fruit, not juice.", ["KDIGO2024"], { ckd: K_CKD }),
  f("Dals and legumes in measured portions", "veg", "Plant protein in the amount your doctor sets.", "A measured bowl a day.", ["KDIGO2024"], { ckd: PROT_CKD }),
  f("Whole grains and millets (roti, rice, jowar)", "veg", "Energy and fibre from plant foods.", "Usual portions.", ["KDIGO2024"]),
  f("Water as your doctor advises", "veg", "Enough fluid matters, but advanced kidney or heart disease may need a limit.", "Ask your doctor how much a day.", ["CLINICAL"], { kids: [DRINK_KID] }),
  f("Eggs, fish or chicken in small portions", "nonveg", "Protein without going over the limit.", "Small portions, not daily large meat meals.", ["KDIGO2024"], { ckd: PROT_CKD, pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.KIDNEY_GOEASY = [
  f("Salt, pickles, papad and packaged snacks", "veg", "KDIGO: under 2 g sodium (5 g salt) a day in kidney disease.", "Cook with little salt; no salt at the table.", ["KDIGO2024", "WHO_HD"]),
  f("Light salt, low-sodium salt and salt substitutes", "veg", "They are made with potassium chloride, which is risky when the kidneys are weak.", "Avoid unless your doctor says yes.", ["KDIGO2024"]),
  f("Ultra-processed and packaged foods, cola", "veg", "They carry hidden sodium, potassium and phosphate additives.", "Fresh, home-cooked food.", ["KDIGO2024", "CLINICAL"]),
  f("Protein powders, creatine and very large meat portions", "nonveg", "KDIGO: avoid high protein (over 1.3 g per kg a day); creatine supplements also raise creatinine.", "Food protein in normal portions.", ["KDIGO2024", "CLINICAL"])
];

B.URIC = [
  f("Low-fat milk and curd", "veg", "Low-purine protein.", "Daily.", ["CLINICAL"]),
  f("Vegetables of all kinds, including greens", "veg", "Vegetables do not raise gout risk even when they contain purines.", "Half the plate.", ["CLINICAL"]),
  f("Whole grains and millets", "veg", "Low-purine staples.", "Usual portions.", ["CLINICAL"]),
  f("Dals and legumes in normal portions", "veg", "Plant protein in place of red and organ meat.", "A bowl a day.", ["ACR_GOUT2020", "CLINICAL"]),
  f("Plenty of water", "veg", "Helps the kidneys pass uric acid and lowers stone risk.", "Through the day, unless your doctor limits fluids.", ["CLINICAL"]),
  f("Eggs", "egg", "Low-purine animal protein.", "One a day.", ["CLINICAL"])
];
B.URIC_GOEASY = [
  f("Beer and spirits", "veg", "ACR: limit alcohol in gout.", "Avoid.", ["ACR_GOUT2020"]),
  f("Organ meat, red meat and shellfish", "nonveg", "ACR: limit purine intake.", "Avoid organ meat; small portions of others.", ["ACR_GOUT2020"]),
  f("Sugary drinks and packaged fruit juice", "veg", "ACR: limit high-fructose corn syrup; fructose raises uric acid.", "Water instead.", ["ACR_GOUT2020"]),
  f("Vitamin C pills to lower uric acid", "veg", "ACR conditionally advises against adding vitamin C supplements for gout.", "Fruit is fine; skip the pills unless your doctor advises.", ["ACR_GOUT2020"])
];

B.K_RAISE = [
  f("Banana", "veg", "A potassium-rich fruit.", "One a day.", ["WHO_HD", "CLINICAL"], { ckd: K_CKD }),
  f("Orange or mosambi", "veg", "Potassium and vitamin C.", "Whole fruit.", ["WHO_HD", "CLINICAL"], { ckd: K_CKD }),
  f("Tomato, potato and sweet potato", "veg", "Potassium-rich vegetables.", "In sabzi or curry.", ["WHO_HD", "CLINICAL"], { ckd: K_CKD }),
  f("Dals, rajma and chana", "veg", "Potassium with protein.", "A bowl a day.", ["CLINICAL"], { ckd: K_CKD }),
  f("Spinach and other greens", "veg", "Potassium-rich.", "Cooked in dal or sabzi.", ["CLINICAL"], { ckd: K_CKD, warfarin: GREENS_WARF }),
  f("Coconut water (adults)", "veg", "Potassium-rich drink.", "One glass; not for babies under 1.", ["CLINICAL"], { ckd: K_CKD, kids: [DRINK_KID] }),
  f("Fish or chicken", "nonveg", "Potassium with protein.", "Usual portions.", ["CLINICAL"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];

B.K_LOWER = [
  f("Lower-potassium fruit (apple, pear, pineapple, grapes)", "veg", "Fresh fruit lower in potassium in place of banana, orange and coconut water.", "One small serving at a time.", ["KDIGO2024", "CLINICAL"], { kids: [GRAPE_KID] }),
  f("Lower-potassium vegetables (lauki, tori, cabbage, cauliflower, capsicum, beans), boiled and drained", "veg", "Boiling in plenty of water and draining removes part of the potassium.", "Cut small, boil, throw the water away, then cook.", ["KDIGO2024", "CLINICAL"], { kids: [RAW_VEG_KID] }),
  f("Rice, roti, poha or sooji", "veg", "Staples low in potassium.", "Usual portions.", ["CLINICAL"]),
  f("Eggs", "egg", "Protein lower in potassium than meat, dals or milk.", "Boiled or as an omelette.", ["CLINICAL"])
];
B.K_LOWER_GOEASY = [
  f("Light salt, low-sodium salt and salt substitutes", "veg", "Made with potassium chloride: a hidden potassium load.", "Avoid.", ["KDIGO2024"]),
  f("Packaged and processed foods", "veg", "KDIGO: limit foods rich in absorbable potassium, mainly processed foods with potassium additives.", "Fresh home-cooked food.", ["KDIGO2024"]),
  f("Coconut water, fruit juice and dried fruit", "veg", "Concentrated potassium.", "Avoid while potassium is high.", ["KDIGO2024", "CLINICAL"]),
  f("Banana, potato, tomato puree and large portions of dal or rajma", "veg", "High-potassium foods.", "Smaller portions; ask your dietitian.", ["CLINICAL"])
];

B.ELECTRO = [
  f("Home-cooked dal, rice and roti with your usual salt (unless you were told to cut salt)", "veg", "Normal meals keep sodium and fluids steady.", "Regular meals; no crash diets.", ["CLINICAL"], { kids: [SALT_KID] }),
  f("Curd or buttermilk", "veg", "Fluid and protein.", "With meals.", ["CLINICAL"]),
  f("Cooked vegetables", "veg", "Minerals and fibre.", "Usual portions.", ["CLINICAL"], { kids: [RAW_VEG_KID] }),
  f("Fresh fruit", "veg", "Fluid and minerals.", "Whole fruit.", ["CLINICAL"], { ckd: K_CKD }),
  f("Eggs or chicken", "nonveg", "Protein.", "Usual portions.", ["CLINICAL"])
];
B.NA_LOW_GOEASY = [
  f("Large amounts of water, tea or beer beyond thirst", "veg", "Too much fluid dilutes blood sodium; treatment often includes limiting water.", "Drink to thirst unless your doctor sets an amount.", ["MLP_HYPONA"], { kids: [TEA_KID] }),
  f("Light salt, low-sodium salt and salt substitutes", "veg", "Less sodium and added potassium chloride: wrong for a low sodium.", "Avoid.", ["KDIGO2024"]),
  f("Salt tablets or a lot of extra salt on your own", "veg", "Low sodium is treated by its cause; MedlinePlus does not advise eating more salt.", "Only if your doctor advises.", ["MLP_HYPONA"])
];

B.THY_HYPO = [
  f("Iodised salt for cooking, within 5 g a day", "veg", "Iodine is needed to make thyroid hormone; iodised salt is the main source.", "Use iodised salt, not more of it.", ["ATA_IODINE", "WHO_HD"], { kids: [SALT_KID] }),
  f("Milk and curd", "veg", "A dietary iodine source.", "Two servings a day.", ["ATA_IODINE"], { kids: [MILK_DRINK_KID] }),
  f("Dals, whole grains and vegetables", "veg", "Fibre eases the constipation an underactive thyroid causes.", "At every meal.", ["CLINICAL"]),
  f("Cabbage, cauliflower and broccoli, cooked", "veg", "Fine to eat when cooked and when iodine intake is enough.", "Cooked, in usual portions.", ["CLINICAL"]),
  f("Eggs", "egg", "Protein with some iodine and selenium.", "A few times a week.", ["CLINICAL"]),
  f("Fish and seafood", "nonveg", "A dietary iodine source.", "Twice a week.", ["ATA_IODINE"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.THY_HYPO_GOEASY = [
  f("Iodine, kelp or seaweed supplements", "veg", "ATA advises against iodine or kelp supplements over 500 mcg a day; people with thyroid disease are more sensitive to excess iodine.", "Avoid unless your doctor prescribes.", ["ATA_IODINE"]),
  f("Taking the thyroid tablet with calcium or iron tablets, soy or coffee", "veg", "These can reduce how much of the tablet is absorbed.", "Take the tablet on an empty stomach; keep calcium and iron tablets at least 4 hours apart; ask your doctor about timing.", ["ATA_HYPO", "CLINICAL"])
];

B.THY_HYPER = [
  f("Milk, curd and paneer", "veg", "Calcium for bones, which an overactive thyroid weakens.", "Two to three servings a day.", ["CLINICAL"], { kids: [MILK_DRINK_KID] }),
  f("Ragi and sesame", "veg", "Calcium-rich plant foods.", "Ragi roti or porridge; til in chutney.", ["NIN_IFCT"], { kids: [SEEDS_KID] }),
  f("Fruit and vegetables", "veg", "Vitamins and fibre.", "At every meal.", ["WHO_HD"]),
  f("Dals and whole grains", "veg", "Energy and protein to stop weight loss.", "Regular, filling meals.", ["CLINICAL"]),
  f("Eggs or fish", "nonveg", "Protein.", "Usual portions.", ["CLINICAL"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.THY_HYPER_GOEASY = [
  f("Kelp, seaweed and iodine supplements", "veg", "Extra iodine can worsen an overactive thyroid.", "Avoid; iodised salt in normal amounts is fine.", ["ATA_IODINE"]),
  f("Lots of tea, coffee and energy drinks", "veg", "Caffeine adds to a fast heartbeat and tremor.", "Cut down until treated.", ["CLINICAL"], { kids: [TEA_KID] })
];

B.IMMUNE = [
  f("Vegetables and fruit of many colours (amla, guava, orange, tomato, greens)", "veg", "Vitamin C and other nutrients the immune system uses.", "At every meal.", ["WHO_HD", "CLINICAL"], { kids: [RAW_VEG_KID] }),
  f("Dals and legumes", "veg", "Protein to build immune cells.", "Every day.", ["CLINICAL"]),
  f("Curd or buttermilk", "veg", "Protein and live cultures.", "With meals.", ["CLINICAL"]),
  f("Nuts and seeds (pumpkin seeds, sesame, peanuts)", "veg", "Zinc, which immune cells need.", "A small handful.", ["CLINICAL"], { kids: [NUTS_KID, SEEDS_KID] }),
  f("Whole grains and millets", "veg", "Energy while the body fights illness.", "Usual portions.", ["CLINICAL"]),
  f("Eggs, fish or chicken, well cooked", "nonveg", "Protein, zinc and vitamin B12.", "Well cooked, freshly made.", ["CLINICAL"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.IMMUNE_GOEASY = [
  f("Ultra-processed food and sweets", "veg", "Displace the foods that support recovery.", "Home-cooked food.", ["WHO_HD"], { kids: [SUGAR_KID] }),
  f("Alcohol", "veg", "Weakens the immune response.", "Avoid while unwell.", ["CLINICAL"]),
  f("Remedies such as kadha, herbal or ayurvedic pills taken in place of treatment", "veg", "Spices in cooking are fine, but they do not treat an infection.", "Ask your doctor before any remedy.", ["CLINICAL"])
];
B.LOW_COUNT_GOEASY = [
  f("Raw, unwashed or street food, raw sprouts and unboiled milk", "veg", "With a low white count, food infections are more likely.", "Freshly cooked hot food, boiled milk, washed and peeled fruit.", ["CLINICAL"])
];

B.PLT_LOW = [
  f("Plenty of fluids: water, ORS, soups", "veg", "In fever and dengue, staying hydrated is the main food step.", "Small amounts often; more with fever.", ["CLINICAL"], { kids: [DRINK_KID] }),
  f("Green leafy vegetables and dals", "veg", "Folate, needed to make blood cells.", "Daily.", ["MLP_FOLATE"], { warfarin: GREENS_WARF }),
  f("Milk, curd and paneer", "veg", "Vitamin B12 for blood-cell production.", "Daily.", ["MLP_B12"], { kids: [MILK_DRINK_KID] }),
  f("Fresh fruit, including ripe papaya, pomegranate and kiwi", "veg", "Fluids and vitamins; the fruit itself is fine to eat.", "Whole fruit.", ["CLINICAL"]),
  f("Eggs", "egg", "Vitamin B12 and protein.", "Well cooked.", ["MLP_B12"])
];
B.PLT_LOW_GOEASY = [
  f("Papaya leaf juice or extracts and other herbal platelet remedies", "veg", "Not a food: evidence is from small trials with no proof of better recovery, and doses are not standard.", "Ask your doctor; never in place of care.", ["PAPAYA_SR"]),
  f("Alcohol", "veg", "Can lower platelets further.", "Avoid.", ["CLINICAL"]),
  f("Painkillers such as aspirin or ibuprofen without asking", "veg", "They raise bleeding risk (not a food, but often taken with fever).", "Ask your doctor what to take for fever.", ["CLINICAL"])
];

B.INR = [
  f("Green leafy vegetables (palak, methi, sarson, cabbage) in a steady amount each week", "veg", "Vitamin K changes how warfarin works; the goal is the same amount every week, not none.", "Keep a similar number of servings each week; do not suddenly add or stop greens.", ["MLP_WARFARIN"]),
  f("Dal, rice, roti and cooked vegetables as usual", "veg", "A steady everyday diet keeps the INR steady.", "Avoid crash diets or big changes.", ["MLP_WARFARIN"]),
  f("Fresh fruit (apple, guava, banana, papaya)", "veg", "Everyday fruit; it does not change INR much.", "Usual portions.", ["CLINICAL"]),
  f("Curd and milk", "veg", "Everyday protein.", "Usual portions.", ["CLINICAL"]),
  f("Eggs, fish or chicken", "nonveg", "Everyday protein.", "Usual portions.", ["CLINICAL"])
];
B.INR_GOEASY = [
  f("Alcohol", "veg", "MedlinePlus: do not drink alcohol while taking warfarin.", "Avoid.", ["MLP_WARFARIN"]),
  f("Sudden big changes in greens, green tea or cranberry juice", "veg", "These can shift the INR.", "Keep them steady.", ["MLP_WARFARIN"]),
  f("New supplements, herbal teas, fish oil, turmeric, ginger or garlic pills", "veg", "Can change how warfarin works.", "Ask before starting any.", ["MLP_WARFARIN"])
];

B.LUNG = [
  f("Vegetables and fruit (amla, orange, guava, greens)", "veg", "Vitamins for the lungs and immune system.", "At every meal.", ["WHO_HD", "CLINICAL"]),
  f("Dal, curd and paneer", "veg", "Protein to keep breathing muscles strong.", "At each meal.", ["CLINICAL"]),
  f("Whole grains in small, frequent meals", "veg", "Large meals press on the lungs and make breathing harder.", "Five small meals instead of three large ones.", ["CLINICAL"]),
  f("Warm water and soups", "veg", "Fluids loosen mucus.", "Through the day unless fluids are limited.", ["CLINICAL"], { kids: [DRINK_KID] }),
  f("Eggs or fish", "nonveg", "Easy protein.", "Usual portions.", ["CLINICAL"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.LUNG_GOEASY = [
  f("Smoking, bidi and smoke from wood or coal stoves", "veg", "Directly harms the lungs.", "Stop; ventilate the kitchen.", ["CLINICAL"]),
  f("Very large, heavy meals", "veg", "Make breathlessness worse.", "Small, frequent meals.", ["CLINICAL"])
];

B.HIGH_CA = [
  f("Water through the day", "veg", "Enough fluid helps the kidneys clear calcium.", "Unless your doctor limits fluids.", ["CLINICAL"], { kids: [DRINK_KID] }),
  f("Vegetables and fruit", "veg", "Everyday foods for the kidneys and bones.", "At every meal.", ["WHO_HD"]),
  f("Dals and whole grains", "veg", "Everyday staples.", "Usual portions.", ["CLINICAL"]),
  f("Milk and curd in normal amounts", "veg", "Do not cut dietary calcium on your own: the cause is usually a gland or a supplement, not food.", "Usual one or two servings unless your doctor says otherwise.", ["CLINICAL"]),
  f("Eggs", "egg", "Everyday protein.", "Usual portions.", ["CLINICAL"])
];
B.HIGH_CA_GOEASY = [
  f("Calcium and vitamin D supplements, and calcium antacids", "veg", "Too much vitamin D from supplements raises blood calcium.", "Stop and ask your doctor.", ["MLP_VITD", "CLINICAL"])
];

B.IRON_OVER = [
  f("Vegetables, dals and whole grains", "veg", "Plant iron is absorbed less than meat iron.", "Make these the base of meals.", ["MLP_IRON"]),
  f("Tea with meals, if you already drink tea", "veg", "Black tea binds iron in the meal; here that helps.", "A cup with meals is fine for adults.", ["MLP_IRON"], { kids: [TEA_KID] }),
  f("Milk, curd and paneer", "veg", "Everyday protein low in iron.", "Usual portions.", ["CLINICAL"]),
  f("Fresh fruit", "veg", "Everyday fruit; no need to avoid it.", "Whole fruit, not with iron-rich meat meals in large amounts.", ["CLINICAL"]),
  f("Eggs", "egg", "Protein with little absorbable iron.", "Usual portions.", ["CLINICAL"])
];
B.IRON_OVER_GOEASY = [
  f("Iron tablets, iron tonics and iron-fortified supplements", "veg", "With iron overload the treatment includes a low-iron diet and no iron supplements.", "Stop unless your doctor says otherwise.", ["MLP_IRON", "MLP_HEMOCHROM"]),
  f("Vitamin C supplements with meals", "veg", "Vitamin C raises iron absorption.", "Skip the pills; fruit is fine.", ["MLP_IRON", "CLINICAL"]),
  f("Alcohol", "veg", "Worsens liver damage from iron.", "Avoid.", ["MLP_HEMOCHROM"]),
  f("Red meat and liver in large amounts", "nonveg", "Heme iron is absorbed best.", "Small portions, not often.", ["MLP_IRON"])
];

B.MALE = [
  f("Vegetables and fruit at most meals", "veg", "A diet rich in plants is linked with better sperm quality in observational studies.", "Half the plate; fruit as snacks.", ["CLINICAL", "WHO_HD"]),
  f("Whole grains and millets (bajra, ragi, whole wheat, brown rice)", "veg", "In place of refined flour, as part of a healthy weight.", "Usual portions.", ["CLINICAL"]),
  f("Dals and legumes", "veg", "Plant protein, folate and zinc.", "A bowl a day.", ["MLP_FOLATE"]),
  f("Walnuts, almonds and peanuts, a small handful", "veg", "In one trial, adding mixed nuts to the diet improved sperm count, vitality and motility.", "About a small handful a day.", ["CLINICAL"]),
  f("Pumpkin, sunflower and flax seeds", "veg", "Zinc and plant omega-3.", "A spoon a day on salad, raita or dalia.", ["CLINICAL"]),
  f("Cooked tomato and other red or orange vegetables", "veg", "Lycopene and other antioxidants.", "In sabzi and curry.", ["CLINICAL"]),
  f("Milk and curd", "veg", "Protein, zinc and vitamin B12.", "Daily.", ["MLP_B12"]),
  f("Eggs or oily fish (sardine, mackerel)", "nonveg", "Zinc, selenium and omega-3.", "Eggs a few times a week; fish twice a week, not fried.", ["MLP_B12", "CLINICAL"])
];
B.MALE_GOEASY = [
  f("Smoking and tobacco", "veg", "EAU: counsel men to stop; smoking harms sperm.", "Stop.", ["EAU2025"]),
  f("Heavy alcohol (more than 2 drinks a day)", "veg", "Heavy drinking lowers testosterone; EAU advises cutting high intake.", "Keep well below 2 drinks a day, or stop.", ["EAU2025"]),
  f("Processed meat, fried food and sugary drinks", "nonveg", "Linked with poorer semen quality and with weight gain; obesity harms sperm.", "Rarely.", ["EAU2025", "CLINICAL"]),
  f("Testosterone or bodybuilding steroids", "veg", "EAU: do not use testosterone in men wishing to be fathers; it stops sperm production.", "Stop and tell your doctor.", ["EAU2025"]),
  f("Antioxidant or herbal fertility supplements bought on your own", "veg", "EAU does not recommend antioxidants routinely; herbs such as ashwagandha or kaunch beej are not foods.", "Ask your doctor first.", ["EAU2025"])
];

B.FEMALE = [
  f("Vegetables and fruit at every meal", "veg", "The base of a healthy pattern for hormones and weight.", "Half the plate.", ["WHO_HD", "PCOS2023"]),
  f("Whole grains and millets", "veg", "Steadier blood sugar, which matters in PCOS.", "In place of maida and white bread.", ["PCOS2023", "ADA_SOC"]),
  f("Dals and legumes", "veg", "Protein, iron and folate.", "Daily.", ["MLP_FOLATE", "MLP_IRON"]),
  f("Milk, curd and paneer", "veg", "Calcium and protein.", "Two to three servings a day.", ["IJMR_DGI"]),
  f("Nuts and seeds, a small handful", "veg", "Good fats and minerals.", "Unsalted.", ["IJMR_DGI"], { kids: [NUTS_KID] }),
  f("Eggs or fish", "nonveg", "Protein, iron and vitamin B12.", "Usual portions.", ["MLP_B12"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.FEMALE_GOEASY = [
  f("Sugary drinks, sweets and ultra-processed snacks", "veg", "Weight gain worsens hormone problems such as PCOS.", "Rarely.", ["PCOS2023", "WHO_HD"]),
  f("Alcohol and smoking", "veg", "Harm fertility and pregnancy.", "Avoid, especially when planning a pregnancy.", ["CLINICAL"]),
  f("Herbal hormone or fertility products bought on your own (shatavari, ashwagandha and others)", "veg", "Not foods; they can affect hormones and medicines.", "Ask your doctor first.", ["CLINICAL"])
];

B.BALANCED = [
  f("Vegetables and fruit, at least 400 g a day", "veg", "The base of a healthy diet.", "Half the plate.", ["WHO_HD", "IJMR_DGI"]),
  f("Whole grains and millets", "veg", "Fibre and energy.", "In place of refined flour.", ["WHO_HD"]),
  f("Dals and legumes", "veg", "Protein for vegetarians.", "Daily.", ["IJMR_DGI"]),
  f("Milk and curd", "veg", "Protein and calcium.", "Two to three servings a day.", ["IJMR_DGI"], { kids: [MILK_DRINK_KID] }),
  f("Nuts and seeds, a small handful", "veg", "Good fats.", "About 35 g a day.", ["IJMR_DGI"], { kids: [NUTS_KID] }),
  f("Eggs, fish or chicken", "nonveg", "Protein, iron and vitamin B12.", "Usual portions.", ["IJMR_DGI"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];
B.BALANCED_GOEASY = [
  f("Salt over 5 g a day, added sugar over 25 g a day", "veg", "WHO and ICMR-NIN limits.", "Cook with less; skip sweets most days.", ["WHO_HD", "IJMR_DGI"], { kids: [SALT_KID, SUGAR_KID] }),
  f("Vanaspati and ultra-processed foods", "veg", "Trans fat and hidden salt and sugar.", "Home-cooked food.", ["WHO_HD"])
];

B.MUSCLE = [
  f("Dals, chana and rajma", "veg", "Protein to keep muscles strong.", "A bowl at each main meal.", ["IJMR_DGI"]),
  f("Milk, curd and paneer", "veg", "Protein.", "Two to three servings a day.", ["IJMR_DGI"]),
  f("Soy chunks or tofu", "veg", "Complete plant protein.", "A few times a week.", ["AHA2021"]),
  f("Nuts and seeds", "veg", "Protein and energy.", "A small handful.", ["IJMR_DGI"], { kids: [NUTS_KID] }),
  f("Eggs, fish or chicken", "nonveg", "Easily used protein.", "Usual portions.", ["IJMR_DGI"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];

B.MAGNESIUM = [
  f("Nuts and seeds (almonds, peanuts, pumpkin and sesame seeds)", "veg", "Rich in magnesium.", "A small handful a day.", ["CLINICAL"], { kids: [NUTS_KID, SEEDS_KID] }),
  f("Whole grains and millets", "veg", "Magnesium is lost when grains are refined.", "In place of maida.", ["CLINICAL"]),
  f("Dals and legumes", "veg", "Magnesium with protein.", "Daily.", ["CLINICAL"]),
  f("Green leafy vegetables", "veg", "Magnesium.", "Cooked daily.", ["CLINICAL"], { warfarin: GREENS_WARF }),
  f("Banana", "veg", "Some magnesium and potassium.", "One a day.", ["CLINICAL"], { ckd: K_CKD })
];

B.ZINC = [
  f("Pumpkin and sesame seeds", "veg", "Among the richest plant sources of zinc.", "A spoon a day.", ["CLINICAL"], { kids: [SEEDS_KID] }),
  f("Dals and legumes", "veg", "Zinc with protein.", "Daily; soaking and sprouting improve absorption.", ["CLINICAL"]),
  f("Whole grains and millets", "veg", "Zinc.", "Usual portions.", ["CLINICAL"]),
  f("Milk, curd and paneer", "veg", "Zinc and protein.", "Daily.", ["CLINICAL"]),
  f("Eggs", "egg", "Zinc.", "A few times a week.", ["CLINICAL"]),
  f("Chicken, fish or meat", "nonveg", "The best-absorbed zinc.", "Usual portions.", ["CLINICAL"], { pregnancy: FISH_PREG })
];

B.VITA = [
  f("Orange and yellow vegetables and fruit (carrot, pumpkin, papaya, mango)", "veg", "Beta-carotene, which the body turns into vitamin A.", "Daily.", ["CLINICAL"]),
  f("Green leafy vegetables", "veg", "Beta-carotene.", "Cooked with a little oil.", ["CLINICAL"], { warfarin: GREENS_WARF }),
  f("Milk, curd and ghee in small amounts", "veg", "Vitamin A in dairy fat.", "Daily.", ["CLINICAL"]),
  f("Eggs", "egg", "Vitamin A in the yolk.", "A few times a week.", ["CLINICAL"]),
  f("Fish", "nonveg", "Vitamin A.", "Twice a week.", ["CLINICAL"], { pregnancy: FISH_PREG + " " + LIVER_PREG, kids: [FISH_KID] })
];

B.VITB = [
  f("Whole grains, millets and hand-pounded or parboiled rice", "veg", "B vitamins (thiamine, B6) are lost when grains are polished.", "In place of maida and polished rice.", ["CLINICAL"]),
  f("Dals and legumes", "veg", "Thiamine and B6.", "Daily.", ["CLINICAL"]),
  f("Nuts and seeds (peanuts, sunflower seeds)", "veg", "Thiamine and B6.", "A small handful.", ["CLINICAL"], { kids: [NUTS_KID, SEEDS_KID] }),
  f("Banana and potato", "veg", "Vitamin B6.", "Usual portions.", ["CLINICAL"], { ckd: K_CKD }),
  f("Eggs, fish or chicken", "nonveg", "B6 and B12.", "Usual portions.", ["CLINICAL"], { pregnancy: FISH_PREG, kids: [FISH_KID] })
];

B.PANCREAS_LIGHT = [
  f("Light, low-fat meals: dal khichdi, rice, roti, idli", "veg", "Rest the pancreas while the cause is found.", "Small regular meals.", ["CLINICAL"]),
  f("Cooked vegetables with little oil", "veg", "Light and nourishing.", "Steamed or lightly cooked.", ["CLINICAL"]),
  f("Fresh fruit", "veg", "Fluid and vitamins.", "Whole fruit.", ["CLINICAL"]),
  f("Curd or buttermilk (low fat)", "veg", "Easy protein.", "With meals.", ["CLINICAL"]),
  f("Boiled eggs or steamed fish", "nonveg", "Protein with little fat.", "Not fried.", ["CLINICAL"], { pregnancy: FISH_PREG })
];
B.PANCREAS_GOEASY = [
  f("Alcohol", "veg", "A main cause of pancreatitis.", "Stop.", ["CLINICAL"]),
  f("Fried and very fatty food", "veg", "Fat stimulates the pancreas.", "Little oil.", ["CLINICAL"])
];

B.URINE = [
  f("Water through the day", "veg", "Enough fluid keeps urine dilute and flushes the urinary tract.", "Enough that urine is pale yellow, unless your doctor limits fluids.", ["CLINICAL"], { kids: [DRINK_KID] }),
  f("Buttermilk or lemon water without sugar", "veg", "Extra fluid.", "One or two glasses a day.", ["CLINICAL"], { kids: [DRINK_KID] }),
  f("Vegetables and fruit", "veg", "Everyday foods for the kidneys.", "At every meal.", ["WHO_HD"]),
  f("Curd", "veg", "Everyday protein.", "With meals.", ["CLINICAL"])
];
B.URINE_GOEASY = [
  f("Holding urine for long", "veg", "Not a food, but it raises the risk of infection.", "Pass urine regularly.", ["CLINICAL"]),
  f("Sugary drinks and alcohol in place of water", "veg", "Not a substitute for water.", "Water first.", ["CLINICAL"])
];

module.exports = { B };
