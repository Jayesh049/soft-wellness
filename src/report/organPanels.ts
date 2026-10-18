/**
 * Organ knowledge base — maps each major organ/system to the lab "elements"
 * (biomarkers) that doctors use to judge its health.
 *
 * For every element we keep:
 *  - the normal ("perfect") range + unit
 *  - WHY doctors consider that range healthy (plain-language reasoning)
 *  - which exercises / lifestyle steps help bring it back into range
 *
 * Education / synthetic demo only — NOT medical advice.
 */

export type OrganBodyRegion =
  | "head"
  | "neck"
  | "chest"
  | "upper-abdomen"
  | "mid-abdomen"
  | "lower-abdomen"
  | "skeleton";

/**
 * Sex/age-specific reference range that overrides normalLow/High when the
 * patient's sex (and optionally age) is known. The first matching variant wins;
 * otherwise we fall back to normalLow/normalHigh. Sources cited per element.
 */
export type ReferenceVariant = {
  sex?: "M" | "F";
  ageMin?: number;
  ageMax?: number;
  low?: number;
  high?: number;
  /** Human-readable range for this variant, e.g. "13.0-17.0 g/dL". */
  text: string;
};

export type OrganElement = {
  /** Stable key, e.g. "alt". */
  key: string;
  /** Display name, e.g. "ALT (SGPT)". */
  name: string;
  /** Aliases used to find this element inside the report text. */
  aliases: string[];
  unit: string;
  /** Lower bound of the normal range (omit for "no lower bound" markers). */
  normalLow?: number;
  /** Upper bound of the normal range. */
  normalHigh?: number;
  /** Human-readable normal range, e.g. "7-56 U/L". */
  normalText: string;
  /**
   * Optional sex/age-specific ranges (override normalLow/High). Used by
   * interpretLab.ts when the patient's sex/age is known.
   */
  variants?: ReferenceVariant[];
  /** Why doctors consider the normal range healthy. */
  whyNormalMatters: string;
  /** Exercises / lifestyle steps that help normalise this value. */
  fixes: string[];
  /**
   * The direction the fix lines without a "Low:" or "High:" prefix are written
   * for ("Reduce sugary drinks" lowers a high glucose). They are not shown for
   * a value in the other direction, nor for a value with no verdict.
   */
  fixesFor?: "high" | "low";
};

/** The one fix line for a low blood glucose: the lifestyle lines are written for a high one. */
const LOW_SUGAR_LINE =
  "Low blood sugar needs prompt medical advice: if there is shaking, sweating, confusion or drowsiness, take a sugary drink or food and get help now.";

export type OrganPanel = {
  organSlug: string;
  organName: string;
  bodyRegion: OrganBodyRegion;
  summary: string;
  elements: OrganElement[];
};

