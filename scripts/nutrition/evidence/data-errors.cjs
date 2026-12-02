// Factual and safety errors in today's nutrition content (frontend/lib/nutrition-elements.ts
// and frontend/lib/nutrition-kb.ts as read on 2026-10-18; line numbers approximate).
const ERR = [];
const e = (id, severity, where, problem, evidence, fixIdea) => ERR.push({ id, severity, where, problem, evidence, fixIdea });

e("E01", "high", "nutrition-elements.ts MEDICAL_NOTE (~283) and the 20 key-directions that use it (chloride, bicarbonate, troponin, BNP, neutrophils, lymphocytes, monocytes, basophils, PT-INR, aPTT, fibrinogen, procalcitonin, semen round cells, semen pH); NutritionView CorrectiveTable",
  "Medical-only results return eat: [], so the journal shows '0 foods' and 'Food is not the way to treat this result', then repeats the doctor message in a second box. This breaks the user's 2026-10-18 decision (foods for every result, with a help level).",
  "coverage.json lists.keysEmptyFoods (20 key-directions, veg on and off, every age); user screenshot images/3.png (semen pH High, 0 foods).",
  "Give every key-direction 3 to 6 body-system foods with help level c ('Diet has little effect on this result; it is treated by your doctor') and one doctor line; see evidence.json for each list.");
e("E02", "high", "nutrition-elements.ts sodium.low (~308)",
  "Low sodium recommends 'Light salt + balanced fluids'. Light or low-sodium salt has less sodium and adds potassium chloride, the opposite of what a low sodium needs and a potassium risk with weak kidneys or ACE inhibitors.",
  "KDIGO 2024 text (~line 7373 of the extracted PDF): salt substitutes made with potassium chloride are high in absorbable potassium. MedlinePlus Hyponatremia: treatment is by cause and may include limiting water; it does not advise more salt.",
  "Remove light salt; list everyday foods with normal salt, put 'light salt and salt substitutes' and 'large amounts of water beyond thirst' in go-easy, help level c, doctor line.");
e("E03", "high", "nutrition-elements.ts spo2.low (~380)",
  "Low SpO2 shows the iron list and says low oxygen can come 'from a breathing or lung issue (or anemia)'. SpO2 is the percent of haemoglobin carrying oxygen and can stay normal in anaemia; iron does not raise oxygen saturation.",
  "Open Critical Care FAQ on anaemia and pulse oximetry (search snippet): saturation may remain normal in anaemia.",
  "Use lung-support foods with help level c and an urgent doctor line (below 94 percent prompt, below 90 percent emergency).");
e("E04", "high", "nutrition-elements.ts indirect-bilirubin.high (~293)",
  "High indirect bilirubin (haemolysis or Gilbert's syndrome) shows the iron-raising list (dates and jaggery, meat and liver). Haemolysis is not iron deficiency, and extra iron can accumulate in haemolytic anaemias such as thalassaemia.",
  "Clinical reasoning; MedlinePlus Iron in diet (iron overload exists and is treated with a low-iron diet).",
  "Folate foods plus light regular meals; go-easy 'iron tablets without a ferritin test'; doctor line to tell Gilbert's from haemolysis.");
e("E05", "high", "nutrition-elements.ts PLATELET_RAISE (~239-244)",
  "'Papaya (incl. leaf juice)' is group 'fruit' with source NIH and the claim 'supports platelet recovery'. Leaf juice is a herbal preparation (AGE_RULES already treats it so), it enters 7 and 21-day meal plans, and the evidence is small trials with no outcome benefit; no WHO recommendation.",
  "Systematic review PMC6788024 (search snippet): small trials, platelet counts rose, no survival evidence. coverage.json safetyGaps (meal plans exclude only group 'herb').",
  "Split ripe papaya (a fruit, no claim) from papaya leaf juice (go-easy: not a food, ask your doctor). Lead the dengue list with fluids. Help level c.");
