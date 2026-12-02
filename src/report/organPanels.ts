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
          "Avoid alcohol and unnecessary painkillers"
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
          "Maintain a healthy weight"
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
        fixes: ["Stop alcohol for a few weeks"]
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
        fixes: ["See a doctor if elevated — may indicate bile duct blockage", "Ultrasound abdomen recommended"]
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
        fixes: ["Check for hemolysis or Gilbert's syndrome if elevated"]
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
        fixes: ["Rule out liver or kidney disease", "Check for infection/inflammation if high"]
      },
      // Tests the reference library had but no panel read (DESIGN Appendix B and
      // B2 keys). Ranges are the library's (referenceRanges.ts) unless noted. Their
      // advice comes from the doctor timing and the Nutrition content, so `fixes` is empty.
      {
        key: "globulin",
        name: "Globulin",
        aliases: ["globulin", "serum globulin"],
        unit: "g/dL",
        normalLow: 2.1,
        normalHigh: 3.9,
        normalText: "2.1-3.9 g/dL",
        whyNormalMatters:
          "Globulins are the blood proteins that include antibodies (total protein minus albumin). A high level can follow a long infection or inflammation; a low level can mean low antibodies or protein loss.",
        fixes: []
      },
      {
        key: "ag-ratio",
        name: "A/G Ratio (Albumin to Globulin)",
        aliases: ["a/g ratio", "albumin/globulin ratio", "albumin globulin ratio", "ag ratio"],
        unit: "ratio",
        normalLow: 0.8,
        normalHigh: 2.1,
        normalText: "0.8-2.1",
        whyNormalMatters: "The ratio of albumin to globulin. A low ratio means albumin is low or globulin is high, so it is read with those two results.",
        fixes: []
      },
      {
        key: "ldh",
        name: "LDH (Lactate Dehydrogenase)",
        aliases: ["ldh", "lactate dehydrogenase", "lactic dehydrogenase"],
        unit: "U/L",
        normalLow: 140,
        normalHigh: 280,
        normalText: "140-280 U/L",
        whyNormalMatters:
          "LDH is an enzyme inside most cells. It rises when cells are damaged anywhere in the body (blood, liver, muscle, heart), so it is read with your other results.",
        fixes: []
      },
      {
        // MedlinePlus, Ammonia blood test: 15 to 45 µg/dL (11 to 32 µmol/L). Only a high value is a concern.
        key: "ammonia",
        name: "Ammonia",
        aliases: ["ammonia", "serum ammonia", "plasma ammonia", "blood ammonia"],
        unit: "µg/dL",
        normalHigh: 45,
        normalText: "up to 45 µg/dL",
        whyNormalMatters:
          "The liver turns ammonia from protein breakdown into urea. A high level means the liver is not clearing it, which can affect the brain.",
        fixes: []
      },
      {
        key: "afp",
        name: "AFP (Alpha-Fetoprotein)",
        aliases: ["afp", "alpha fetoprotein", "alpha-fetoprotein"],
        unit: "ng/mL",
        normalHigh: 10,
        normalText: "up to 10 ng/mL",
        whyNormalMatters:
          "AFP is a protein the liver makes. It is used to watch for a liver tumor in people with liver disease; it also rises with liver injury and in pregnancy.",
        fixes: []
      },
      {
        key: "cea",
        name: "CEA (Carcinoembryonic Antigen)",
        aliases: ["cea", "carcinoembryonic antigen"],
        unit: "ng/mL",
        normalHigh: 3,
        normalText: "up to 3 ng/mL",
        whyNormalMatters:
          "CEA is a protein made in the gut and cleared by the liver. It can rise with smoking (up to about 5 ng/mL), liver or gut inflammation and some cancers, so it is used to follow a known condition, not to diagnose one.",
        fixes: []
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
        fixes: []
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
        fixes: ["Correlate with creatinine and eGFR"]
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
        fixes: ["Treat underlying causes"]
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
          "Follow your doctor on supplements"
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
        fixes: ["Treat any vomiting or diarrhea promptly"]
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
        fixes: ["Treat underlying respiratory or kidney causes if abnormal"]
      },
      // Urine routine and microscopy. Dipstick results (protein, glucose, nitrite,
      // leukocyte esterase) are qualitative: no number, normal is "Negative"; a
      // present finding is read as out of range with the finding as printed.
      {
        key: "urine-ph",
        name: "Urine pH",
        aliases: ["urine ph", "ph (urine)", "urinary ph"],
        unit: "",
        normalLow: 5,
        normalHigh: 8,
        normalText: "5.0-8.0",
        whyNormalMatters: "Urine pH shows how acidic the urine is. Diet, an infection or a sample left standing can move it.",
        fixes: []
      },
      {
        key: "urine-specific-gravity",
        name: "Urine Specific Gravity",
        aliases: ["specific gravity", "urine specific gravity", "sp gravity", "sp. gravity"],
        unit: "",
        normalLow: 1,
        normalHigh: 1.03,
        normalText: "1.000-1.030",
        whyNormalMatters: "Specific gravity shows how concentrated the urine is: high when you drink little, low when you drink a lot or the kidneys cannot concentrate it.",
        fixes: []
      },
      {
        key: "urine-protein",
        name: "Urine Protein (Albumin)",
        // "Urine Albumin: Positive 3+" reaches this key as a dipstick finding
        // (urineKeyForFinding); a urine albumin in mg/L is a quantitative test, not this one.
        aliases: ["urine protein", "protein (urine)", "urinary protein", "proteinuria"],
        unit: "",
        normalText: "Negative",
        whyNormalMatters: "Healthy kidneys keep protein in the blood, so the urine dipstick reads negative. Protein in the urine needs a kidney check.",
        fixes: []
      },
      {
        key: "urine-glucose",
        name: "Urine Glucose",
        aliases: ["urine glucose", "urine sugar", "glucose (urine)", "sugar (urine)", "urinary glucose", "glycosuria"],
        unit: "",
        normalText: "Negative",
        whyNormalMatters: "Sugar spills into the urine when blood sugar is high, so the dipstick normally reads negative. It is read with fasting glucose and HbA1c.",
        fixes: []
      },
      {
        key: "urine-nitrite",
        name: "Urine Nitrite",
        aliases: ["nitrite", "nitrites", "urine nitrite"],
        unit: "",
        normalText: "Negative",
        whyNormalMatters: "Many bacteria that infect the urine turn nitrate into nitrite, so a positive nitrite points to a urine infection.",
        fixes: []
      },
      {
        key: "urine-leukocyte-esterase",
        name: "Urine Leukocyte Esterase",
        aliases: ["leukocyte esterase", "leucocyte esterase", "urine leukocyte esterase"],
        unit: "",
        normalText: "Negative",
        whyNormalMatters: "Leukocyte esterase comes from white blood cells. A positive result means white cells in the urine, often from an infection.",
        fixes: []
      },
      {
        key: "urine-pus-cells",
        name: "Pus Cells (Urine)",
        aliases: ["pus cells", "pus cell", "pus cells (urine)", "urine wbc", "wbc (urine)", "leukocytes (urine)", "white cells (urine)"],
        unit: "/hpf",
        normalHigh: 5,
        normalText: "up to 5 /hpf",
        whyNormalMatters: "Pus cells are white blood cells in the urine. More than a few per field suggests a urine infection or inflammation.",
        fixes: []
      },
      {
        key: "urine-rbc",
        name: "Red Blood Cells (Urine)",
        aliases: ["red blood cells (urine)", "rbc (urine)", "urine rbc", "rbc in urine", "red cells (urine)", "red blood cell urine"],
        unit: "/hpf",
        normalHigh: 2,
        normalText: "up to 2 /hpf",
        whyNormalMatters: "Red cells in the urine can come from a stone, an infection, hard exercise, a period, or the kidneys or bladder, so a repeat test and a doctor's review are needed.",
        fixes: []
      },
      {
        key: "urine-epithelial",
        name: "Epithelial Cells (Urine)",
        aliases: ["epithelial cells", "epithelial cell", "squamous epithelial cells", "epithelial cells (urine)"],
        unit: "/hpf",
        normalHigh: 5,
        normalText: "up to 5 /hpf",
        whyNormalMatters: "Epithelial cells usually come from the skin around the urethra while the sample is collected; a clean-catch sample has few.",
        fixes: []
      },
      {
        key: "urine-bacteria",
        name: "Bacteria (Urine)",
        aliases: ["bacteria", "bacteria (urine)", "urine bacteria"],
        unit: "/hpf",
        normalText: "Absent",
        whyNormalMatters: "Bacteria in the urine can mean an infection or a contaminated sample; a culture tells them apart.",
        fixes: []
      },
      {
        // KDIGO 2024 albuminuria category A1: below 30 mg/g (or 30 mg per 24 h).
        key: "urine-acr",
        name: "Urine Albumin (Microalbumin)",
        aliases: [
          "microalbumin",
          "microalbuminuria",
          "micro albumin",
          "urine microalbumin",
          "albumin creatinine ratio",
          "albumin/creatinine ratio",
          "urine acr",
          "uacr"
        ],
        unit: "mg/g",
        normalHigh: 30,
        normalText: "below 30 mg/g (or 30 mg per 24 h)",
        whyNormalMatters:
          "A small amount of albumin in the urine is an early sign of kidney stress, often from diabetes or high blood pressure.",
        fixes: []
      },
      {
        key: "bun-creatinine-ratio",
        name: "BUN/Creatinine Ratio",
        aliases: ["bun/creatinine ratio", "bun creatinine ratio", "bun : creatinine", "bun/creatinine"],
        unit: "ratio",
        normalLow: 12,
        normalHigh: 20,
        normalText: "12-20",
        whyNormalMatters: "The ratio of urea nitrogen to creatinine. A high ratio often means dehydration, a high-protein diet or bleeding in the gut.",
        fixes: []
      },
      {
        key: "magnesium",
        name: "Magnesium",
        aliases: ["magnesium", "serum magnesium"],
        unit: "mg/dL",
        normalLow: 1.7,
        normalHigh: 2.2,
        normalText: "1.7-2.2 mg/dL",
        whyNormalMatters:
          "Magnesium keeps nerves, muscles and the heart rhythm working. The kidneys keep it in balance; diarrhea, alcohol and some medicines lower it.",
        fixes: []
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
          "LDL is the cholesterol that can build up in artery walls. A level in range is linked with a lower risk of heart attack.",
        fixes: [
          "150 min/week aerobic exercise"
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
        fixes: ["Exercise regularly", "Limit alcohol"]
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
        fixes: ["Daily physical activity", "Maintain healthy weight"]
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
        fixes: ["Quit smoking"]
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
        fixes: ["Elevated BNP requires urgent cardiac evaluation", "Diuretics and ACE inhibitors per cardiologist"]
      },
      {
        key: "non-hdl-cholesterol",
        name: "Non-HDL Cholesterol",
        aliases: ["non hdl cholesterol", "non-hdl cholesterol", "non hdl", "non-hdl"],
        unit: "mg/dL",
        normalHigh: 130,
        normalText: "below 130 mg/dL",
        whyNormalMatters:
          "Non-HDL cholesterol is total cholesterol minus HDL: all the cholesterol that can clog arteries. A lower value means less risk to the heart and arteries.",
        fixes: []
      },
      {
        key: "vldl",
        name: "VLDL Cholesterol",
        aliases: ["vldl", "vldl cholesterol", "cholesterol - vldl", "very low density lipoprotein"],
        unit: "mg/dL",
        normalHigh: 30,
        normalText: "up to 30 mg/dL",
        whyNormalMatters: "VLDL carries triglycerides in the blood; labs usually calculate it from the triglycerides, so it rises and falls with them.",
        fixes: []
      },
      {
        key: "chol-hdl-ratio",
        name: "Total Cholesterol/HDL Ratio",
        aliases: ["cholesterol/hdl ratio", "chol/hdl ratio", "chol/hdl", "total cholesterol/hdl ratio", "tc/hdl ratio", "tc/hdl", "cholesterol : hdl", "cholesterol hdl ratio"],
        unit: "ratio",
        normalHigh: 3.5,
        normalText: "below 3.5",
        whyNormalMatters: "How much of your cholesterol is the protective HDL kind. A higher ratio means more risk to the heart and arteries.",
        fixes: []
      },
      {
        key: "ldl-hdl-ratio",
        name: "LDL/HDL Ratio",
        aliases: ["ldl/hdl ratio", "ldl hdl ratio", "ldl/hdl", "ldl : hdl"],
        unit: "ratio",
        normalHigh: 3,
        normalText: "below 3.0",
        whyNormalMatters: "The balance between the cholesterol that clogs arteries (LDL) and the protective kind (HDL). A higher ratio means more risk.",
        fixes: []
      },
      {
        key: "apolipoprotein-b",
        name: "Apolipoprotein B",
        aliases: ["apolipoprotein b", "apo b", "apob", "apo-b"],
        unit: "mg/dL",
        normalHigh: 90,
        normalText: "up to 90 mg/dL",
        whyNormalMatters: "Apo B counts the particles that carry cholesterol into artery walls. A lower value means less risk to the heart and arteries.",
        fixes: []
      },
      {
        key: "ck-total",
        name: "Creatine Kinase (CK, total)",
        aliases: ["creatine kinase", "total ck", "ck total", "ck (total)", "cpk", "creatine phosphokinase"],
        unit: "U/L",
        normalLow: 30,
        normalHigh: 200,
        normalText: "30-200 U/L",
        whyNormalMatters:
          "CK leaks from muscle (and the heart) when it is injured. Hard exercise, an injection, a fall or some statins can raise it.",
        fixes: []
      },
      {
        key: "ck-mb",
        name: "CK-MB",
        aliases: ["ck-mb", "ck mb", "ckmb", "creatine kinase-mb", "creatine kinase mb", "cpk-mb"],
        unit: "ng/mL",
        normalHigh: 5,
        normalText: "up to 5 ng/mL",
        whyNormalMatters: "CK-MB is the form of CK found mostly in heart muscle. It is read with troponin to judge heart-muscle injury.",
        fixes: []
      },
      {
        // MedlinePlus, Myoglobin blood test: 25 to 72 ng/mL. Only a high value is a concern.
        key: "myoglobin",
        name: "Myoglobin",
        aliases: ["myoglobin", "serum myoglobin"],
        unit: "ng/mL",
        normalHigh: 72,
        normalText: "up to 72 ng/mL",
        whyNormalMatters: "Myoglobin is released by injured muscle, including the heart. A high level needs a doctor to find the cause.",
        fixes: []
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
          "Fasting glucose shows your baseline sugar. A value in range usually means insulin is keeping sugar steady overnight.",
        fixes: [
          "Walk 10-15 min after meals",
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
          "HbA1c reflects average sugar over about 3 months. A value in range usually means sugar has been well controlled over that time.",
        fixes: [
          "Consistent aerobic + resistance exercise",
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
        fixes: ["Walk 10-15 min after every meal", LOW_SUGAR_LINE]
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
        fixes: ["Ask your doctor whether a structured eating plan suits you", "30+ min exercise 5 days/week"]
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
      },
      {
        key: "estimated-average-glucose",
        name: "Estimated Average Glucose (eAG)",
        aliases: ["estimated average glucose", "eag", "mean blood glucose", "estimated average glucose (eag)"],
        unit: "mg/dL",
        normalHigh: 126,
        normalText: "up to 126 mg/dL",
        whyNormalMatters: "eAG is your HbA1c shown as an average sugar value over about three months; it is calculated, not measured separately.",
        fixes: []
      },
      {
        // A common cut-off for insulin resistance; labs print 2.0 to 2.5.
        key: "homa-ir",
        name: "HOMA-IR (Insulin Resistance)",
        aliases: ["homa-ir", "homa ir", "homa"],
        unit: "",
        normalHigh: 2.5,
        normalText: "below 2.5",
        whyNormalMatters: "HOMA-IR is calculated from fasting glucose and insulin. A high value means the body needs more insulin than usual to keep sugar in range.",
        fixes: []
      },
      {
        key: "amylase",
        name: "Amylase",
        aliases: ["amylase", "serum amylase"],
        unit: "U/L",
        normalLow: 30,
        normalHigh: 110,
        normalText: "30-110 U/L",
        whyNormalMatters: "Amylase is a digestive enzyme from the pancreas and salivary glands. A high level can mean an inflamed pancreas.",
        fixes: []
      },
      {
        key: "lipase",
        name: "Lipase",
        aliases: ["lipase", "serum lipase"],
        unit: "U/L",
        normalLow: 10,
        normalHigh: 140,
        normalText: "10-140 U/L",
        whyNormalMatters: "Lipase is a fat-digesting enzyme made by the pancreas. A high level points to an inflamed pancreas.",
        fixes: []
      },
      {
        key: "ca-19-9",
        name: "CA 19-9",
        aliases: ["ca 19-9", "ca19-9", "ca 19 9", "cancer antigen 19-9", "carbohydrate antigen 19-9"],
        unit: "U/mL",
        normalHigh: 37,
        normalText: "up to 37 U/mL",
        whyNormalMatters:
          "CA 19-9 is a marker used to follow pancreas and bile duct conditions. It also rises with harmless problems such as a blocked bile duct or pancreatitis, so it is not a diagnosis on its own.",
        fixes: []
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
          "TSH is the brain's signal to the thyroid. A value in range usually means the thyroid is making enough hormone.",
        fixes: [
          "Regular exercise to support metabolism",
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
        fixes: ["Consistent sleep schedule", "Follow thyroid medication if prescribed"]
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
        fixes: ["Regular activity", "Reduce chronic stress"]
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
        fixes: ["Reduce stress (cortisol suppresses T3 conversion)", "Discuss T3 supplementation with endocrinologist if symptomatic"]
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
        fixes: ["Ask your endocrinologist before taking selenium", "Regular TSH monitoring annually if elevated"]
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
        fixes: ["Sleep 7-8 hrs", "Manage stress; treat infections"]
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
        fixes: ["Regular moderate exercise"]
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
          "Platelets help blood clot. A count in range usually means clotting works as it should.",
        fixes: ["Avoid excess alcohol", "Treat underlying causes"]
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
        fixes: ["Regular exercise"]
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
        fixes: ["Low MCV: check for chronic bleeding", "Recheck after 3 months of treatment"]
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
        fixes: ["Rule out thalassaemia if persistently low"]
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
        fixes: ["High RDW: check iron, B12, and folate levels", "See a hematologist if persistently elevated"]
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
        fixes: ["Elevated monocytes can signal chronic infection or inflammation", "Investigate TB or autoimmune conditions if persistently elevated"]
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
        // Prothrombin time in seconds is its own test ("pt" below): only an INR row is the INR.
        aliases: ["pt inr", "pt/inr", "inr", "pt-inr", "international normalized ratio", "international normalised ratio"],
        unit: "ratio",
        normalLow: 0.9,
        normalHigh: 1.1,
        normalText: "0.9-1.1 (therapeutic: 2.0-3.0)",
        whyNormalMatters:
          "INR measures how fast blood clots. A normal value means the extrinsic clotting pathway is intact — neither too prone to bleeding nor clotting.",
        fixes: ["Elevated INR: check liver function, vitamin K intake, and warfarin dose", "Urgent evaluation if INR > 4.0"]
      },
      {
        key: "pt",
        name: "Prothrombin Time (PT)",
        aliases: ["prothrombin time", "pt", "pt (seconds)", "prothrombin time (pt)", "pt (prothrombin time)"],
        unit: "sec",
        normalLow: 11,
        normalHigh: 13.5,
        normalText: "11-13.5 sec",
        whyNormalMatters:
          "How many seconds blood takes to clot in the test. It is longer with warfarin, liver disease or low vitamin K; the INR is the same test made comparable between labs.",
        fixes: []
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
        fixes: ["Elevated: address underlying infection/inflammation", "Low: urgent evaluation for DIC or severe liver disease"]
      },
      {
        key: "mchc",
        name: "MCHC (Mean Corpuscular Hemoglobin Concentration)",
        aliases: ["mchc", "mean corpuscular hemoglobin concentration", "mean corpuscular haemoglobin concentration", "mean cell hemoglobin concentration", "mean cell haemoglobin concentration"],
        unit: "g/dL",
        normalLow: 31.5,
        normalHigh: 34.5,
        normalText: "31.5-34.5 g/dL",
        whyNormalMatters: "MCHC is how concentrated the hemoglobin is inside red cells. A low value means pale red cells, usually from low iron.",
        fixes: []
      },
      {
        key: "mpv",
        name: "MPV (Mean Platelet Volume)",
        aliases: ["mpv", "mean platelet volume"],
        unit: "fL",
        normalLow: 6.5,
        normalHigh: 12,
        normalText: "6.5-12 fL",
        whyNormalMatters: "The average size of the platelets. It is read with the platelet count; on its own it rarely changes care.",
        fixes: []
      },
      {
        key: "pdw",
        name: "PDW (Platelet Distribution Width)",
        aliases: ["pdw", "platelet distribution width"],
        unit: "fL",
        normalLow: 9,
        normalHigh: 17,
        normalText: "9-17 fL",
        whyNormalMatters: "How much the platelets vary in size. It is read with the platelet count; on its own it rarely changes care.",
        fixes: []
      },
      {
        key: "d-dimer",
        name: "D-Dimer",
        aliases: ["d-dimer", "d dimer", "ddimer"],
        unit: "µg/mL FEU",
        normalHigh: 0.5,
        normalText: "up to 0.5 µg/mL FEU",
        whyNormalMatters:
          "D-dimer is a piece left when a blood clot breaks down. A normal value makes a clot unlikely; a high value can mean a clot but also rises with infection, pregnancy, surgery and age.",
        fixes: []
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
      },
      {
        key: "blood-ph",
        name: "Blood pH (Arterial Blood Gas)",
        aliases: ["blood ph", "arterial ph", "ph (arterial)", "ph (abg)", "abg ph"],
        unit: "",
        normalLow: 7.35,
        normalHigh: 7.45,
        normalText: "7.35-7.45",
        whyNormalMatters: "Blood pH shows whether the blood is too acidic or too alkaline. The lungs and kidneys keep it in a narrow range.",
        fixes: []
      },
      {
        key: "po2",
        name: "pO2 (Arterial Oxygen)",
        aliases: ["po2", "pao2", "partial pressure of oxygen", "partial pressure o2"],
        unit: "mmHg",
        normalLow: 80,
        normalHigh: 100,
        normalText: "80-100 mmHg",
        whyNormalMatters: "pO2 is the oxygen pressure in arterial blood. A low value means the lungs are not getting enough oxygen into the blood.",
        fixes: []
      },
      {
        key: "pco2",
        name: "pCO2 (Arterial Carbon Dioxide)",
        aliases: ["pco2", "paco2", "partial pressure of carbon dioxide", "partial pressure co2", "partial pressure of co2"],
        unit: "mmHg",
        normalLow: 35,
        normalHigh: 45,
        normalText: "35-45 mmHg",
        whyNormalMatters: "pCO2 is the carbon dioxide pressure in arterial blood. The lungs breathe it out; a high value means breathing is not clearing it, a low one means fast breathing.",
        fixes: []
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
          "Weight-bearing exercise (walking, jogging)"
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
        fixes: ["Manage kidney health"]
      },
      {
        key: "pth",
        name: "PTH (Parathyroid Hormone)",
        aliases: ["pth", "parathyroid hormone", "intact pth", "ipth", "parathormone"],
        unit: "pg/mL",
        normalLow: 15,
        normalHigh: 65,
        normalText: "15-65 pg/mL",
        whyNormalMatters:
          "PTH from the parathyroid glands keeps blood calcium steady by moving calcium out of bone. It rises with low vitamin D, low calcium or kidney disease.",
        fixes: []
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
        aliases: ["crp", "c reactive protein", "c-reactive protein", "hs-crp", "hscrp", "high sensitivity crp", "high-sensitivity crp"],
        unit: "mg/L",
        normalHigh: 3.3,
        normalText: "0-3.3 mg/L",
        whyNormalMatters:
          "CRP rises within hours of infection or inflammation. A normal level means no significant active inflammation.",
        fixes: ["Elevated CRP: identify source of inflammation or infection", "Treat any underlying infection with antibiotics as directed"]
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
        fixes: ["Low: investigate blood loss", "High: check ferritin and transferrin saturation"]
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
        fixes: ["Low ferritin: ask your doctor whether an iron supplement is needed", "High ferritin: check for liver disease, hemochromatosis, or active infection", "Ferritin is an acute-phase reactant: interpret with CRP"]
      },
      {
        key: "transferrin-saturation",
        name: "Transferrin Saturation",
        aliases: ["transferrin saturation", "tsat", "iron saturation", "saturation of transferrin", "transferrin saturation (tsat)"],
        unit: "%",
        normalLow: 20,
        normalHigh: 50,
        normalText: "20-50%",
        whyNormalMatters: "How much of the iron-carrying protein is loaded with iron. Low means little iron is available for making blood; high can mean iron overload.",
        fixes: []
      },
      {
        key: "zinc",
        name: "Zinc",
        aliases: ["zinc", "serum zinc"],
        unit: "µg/dL",
        normalLow: 70,
        normalHigh: 120,
        normalText: "70-120 µg/dL",
        whyNormalMatters: "Zinc supports immunity, wound healing, taste and growth. A low level comes from low intake, diarrhea or alcohol; a high level almost always from supplements.",
        fixes: []
      },
      {
        key: "copper",
        name: "Copper",
        aliases: ["copper", "serum copper"],
        unit: "µg/dL",
        normalLow: 70,
        normalHigh: 140,
        normalText: "70-140 µg/dL",
        whyNormalMatters: "Copper helps make blood cells and keeps nerves and immunity working. It is read with ceruloplasmin and liver tests.",
        fixes: []
      },
      {
        key: "rheumatoid-factor",
        name: "Rheumatoid Factor (RF)",
        aliases: ["rheumatoid factor", "ra factor", "rheumatoid factor (rf)"],
        unit: "IU/mL",
        normalHigh: 14,
        normalText: "up to 14 IU/mL",
        whyNormalMatters:
          "Rheumatoid factor is an antibody. It can be positive in rheumatoid arthritis, other autoimmune conditions, infections and some healthy older people, so it is read with your joint symptoms.",
        fixes: []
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
        fixes: ["Low B12: your doctor may prescribe B12 tablets or injections; the form and dose depend on the cause", "Treat underlying cause: pernicious anemia, malabsorption, or strict vegan diet"]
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
        fixes: ["Low folate: ask your doctor about a folic acid supplement and the right dose"]
      },
      {
        key: "vitamin-b1",
        name: "Vitamin B1 (Thiamine)",
        aliases: ["vitamin b1", "thiamine", "thiamin", "vit b1"],
        unit: "nmol/L",
        normalLow: 70,
        normalHigh: 180,
        normalText: "70-180 nmol/L",
        whyNormalMatters: "Thiamine lets nerves and the brain use sugar for energy. A low level is common with heavy alcohol use and diets based on polished rice.",
        fixes: []
      },
      {
        key: "vitamin-b6",
        name: "Vitamin B6 (Pyridoxine)",
        aliases: ["vitamin b6", "pyridoxine", "pyridoxal phosphate", "vit b6"],
        unit: "µg/L",
        normalLow: 5,
        normalHigh: 50,
        normalText: "5-50 µg/L",
        whyNormalMatters: "Vitamin B6 helps make brain chemicals and red cells. Too little comes with alcohol and some medicines; too much, from supplements, can harm nerves.",
        fixes: []
      },
      {
        key: "vitamin-a",
        name: "Vitamin A (Retinol)",
        aliases: ["vitamin a", "retinol", "serum retinol", "vit a"],
        unit: "µg/dL",
        normalLow: 30,
        normalHigh: 65,
        normalText: "30-65 µg/dL",
        whyNormalMatters: "Vitamin A keeps the eyes (night vision), skin and immunity working. Too much, usually from supplements, can harm the liver.",
        fixes: []
      },
      {
        key: "vitamin-e",
        name: "Vitamin E (Tocopherol)",
        aliases: ["vitamin e", "tocopherol", "alpha tocopherol", "vit e"],
        unit: "mg/L",
        normalLow: 5.5,
        normalHigh: 17,
        normalText: "5.5-17 mg/L",
        whyNormalMatters: "Vitamin E protects nerves and cells. A low level is rare and usually means fat is not being absorbed well.",
        fixes: []
      },
      {
        key: "cortisol-am",
        name: "Cortisol (Morning)",
        aliases: ["cortisol", "serum cortisol", "morning cortisol", "cortisol am", "cortisol (morning)", "cortisol (8 am)"],
        unit: "µg/dL",
        normalLow: 6,
        normalHigh: 23,
        normalText: "6-23 µg/dL (morning)",
        whyNormalMatters:
          "Cortisol is the stress hormone made by the adrenal glands under the brain's control; it is highest in the morning. Illness, stress, steroid medicines and the pill change it.",
        fixes: []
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
        fixes: ["2-5 days of abstinence before the test for an accurate reading", "See a urologist/andrologist if persistently low"]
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
        fixes: ["Avoid smoking, alcohol and heat (hot tubs, laptops on lap)", "Manage weight and treat varicocele/infection if present"]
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
        fixes: ["Avoid heat and toxins", "Treat any genital-tract infection"]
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
        fixes: ["Stop smoking/alcohol", "Regular moderate exercise"]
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
        fixes: ["Avoid heat, smoking and environmental toxins", "Consider ICSI if trying assisted conception"]
      },
      {
        key: "sperm-vitality",
        name: "Sperm Vitality",
        aliases: ["sperm vitality", "vitality", "live sperm", "sperm viability", "viability", "live spermatozoa"],
        unit: "%",
        normalLow: 54,
        normalText: "≥ 54% live",
        whyNormalMatters:
          "The share of sperm that are alive. Below 54% (WHO 2021) means many sperm are not alive, which matters most when motility is low.",
        fixes: []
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
        fixes: ["See a doctor to check for genital-tract infection", "A course of antibiotics may be prescribed if infection is confirmed"]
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
        name: "LH (Luteinizing Hormone)",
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
      },
      {
        key: "shbg",
        name: "SHBG (Sex Hormone Binding Globulin)",
        aliases: ["shbg", "sex hormone binding globulin", "sex hormone-binding globulin"],
        unit: "nmol/L",
        normalLow: 10,
        normalHigh: 57,
        normalText: "10-57 nmol/L",
        whyNormalMatters: "SHBG carries testosterone and estrogen in the blood, so it changes how much of them is free to act. It is read with testosterone.",
        fixes: []
      },
      {
        key: "beta-hcg",
        name: "Beta hCG",
        aliases: ["beta hcg", "beta-hcg", "b-hcg", "bhcg", "β-hcg", "beta human chorionic gonadotropin"],
        unit: "mIU/mL",
        normalHigh: 5,
        normalText: "below 5 mIU/mL when not pregnant",
        whyNormalMatters: "hCG is the pregnancy hormone. A raised value usually means pregnancy; outside pregnancy a doctor looks for another cause.",
        fixes: []
      },
      {
        key: "psa",
        name: "PSA (Prostate Specific Antigen, Total)",
        aliases: ["psa", "total psa", "psa total", "psa (total)", "prostate specific antigen"],
        unit: "ng/mL",
        normalHigh: 4,
        normalText: "up to 4 ng/mL",
        whyNormalMatters:
          "PSA is made by the prostate. It rises with an enlarged or inflamed prostate, recent ejaculation or cycling, and prostate cancer, so a raised value is repeated and read by a doctor.",
        fixes: []
      },
      {
        // Read only beside a total PSA of about 4 to 10 ng/mL; labs print a lower limit of 20 to 25 percent.
        key: "free-psa-ratio",
        name: "Free/Total PSA Ratio",
        aliases: ["free/total psa ratio", "free psa ratio", "free to total psa ratio", "% free psa", "percent free psa", "free psa %", "f/t psa ratio"],
        unit: "%",
        normalLow: 25,
        normalText: "25% or more",
        whyNormalMatters: "The share of PSA that is free in the blood. A low share, with a raised total PSA, makes a prostate check more important.",
        fixes: []
      },
      {
        key: "ca-125",
        name: "CA-125",
        aliases: ["ca-125", "ca 125", "ca125", "cancer antigen 125"],
        unit: "U/mL",
        normalHigh: 35,
        normalText: "up to 35 U/mL",
        whyNormalMatters:
          "CA-125 is a marker used to follow ovarian conditions. Periods, pregnancy, endometriosis and inflammation also raise it, so it is not a diagnosis on its own.",
        fixes: []
      },
      {
        key: "ca-15-3",
        name: "CA 15-3",
        aliases: ["ca 15-3", "ca15-3", "ca 15 3", "cancer antigen 15-3"],
        unit: "U/mL",
        normalHigh: 30,
        normalText: "up to 30 U/mL",
        whyNormalMatters: "CA 15-3 is a marker used to follow a known breast cancer. It can also rise with liver disease and other conditions, so it is not a diagnosis on its own.",
        fixes: []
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
  "For a child, the pediatrician decides the next step; keep normal feeding, sleep and play for the child's age.";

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