export const ORGAN_PANELS: OrganPanel[] = [
  {
    organSlug: "liver",
    organName: "Liver",
    bodyRegion: "upper-abdomen",
    summary:
      "The liver filters blood, processes nutrients and medicines, and makes bile. These enzymes and proteins show how well its cells are working.",
    elements: [
      {
        key: "alt",
        fixesFor: "high",
        name: "ALT (SGPT)",
        aliases: ["sgpt", "alanine aminotransferase", "alanine transaminase"],
        unit: "U/L",
        normalLow: 7,
        normalHigh: 56,
        normalText: "7-56 U/L",
        whyNormalMatters:
          "ALT lives inside liver cells. A level in range usually means liver cells are not leaking this enzyme, a sign the liver is not inflamed.",
        fixes: [
          "30 min brisk walking 5x/week to reduce liver fat",
          "Cut sugar and alcohol",
          "Lose 5-10% body weight if overweight"
        ]
      },
      {
        key: "ast",
        fixesFor: "high",
        name: "AST (SGOT)",
        aliases: ["sgot", "aspartate aminotransferase", "aspartate transaminase"],
        unit: "U/L",
        normalLow: 8,
        normalHigh: 48,
        normalText: "8-48 U/L",
        whyNormalMatters:
          "AST is found in liver and muscle cells. A normal value means little cell damage is releasing it into the blood.",
        fixes: [
          "Aerobic exercise 150 min/week",
          "Avoid alcohol and unnecessary painkillers",
          "Stay well hydrated"
        ]
      },
      {
        key: "alp",
        fixesFor: "high",
        name: "ALP",
        aliases: ["alkaline phosphatase"],
        unit: "U/L",
        normalLow: 44,
        normalHigh: 147,
        normalText: "44-147 U/L",
        whyNormalMatters:
          "ALP rises when bile ducts are blocked. A normal level means bile is draining freely from the liver.",
        fixes: [
          "Maintain a healthy weight",
          "Eat fiber-rich foods to support bile flow",
          "Limit fatty/fried foods"
        ]
      },
      {
        key: "ggt",
        fixesFor: "high",
        name: "GGT",
        aliases: [
          "gamma glutamyltransferase",
          "gamma-glutamyl transferase",
          "gamma glutamyl",
          "gamma gt",
          "ggt"
        ],
        unit: "U/L",
        normalLow: 9,
        normalHigh: 48,
        normalText: "9-48 U/L",
        whyNormalMatters:
          "GGT is very sensitive to alcohol and bile-duct stress. A normal value suggests the liver isn't under chemical strain.",
        fixes: ["Stop alcohol for a few weeks", "Hydrate well", "Avoid processed foods"]
      },
      {
        key: "bilirubin",
        fixesFor: "high",
        name: "Total Bilirubin",
        aliases: ["bilirubin - total", "bilirubin", "total bilirubin", "t.bilirubin", "tbili"],
        unit: "mg/dL",
        normalLow: 0.1,
        normalHigh: 1.2,
        normalText: "0.1-1.2 mg/dL",
        whyNormalMatters:
          "Bilirubin is waste from old red cells. A normal level means the liver is clearing it properly, so no jaundice.",
        fixes: [
          "Stay hydrated",
          "Eat liver-friendly foods (leafy greens, beetroot)",
          "Avoid alcohol"
        ]
      },
      {
        key: "albumin",
        fixesFor: "low",
        name: "Albumin",
        aliases: ["albumin", "serum albumin"],
        unit: "g/dL",
        normalLow: 3.5,
        normalHigh: 5.0,
        normalText: "3.5-5.0 g/dL",
        whyNormalMatters:
          "Albumin is a protein the liver makes. A normal level shows the liver's manufacturing function is strong.",
        fixes: [
          "Eat adequate protein (eggs, dal, fish)",
          "Resistance/strength training 2x/week",
          "Treat any underlying infection"
        ]
      },
      {
        key: "direct-bilirubin",
        name: "Direct Bilirubin",
        aliases: ["direct bilirubin", "bilirubin direct", "conjugated bilirubin", "d.bilirubin", "dbili"],
        unit: "mg/dL",
        normalLow: 0,
        normalHigh: 0.3,
        normalText: "0-0.3 mg/dL",
        whyNormalMatters:
          "Direct bilirubin is processed by the liver. Elevated levels suggest bile-duct obstruction (stones, tumors).",
        fixes: ["See a doctor if elevated — may indicate bile duct blockage", "Avoid fatty foods", "Ultrasound abdomen recommended"]
      },
      {
        key: "indirect-bilirubin",
        name: "Indirect Bilirubin",
        aliases: ["indirect bilirubin", "bilirubin indirect", "unconjugated bilirubin", "i.bilirubin"],
        unit: "mg/dL",
        normalLow: 0.1,
        normalHigh: 0.8,
        normalText: "0.1-0.8 mg/dL",
        whyNormalMatters:
          "Indirect bilirubin rises when red blood cells break down too fast. A normal level means red cell lifespan is intact.",
        fixes: ["Check for hemolysis or Gilbert's syndrome if elevated", "Stay hydrated", "Eat iron-rich foods if associated with anemia"]
      },
      {
        key: "total-protein",
        name: "Total Protein",
        aliases: ["total protein", "serum total protein", "protein total"],
        unit: "g/dL",
        normalLow: 6.0,
        normalHigh: 8.3,
        normalText: "6.0-8.3 g/dL",
        whyNormalMatters:
          "Total protein (albumin + globulin) reflects nutritional status and liver/immune function.",
        fixes: ["Increase dietary protein if low", "Rule out liver or kidney disease", "Check for infection/inflammation if high"]
      }
    ]
  },
  {
    organSlug: "kidney",
    organName: "Kidneys",
    bodyRegion: "mid-abdomen",
    summary:
      "The kidneys filter waste and balance salts and water. These tests show how well they are cleaning the blood.",
    elements: [
      {
        key: "creatinine",
        fixesFor: "high",
        name: "Creatinine",
        aliases: ["creatinine", "serum creatinine", "s.creatinine"],
        unit: "mg/dL",
        normalLow: 0.6,
        normalHigh: 1.3,
        normalText: "0.6-1.3 mg/dL",
        // Sex-specific (Mayo Clinic).
        variants: [
          { sex: "M", low: 0.74, high: 1.35, text: "0.74-1.35 mg/dL (male)" },
          { sex: "F", low: 0.59, high: 1.04, text: "0.59-1.04 mg/dL (female)" }
        ],
        whyNormalMatters:
          "Creatinine is muscle waste cleared only by the kidneys. A normal level means filtration is working well.",
        fixes: [
          "Drink enough water through the day",
          "Limit very high-protein/creatine supplements",
          "Control blood pressure and sugar"
        ]
      },
      {
        key: "egfr",
        fixesFor: "low",
        name: "eGFR",
        aliases: ["egfr", "gfr", "estimated gfr", "glomerular filtration"],
        unit: "mL/min",
        normalLow: 90,
        // No upper bound: eGFR is "higher is better" and the reference is a
        // floor (KDIGO stages G1 ≥90). A cap of 120 contradicted normalText and
        // flagged healthy young adults filtering at 125 as "high".
        normalText: "≥ 90 mL/min/1.73m²",
        whyNormalMatters:
          "eGFR estimates how fast the kidneys filter blood. A high value means strong filtering capacity.",
        fixes: [
          "Keep blood pressure < 130/80",
          "Reduce salt intake",
          "Moderate aerobic exercise"
        ]
      },
      {
        key: "urea",
        fixesFor: "high",
        name: "Urea",
        aliases: ["urea", "blood urea", "serum urea"],
        unit: "mg/dL",
        normalLow: 19.26,
        normalHigh: 49.22,
        normalText: "19.26-49.22 mg/dL",
        whyNormalMatters:
          "Urea is protein waste. A normal level means the kidneys are removing it and you're well hydrated.",
        fixes: ["Stay hydrated", "Balance protein intake", "Avoid dehydration during exercise"]
      },
      {
        key: "bun",
        fixesFor: "high",
        name: "Blood Urea Nitrogen (BUN)",
        aliases: ["bun", "blood urea nitrogen", "urea nitrogen"],
        unit: "mg/dL",
        normalLow: 9.0,
        normalHigh: 23.0,
        normalText: "9.0-23.0 mg/dL",
        whyNormalMatters:
          "BUN is the nitrogen portion of urea. Labs often print BUN separately from urea (≈ 2.14× conversion).",
        fixes: ["Stay hydrated", "Balance protein intake", "Correlate with creatinine and eGFR"]
      },
      {
        key: "uric-acid",
        fixesFor: "high",
        name: "Uric Acid",
        aliases: ["uric acid", "urate"],
        unit: "mg/dL",
        normalLow: 3.5,
        normalHigh: 7.2,
        normalText: "3.5-7.2 mg/dL",
        // Sex-specific (Mayo Clinic).
        variants: [
          { sex: "M", low: 3.4, high: 7.0, text: "3.4-7.0 mg/dL (male)" },
          { sex: "F", low: 2.4, high: 6.0, text: "2.4-6.0 mg/dL (female)" }
        ],
        whyNormalMatters:
          "High uric acid can crystallise in joints (gout) and kidneys. A normal level protects joints and kidneys.",
        fixes: [
          "Limit red meat, organ meat and alcohol",
          "Drink more water",
          "Maintain a healthy weight"
        ]
      },
      {
        key: "sodium",
        fixesFor: "high",
        name: "Sodium",
        aliases: ["sodium", "na+", "serum sodium"],
        unit: "mEq/L",
        normalLow: 135,
        normalHigh: 145,
        normalText: "135-145 mEq/L",
        whyNormalMatters:
          "Sodium controls fluid balance and nerve signals. A normal level keeps blood pressure and hydration stable.",
        fixes: ["Balance fluid intake", "Avoid excess salty/processed food", "Treat underlying causes"]
      },
      {
        key: "potassium",
        fixesFor: "low",
        name: "Potassium",
        aliases: ["potassium", "k+", "serum potassium"],
        unit: "mEq/L",
        normalLow: 3.5,
        normalHigh: 5.1,
        normalText: "3.5-5.1 mEq/L",
        whyNormalMatters:
          "Potassium keeps the heartbeat steady. A normal level prevents dangerous rhythm problems.",
        fixes: [
          "Eat balanced fruits/veg (banana, spinach)",
          "Follow your doctor on supplements",
          "Stay hydrated"
        ]
      },
      {
        key: "chloride",
        name: "Chloride",
        aliases: ["chloride", "cl-", "serum chloride"],
        unit: "mEq/L",
        normalLow: 98,
        normalHigh: 107,
        normalText: "98-107 mEq/L",
        whyNormalMatters:
          "Chloride works with sodium to maintain fluid balance and acid-base equilibrium.",
        fixes: ["Balance sodium intake", "Stay well hydrated", "Treat any vomiting or diarrhea promptly"]
      },
      {
        key: "bicarbonate",
        name: "Bicarbonate (HCO₃)",
        aliases: ["bicarbonate", "hco3", "co2", "total co2", "bicarb"],
        unit: "mEq/L",
        normalLow: 22,
        normalHigh: 29,
        normalText: "22-29 mEq/L",
        whyNormalMatters:
          "Bicarbonate buffers blood pH. A normal level means the kidneys and lungs are keeping the blood from becoming too acidic or alkaline.",
        fixes: ["Ensure adequate hydration", "Treat underlying respiratory or kidney causes if abnormal", "Avoid extreme diets that affect acid-base balance"]
      }
    ]
  },
  {
    organSlug: "heart",
    organName: "Heart & Blood Vessels",
    bodyRegion: "chest",
    summary:
      "Cholesterol, blood pressure and heart proteins give clues about the heart and the arteries.",
    elements: [
      {
        key: "ldl",
        fixesFor: "high",
        name: "LDL Cholesterol",
        aliases: ["cholesterol - ldl", "ldl cholesterol", "ldl-c", "low density lipoprotein"],
        unit: "mg/dL",
        normalHigh: 100,
        normalText: "< 100 mg/dL",
        whyNormalMatters:
          "LDL is the 'bad' cholesterol that clogs arteries. A low level keeps arteries open and lowers heart-attack risk.",
        fixes: [
          "150 min/week aerobic exercise",
          "Eat oats, nuts and soluble fiber",
          "Cut trans/saturated fats"
        ]
      },
      {
        key: "hdl",
        fixesFor: "low",
        name: "HDL Cholesterol",
        aliases: ["hdl", "hdl cholesterol", "hdl-c", "high density lipoprotein"],
        unit: "mg/dL",
        normalLow: 40,
        normalText: "> 40 mg/dL (higher is better)",
        // Sex-specific low-HDL risk thresholds (NCEP ATP III: M<40, F<50).
        variants: [
          { sex: "M", low: 40, text: "> 40 mg/dL (male)" },
          { sex: "F", low: 50, text: "> 50 mg/dL (female)" }
        ],
        whyNormalMatters:
          "HDL is the 'good' cholesterol that carries fat away from arteries. A higher level is protective for the heart.",
        fixes: [
          "Regular aerobic exercise",
          "Use healthy fats (olive oil, nuts)",
          "Quit smoking"
        ]
      },
      {
        key: "triglycerides",
        fixesFor: "high",
        name: "Triglycerides",
        aliases: ["triglycerides", "tg", "trigs"],
        unit: "mg/dL",
        normalHigh: 150,
        normalText: "< 150 mg/dL",
        whyNormalMatters:
          "Triglycerides are blood fats. A level in range usually means fat is not building up in the blood.",
        fixes: ["Reduce sugar and refined carbs", "Exercise regularly", "Limit alcohol"]
      },
      {
        key: "total-cholesterol",
        fixesFor: "high",
        name: "Total Cholesterol",
        aliases: ["total cholesterol", "cholesterol total", "cholesterol, total", "serum cholesterol"],
        unit: "mg/dL",
        normalHigh: 200,
        normalText: "< 200 mg/dL",
        whyNormalMatters:
          "Total cholesterol sums all blood fats. Keeping it in range lowers the chance of artery blockage.",
        fixes: ["Heart-healthy diet", "Daily physical activity", "Maintain healthy weight"]
      },
      {
        key: "troponin",
        fixesFor: "high",
        name: "Troponin",
        aliases: ["troponin", "trop i", "troponin i", "troponin t"],
        unit: "ng/mL",
        normalHigh: 0.04,
        normalText: "< 0.04 ng/mL",
        whyNormalMatters:
          "Troponin leaks out only when heart muscle is damaged. A normal value means no active heart-muscle injury.",
        fixes: [
          "Emergency marker — seek care if elevated",
          "Control BP, sugar and cholesterol long-term"
        ]
      },
      {
        key: "homocysteine",
        fixesFor: "high",
        name: "Homocysteine",
        aliases: ["homocysteine", "hcy", "total homocysteine"],
        unit: "µmol/L",
        normalHigh: 15,
        normalText: "< 15 µmol/L",
        whyNormalMatters:
          "High homocysteine damages artery walls, raising heart disease and stroke risk. A normal level means the arteries are protected.",
        fixes: ["Increase B6, B12 and folate (leafy greens, legumes)", "Reduce red meat and alcohol", "Quit smoking"]
      },
      {
        key: "lipoprotein-a",
        fixesFor: "high",
        name: "Lipoprotein (a)",
        aliases: ["lipoprotein a", "lp(a)", "lpa", "lipoprotein(a)"],
        unit: "mg/dL",
        normalHigh: 30,
        normalText: "< 30 mg/dL",
        whyNormalMatters:
          "Lp(a) is a genetic cardiovascular risk factor. A normal level means lower inherited risk of coronary artery disease.",
        fixes: ["Mainly genetic — inform your cardiologist", "Manage all other modifiable risk factors aggressively", "Niacin therapy in discussion with cardiologist"]
      },
      {
        key: "bnp",
        fixesFor: "high",
        name: "BNP / NT-proBNP",
        aliases: ["bnp", "brain natriuretic peptide", "nt-probnp", "nt probnp", "proBNP"],
        unit: "pg/mL",
        normalHigh: 100,
        normalText: "< 100 pg/mL (BNP)",
        whyNormalMatters:
          "BNP is released when the heart is under mechanical stress. A normal value means the heart chambers are not overstretched.",
        fixes: ["Elevated BNP requires urgent cardiac evaluation", "Reduce salt and fluid intake as directed", "Diuretics and ACE inhibitors per cardiologist"]
      }
    ]
  },
  {
    organSlug: "pancreas",
    organName: "Pancreas & Blood Sugar",
    bodyRegion: "upper-abdomen",
    summary:
      "The pancreas makes insulin to control blood sugar. These tests show how well blood sugar is being managed.",
    elements: [
      {
        key: "fasting-glucose",
        fixesFor: "high",
        name: "Fasting Glucose",
        aliases: ["glucose - fasting", "fasting glucose", "fasting blood sugar", "fbs", "glucose fasting", "fasting blood glucose", "fasting plasma glucose", "fbg", "fpg"],
        unit: "mg/dL",
        normalLow: 70,
        normalHigh: 99,
        normalText: "70-99 mg/dL",
        whyNormalMatters:
          "Fasting glucose shows your baseline sugar. A normal level means insulin is keeping sugar controlled overnight.",
        fixes: [
          "Walk 10-15 min after meals",
          "Reduce sugary drinks and refined carbs",
          "Strength training 2-3x/week",
          LOW_SUGAR_LINE
        ]
      },
      {
        key: "hba1c",
        fixesFor: "high",
        name: "HbA1c",
        aliases: ["hba1c", "hb a1c", "a1c", "glycated hemoglobin", "glycosylated hemoglobin"],
        unit: "%",
        normalHigh: 5.7,
        normalText: "< 5.7 %",
        whyNormalMatters:
          "HbA1c reflects average sugar over ~3 months. A normal value means good long-term sugar control and low diabetes risk.",
        fixes: [
          "Consistent aerobic + resistance exercise",
          "Portion-controlled, low-GI diet",
          "Lose excess weight gradually"
        ]
      },
      {
        key: "post-prandial-glucose",
        fixesFor: "high",
        name: "Post-Prandial Glucose",
        aliases: ["post prandial glucose", "pp glucose", "2 hour glucose", "postprandial blood sugar", "ppbs", "2hr glucose"],
        unit: "mg/dL",
        normalHigh: 140,
        normalText: "< 140 mg/dL (2-hr after meal)",
        whyNormalMatters:
          "Post-meal glucose shows how fast insulin lowers sugar after eating. A normal value means healthy insulin response.",
        fixes: ["Walk 10-15 min after every meal", "Choose low-GI foods (oats, pulses, vegetables)", "Avoid sugary drinks with meals", LOW_SUGAR_LINE]
      },
      {
        key: "fasting-insulin",
        fixesFor: "high",
        name: "Fasting Insulin",
        aliases: ["fasting insulin", "insulin fasting", "serum insulin"],
        unit: "µIU/mL",
        normalLow: 2,
        normalHigh: 25,
        normalText: "2-25 µIU/mL",
        whyNormalMatters:
          "Fasting insulin reflects insulin resistance. A normal level means cells respond well to insulin — lower diabetes and heart risk.",
        fixes: ["Ask your doctor whether a structured eating plan suits you", "Reduce processed carbohydrates", "30+ min exercise 5 days/week"]
      },
      {
        key: "c-peptide",
        name: "C-Peptide",
        aliases: ["c-peptide", "c peptide", "connecting peptide"],
        unit: "ng/mL",
        normalLow: 0.5,
        normalHigh: 2.0,
        normalText: "0.5-2.0 ng/mL",
        whyNormalMatters:
          "C-Peptide measures the pancreas's own insulin production. A normal level means the beta cells are functioning.",
        fixes: ["Protect beta cell function with weight management", "See endocrinologist if low (may indicate Type 1 diabetes)", "High C-Peptide with high sugar suggests Type 2 insulin resistance"]
      }
    ]
  },
  {
    organSlug: "thyroid",
    organName: "Thyroid",
    bodyRegion: "neck",
    summary:
      "The thyroid sets your metabolism. These hormones show whether it is running at the right speed.",
    elements: [
      {
        key: "tsh",
        fixesFor: "high",
        name: "TSH",
        aliases: ["tsh", "thyroid stimulating hormone", "thyrotropin"],
        unit: "mIU/L",
        normalLow: 0.4,
        normalHigh: 4.0,
        normalText: "0.4-4.0 mIU/L",
        whyNormalMatters:
          "TSH is the brain's signal to the thyroid. A normal level means the thyroid is producing just the right amount of hormone.",
        fixes: [
          "Regular exercise to support metabolism",
          "Ensure adequate iodine/selenium in diet",
          "Manage stress and sleep"
        ]
      },
      {
        key: "t4",
        fixesFor: "low",
        name: "T4, Total",
        aliases: ["t4, total", "t4 total", "total t4", "thyroxine"],
        unit: "ng/dL",
        normalLow: 0.8,
        normalHigh: 1.8,
        normalText: "0.8-1.8 ng/dL",
        whyNormalMatters:
          "T4 is the main thyroid hormone. A normal level keeps energy, weight and temperature regulation balanced.",
        fixes: ["Balanced diet", "Consistent sleep schedule", "Follow thyroid medication if prescribed"]
      },
      {
        key: "t3",
        fixesFor: "low",
        name: "T3, Total",
        aliases: ["t3, total", "t3 total", "total t3", "triiodothyronine"],
        unit: "pg/mL",
        normalLow: 2.3,
        normalHigh: 4.2,
        normalText: "2.3-4.2 pg/mL",
        whyNormalMatters:
          "T3 is the active thyroid hormone. A normal level means cells are getting the right metabolic 'speed'.",
        fixes: ["Regular activity", "Adequate protein and micronutrients", "Reduce chronic stress"]
      },
      {
        key: "free-t4",
        fixesFor: "low",
        name: "Free T4",
        aliases: ["free t4", "ft4", "free thyroxine", "t4 free"],
        unit: "ng/dL",
        normalLow: 0.8,
        normalHigh: 1.8,
        normalText: "0.8-1.8 ng/dL",
        whyNormalMatters:
          "Free T4 is the unbound active form. It more accurately reflects thyroid output than total T4.",
        fixes: ["Follow prescribed levothyroxine dose if on treatment", "Consistent medication timing on empty stomach", "Recheck 6 weeks after any dose change"]
      },
      {
        key: "free-t3",
        fixesFor: "low",
        name: "Free T3",
        aliases: ["free t3", "ft3", "free triiodothyronine", "t3 free"],
        unit: "pg/mL",
        normalLow: 2.3,
        normalHigh: 4.2,
        normalText: "2.3-4.2 pg/mL",
        whyNormalMatters:
          "Free T3 is the most active thyroid hormone. Low Free T3 with normal TSH can cause persistent fatigue ('euthyroid sick').",
        fixes: ["Ensure adequate selenium and zinc", "Reduce stress (cortisol suppresses T3 conversion)", "Discuss T3 supplementation with endocrinologist if symptomatic"]
      },
      {
        key: "anti-tpo",
        fixesFor: "high",
        name: "Anti-TPO Antibodies",
        aliases: ["anti tpo", "anti-tpo", "thyroid peroxidase antibody", "tpo antibody", "tpo ab"],
        unit: "IU/mL",
        normalHigh: 35,
        normalText: "< 35 IU/mL",
        whyNormalMatters:
          "Anti-TPO antibodies indicate autoimmune thyroid disease (Hashimoto's). A normal level means no autoimmune attack on the thyroid.",
        fixes: ["Gluten-free diet may reduce antibodies in sensitive individuals", "Ask your endocrinologist before taking selenium", "Regular TSH monitoring annually if elevated"]
      }
    ]
  },
  {
    organSlug: "blood",
    organName: "Blood & Bone Marrow",
    bodyRegion: "skeleton",
    summary:
      "Blood counts (CBC) show oxygen-carrying capacity, immune cells and clotting, all made in the bone marrow.",
    elements: [
      {
        key: "hemoglobin",
        fixesFor: "low",
        name: "Hemoglobin",
        aliases: ["hemoglobin", "haemoglobin", "hb", "hgb"],
        unit: "g/dL",
        normalLow: 12,
        normalHigh: 17,
        normalText: "12-17 g/dL",
        // Sex-specific (Mayo/WHO anemia cutoffs M<13, F<12 g/dL).
        variants: [
          { sex: "M", low: 13, high: 17, text: "13-17 g/dL (male)" },
          { sex: "F", low: 12, high: 15.5, text: "12-15.5 g/dL (female)" }
        ],
        whyNormalMatters:
          "Hemoglobin carries oxygen. A level in range usually means the blood can carry enough oxygen to the tissues.",
        fixes: [
          "Eat iron-rich foods (spinach, legumes, lean meat)",
          "Pair iron with vitamin C",
          "Treat any source of blood loss"
        ]
      },
      {
        key: "wbc",
        name: "WBC Count",
        aliases: [
          "total leucocyte count",
          "total leukocyte count",
          "white blood cell",
          "leukocyte",
          "leucocyte",
          "wbc",
          "wbc count",
          // Indian lab reports abbreviate the total leucocyte count as TLC.
          "tlc"
        ],
        unit: "cells/µL",
        normalLow: 4000,
        normalHigh: 11000,
        normalText: "4,000-11,000 /µL",
        whyNormalMatters:
          "WBCs fight infection. A normal count means the immune system is balanced — not fighting infection nor suppressed.",
        fixes: ["Sleep 7-8 hrs", "Balanced diet with vitamins", "Manage stress; treat infections"]
      },
      {
        key: "rbc",
        fixesFor: "low",
        name: "RBC Count",
        aliases: ["rbc", "red blood cell", "erythrocyte count"],
        unit: "million/µL",
        normalLow: 4.2,
        normalHigh: 5.9,
        normalText: "4.2-5.9 million/µL",
        whyNormalMatters:
          "RBCs carry oxygen around the body. A normal count supports stamina and prevents anemia.",
        fixes: ["Iron, B12 and folate-rich foods", "Stay hydrated", "Regular moderate exercise"]
      },
      {
        key: "platelets",
        name: "Platelets",
        aliases: ["platelet", "platelets", "plt", "platelet count"],
        unit: "/µL",
        normalLow: 150000,
        normalHigh: 450000,
        normalText: "150,000-450,000 /µL",
        whyNormalMatters:
          "Platelets help blood clot. A normal count means you can stop bleeding without forming dangerous clots.",
        fixes: ["Balanced nutrition", "Avoid excess alcohol", "Treat underlying causes"]
      },
      {
        key: "hematocrit",
        name: "Hematocrit",
        aliases: ["hematocrit", "haematocrit", "hct", "pcv", "packed cell volume"],
        unit: "%",
        normalLow: 36,
        normalHigh: 50,
        normalText: "36-50 %",
        // Sex-specific (Mayo Clinic).
        variants: [
          { sex: "M", low: 41, high: 50, text: "41-50 % (male)" },
          { sex: "F", low: 36, high: 48, text: "36-48 % (female)" }
        ],
        whyNormalMatters:
          "Hematocrit is the share of blood made of red cells. A normal value means blood is neither too thin nor too thick.",
        fixes: ["Stay hydrated", "Iron-rich diet if low", "Regular exercise"]
      },
      {
        key: "mcv",
        name: "MCV (Mean Corpuscular Volume)",
        aliases: ["mcv", "mean corpuscular volume", "mean cell volume"],
        unit: "fL",
        normalLow: 80,
        normalHigh: 100,
        normalText: "80-100 fL",
        whyNormalMatters:
          "MCV measures red cell size. A low value often points to low iron, a high one to low B12 or folate. A value in range means the red cells are a typical size.",
        fixes: ["Low MCV: iron-rich foods, check for chronic bleeding", "High MCV: B12 and folate supplementation", "Recheck after 3 months of treatment"]
      },
      {
        key: "mch",
        fixesFor: "low",
        name: "MCH (Mean Corpuscular Hemoglobin)",
        aliases: ["mch", "mean corpuscular hemoglobin", "mean cell haemoglobin"],
        unit: "pg",
        normalLow: 27,
        normalHigh: 33,
        normalText: "27-33 pg",
        whyNormalMatters:
          "MCH is how much hemoglobin is in each red cell. Low MCH (hypochromia) means each cell carries less oxygen.",
        fixes: ["Iron-rich diet: spinach, jaggery, lentils", "Vitamin C helps iron absorption", "Rule out thalassaemia if persistently low"]
      },
      {
        key: "rdw-cv",
        name: "RDW-CV",
        aliases: ["rdw", "rdw-cv", "rdw cv", "red cell distribution width", "red blood cell distribution width"],
        unit: "%",
        normalLow: 11.5,
        normalHigh: 14.5,
        normalText: "11.5-14.5 %",
        whyNormalMatters:
          "RDW measures variation in red cell sizes. A normal RDW means red cells are uniform — high RDW suggests mixed nutritional deficiency.",
        fixes: ["High RDW: check iron, B12, and folate levels", "Balanced nutrition with leafy greens and legumes", "See a hematologist if persistently elevated"]
      },
      {
        key: "neutrophils",
        name: "Neutrophils %",
        aliases: ["neutrophil", "neutrophils", "neutrophil %", "poly", "pmn", "segs"],
        unit: "%",
        normalLow: 40,
        normalHigh: 80,
        normalText: "40-80 %",
        whyNormalMatters:
          "Neutrophils are the first responders to bacterial infection. A percentage in range usually means your defense against bacteria is balanced.",
        fixes: ["High: usually indicates bacterial infection — see a doctor", "Low (neutropenia): can indicate viral illness, medications, or bone marrow issue", "Avoid immunosuppressants unless prescribed"]
      },
      {
        key: "lymphocytes",
        name: "Lymphocytes %",
        aliases: ["lymphocyte", "lymphocytes", "lymphocyte %", "lymph %"],
        unit: "%",
        normalLow: 20,
        normalHigh: 40,
        normalText: "20-40 %",
        whyNormalMatters:
          "Lymphocytes fight viral infections and produce antibodies. A normal percentage means the adaptive immune system is balanced.",
        fixes: ["Low: may indicate steroid use, HIV, or post-infection — investigate", "High: common in viral infections (COVID, dengue, EBV)", "Sleep, nutrition and stress management support lymphocyte health"]
      },
      {
        key: "monocytes",
        name: "Monocytes %",
        aliases: ["monocyte", "monocytes", "monocyte %"],
        unit: "%",
        normalLow: 2,
        normalHigh: 10,
        normalText: "2-10 %",
        whyNormalMatters:
          "Monocytes clean up cellular debris and coordinate immune responses. Normal levels indicate balanced innate immunity.",
        fixes: ["Elevated monocytes can signal chronic infection or inflammation", "Anti-inflammatory diet (omega-3, turmeric)", "Investigate TB or autoimmune conditions if persistently elevated"]
      },
      {
        key: "eosinophils",
        name: "Eosinophils %",
        aliases: ["eosinophil", "eosinophils", "eosinophil %", "eos %"],
        unit: "%",
        normalLow: 1,
        normalHigh: 6,
        normalText: "1-6 %",
        whyNormalMatters:
          "Eosinophils fight parasites and mediate allergic responses. A normal level means no significant allergy or parasitic infection.",
        fixes: ["High eosinophils: check for allergies, asthma, or parasites", "Deworm if parasitic infection suspected", "Antihistamines for allergic causes per doctor guidance"]
      },
      {
        key: "basophils",
        name: "Basophils %",
        aliases: ["basophil", "basophils", "basophil %", "baso %"],
        unit: "%",
        normalLow: 0,
        normalHigh: 2,
        normalText: "0-2 %",
        whyNormalMatters:
          "Basophils release histamine during allergic reactions. A very low count is normal; elevated levels are rare and significant.",
        fixes: ["Elevated basophils: rare; a hematologist checks for myeloproliferative disorders", "Normal levels require no specific action", "Monitor in context of full WBC differential"]
      },
      {
        key: "absolute-neutrophils",
        name: "Absolute Neutrophil Count",
        aliases: ["absolute neutrophil count", "absolute neutrophil", "anc"],
        unit: "10^3/µL",
        normalLow: 2,
        normalHigh: 7,
        normalText: "2-7 10^3/µL",
        whyNormalMatters: "Absolute neutrophil count (ANC) is the infection-fighting white-cell count used clinically.",
        fixes: ["Low ANC: infection risk — seek care if febrile", "High ANC: often bacterial infection or stress response"]
      },
      {
        key: "absolute-lymphocytes",
        name: "Absolute Lymphocyte Count",
        aliases: ["absolute lymphocyte count", "absolute lymphocyte", "alc"],
        unit: "10^3/µL",
        normalLow: 1,
        normalHigh: 3,
        normalText: "1-3 10^3/µL",
        whyNormalMatters: "Absolute lymphocyte count reflects viral/immune status beyond the percentage alone.",
        fixes: ["Interpret with the differential % and clinical context"]
      },
      {
        key: "absolute-monocytes",
        name: "Absolute Monocyte Count",
        aliases: ["absolute monocyte count", "absolute monocyte", "amc"],
        unit: "10^3/µL",
        normalLow: 0.2,
        normalHigh: 1,
        normalText: "0.2-1 10^3/µL",
        whyNormalMatters: "Absolute monocyte count complements the monocyte percentage.",
        fixes: ["Persistently high values warrant investigation for chronic inflammation"]
      },
      {
        key: "absolute-eosinophils",
        name: "Absolute Eosinophil Count",
        aliases: ["absolute eosinophil count", "absolute eosinophil", "aec"],
        unit: "10^3/µL",
        normalLow: 0.02,
        normalHigh: 0.5,
        normalText: "0.02-0.5 10^3/µL",
        whyNormalMatters: "Absolute eosinophil count is used for allergy/parasite workups.",
        fixes: ["High AEC: check allergies, asthma, or parasites"]
      },
      {
        key: "absolute-basophils",
        name: "Absolute Basophil Count",
        aliases: ["absolute basophil count", "absolute basophil", "abc"],
        unit: "10^3/µL",
        normalLow: 0.02,
        normalHigh: 0.1,
        normalText: "0.02-0.1 10^3/µL",
        whyNormalMatters: "Absolute basophil count is rarely abnormal; elevated values need specialist review.",
        fixes: ["Elevated ABC: hematology evaluation if persistent"]
      },
      {
        key: "pt-inr",
        name: "PT/INR",
        aliases: ["pt inr", "pt/inr", "inr", "prothrombin time", "pt"],
        unit: "ratio",
        normalLow: 0.9,
        normalHigh: 1.1,
        normalText: "0.9-1.1 (therapeutic: 2.0-3.0)",
        whyNormalMatters:
          "INR measures how fast blood clots. A normal value means the extrinsic clotting pathway is intact — neither too prone to bleeding nor clotting.",
        fixes: ["Elevated INR: check liver function, vitamin K intake, and warfarin dose", "Vitamin K (green leafy vegetables) for low INR", "Urgent evaluation if INR > 4.0"]
      },
      {
        key: "aptt",
        name: "APTT",
        aliases: ["aptt", "aptt seconds", "activated partial thromboplastin time", "ptt"],
        unit: "seconds",
        normalLow: 25,
        normalHigh: 35,
        normalText: "25-35 seconds",
        whyNormalMatters:
          "APTT tests the intrinsic clotting pathway. A normal value means hemophilia factors (VIII, IX) are working correctly.",
        fixes: ["Prolonged APTT: check for hemophilia, anticoagulants, or lupus anticoagulant", "Needs a hematologist's evaluation if persistently elevated", "Stop heparin if therapeutic cause confirmed"]
      },
      {
        key: "fibrinogen",
        name: "Fibrinogen",
        aliases: ["fibrinogen", "serum fibrinogen", "plasma fibrinogen"],
        unit: "mg/dL",
        normalLow: 200,
        normalHigh: 400,
        normalText: "200-400 mg/dL",
        whyNormalMatters:
          "Fibrinogen forms blood clots. High fibrinogen is a cardiovascular risk marker. Low fibrinogen means impaired clotting.",
        fixes: ["Elevated: anti-inflammatory diet, address underlying infection/inflammation", "Low: urgent evaluation for DIC or severe liver disease", "Omega-3 fatty acids reduce fibrinogen levels"]
      }
    ]
  },
  {
    organSlug: "lungs",
    organName: "Lungs",
    bodyRegion: "chest",
    summary:
      "The lungs add oxygen to the blood and remove carbon dioxide. Oxygen saturation shows how well they are working.",
    elements: [
      {
        key: "spo2",
        fixesFor: "low",
        name: "Oxygen Saturation (SpO₂)",
        aliases: ["spo2", "oxygen saturation", "o2 saturation", "sao2"],
        unit: "%",
        normalLow: 95,
        normalHigh: 100,
        normalText: "95-100 %",
        whyNormalMatters:
          "SpO₂ is how much oxygen your blood carries. A normal level means the lungs are oxygenating blood properly.",
        fixes: [
          "Deep-breathing / pranayama exercises",
          "Aerobic activity to build lung capacity",
          "Avoid smoking and polluted air"
        ]
      }
    ]
  },
  {
    organSlug: "bone",
    organName: "Bones",
    bodyRegion: "skeleton",
    summary:
      "Bones store minerals and support the body. Calcium, vitamin D and phosphorus give clues about bone health.",
    elements: [
      {
        key: "calcium",
        fixesFor: "low",
        name: "Calcium",
        aliases: ["calcium", "serum calcium"],
        unit: "mg/dL",
        normalLow: 8.6,
        normalHigh: 10.3,
        normalText: "8.6-10.3 mg/dL",
        whyNormalMatters:
          "Calcium builds bone and powers nerves/muscles. A normal level keeps bones strong and the heartbeat steady.",
        fixes: [
          "Weight-bearing exercise (walking, jogging)",
          "Dairy / fortified foods",
          "Get enough vitamin D"
        ]
      },
      {
        key: "vitamin-d",
        fixesFor: "low",
        name: "Vitamin D",
        aliases: [
          "vitamin d (25-oh)",
          "vitamin d",
          "25-hydroxyvitamin d",
          "25-oh vitamin d",
          "vit d"
        ],
        unit: "ng/mL",
        normalLow: 30,
        normalHigh: 100,
        normalText: "30-100 ng/mL",
        whyNormalMatters:
          "Vitamin D helps absorb calcium. A normal level means your body can actually use the calcium you eat.",
        fixes: [
          "15-20 min sunlight several times a week",
          "Vitamin-D rich foods or supplements",
          "Regular outdoor activity"
        ]
      },
      {
        key: "phosphorus",
        name: "Phosphorus",
        aliases: ["phosphorus", "serum phosphorus", "inorganic phosphorus"],
        unit: "mg/dL",
        normalLow: 2.5,
        normalHigh: 4.5,
        normalText: "2.5-4.5 mg/dL",
        whyNormalMatters:
          "Phosphorus works with calcium for bone strength and energy. A normal level keeps bones and metabolism balanced.",
        fixes: ["Balanced diet", "Manage kidney health", "Avoid excess phosphate additives"]
      }
    ]
  },
  {
    organSlug: "immune",
    organName: "Immune System",
    bodyRegion: "skeleton",
    summary:
      "Inflammation tests and acute-phase proteins show how active the immune system is against infection or inflammation.",
    elements: [
      {
        key: "crp",
        name: "C-Reactive Protein (CRP)",
        aliases: ["crp", "c reactive protein", "c-reactive protein", "hs-crp", "high sensitivity crp"],
        unit: "mg/L",
        normalHigh: 3.3,
        normalText: "0-3.3 mg/L",
        whyNormalMatters:
          "CRP rises within hours of infection or inflammation. A normal level means no significant active inflammation.",
        fixes: ["Elevated CRP: identify source of inflammation or infection", "Anti-inflammatory diet (omega-3, turmeric, berries)", "Treat any underlying infection with antibiotics as directed"]
      },
      {
        key: "esr",
        name: "ESR (Erythrocyte Sedimentation Rate)",
        aliases: ["esr", "erythrocyte sedimentation rate", "sed rate", "sedimentation rate"],
        unit: "mm/hr",
        normalHigh: 10,
        normalText: "0-10 mm/hr",
        // Sex-specific (Westergren) — Tata Men Health print uses 0–10 for adult males.
        variants: [
          { sex: "M", high: 10, text: "0-10 mm/hr (male, lab print)" },
          { sex: "F", high: 20, text: "< 20 mm/hr (female, Westergren)" }
        ],
        whyNormalMatters:
          "ESR rises when proteins coat red cells causing them to clump. A normal ESR means no significant systemic inflammation.",
        fixes: ["Chronically elevated ESR: investigate for TB, autoimmune disease, or malignancy", "Treat identified infection or inflammatory condition", "Recheck after treatment to confirm resolution"]
      },
      {
        key: "procalcitonin",
        name: "Procalcitonin",
        aliases: ["procalcitonin", "pct"],
        unit: "ng/mL",
        normalHigh: 0.25,
        normalText: "< 0.25 ng/mL",
        whyNormalMatters:
          "Procalcitonin rises specifically in bacterial sepsis. A normal level means no significant bacterial infection.",
        fixes: ["Elevated PCT > 0.5: likely bacterial infection — antibiotic treatment needed urgently", "PCT-guided therapy helps determine antibiotic duration", "ICU monitoring required if PCT > 10 ng/mL (sepsis)"]
      },
      {
        key: "iron-serum",
        name: "Iron, Serum",
        aliases: ["iron serum", "serum iron", "iron, serum", "iron"],
        unit: "µg/dL",
        normalLow: 65,
        normalHigh: 175,
        normalText: "65-175 µg/dL",
        whyNormalMatters: "Serum iron reflects circulating iron available for red-cell production.",
        fixes: ["Low: iron-rich diet and investigate blood loss", "High: check ferritin and transferrin saturation"]
      },
      {
        key: "uibc",
        name: "Unsaturated Iron Binding Capacity",
        aliases: ["uibc", "unsaturated iron binding capacity", "unsaturated iron binding", "unsaturated iron"],
        unit: "µg/dL",
        normalLow: 120,
        normalHigh: 470,
        normalText: "120-470 µg/dL",
        whyNormalMatters: "UIBC is the reserve capacity of transferrin to bind more iron.",
        fixes: ["High UIBC often accompanies iron deficiency", "Interpret with serum iron, TIBC and ferritin"]
      },
      {
        key: "tibc",
        name: "Total Iron Binding Capacity",
        aliases: ["tibc", "total iron binding capacity", "total iron binding"],
        unit: "µg/dL",
        normalLow: 250,
        normalHigh: 460,
        normalText: "250-460 µg/dL",
        whyNormalMatters: "TIBC estimates circulating transferrin. High TIBC often means iron deficiency.",
        fixes: ["Correlate with ferritin and transferrin saturation"]
      },
      {
        key: "ferritin",
        name: "Ferritin",
        aliases: ["ferritin", "serum ferritin"],
        unit: "ng/mL",
        normalLow: 30,
        normalHigh: 400,
        normalText: "30-400 ng/mL",
        // Sex-specific (Mayo Clinic).
        variants: [
          { sex: "M", low: 24, high: 336, text: "24-336 ng/mL (male)" },
          { sex: "F", low: 11, high: 307, text: "11-307 ng/mL (female)" }
        ],
        whyNormalMatters:
          "Ferritin is the body's iron storage protein. Low ferritin often means low iron stores (iron-deficiency anemia). High ferritin can mean inflammation or iron overload.",
        fixes: ["Low ferritin: iron-rich diet; ask your doctor whether an iron supplement is needed", "High ferritin: check for liver disease, hemochromatosis, or active infection", "Ferritin is an acute-phase reactant: interpret with CRP"]
      }
    ]
  },
  {
    organSlug: "brain",
    organName: "Brain & Nervous System",
    bodyRegion: "head",
    summary:
      "Vitamin B12 and folate matter for nerve function, myelin and brain health. A shortage can cause nerve and mood symptoms.",
    elements: [
      {
        key: "vitamin-b12",
        name: "Vitamin B12",
        aliases: ["vitamin b12", "b12", "cobalamin", "cyanocobalamin", "vit b12", "vitamin b 12"],
        unit: "pg/mL",
        normalLow: 200,
        normalHigh: 900,
        normalText: "200-900 pg/mL",
        whyNormalMatters:
          "B12 is essential for myelin (nerve insulation) and red cell production. A level in range helps protect against nerve damage, memory problems and megaloblastic anemia.",
        fixes: ["Low B12: your doctor may prescribe B12 tablets or injections; the form and dose depend on the cause", "Vegetarians are at high risk: B12-fortified foods or supplements are essential", "Treat underlying cause: pernicious anemia, malabsorption, or strict vegan diet"]
      },
      {
        key: "folate",
        name: "Folate (Folic Acid)",
        aliases: ["folate", "folic acid", "serum folate", "vitamin b9", "folic", "vitamin b9 (folic acid)"],
        unit: "ng/mL",
        normalLow: 5.38,
        normalText: "≥ 5.38 ng/mL (deficient <3.38; indeterminate 3.38–5.38)",
        whyNormalMatters:
          "Folate is essential for DNA synthesis and neural tube development. A shortage can cause megaloblastic anemia and, in pregnancy, birth defects.",
        fixes: ["Low folate: ask your doctor about a folic acid supplement and the right dose", "Eat leafy greens, legumes, fortified cereals", "Critical for women planning pregnancy: start 3 months before conception"]
      }
    ]
  },
  {
    organSlug: "reproductive",
    organName: "Reproductive System",
    bodyRegion: "lower-abdomen",
    summary:
      "Fertility tests: semen analysis for men and reproductive hormones for women. For most semen results a higher value is better, so a value below the WHO reference limit is flagged.",
    elements: [
      // ── Male / semen analysis (WHO 2021, 6th ed. lower reference limits) ──
      {
        key: "semen-volume",
        name: "Semen Volume",
        aliases: ["semen volume", "ejaculate volume", "volume (semen)", "seminal volume"],
        unit: "mL",
        normalLow: 1.4,
        normalHigh: 5.5,
        normalText: "1.4-5.5 mL",
        whyNormalMatters:
          "Volume reflects the seminal vesicle and prostate secretions that nourish and carry sperm. Too little can mean blockage or retrograde ejaculation.",
        fixes: ["Stay well hydrated", "2-5 days of abstinence before the test for an accurate reading", "See a urologist/andrologist if persistently low"]
      },
      {
        key: "sperm-concentration",
        name: "Sperm Concentration",
        aliases: ["sperm concentration", "sperm density", "concentration (million/ml)"],
        unit: "million/mL",
        normalLow: 16,
        normalText: "≥ 16 million/mL",
        whyNormalMatters:
          "Concentration is how many sperm are packed into each milliliter. Below 16 million/mL (oligozoospermia) lowers the odds of natural conception.",
        fixes: ["Avoid smoking, alcohol and heat (hot tubs, laptops on lap)", "Zinc, folate and antioxidant-rich diet", "Manage weight and treat varicocele/infection if present"]
      },
      {
        key: "total-sperm-count",
        name: "Total Sperm Count",
        aliases: ["total sperm count", "total sperm number", "sperm count"],
        unit: "million",
        normalLow: 39,
        normalText: "≥ 39 million/ejaculate",
        whyNormalMatters:
          "The total number of sperm in the whole ejaculate (concentration × volume). It captures overall sperm production by the testes.",
        fixes: ["Same lifestyle steps as concentration", "Adequate sleep and stress control support hormone levels", "Retest after 3 months (a full sperm cycle)"]
      },
      {
        key: "total-motility",
        name: "Total Motility",
        aliases: ["total motility", "total motility (pr-np)", "total motility (pr+np)", "motility total"],
        unit: "%",
        normalLow: 42,
        normalText: "≥ 42%",
        whyNormalMatters:
          "The share of sperm that are moving at all. Low total motility (asthenozoospermia) means fewer sperm can travel toward the egg.",
        fixes: ["Antioxidants (CoQ10, vitamin C/E) under guidance", "Avoid heat and toxins", "Treat any genital-tract infection"]
      },
      {
        key: "progressive-motility",
        name: "Progressive Motility (PR)",
        aliases: ["progressive motility", "progressive motility (pr)", "pr motility", "rapid progressive"],
        unit: "%",
        normalLow: 30,
        normalText: "≥ 30%",
        whyNormalMatters:
          "Sperm moving forward in a straight line — the movement that actually reaches and fertilises the egg. The most fertility-relevant motility measure.",
        fixes: ["CoQ10 and L-carnitine may help (clinician-guided)", "Stop smoking/alcohol", "Regular moderate exercise"]
      },
      {
        key: "non-progressive-motility",
        name: "Non-Progressive Motility (NP)",
        aliases: ["non progressive", "non progressive (np)", "non-progressive motility", "np motility"],
        unit: "%",
        normalText: "Informational",
        whyNormalMatters: "Sperm that move but not forward. Reported for completeness; progressive motility is the fertility-relevant figure.",
        fixes: []
      },
      {
        key: "non-motile",
        name: "Non-Motile Sperm",
        aliases: ["non motile", "non-motile", "immotile"],
        unit: "%",
        normalText: "Informational",
        whyNormalMatters: "The fraction not moving at all. A high proportion supports a diagnosis of asthenozoospermia.",
        fixes: []
      },
      {
        key: "sperm-morphology",
        name: "Sperm Morphology (% Normal)",
        aliases: ["sperm morphology", "morphology (% normal)", "morphology normal forms", "normal forms", "morphology"],
        unit: "%",
        normalLow: 4,
        normalText: "≥ 4% normal forms",
        whyNormalMatters:
          "The percentage of normally shaped sperm (strict/Kruger criteria). Below 4% (teratozoospermia) reduces fertilising ability.",
        fixes: ["Antioxidant-rich diet", "Avoid heat, smoking and environmental toxins", "Consider ICSI if trying assisted conception"]
      },
      {
        key: "semen-round-cells",
        name: "Round Cells (Semen)",
        aliases: ["round cells", "round cell", "pus cells (semen)", "leukocytes (semen)"],
        unit: "million/mL",
        normalHigh: 1,
        normalText: "< 1 million/mL",
        whyNormalMatters:
          "Round cells include white blood cells. Above 1 million/mL (leukocytospermia / pyospermia) suggests infection or inflammation harming sperm.",
        fixes: ["See a doctor to check for genital-tract infection", "A course of antibiotics may be prescribed if infection is confirmed", "Antioxidants to counter oxidative stress"]
      },
      {
        key: "semen-ph",
        name: "Semen pH",
        aliases: ["semen ph", "ph (semen)", "seminal ph"],
        unit: "",
        normalLow: 7.2,
        normalHigh: 8,
        normalText: "7.2-8.0",
        whyNormalMatters: "Semen is mildly alkaline to protect sperm from the acidic vagina. Abnormal pH hints at gland or duct problems.",
        fixes: ["Usually corrects once an underlying infection/blockage is treated", "Discuss persistent abnormalities with a urologist"]
      },
      // ── Female / fertility hormones (cycle-phase ranges noted; defaults = follicular) ──
      {
        key: "amh",
        name: "AMH (Anti-Müllerian Hormone)",
        aliases: ["amh", "anti-mullerian hormone", "anti mullerian hormone", "anti-müllerian hormone"],
        unit: "ng/mL",
        normalLow: 1,
        normalHigh: 4,
        normalText: "1.0-4.0 ng/mL (ovarian reserve; age-dependent)",
        whyNormalMatters:
          "AMH reflects the pool of eggs left (ovarian reserve). Low AMH suggests diminished reserve; very high can indicate PCOS.",
        fixes: ["AMH mostly reflects biology/age and can't be raised much", "If low and planning a family, discuss timing/fertility preservation early", "Overall health, no smoking, healthy weight support ovarian function"]
      },
      {
        key: "fsh",
        name: "FSH (Follicle-Stimulating Hormone)",
        aliases: ["fsh", "follicle stimulating hormone", "follicle-stimulating hormone"],
        unit: "mIU/mL",
        normalLow: 3.5,
        normalHigh: 12.5,
        normalText: "3.5-12.5 mIU/mL (follicular); ovulation 4.7-21.5; luteal 1.7-7.7; post-menopausal 25.8-134.8",
        variants: [
          { sex: "F", low: 3.5, high: 12.5, text: "3.5-12.5 mIU/mL (follicular phase)" },
          { sex: "M", low: 1.5, high: 12.4, text: "1.5-12.4 mIU/mL (adult male)" }
        ],
        whyNormalMatters:
          "FSH drives follicle growth. High FSH (esp. day 2-4) signals the ovaries are working harder — a sign of low ovarian reserve.",
        fixes: ["Interpretation depends on cycle day — test on day 2-4", "High FSH: discuss ovarian reserve with a fertility specialist", "Treat thyroid/prolactin issues that disturb the axis"]
      },
      {
        key: "lh",
        name: "LH (Luteinising Hormone)",
        aliases: ["lh", "luteinizing hormone", "luteinising hormone"],
        unit: "mIU/mL",
        normalLow: 2.4,
        normalHigh: 12.6,
        normalText: "2.4-12.6 mIU/mL (follicular); mid-cycle surge 14-95.6; luteal 1-11.4",
        variants: [
          { sex: "F", low: 2.4, high: 12.6, text: "2.4-12.6 mIU/mL (follicular phase)" },
          { sex: "M", low: 1.7, high: 8.6, text: "1.7-8.6 mIU/mL (adult male)" }
        ],
        whyNormalMatters:
          "LH triggers ovulation. A high LH:FSH ratio (>2) with irregular cycles is a classic PCOS pattern.",
        fixes: ["Test on the right cycle day for meaning", "PCOS pattern: weight, diet and a specialist review", "Treat underlying thyroid/prolactin problems"]
      },
      {
        key: "estradiol",
        name: "Estradiol (E2)",
        aliases: ["estradiol", "oestradiol", "estradiol (e2)", "e2", "serum estradiol"],
        unit: "pg/mL",
        normalLow: 12.5,
        normalHigh: 166,
        normalText: "12.5-166 pg/mL (follicular); mid-cycle 85.8-498; luteal 43.8-211",
        variants: [{ sex: "F", low: 12.5, high: 166, text: "12.5-166 pg/mL (follicular phase)" }],
        whyNormalMatters:
          "Estradiol is made by growing follicles and prepares the uterine lining. Levels track follicle development across the cycle.",
        fixes: ["Interpret with cycle day and FSH together", "Discuss abnormal levels with a fertility specialist", "Support with healthy weight and no smoking"]
      },
      {
        key: "progesterone",
        name: "Progesterone",
        aliases: ["progesterone", "serum progesterone", "prog"],
        unit: "ng/mL",
        normalLow: 0.1,
        normalHigh: 25,
        normalText: "Follicular 0.1-0.9; luteal 1.8-23.9 ng/mL (a mid-luteal value >3 suggests ovulation)",
        variants: [{ sex: "F", low: 0.1, high: 25, text: "phase-dependent (mid-luteal >3 ng/mL suggests ovulation)" }],
        whyNormalMatters:
          "Progesterone from the corpus luteum sustains the uterine lining after ovulation. A mid-luteal (day-21) value >3 ng/mL confirms ovulation.",
        fixes: ["Time the test to ~7 days after ovulation", "Low mid-luteal value: discuss ovulation support with a specialist", "Manage stress and thyroid health"]
      },
      {
        key: "prolactin",
        name: "Prolactin",
        aliases: ["prolactin", "prl", "serum prolactin"],
        unit: "ng/mL",
        normalLow: 4.8,
        normalHigh: 23.3,
        normalText: "4.8-23.3 ng/mL (non-pregnant female)",
        whyNormalMatters:
          "High prolactin (hyperprolactinemia) suppresses ovulation and can cause irregular periods and infertility.",
        fixes: ["Recheck fasting and rested (stress raises prolactin)", "High levels: check for medication cause or pituitary adenoma", "Dopamine-agonist medication is very effective when treatment is needed"]
      },
      {
        key: "testosterone",
        name: "Testosterone (Total)",
        aliases: ["testosterone", "total testosterone", "serum testosterone", "testosterone, total", "testosterone total"],
        unit: "ng/dL",
        normalLow: 240.24,
        normalHigh: 870.68,
        normalText: "Male 240.24-870.68 ng/dL; female 17.02-98.78 ng/dL",
        variants: [
          { sex: "M", low: 240.24, high: 870.68, text: "240.24-870.68 ng/dL (adult male)" },
          { sex: "F", low: 17.02, high: 98.78, text: "17.02-98.78 ng/dL (adult female)" }
        ],
        whyNormalMatters:
          "In women, high testosterone drives PCOS symptoms (irregular cycles, acne, excess hair). In men, low testosterone impairs sperm production and libido.",
        fixes: ["Women with high levels: evaluate for PCOS (weight, diet, specialist)", "Men with low levels: check LH/FSH and see an endocrinologist", "Sleep, exercise and healthy weight support balance"]
      },
      {
        key: "dheas",
        name: "DHEA-S",
        aliases: ["dheas", "dhea-s", "dhea sulfate", "dehydroepiandrosterone sulfate"],
        unit: "µg/dL",
        normalLow: 35,
        normalHigh: 430,
        normalText: "35-430 µg/dL (female, age-dependent)",
        variants: [{ sex: "F", low: 35, high: 430, text: "35-430 µg/dL (adult female)" }],
        whyNormalMatters:
          "DHEA-S is an adrenal androgen. High levels in women point to an adrenal source of excess androgen (part of the PCOS/hyperandrogenism work-up).",
        fixes: ["High levels: evaluate adrenal vs ovarian source with a specialist", "Manage insulin resistance and weight", "Follow endocrinology guidance"]
      }
    ]
  }
];