e("E06", "high", "nutrition-elements.ts resolveElementFix (~545-546) with NO_SPECIFIC_FOODS (~469)",
  "Diet-relevant results with no entry fall to 3 generic foods and 'No specific food is known to correct this result': fasting glucose low (no first-aid sugar advice), serum iron low, TIBC and UIBC high (iron deficiency), testosterone low, vitamin D high and vitamin B12 high (no 'stop the supplement'), hemoglobin high (no 'no iron tonics'), MCH high (B12 or folate), urea and BUN low, T4 and T3 high.",
  "coverage.json lists.keysNoEntry and genericFallbackNoSpecificFoods (92 key-directions). ADA hypoglycaemia infographic 2025 (15-15 rule); MedlinePlus Vitamin D (toxicity almost always from supplements).",
  "Add specific entries for every key and direction from evidence.json.");
e("E07", "high", "nutrition-kb.ts ReportPatient pregnant and trimester (types.ts ~268) unused; IRON_RAISE 'Lean meat / liver' (~117), LIPID_LOWER and others with fish",
  "No pregnancy rule exists. Liver (very high vitamin A) is recommended in the iron list, fish lists carry no mercury limit, and folic acid is not mentioned for low folate or for planning a pregnancy.",
  "FDA/EPA Advice about eating fish: 2 to 3 servings a week of best-choice fish, avoid shark, swordfish, king mackerel, marlin, bigeye tuna. MedlinePlus Folic acid: 400 mcg if pregnancy possible, 600 mcg in pregnancy. Liver in pregnancy: clinical reasoning (not verified against a fetched source).",
  "When patient.pregnant: hide liver, add the fish limit to every fish item, add the folic acid line, block herbal preparations and alcohol.");
e("E08", "medium", "nutrition-elements.ts POTASSIUM_RAISE (~254) and phosphorus.low (~318); no cross-result check",
  "Low potassium lists banana, coconut water, orange and potato, and low phosphorus lists dairy, nuts and beans, even when the same report shows low eGFR or high creatinine.",
  "KDIGO 2024 PP 3.3.2 (renal dietitian for potassium and phosphorus), PP 3.11.5.2; coverage.json safetyGaps (CKD).",
  "When eGFR is low or creatinine high on the same report, add the CKD note to potassium- and phosphorus-rich foods (evidence.json ckd field).");
e("E09", "medium", "nutrition-elements.ts calcium.low CALCIUM 'Drumstick & methi greens' (~143), PLATELET_RAISE 'Leafy greens' (~241), IRON_RAISE greens (~112)",
  "Lists push more leafy greens with no warfarin caveat. MedlinePlus advises keeping vitamin K foods steady week to week while on warfarin, not suddenly eating more.",
  "MedlinePlus Taking warfarin.",
  "Add the warfarin consistency line to every greens item (evidence.json warfarin field); show it when the report has PT-INR or the user notes warfarin.");
e("E10", "medium", "nutrition-elements.ts B12_FOLATE used for vitamin-b12.low (~121-129, ~388)",
  "For low B12 the list includes leafy greens, beans and citrus, which contain no B12; with veg-only on, 3 of the 5 foods shown give no B12.",
  "MedlinePlus Vitamin B12: B12 is not present in plant foods unless fortified.",
  "Use a B12-only list (milk, curd, paneer, fortified foods, eggs, fish, meat) and say plainly that greens, dals and fruit do not contain B12.");
e("E11", "medium", "nutrition-elements.ts vitamin-d.low (~387)",
  "No note that food alone rarely corrects a low vitamin D or that a supplement is often prescribed; no warning that toxicity comes from supplements.",
  "MedlinePlus Vitamin D: few food sources; toxicity almost always from supplements; upper limit 4000 IU from age 9.",
  "Help level b with the supplement and toxicity note.");
e("E12", "medium", "nutrition-elements.ts LIVER_SOOTHE (~185-191)",
  "Turmeric ('curcumin may ease liver inflammation') and green tea ('may help lower liver fat') are offered as liver fixes for every liver enzyme, including direct bilirubin (bile-duct blockage). EASL says nutraceuticals and herbal products cannot be recommended; the list misses the EASL core (weight loss, Mediterranean-like quality, no sugary drinks, limit ultra-processed food, no alcohol).",
  "EASL-EASD-EASO 2024 MASLD guideline (PMC11519095).",
  "Use the EASL pattern for ALT, AST, GGT; turmeric only as a cooking spice; herbal tonics and extract pills in go-easy; a light-meal list for bilirubin.");
