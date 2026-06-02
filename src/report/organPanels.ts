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
  /** Why doctors consider the normal range healthy. */
  whyNormalMatters: string;
  /** Exercises / lifestyle steps that help normalise this value. */
  fixes: string[];
};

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
      "The liver filters blood, processes nutrients and clears toxins. These enzymes and proteins reveal how well its cells are working.",
    elements: [
      {
        key: "alt",
        name: "ALT (SGPT)",
        aliases: ["sgpt", "alanine aminotransferase", "alanine transaminase"],
        unit: "U/L",
        normalLow: 7,
        normalHigh: 56,
        normalText: "7-56 U/L",
        whyNormalMatters:
          "ALT lives inside liver cells. A normal level means cells aren't leaking enzymes, so the liver tissue is intact and not inflamed.",
        fixes: [
          "30 min brisk walking 5x/week to reduce liver fat",
          "Cut sugar and alcohol",
          "Lose 5-10% body weight if overweight"
        ]
      },
      {
        key: "ast",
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
          "Eat fibre-rich foods to support bile flow",
          "Limit fatty/fried foods"
        ]
      },
      {
        key: "ggt",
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
      }
    ]
  },
  {
    organSlug: "kidney",
    organName: "Kidneys",
    bodyRegion: "mid-abdomen",
    summary:
      "The kidneys filter waste and balance salts and water. These markers show how efficiently they are cleaning the blood.",
    elements: [
      {
        key: "creatinine",
        name: "Creatinine",
        aliases: ["creatinine", "serum creatinine", "s.creatinine"],
        unit: "mg/dL",
        normalLow: 0.6,
        normalHigh: 1.3,
        normalText: "0.6-1.3 mg/dL",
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
        name: "eGFR",
        aliases: ["egfr", "gfr", "estimated gfr", "glomerular filtration"],
        unit: "mL/min",
        normalLow: 90,
        normalHigh: 120,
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
        name: "Urea (BUN)",
        aliases: ["urea nitrogen", "blood urea nitrogen", "bun", "urea", "blood urea"],
        unit: "mg/dL",
        normalLow: 7,
        normalHigh: 20,
        normalText: "7-20 mg/dL",
        whyNormalMatters:
          "Urea is protein waste. A normal level means the kidneys are removing it and you're well hydrated.",
        fixes: ["Stay hydrated", "Balance protein intake", "Avoid dehydration during exercise"]
      },
      {
        key: "uric-acid",
        name: "Uric Acid",
        aliases: ["uric acid", "urate"],
        unit: "mg/dL",
        normalLow: 3.5,
        normalHigh: 7.2,
        normalText: "3.5-7.2 mg/dL",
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
      }
    ]
  },
  {
    organSlug: "heart",
    organName: "Heart & Blood Vessels",
    bodyRegion: "chest",
    summary:
      "Cholesterol balance, blood pressure and cardiac proteins show how well the heart pumps and how clean the arteries are.",
    elements: [
      {
        key: "ldl",
        name: "LDL Cholesterol",
        aliases: ["cholesterol - ldl", "ldl cholesterol", "low density lipoprotein"],
        unit: "mg/dL",
        normalHigh: 100,
        normalText: "< 100 mg/dL",
        whyNormalMatters:
          "LDL is the 'bad' cholesterol that clogs arteries. A low level keeps arteries open and lowers heart-attack risk.",
        fixes: [
          "150 min/week aerobic exercise",
          "Eat oats, nuts and soluble fibre",
          "Cut trans/saturated fats"
        ]
      },
      {
        key: "hdl",
        name: "HDL Cholesterol",
        aliases: ["hdl", "hdl cholesterol", "high density lipoprotein"],
        unit: "mg/dL",
        normalLow: 40,
        normalText: "> 40 mg/dL (higher is better)",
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
        name: "Triglycerides",
        aliases: ["triglycerides", "tg", "trigs"],
        unit: "mg/dL",
        normalHigh: 150,
        normalText: "< 150 mg/dL",
        whyNormalMatters:
          "Triglycerides are blood fats. A normal level means your body is burning fat well and not storing excess in blood.",
        fixes: ["Reduce sugar and refined carbs", "Exercise regularly", "Limit alcohol"]
      },
      {
        key: "total-cholesterol",
        name: "Total Cholesterol",
        aliases: ["total cholesterol", "cholesterol total", "serum cholesterol"],
        unit: "mg/dL",
        normalHigh: 200,
        normalText: "< 200 mg/dL",
        whyNormalMatters:
          "Total cholesterol sums all blood fats. Keeping it in range lowers the chance of artery blockage.",
        fixes: ["Heart-healthy diet", "Daily physical activity", "Maintain healthy weight"]
      },
      {
        key: "troponin",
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
      }
    ]
  },
  {
    organSlug: "pancreas",
    organName: "Pancreas & Blood Sugar",
    bodyRegion: "upper-abdomen",
    summary:
      "The pancreas makes insulin to control blood sugar. These markers reveal how well sugar is being managed.",
    elements: [
      {
        key: "fasting-glucose",
        name: "Fasting Glucose",
        aliases: ["glucose - fasting", "fasting glucose", "fasting blood sugar", "fbs", "glucose fasting"],
        unit: "mg/dL",
        normalLow: 70,
        normalHigh: 99,
        normalText: "70-99 mg/dL",
        whyNormalMatters:
          "Fasting glucose shows your baseline sugar. A normal level means insulin is keeping sugar controlled overnight.",
        fixes: [
          "Walk 10-15 min after meals",
          "Reduce sugary drinks and refined carbs",
          "Strength training 2-3x/week"
        ]
      },
      {
        key: "hba1c",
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
        name: "T3, Total",
        aliases: ["t3, total", "t3 total", "total t3", "triiodothyronine"],
        unit: "pg/mL",
        normalLow: 2.3,
        normalHigh: 4.2,
        normalText: "2.3-4.2 pg/mL",
        whyNormalMatters:
          "T3 is the active thyroid hormone. A normal level means cells are getting the right metabolic 'speed'.",
        fixes: ["Regular activity", "Adequate protein and micronutrients", "Reduce chronic stress"]
      }
    ]
  },
  {
    organSlug: "blood",
    organName: "Blood & Bone Marrow",
    bodyRegion: "skeleton",
    summary:
      "Blood counts (CBC) show oxygen-carrying capacity, immune strength and clotting — produced by the bone marrow.",
    elements: [
      {
        key: "hemoglobin",
        name: "Hemoglobin",
        aliases: ["hemoglobin", "haemoglobin", "hb", "hgb"],
        unit: "g/dL",
        normalLow: 12,
        normalHigh: 17,
        normalText: "12-17 g/dL",
        whyNormalMatters:
          "Hemoglobin carries oxygen. A normal level means tissues get enough oxygen, so no anemia or fatigue.",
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
          "wbc"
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
        whyNormalMatters:
          "Hematocrit is the share of blood made of red cells. A normal value means blood is neither too thin nor too thick.",
        fixes: ["Stay hydrated", "Iron-rich diet if low", "Regular exercise"]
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
      "Bones store minerals and support the body. Calcium, vitamin D and phosphorus show bone strength.",
    elements: [
      {
        key: "calcium",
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
        map.set(alias.toLowerCase().replace(/\s+/g, " ").trim(), indexed);
      }
    }
  }
  return map;
}