/** Flattened element index for quick alias lookup. */
export type IndexedElement = OrganElement & {
  organSlug: string;
  organName: string;
};

export function indexElementsByAlias(): Map<string, IndexedElement> {
  const map = new Map<string, IndexedElement>();
  for (const panel of ORGAN_PANELS) {
    for (const el of panel.elements) {
      const indexed: IndexedElement = {
        ...el,
        organSlug: panel.organSlug,
        organName: panel.organName
      };
      for (const alias of el.aliases) {
        // Must mirror normalizeToken() in matchLabRowToElement.ts: also turn
        // `/` and `-` into spaces so hyphenated names/aliases match.
        map.set(alias.toLowerCase().replace(/[/\-]+/g, " ").replace(/\s+/g, " ").trim(), indexed);
      }
    }
  }
  return map;
}

/** Element lookup by stable key (e.g. "alt" → ALT element with organ info). */
export function indexElementsByKey(): Map<string, IndexedElement> {
  const map = new Map<string, IndexedElement>();
  for (const panel of ORGAN_PANELS) {
    for (const el of panel.elements) {
      map.set(el.key, { ...el, organSlug: panel.organSlug, organName: panel.organName });
    }
  }
  return map;
}

/** Organ summary by slug, for plain-language mechanism text. */
export function organSummaryBySlug(): Map<string, string> {
  return new Map(ORGAN_PANELS.map((p) => [p.organSlug, p.summary]));
}