e("E13", "medium", "nutrition-elements.ts HDL_RAISE (~160-166)",
  "'Fatty fish raises good (HDL) cholesterol' and 'Plant omega-3 raises HDL' overstate food effects; HDL rises mainly with activity, stopping smoking and weight loss.",
  "Clinical reasoning; AHA 2021 dietary guidance makes no HDL-raising claim for fish or flax.",
  "Help level b with the plain note that food changes HDL only a little.");
e("E14", "medium", "nutrition-elements.ts URIC_LOWER (~209-214)",
  "'Citrus / amla: vitamin C lowers urate' (source NIH) and 'Cherries & berries: lower uric acid'. ACR 2020 conditionally advises against vitamin C supplements for gout and makes no cherry recommendation; diet lowers urate only modestly.",
  "2020 ACR gout guideline (search snippets and RheumNow; table blocked).",
  "Keep fruit as food without the urate claim; add ACR limits (alcohol, purines, high-fructose drinks) and 'vitamin C pills' to go-easy; help level b.");
e("E15", "medium", "nutrition-elements.ts mcv.low and mch.low (~354-356)",
  "The text names thalassaemia trait as a cause yet gives only the iron list, with no advice to test ferritin before iron.",
  "Clinical reasoning; MedlinePlus Iron in diet (iron overload exists).",
  "Add 'iron foods help only iron deficiency; ask for a ferritin test before iron tablets'.");
e("E16", "medium", "nutrition-elements.ts ferritin.high (~397)",
  "High ferritin shows IMMUNE_ANTI led by 'Amla & citrus: vitamin C'. Vitamin C raises iron absorption; the list has no 'no iron tablets or tonics' line.",
  "MedlinePlus Iron in diet (vitamin C raises absorption; hemochromatosis: low-iron diet, no iron supplements).",
  "Use an iron-overload list: plant-based meals, tea with meals is fine, no iron or vitamin C pills, no alcohol, less red meat and liver.");
e("E17", "medium", "nutrition-elements.ts THYROID_HYPO and tsh.high (~221-228, ~341)",
  "For high TSH the list frames iodine and Brazil nuts as fixes, with no warning against iodine or kelp supplements and no statement that levothyroxine is the treatment; most underactive thyroids are autoimmune.",
  "ATA statement on excess iodine (no iodine or kelp supplements over 500 mcg; people with thyroid disease more sensitive); ATA Hypothyroidism page (levothyroxine).",
  "Help level b; iodised salt within 5 g; iodine and kelp supplements in go-easy; tablet timing note.");
e("E18", "medium", "nutrition-elements.ts albumin.high, sodium.low, potassium.low with coconut water; AGE_RULES (nutrition-kb.ts ~385-397)",
  "Coconut water stays in the list for a 9-month-old. WHO: no other drinks under 6 months; WHO 2023 complementary feeding: no sugary drinks and limit juice; AAP: no juice under 12 months.",
  "WHO Infant and young child feeding fact sheet; AAP Starting solid foods; coverage.json keysChildEmpty.",
  "Add an AGE_RULES entry hiding coconut water and juices under 12 months; offer small sips of water from 6 months.");
e("E19", "medium", "nutrition-elements.ts potassium.high (~313)",
  "Eat list is 'Apple & berries' and 'White rice & refined grains'; nothing warns about salt substitutes, packaged foods or juices, the potassium sources KDIGO names.",
  "KDIGO 2024 PP 3.11.5.2 and text on salt substitutes, juices and processed foods.",
  "Lower-potassium fruit and leached vegetables, staples, eggs; go-easy salt substitutes, processed foods, juices, coconut water, dried fruit.");
e("E20", "medium", "nutrition-elements.ts semen-volume (shukraFix, ~448)",
  "'Low volume usually reflects hydration' is not supported; low volume most often reflects an incomplete collection or a short abstinence, and with an acidic pH it can mean duct obstruction.",
  "EAU 2025 male infertility chapter (low volume with acidic pH: TRUS for ejaculatory duct obstruction; volume under 1.0 ml and pH under 7.0 in azoospermia: check for absent vasa).",
  "Remove the hydration claim; help level c; doctor line about repeat collection and scan.");
