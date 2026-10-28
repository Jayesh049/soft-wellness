/**
 * Organ detail copy: what it does, good to know, everyday support.
 * Shared systems use one block; reproductive (+ breasts) vary by gender.
 */
import type { BodyMapGender, BodyMapSlug } from "./body-map-data";

export type OrganInsight = { title: string; detail: string };
export type OrganSupport = {
  id: string;
  text: string;
  icon: "food" | "water" | "limit" | "move" | "sleep" | "calm" | "check";
};

export type OrganDetailContent = {
  functions: string[];
  insights: OrganInsight[];
  support: OrganSupport[];
};

const SHARED: Partial<Record<BodyMapSlug, OrganDetailContent>> = {
  brain: {
    functions: [
      "Coordinates thought, memory, and focus",
      "Regulates mood and stress response",
      "Guides the sleep and wake rhythm",
      "Processes sensory input",
      "Sends hormone signals to the rest of the body"
    ],
    insights: [
      { title: "Focus & clarity", detail: "B12, iron, and thyroid status influence cognition" },
      { title: "Mood balance", detail: "Nutrients and hormones shape emotional steadiness" },
      { title: "Sleep recovery", detail: "Rest restores attention and stress resilience" },
      { title: "Brain fog", detail: "Inflammation and glucose swings can affect clear thinking" },
      { title: "Steady supply", detail: "The nervous system needs steady oxygen and nutrients" }
    ],
    support: [
      { id: "food", text: "Eat omega-rich foods, leafy greens, and steady protein", icon: "food" },
      { id: "sleep", text: "Aim for 7 to 9 hours of regular sleep", icon: "sleep" },
      { id: "limit", text: "Limit excess sugar, alcohol, and late screens", icon: "limit" },
      { id: "calm", text: "Practice brief daily calm or breathwork", icon: "calm" }
    ]
  },
  eyes: {
    functions: [
      "Capture and focus visual detail",
      "Adapt to light and distance",
      "Support screen and reading stamina",
      "Reflect vascular and nutrient status",
      "Coordinate with brain visual pathways"
    ],
    insights: [
      { title: "Visual clarity", detail: "Vitamin A, zinc, and hydration support sight" },
      { title: "Strain load", detail: "Glucose swings and long screens raise fatigue" },
      { title: "Microcirculation", detail: "Healthy blood flow nourishes the retina" },
      { title: "Dryness risk", detail: "Low blink rate and dry air reduce comfort" },
      { title: "Protection", detail: "UV and blue-light habits matter over years" }
    ],
    support: [
      { id: "food", text: "Include colorful vegetables and adequate hydration", icon: "food" },
      { id: "move", text: "Use 20-20-20 breaks during screen work", icon: "move" },
      { id: "water", text: "Stay hydrated to support tear film comfort", icon: "water" },
      { id: "limit", text: "Limit overnight screen glare and smoke exposure", icon: "limit" }
    ]
  },
  thyroid: {
    functions: [
      "Sets metabolic pace and energy",
      "Influences weight and temperature",
      "Supports mood and cognition",
      "Regulates heart rate baseline",
      "Works with sex and adrenal hormones"
    ],
    insights: [
      { title: "TSH rhythm", detail: "Primary signal of thyroid drive" },
      { title: "Free hormones", detail: "Free T4 and T3 show active thyroid output" },
      { title: "Antibodies", detail: "Autoimmune activity can quietly shift labs" },
      { title: "Energy link", detail: "Low or high thyroid changes stamina" },
      { title: "Nutrient needs", detail: "Iodine, selenium, and iron support function" }
    ],
    support: [
      { id: "food", text: "Eat balanced meals with foods rich in selenium and iron", icon: "food" },
      { id: "sleep", text: "Keep a steady sleep schedule for hormone rhythm", icon: "sleep" },
      { id: "limit", text: "Avoid extreme crash diets and excess ultra-processed food", icon: "limit" },
      { id: "check", text: "Recheck thyroid tests with your doctor as advised", icon: "check" }
    ]
  },
  lungs: {
    functions: [
      "Exchange oxygen and carbon dioxide",
      "Filter and warm inhaled air",
      "Support stamina and voice",
      "Partner with heart for circulation",
      "Respond to inflammation and allergens"
    ],
    insights: [
      { title: "Oxygen delivery", detail: "Hemoglobin and breathing capacity work together" },
      { title: "Airway calm", detail: "Inflammation markers relate to chest comfort" },
      { title: "Capacity", detail: "Movement and posture expand usable volume" },
      { title: "Defense", detail: "Immune tone helps clear irritants" },
      { title: "Recovery", detail: "Sleep and hydration ease respiratory strain" }
    ],
    support: [
      { id: "move", text: "Walk outdoors and practice slow deep breathing", icon: "move" },
      { id: "water", text: "Stay hydrated to keep airways comfortable", icon: "water" },
      { id: "limit", text: "Avoid smoke, heavy pollution, and irritants when possible", icon: "limit" },
      { id: "food", text: "Favor antioxidant-rich fruits and vegetables", icon: "food" }
    ]
  },
  heart: {
    functions: [
      "Pumps blood through the body",
      "Delivers oxygen and nutrients",
      "Responds to stress and activity",
      "Partners with vessels and kidneys",
      "Maintains rhythm and pressure balance"
    ],
    insights: [
      { title: "Pressure load", detail: "Blood pressure reflects vessel and heart demand" },
      { title: "Lipid balance", detail: "Cholesterol patterns shape long-term risk" },
      { title: "Inflammation", detail: "CRP and related markers signal vessel stress" },
      { title: "Rhythm fitness", detail: "Resting rate and recovery show conditioning" },
      { title: "Stress link", detail: "Chronic stress raises cardiovascular load" }
    ],
    support: [
      { id: "move", text: "Aim for regular moderate cardio most days", icon: "move" },
      { id: "food", text: "Eat fiber-rich, heart-friendly meals with healthy fats", icon: "food" },
      { id: "limit", text: "Limit excess salt, fried foods, and smoking", icon: "limit" },
      { id: "calm", text: "Build stress-management into your week", icon: "calm" }
    ]
  },
  blood: {
    functions: [
      "Carries oxygen via red cells",
      "Defends with white blood cells",
      "Clots with platelets when needed",
      "Transports nutrients in plasma",
      "Reflects iron, B12, and inflammation status"
    ],
    insights: [
      { title: "Red cells", detail: "Hemoglobin and RBC show oxygen capacity" },
      { title: "White cells", detail: "WBC patterns track infection and stress" },
      { title: "Platelets", detail: "Clotting readiness must stay in balance" },
      { title: "Plasma", detail: "Proteins and fluid status live here" },
      { title: "Whole picture", detail: "CBC panels connect many body systems" }
    ],
    support: [
      { id: "food", text: "Support iron, B12, folate, and protein intake as needed", icon: "food" },
      { id: "water", text: "Stay hydrated to support plasma volume", icon: "water" },
      { id: "limit", text: "Limit alcohol excess that can stress blood counts", icon: "limit" },
      { id: "check", text: "Follow up any blood count result out of range with your doctor", icon: "check" }
    ]
  },
  immune: {
    functions: [
      "Detects infection and injury",
      "Coordinates inflammation and repair",
      "Partners with gut and lymph tissues",
      "Uses white cells and antibodies",
      "Needs rest, nutrients, and calm stress"
    ],
    insights: [
      { title: "Cell counts", detail: "WBC subsets show defense activity" },
      { title: "Inflammation", detail: "CRP and ESR reflect inflammation across the body" },
      { title: "Nutrients", detail: "Vitamin D and zinc support immune health" },
      { title: "Recovery", detail: "Sleep rebuilds immune readiness" },
      { title: "Gut link", detail: "Digestive health influences immune tone" }
    ],
    support: [
      { id: "sleep", text: "Prioritize restorative sleep most nights", icon: "sleep" },
      { id: "food", text: "Eat colorful plants, protein, and fermented foods if tolerated", icon: "food" },
      { id: "move", text: "Keep gentle daily movement without chronic overtraining", icon: "move" },
      { id: "calm", text: "Lower chronic stress to support immune balance", icon: "calm" }
    ]
  },
  liver: {
    functions: [
      "Breaks down alcohol, medicines and other substances",
      "Produces bile for digestion",
      "Metabolizes nutrients and medications",
      "Stores vitamins and minerals",
      "Supports immune function"
    ],
    insights: [
      { title: "Nutrient processing", detail: "Carbs, proteins and fats" },
      { title: "Breaking down substances", detail: "Medicines, alcohol and waste products" },
      { title: "Bile production", detail: "Helps digest fat" },
      { title: "Storage", detail: "Vitamins A, D, E, K and B12, and iron" },
      { title: "Regrowth", detail: "Healthy liver tissue can regrow after some damage" }
    ],
    support: [
      { id: "food", text: "Eat a balanced diet rich in fiber and antioxidants", icon: "food" },
      { id: "water", text: "Stay hydrated daily", icon: "water" },
      { id: "limit", text: "Limit alcohol and processed foods", icon: "limit" },
      { id: "move", text: "Keep moving and sleep well", icon: "move" }
    ]
  },
  gallbladder: {
    functions: [
      "Stores bile from the liver",
      "Releases bile for fat digestion",
      "Helps absorb fat-soluble vitamins",
      "Coordinates with gut motility",
      "Signals fullness after fatty meals"
    ],
    insights: [
      { title: "Bile flow", detail: "Smooth release aids comfort after meals" },
      { title: "Fat digestion", detail: "Bile emulsifies dietary fats" },
      { title: "Vitamin uptake", detail: "A, D, E, K absorption depends on bile" },
      { title: "Liver partner", detail: "The gallbladder stores the bile the liver makes" },
      { title: "Meal pacing", detail: "Very heavy fats can stress flow" }
    ],
    support: [
      { id: "food", text: "Choose moderate healthy fats and fiber-rich meals", icon: "food" },
      { id: "water", text: "Stay hydrated to support bile fluidity", icon: "water" },
      { id: "limit", text: "Limit deep-fried and ultra-fatty binge meals", icon: "limit" },
      { id: "move", text: "Walk after meals to ease digestion", icon: "move" }
    ]
  },
  stomach: {
    functions: [
      "Breaks down food with acid and enzymes",
      "Signals hunger and fullness",
      "Starts protein digestion",
      "Protects against some pathogens",
      "Passes chyme to the intestine"
    ],
    insights: [
      { title: "Acid comfort", detail: "Balance matters more than extremes" },
      { title: "Nutrient readiness", detail: "B12 and iron need healthy stomach tone" },
      { title: "Meal timing", detail: "Late heavy meals raise night discomfort" },
      { title: "Stress link", detail: "Anxiety can amplify gut sensations" },
      { title: "Hydration", detail: "Sips with meals beat large floods of fluid" }
    ],
    support: [
      { id: "food", text: "Eat calm, regular meals and chew well", icon: "food" },
      { id: "limit", text: "Limit excess spicy, fried, and late-night meals", icon: "limit" },
      { id: "calm", text: "Slow down eating when stressed", icon: "calm" },
      { id: "water", text: "Sip water through the day, not only at meals", icon: "water" }
    ]
  },
  pancreas: {
    functions: [
      "Regulates blood sugar with insulin",
      "Releases digestive enzymes",
      "Helps digest carbs, fats, and protein",
      "Partners with liver on glucose handling",
      "Responds to meal composition and timing"
    ],
    insights: [
      { title: "HbA1c story", detail: "Longer-term glucose average" },
      { title: "Fasting glucose", detail: "Morning baseline sugar control" },
      { title: "Insulin response", detail: "How efficiently cells use glucose" },
      { title: "Enzyme output", detail: "Supports comfortable digestion" },
      { title: "Meal load", detail: "Refined carbs raise pancreatic demand" }
    ],
    support: [
      { id: "food", text: "Prefer fiber-forward plates and balanced macros", icon: "food" },
      { id: "move", text: "Walk after meals to improve glucose handling", icon: "move" },
      { id: "limit", text: "Limit sugary drinks and ultra-refined snacks", icon: "limit" },
      { id: "sleep", text: "Sleep well, since good sleep helps the body use insulin", icon: "sleep" }
    ]
  },
  kidney: {
    functions: [
      "Filters waste from blood",
      "Balances fluids and electrolytes",
      "Helps regulate blood pressure",
      "Keeps the blood's acid and base in balance",
      "Activates vitamin D pathways"
    ],
    insights: [
      { title: "Creatinine", detail: "Waste marker linked to filtration" },
      { title: "eGFR", detail: "Estimated filtration performance" },
      { title: "Urea / BUN", detail: "Protein metabolism and hydration clues" },
      { title: "Electrolytes", detail: "Sodium and potassium balance" },
      { title: "Pressure link", detail: "Kidneys and blood pressure co-regulate" }
    ],
    support: [
      { id: "water", text: "Drink steadily through the day unless restricted", icon: "water" },
      { id: "limit", text: "Limit excess salt and unnecessary painkiller overuse", icon: "limit" },
      { id: "food", text: "Keep protein balanced, as your doctor advises", icon: "food" },
      { id: "move", text: "Stay active to support healthy blood pressure", icon: "move" }
    ]
  },
  intestines: {
    functions: [
      "Absorbs nutrients and water",
      "Hosts microbiome communities",
      "Supports immune signaling",
      "Moves waste with rhythmic motility",
      "Influences mood through the gut and brain link"
    ],
    insights: [
      { title: "Absorption", detail: "B12, iron, and folate need intact gut lining" },
      { title: "Inflammation", detail: "Gut irritation can raise systemic markers" },
      { title: "Microbiome", detail: "Fiber and fermented foods shape diversity" },
      { title: "Motility", detail: "Movement and hydration ease regularity" },
      { title: "Mood link", detail: "Gut comfort often tracks stress load" }
    ],
    support: [
      { id: "food", text: "Build meals around plants, fiber, and adequate protein", icon: "food" },
      { id: "water", text: "Hydrate to support comfortable motility", icon: "water" },
      { id: "move", text: "Walk daily to stimulate gentle gut movement", icon: "move" },
      { id: "limit", text: "Limit ultra-processed foods that aggravate bloating", icon: "limit" }
    ]
  },
  hormones: {
    functions: [
      "Coordinate energy and metabolism",
      "Shape mood, sleep, and stress response",
      "Guide reproductive signaling",
      "Interact with thyroid and adrenal axes",
      "Respond to nutrition, light, and activity"
    ],
    insights: [
      { title: "Thyroid axis", detail: "Sets metabolic tempo" },
      { title: "Stress hormones", detail: "Cortisol patterns track load" },
      { title: "Sex hormones", detail: "Influence energy, the cycle and fertility" },
      { title: "Sleep signal", detail: "Night recovery resets hormone rhythm" },
      { title: "Nutrient base", detail: "Fats, minerals, and calories fuel signaling" }
    ],
    support: [
      { id: "sleep", text: "Keep consistent sleep and wake times", icon: "sleep" },
      { id: "food", text: "Eat enough balanced food, and avoid long stretches of under-eating", icon: "food" },
      { id: "move", text: "Combine strength work with easy, steady cardio", icon: "move" },
      { id: "calm", text: "Use daily stress-downshifting practices", icon: "calm" }
    ]
  },
  muscles: {
    functions: [
      "Create movement and posture",
      "Store and use glucose",
      "Support metabolism and strength",
      "Protect joints and bones",
      "Recover with protein and rest"
    ],
    insights: [
      { title: "Protein status", detail: "Albumin and intake support repair" },
      { title: "Recovery", detail: "Vitamin D and sleep aid rebuilding" },
      { title: "Glucose sink", detail: "Active muscle improves sugar handling" },
      { title: "Soreness signals", detail: "Load should progress, not overwhelm" },
      { title: "Mobility", detail: "Flexible tissue reduces injury risk" }
    ],
    support: [
      { id: "move", text: "Do strength training 2 or 3 times a week, as you can manage", icon: "move" },
      { id: "food", text: "Distribute protein across meals", icon: "food" },
      { id: "sleep", text: "Sleep well, since muscles repair during sleep", icon: "sleep" },
      { id: "water", text: "Hydrate around training sessions", icon: "water" }
    ]
  },
  bone: {
    functions: [
      "Provide structural support",
      "Store calcium and minerals",
      "Protect organs",
      "Enable movement with joints",
      "Respond to load and vitamin D"
    ],
    insights: [
      { title: "Vitamin D", detail: "Key for calcium handling" },
      { title: "Calcium balance", detail: "Diet and absorption both matter" },
      { title: "Load signal", detail: "Weight-bearing activity builds density" },
      { title: "Hormone link", detail: "Sex hormones influence bone turnover" },
      { title: "Long game", detail: "Bone density changes slowly, so steady habits count" }
    ],
    support: [
      { id: "move", text: "Include weight-bearing and balance work", icon: "move" },
      { id: "food", text: "Eat foods rich in calcium and protein every day", icon: "food" },
      { id: "check", text: "Review your vitamin D level with your doctor", icon: "check" },
      { id: "limit", text: "Limit smoking and excess alcohol for bone health", icon: "limit" }
    ]
  },
  joints: {
    functions: [
      "Enable smooth motion",
      "Absorb daily mechanical load",
      "Connect muscle and bone leverage",
      "Respond to inflammation signals",
      "Need mobility and recovery balance"
    ],
    insights: [
      { title: "Uric acid", detail: "Elevations can provoke joint flares" },
      { title: "Inflammation", detail: "CRP and ESR track inflammation that can affect joints" },
      { title: "Mobility", detail: "Gentle range keeps cartilage nourished" },
      { title: "Load management", detail: "Sudden spikes raise injury risk" },
      { title: "Weight link", detail: "Extra load concentrates on knees and hips" }
    ],
    support: [
      { id: "move", text: "Prefer low-impact mobility and strength around joints", icon: "move" },
      { id: "food", text: "Favor anti-inflammatory, colorful meals", icon: "food" },
      { id: "water", text: "Stay hydrated for tissue comfort", icon: "water" },
      { id: "limit", text: "Limit prolonged immobility and crash training", icon: "limit" }
    ]
  },
  skin: {
    functions: [
      "Barrier against infection and injury",
      "Regulates temperature and moisture",
      "Reflects nutrient and hormone status",
      "Supports immune sensing",
      "Repairs with sleep and circulation"
    ],
    insights: [
      { title: "Nutrients", detail: "Vitamin D, zinc and iron levels can show on the skin" },
      { title: "Thyroid link", detail: "Thyroid shifts can dry or thin skin" },
      { title: "Inflammation", detail: "Systemic markers may track flare-ups" },
      { title: "Barrier care", detail: "Gentle cleansing preserves oils" },
      { title: "Stress & sleep", detail: "Recovery nights improve repair" }
    ],
    support: [
      { id: "food", text: "Eat antioxidant-rich foods and adequate healthy fats", icon: "food" },
      { id: "water", text: "Hydrate and moisturize consistently", icon: "water" },
      { id: "sleep", text: "Protect sleep for overnight skin repair", icon: "sleep" },
      { id: "limit", text: "Limit harsh products and excess sun without protection", icon: "limit" }
    ]
  }
};