/**
 * A fix line that names a direction ("Low MCV: ...", "High: ...", "Elevated
 * CRP: ...") is advice for that direction only. Showing "Low: may indicate
 * steroid use" for a high lymphocyte count told the reader the opposite story.
 */
const DIRECTION_PREFIX = /^(?:chronically\s+)?(low|high|elevated|raised|prolonged)\b/i;

/**
 * Adult habits, doses and treatments that are not advice for a child: alcohol,
 * smoking, fasting, weight-loss targets, adult exercise prescriptions (minutes,
 * times a week, brisk walking), adult sleep hours, supplements and medicines,
 * pregnancy planning and yoga breathing.
 */
const NOT_FOR_A_CHILD =
  /alcohol|smok|tobacco|fasting|lose \d|weight|150 min|min\/week|\d+\s*min\b|brisk|x\/week|days\/week|exercise during|sleep \d|\d\s*hrs?\b|aerobic|strength training|resistance|supplement|injection|tablet|\bdose\b|\bmg\b|mcg|antibiotic|diuretic|inhibitor|niacin|statin|agonist|warfarin|heparin|levothyroxine|medication|pranayama|caffeine|coffee|pregnan|conception|abstinence|icsi|hot tubs|laptops/i;
/** Whole nuts are a choking risk under 5 years (AAP). */
const NOT_UNDER_5_YEARS = /\b(?:nuts?|walnuts?|almonds?|peanuts?|cashews?)\b/i;
/** A baby under 1 year moves through floor play, not exercise. */
const NOT_UNDER_1_YEAR = /\b(?:walk\w*|exercise|aerobic|activity|training|sport|jog\w*)\b/i;
/** Under 6 months a baby takes breast milk or infant formula only (WHO): no food, drink, water or sun advice. */
const NOT_UNDER_6_MONTHS =
  /\b(?:foods?|eat\w*|diet\w*|drinks?|water|hydrat\w*|fluids?|meals?|protein|fruits?|veg\w*|greens|dairy|fibre|fiber|fats?|fatty|oils?|salt\w*|sugar\w*|carb\w*|processed|portions?|calori\w*|nutrition|juice|snacks?|iron\w*|vitamin\w*|b12|folate|zinc|selenium|omega\w*|spinach|legumes|lentils|eggs?|oats|seeds?|sun\w*)\b/i;