e("E21", "low", "nutrition-elements.ts semen-ph.high (~459)",
  "Only infection is named. pH rises when the sample waits before testing, and the upper limit is lab-specific (EAU gives only a lower threshold, pH over 7.2).",
  "EAU 2025 Table 11.2 (consensus pH over 7.2).",
  "Say that a delay before testing raises pH and ask whether the sample was tested within an hour.");
e("E22", "low", "nutrition-elements.ts IRON_RAISE 'Beetroot' and 'Pomegranate' (~113-114), 'Dates & jaggery' (~115)",
  "Beetroot and pomegranate are low in iron; dates and jaggery are sugar-dense and called 'iron-rich'. They take list places from real iron sources and jaggery conflicts with diabetes advice on the same report.",
  "USDA values via mirrors (raw beet about 0.4 to 0.8 mg iron per 100 g; not verified on fdc.nal.usda.gov); MedlinePlus Iron lists greens, legumes, whole grains, dried fruit, meat, eggs but not beetroot; WHO free sugars under 10 percent.",
  "Lead with greens, dals, millets, vitamin C fruit, eggs and meat; keep raisins as the dried-fruit item; drop jaggery from the eat list.");
e("E23", "low", "nutrition-elements.ts sodium.high (~309)",
  "'High sodium usually means dehydration or too much salt.' Eating salt rarely raises blood sodium when thirst and kidneys work; it is a water deficit.",
  "Clinical reasoning.",
  "Say water deficit; keep salty snacks in go-easy.");
e("E24", "low", "nutrition-elements.ts PLATELET_RAISE 'Pumpkin: vitamin A supports platelets' (~243); IMMUNE_ANTI 'Colorful vegetables: antioxidants and zinc' (~250)",
  "No evidence that vitamin A raises platelets; vegetables are not a meaningful zinc source.",
  "Clinical reasoning.",
  "Drop the pumpkin claim; name nuts, seeds, dals and dairy for zinc.");
e("E25", "low", "nutrition-kb.ts MALE_FERTILITY goEasy 'Alcohol: lowers testosterone and sperm quality' (~130), 'Heat to the testes' source WHO (~146)",
  "EAU says moderate alcohol did not harm semen parameters while heavy intake (over 2 drinks a day) lowers testosterone; the heat line's WHO source was not found.",
  "EAU 2025 male infertility chapter.",
  "Word it as heavy alcohol; cite EAU for smoking, alcohol, obesity and activity.");
e("E26", "medium", "src/report/buildLabCatalog.ts alias matching (refMatch in coverage.json)",
  "Wrong mappings feed the wrong nutrition: urine RBC is graded as blood 'rbc' (a urine finding in the Blood tab), pCO2 as 'bicarbonate', MPV and PDW as 'platelets', VLDL as 'ldl', PT seconds as 'pt-inr'.",
  "coverage.json refMatch (51 reference keys; 10 reach Nutrition through aliases).",
  "Give these tests their own keys (evidence.json unreachedTests has entries for urine RBC and the others) or stop the alias match.");
e("E27", "medium", "src/report/organPanels.ts and the 41 reference-range tests with no panel key",
  "Urine pH, specific gravity, pus cells, bacteria, magnesium, zinc, vitamins A, E, B1, B6, PTH, PSA, tumour markers, amylase, lipase, transferrin saturation and others never reach any nutrition surface, so a urine routine or a vitamin panel shows no Nutrition content at all.",
  "coverage.json referenceRangeKeysNotInOrganPanels and trace 'synthetic urine routine'.",
  "Add panel keys for them; evidence.json unreachedTests gives category, foods and doctor line for each.");
e("E28", "low", "nutrition-elements.ts FERTILITY and other bundles cite 'HARVARD', 'NIH' and classical texts as sources for claims this audit could not match to a fetched guideline",
  "Several 'why' lines rest on a source label with no URL (for example 'Walnuts: in trials ... improved sperm count' tagged NIH, 'Sun-exposed mushrooms' tagged Harvard). The user asked for honest sources.",
  "Source labels in SOURCE_LABELS (nutrition-kb.ts ~56-70) have no URLs.",
  "Attach a URL to every source id and mark claims that rest on a single trial or on tradition.");

module.exports = { ERR };