const MALE_REPRODUCTIVE: OrganDetailContent = {
  functions: [
    "Produces testosterone and related hormones",
    "Supports fertility and sperm health",
    "Influences libido and vitality",
    "Partners with prostate comfort",
    "Responds to sleep, stress, and training load"
  ],
  insights: [
    { title: "Testosterone", detail: "The main male sex hormone" },
    { title: "Sperm health", detail: "Count and motility reflect fertility tone" },
    { title: "Pituitary signals", detail: "FSH and LH guide sperm and hormone production" },
    { title: "Prostate comfort", detail: "PSA and symptoms need clinical context" },
    { title: "Lifestyle link", detail: "Sleep and body composition shift hormones" }
  ],
  support: [
    { id: "sleep", text: "Prioritize deep, regular sleep for hormone recovery", icon: "sleep" },
    { id: "move", text: "Combine strength training with sustainable cardio", icon: "move" },
    { id: "food", text: "Eat enough protein, zinc-rich foods, and healthy fats", icon: "food" },
    { id: "limit", text: "Limit alcohol excess and chronic overtraining", icon: "limit" }
  ]
};

const FEMALE_REPRODUCTIVE: OrganDetailContent = {
  functions: [
    "Coordinates menstrual cycle rhythm",
    "Supports ovulation and fertility signaling",
    "Produces estradiol and progesterone",
    "Partners with thyroid and adrenal axes",
    "Reflects stress, sleep, and nutrition status"
  ],
  insights: [
    { title: "Cycle rhythm", detail: "Timing of phases reflects hormonal balance" },
    { title: "Estradiol", detail: "Supports bone, mood, and reproductive lining" },
    { title: "Progesterone", detail: "Stabilizes the second half of the cycle" },
    { title: "Fertility hormones", detail: "FSH, LH, AMH, and prolactin add context" },
    { title: "Thyroid support", detail: "Thyroid shifts often echo in cycle changes" }
  ],
  support: [
    { id: "food", text: "Eat regular, nutrient-dense meals across the cycle", icon: "food" },
    { id: "sleep", text: "Keep sleep steady, since it helps keep hormones in rhythm", icon: "sleep" },
    { id: "calm", text: "Reduce chronic stress that can disrupt ovulation", icon: "calm" },
    { id: "check", text: "Track cycle changes and review tests with your doctor", icon: "check" }
  ]
};