/** Added to a child's advice in place of the adult lines. */
export const CHILD_ADVICE_LINE =
  "For a child, the paediatrician decides the next step; keep normal feeding, sleep and play for the child's age.";

export type FixOptions = {
  /** The element's `fixesFor`: the direction its unprefixed lines are written for. */
  fixesFor?: "high" | "low";
  /** The child's age in days (interpretLab ageInDays), for the age-specific limits. */
  ageDays?: number;
};

/**
 * The fix lines that apply to a value: for a low or high value, lines naming the
 * other direction are dropped (an unprefixed line names the element's
 * `fixesFor`); for a value with no direction ("none": no range to judge it by)
 * only the general lines are kept; with no value (undefined) all lines stay, as
 * general background. For a child the adult habits, doses, exercise
 * prescriptions and sleep hours are dropped, whole nuts under 5 years, exercise
 * under 1 year and any food or drink under 6 months, and the paediatric line is
 * added. The organ report and the Lab Results advice both use this.
 */
export function fixesForValue(
  fixes: string[],
  direction: "low" | "high" | "none" | undefined,
  child: boolean,
  opts: FixOptions = {}
): string[] {
  const out = fixes.filter((line) => {
    if (direction === undefined) return true;
    const prefix = DIRECTION_PREFIX.exec(line)?.[1]?.toLowerCase();
    const lineDirection = prefix ? (prefix === "low" ? "low" : "high") : opts.fixesFor;
    return lineDirection === undefined || lineDirection === direction;
  });
  if (!child) return out;
  // A child whose age in days is not known gets the strictest limits.
  const days = opts.ageDays ?? 0;
  const forThisChild = (line: string) =>
    !NOT_FOR_A_CHILD.test(line) &&
    !(days < 5 * 365.25 && NOT_UNDER_5_YEARS.test(line)) &&
    !(days < 365.25 && NOT_UNDER_1_YEAR.test(line)) &&
    !(days < 182.6 && NOT_UNDER_6_MONTHS.test(line));
  return [...out.filter(forThisChild), CHILD_ADVICE_LINE];
}