const BREASTS: OrganDetailContent = {
  functions: [
    "Responds to hormone signals",
    "Changes across the menstrual cycle",
    "Reflects estrogen and prolactin tone",
    "Benefits from awareness and screening habits",
    "Links to thyroid and nutrient status"
  ],
  insights: [
    { title: "Hormone influence", detail: "Estradiol and progesterone shape tissue feel" },
    { title: "Cycle awareness", detail: "Tenderness often tracks cycle phase" },
    { title: "Thyroid link", detail: "Thyroid imbalance can alter tissue comfort" },
    { title: "Nutrient base", detail: "Vitamin D and B vitamins support tissue health" },
    { title: "Screening", detail: "Checks by a doctor add to your own self-checks" }
  ],
  support: [
    { id: "check", text: "Do regular self-checks and the screening your doctor recommends", icon: "check" },
    { id: "food", text: "Support hormones with balanced meals and healthy fats", icon: "food" },
    { id: "calm", text: "Manage stress that can amplify cyclical discomfort", icon: "calm" },
    { id: "limit", text: "Limit excess alcohol and ultra-processed patterns", icon: "limit" }
  ]
};

/**
 * A support line about the reader's own drinking or smoking: written for adults, so a child's
 * report leaves it out (alcohol and tobacco never appear under 18, as on every diet surface).
 * "Avoid smoke" stays: keeping a child away from smoke is advice for any age.
 */
const ADULT_HABIT = /\b(alcohol|smoking|tobacco)\b/i;

/** The copy for one body system; `child` (under 18 by the report's age) drops the adult habit lines. */
export function organDetailContent(slug: BodyMapSlug, gender: BodyMapGender, child = false): OrganDetailContent {
  const content = baseContent(slug, gender);
  return child ? { ...content, support: content.support.filter((row) => !ADULT_HABIT.test(row.text)) } : content;
}

function baseContent(slug: BodyMapSlug, gender: BodyMapGender): OrganDetailContent {
  if (slug === "breasts") return BREASTS;
  if (slug === "reproductive") {
    return gender === "female" ? FEMALE_REPRODUCTIVE : MALE_REPRODUCTIVE;
  }
  return (
    SHARED[slug] ?? {
      functions: ["Supports whole-body balance", "Partners with related systems", "Responds to lifestyle and labs"],
      insights: [{ title: "System role", detail: "See the overview and related tests below" }],
      support: [
        { id: "food", text: "Eat a balanced, colorful diet", icon: "food" },
        { id: "move", text: "Stay gently active most days", icon: "move" },
        { id: "sleep", text: "Protect consistent sleep", icon: "sleep" },
        { id: "check", text: "Review your results with your doctor", icon: "check" }
      ]
    }
  );
}
