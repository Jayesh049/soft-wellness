/** Body Map — cinema atlas + organ factors (head-to-toe, incl. blood components). */

export type BodyMapGender = "male" | "female";

export type BodyMapSlug =
  | "brain"
  | "eyes"
  | "thyroid"
  | "lungs"
  | "heart"
  | "liver"
  | "gallbladder"
  | "pancreas"
  | "stomach"
  | "kidney"
  | "intestines"
  | "reproductive"
  | "breasts"
  | "hormones"
  | "muscles"
  | "bone"
  | "joints"
  | "skin"
  | "immune"
  | "blood";

/**
 * Anchor coordinate space. Every plate is 1024×1536 = exactly 400×600, so the
 * stack renders it edge-to-edge with no letterboxing and VIEW units map 1:1.
 *
 * Coordinates live in two per-gender tables (MALE_GEOMETRY / FEMALE_GEOMETRY),
 * derived 2026-08-02 against the plates the cinema view actually renders:
 * public/body-map/ui/{gender}-layer-{organs,urinary,reproductive}.png. They are
 * NOT interchangeable — the male figure is a head-to-mid-thigh crop filling the
 * frame width, the female is head-to-feet in the middle ~55%.
 *
 * This has now broken twice from an artwork swap. If any plate changes, re-run
 * for that gender and check the render by eye:
 *   python scripts/body-map/derive-anchors.py --gender female --plate organs --grid
 *   python scripts/body-map/derive-anchors.py --gender female --plate organs --verify
 * tests/test-body-map.ts fails loudly on a framing change, but it cannot tell
 * "on the body, wrong organ" — only the --verify render can.
 */
export const BODY_VIEW_W = 400;
export const BODY_VIEW_H = 600;

/** Body midline in VIEW units — the figure is not perfectly centred on 200. */
export const BODY_MIDLINE = 198;

export type CinemaAnatomyLayer = "organs" | "urinary" | "reproductive";

export const CINEMA_ANATOMY_LAYERS: readonly CinemaAnatomyLayer[] = [
  "organs",
  "urinary",
  "reproductive"
] as const;

export const CINEMA_LAYER_LABELS: Record<CinemaAnatomyLayer, string> = {
  organs: "Organs",
  urinary: "Urinary",
  reproductive: "Reproductive"
};

export const BODY_MAP_CINEMA = {
  /** Clean cinema body (no baked callouts — markers drawn in code). */
  maleBody: "/body-map/ui/male-body-clean.png",
  femaleBody: "/body-map/ui/female-body-clean.png",
  /** Visibility atlas plate (grid of every system). */
  maleAtlas: "/body-map/ui/male-atlas-ref.png",
  femaleAtlas: "/body-map/ui/female-atlas-ref.png",
  /** Mergeable anatomy plates — swapped by cinema layer toggle. */
  layers: {
    male: {
      organs: "/body-map/ui/male-layer-organs.png",
      urinary: "/body-map/ui/male-layer-urinary.png",
      reproductive: "/body-map/ui/male-layer-reproductive.png"
    },
    female: {
      organs: "/body-map/ui/female-layer-organs.png",
      urinary: "/body-map/ui/female-layer-urinary.png",
      reproductive: "/body-map/ui/female-layer-reproductive.png"
    }
  },
  heroesDir: "/body-map/heroes"
} as const;

export type BodyMapFactor = {
  id: string;
  label: string;
  /** Optional nested hero under /body-map/heroes/{hero}.png */
  hero?: string;
  /** Match against lab element names (case-insensitive substring) */
  keywords: string[];
};

/**
 * A highlight lobe in VIEW space. Bilateral or multi-part systems (lungs,
 * kidneys, the endocrine axis) carry several. Drives both the spotlight mask
 * and the gold rim drawn over the selected organ.
 */
export type BodyMapRegion = {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
};

export type BodyMapGlow = {
  left: string;
  top: string;
  width: string;
  height: string;
  radius?: string;
};

/**
 * Cinema-only nested part under a parent system (Blood → RBC, Male → Penis…).
 * Selecting a part still opens the parent's Organ Detail sheet.
 */
export type BodyMapExpandPart = {
  id: string;
  label: string;
  short?: string;
  /** Optional body pin (VIEW space); defaults near parent */
  ax?: number;
  ay?: number;
  ax2?: number;
  ay2?: number;
  regions?: BodyMapRegion[];
};

export type BodyMapOrganDef = {
  slug: BodyMapSlug;
  label: string;
  /** Narrow-column label. Only set where `label` overflows a phone callout. */
  short?: string;
  sub: string;
  side: "left" | "right";
  /** Primary pin on the body image (VIEW 400×600) */
  ax: number;
  ay: number;
  /** Mirrored pin for bilateral systems (eyes, lungs, kidneys, arms) */
  ax2?: number;
  ay2?: number;
  /** Shape(s) that light up when this system is selected */
  regions: BodyMapRegion[];
  /** Bounding box of `regions`, derived — kept for the legacy 2D renderer */
  glow: BodyMapGlow;
  overview: string;
  keywords: string;
  factors: BodyMapFactor[];
  synthetic?: boolean;
  /** Nested cinema callouts — detail sheet stays on this organ */
  expandParts?: BodyMapExpandPart[];
};

/** Coordinates for one nested part, in the active figure's VIEW space. */
export type PartGeometry = {
  ax: number;
  ay: number;
  ax2?: number;
  ay2?: number;
  regions: BodyMapRegion[];
};

/**
 * Coordinates for one system. Lives in a per-gender table because the male and
 * female artworks are framed completely differently — see MALE_GEOMETRY.
 */
export type OrganGeometry = {
  ax: number;
  ay: number;
  ax2?: number;
  ay2?: number;
  regions: BodyMapRegion[];
  /** Keyed by the matching `expandParts[].id`. */
  parts?: Record<string, PartGeometry>;
};

/** Everything about a system that does NOT depend on which figure is drawn. */
type OrganContent = Omit<
  BodyMapOrganDef,
  "glow" | "ax" | "ay" | "ax2" | "ay2" | "regions" | "expandParts"
> & {
  expandParts?: Array<Pick<BodyMapExpandPart, "id" | "label" | "short">>;
};

const ORGAN_CONTENT: OrganContent[] = [
  {
    slug: "brain",
    label: "Brain",
    sub: "Cognitive health",
    side: "left",
    overview:
      "Your brain guides mood, focus, memory, and sleep. Small shifts in labs and lifestyle often show up here first.",
    keywords: "Mood • Focus • Sleep",
    factors: [
      { id: "cognition", label: "Focus & clarity", keywords: ["b12", "vitamin b12", "homocysteine"] },
      { id: "mood", label: "Mood balance", keywords: ["vitamin d", "tsh", "cortisol"] },
      { id: "sleep", label: "Sleep & restlessness (iron)", keywords: ["ferritin", "iron"] }
    ]
  },
  {
    slug: "eyes",
    label: "Eyes",
    sub: "Vision health",
    side: "right",
    overview: "Eyes reflect hydration, nutrient status, and vascular health over time.",
    keywords: "Vision • Strain • Clarity",
    synthetic: true,
    factors: [
      { id: "glycemic", label: "Retinal risk (glucose control)", keywords: ["hba1c", "glucose"] },
      { id: "vascular", label: "Vascular load", keywords: ["cholesterol", "ldl", "triglyceride"] }
    ]
  },
  {
    slug: "thyroid",
    label: "Thyroid",
    sub: "Metabolism & hormones",
    side: "right",
    overview: "Your thyroid sets the pace of your metabolism. Energy, weight, body temperature and mood all connect here.",
    keywords: "Energy • Metabolism • Weight",
    factors: [
      { id: "tsh", label: "TSH", keywords: ["tsh"] },
      { id: "ft4", label: "Free T4", keywords: ["free t4", "ft4", "t4"] },
      { id: "ft3", label: "Free T3", keywords: ["free t3", "ft3", "t3"] },
      { id: "antibodies", label: "Thyroid antibodies", keywords: ["anti-tpo", "tpo", "thyroglobulin"] }
    ]
  },
  {
    slug: "lungs",
    label: "Lungs",
    sub: "Respiratory health",
    side: "left",
    overview: "Lungs exchange oxygen and clear waste gas. Breathing capacity and inflammation matter here.",
    keywords: "Breathing • Capacity • Chest",
    factors: [
      { id: "oxygen", label: "Oxygen delivery", keywords: ["spo2", "oxygen", "hemoglobin"] },
      { id: "inflammation", label: "Airway inflammation", keywords: ["eosinophil", "crp"] }
    ]
  },
  {
    slug: "heart",
    label: "Heart",
    sub: "Cardiovascular health",
    side: "right",
    overview:
      "Your heart pumps blood that carries oxygen around the body, and it responds to activity and stress.",
    keywords: "Circulation • Blood pressure • Heart health",
    factors: [
      { id: "cholesterol", label: "Cholesterol balance", keywords: ["cholesterol", "ldl", "hdl"] },
      { id: "triglycerides", label: "Triglycerides", keywords: ["triglyceride"] },
      { id: "inflammation", label: "Vascular inflammation", keywords: ["crp", "hs-crp", "homocysteine"] },
      { id: "lpa", label: "Lipoprotein(a)", keywords: ["lipoprotein"] },
      { id: "strain", label: "Heart muscle strain", keywords: ["troponin", "bnp", "nt-probnp"] }
    ]
  },
  {
    slug: "blood",
    label: "Blood",
    sub: "Oxygen, immunity & clotting",
    side: "left",
    overview:
      "Blood carries oxygen, nutrients, immune cells, and clotting factors. RBC, WBC, platelets, and plasma each tell a different story.",
    keywords: "RBC • WBC • Platelets • Plasma",
    factors: [
      {
        id: "rbc",
        label: "Red blood cells",
        hero: "rbc",
        keywords: ["rbc", "red blood", "hemoglobin", "haemoglobin", "hematocrit", "haematocrit", "mcv", "mch"]
      },
      {
        id: "wbc",
        label: "White blood cells",
        hero: "wbc",
        keywords: ["wbc", "white blood", "leukocyte", "neutrophil", "lymphocyte", "monocyte", "basophil", "eosinophil"]
      },
      {
        id: "platelets",
        label: "Platelets",
        hero: "platelets",
        keywords: ["platelet", "plt", "mpv"]
      },
      {
        id: "plasma",
        label: "Plasma",
        hero: "plasma",
        keywords: ["plasma", "protein", "albumin", "globulin"]
      }
    ],
    expandParts: [
      { id: "rbc", label: "Red blood cells", short: "RBC" },
      { id: "wbc", label: "White blood cells", short: "WBC" },
      { id: "platelets", label: "Platelets" },
      { id: "plasma", label: "Plasma" }
    ]
  },
  {
    slug: "immune",
    label: "Immune",
    sub: "Defense & recovery",
    side: "right",
    overview: "Your immune system watches for infection and inflammation, and helps you recover from both.",
    keywords: "Defense • Recovery • Inflammation",
    factors: [
      { id: "wbc", label: "Immune cell count", keywords: ["wbc", "lymphocyte", "neutrophil"] },
      { id: "inflammation", label: "Inflammation markers", keywords: ["crp", "esr", "ferritin"] },
      { id: "vitamins", label: "Immune nutrients", keywords: ["vitamin d", "iron", "tibc"] }
    ],
    expandParts: [
      { id: "spleen", label: "Spleen" },
      { id: "lymph", label: "Lymph nodes" },
      { id: "thymus", label: "Thymus" }
    ]
  },
  {
    slug: "liver",
    label: "Liver",
    sub: "Detox & metabolism",
    side: "left",
    overview:
      "Your liver filters blood, processes nutrients and medicines, makes bile and stores vitamins.",
    keywords: "Enzymes • Bile • Fat metabolism",
    factors: [
      { id: "enzymes", label: "Liver enzymes", keywords: ["alt", "ast", "sgpt", "sgot"] },
      { id: "bile", label: "Bile flow", hero: "bile", keywords: ["bilirubin", "alkaline phosphatase", "alp", "ggt", "bile"] },
      { id: "proteins", label: "Protein synthesis", keywords: ["albumin", "protein", "globulin"] },
      { id: "fat", label: "Fat metabolism", keywords: ["triglyceride", "cholesterol", "ldl"] }
    ]
  },
  {
    slug: "gallbladder",
    label: "Gallbladder",
    sub: "Bile storage & release",
    side: "left",
    overview:
      "The gallbladder stores bile and releases it after meals. Bile helps you digest fat and clear waste through the gut.",
    keywords: "Bile • Fat digestion • Flow",
    factors: [
      { id: "bile", label: "Bile juice flow", hero: "bile", keywords: ["bilirubin", "bile", "alkaline phosphatase", "alp"] },
      { id: "fat", label: "Fat digestion support", keywords: ["triglyceride"] }
    ]
  },
  {
    slug: "stomach",
    label: "Stomach",
    sub: "Digestion",
    side: "right",
    overview: "The stomach breaks down food and signals hunger, fullness, and digestive comfort.",
    keywords: "Acid • Digestion • Comfort",
    factors: [
      { id: "b12", label: "B12 uptake", keywords: ["b12", "vitamin b12"] },
      { id: "iron", label: "Iron uptake", keywords: ["iron", "ferritin", "tibc"] }
    ]
  },
  {
    slug: "pancreas",
    label: "Pancreas",
    sub: "Blood sugar balance",
    side: "right",
    overview: "The pancreas regulates blood sugar and releases digestive enzymes for carbs, fats, and protein.",
    keywords: "Blood sugar • Enzymes • Insulin",
    factors: [
      { id: "hba1c", label: "HbA1c", keywords: ["hba1c", "a1c"] },
      { id: "glucose", label: "Fasting glucose", keywords: ["glucose", "fbs", "fasting blood"] },
      { id: "insulin", label: "Insulin response", keywords: ["insulin", "homa"] },
      { id: "cpeptide", label: "C-Peptide", keywords: ["c-peptide", "c peptide"] }
    ]
  },
  {
    slug: "kidney",
    label: "Kidneys",
    sub: "Filtration & balance",
    side: "right",
    overview: "Kidneys filter waste, balance fluids and electrolytes, and help regulate blood pressure.",
    keywords: "Filtration • Fluids • Electrolytes",
    factors: [
      { id: "creatinine", label: "Creatinine", keywords: ["creatinine"] },
      { id: "egfr", label: "eGFR", keywords: ["egfr", "gfr"] },
      { id: "urea", label: "Urea / BUN", keywords: ["urea", "bun", "blood urea"] },
      { id: "electrolytes", label: "Electrolytes", keywords: ["sodium", "potassium", "chloride"] }
    ],
    expandParts: [
      { id: "left-kidney", label: "Left kidney" },
      { id: "right-kidney", label: "Right kidney" },
      { id: "bladder", label: "Bladder" },
      { id: "ureters", label: "Ureters" },
      { id: "adrenals", label: "Adrenal glands" }
    ]
  },
  {
    slug: "intestines",
    label: "Digestive system",
    short: "Digestive",
    sub: "Gut health",
    side: "left",
    overview: "Your gut absorbs nutrients, hosts microbiome balance, and influences immunity and mood.",
    keywords: "Gut • Absorption • Microbiome",
    factors: [
      { id: "absorption", label: "Nutrient absorption", keywords: ["b12", "iron", "folate", "vitamin d"] },
      { id: "inflammation", label: "Gut inflammation", keywords: ["crp", "esr"] }
    ],
    expandParts: [
      { id: "small-intestine", label: "Small intestine", short: "Small int." },
      { id: "large-intestine", label: "Large intestine", short: "Large int." },
      { id: "colon", label: "Colon" }
    ]
  },
  {
    slug: "hormones",
    label: "Hormones",
    sub: "Balance & regulation",
    side: "right",
    overview: "Hormones coordinate energy, mood, metabolism, sleep, and reproductive health.",
    keywords: "Balance • Energy • Rhythm",
    synthetic: true,
    factors: [
      { id: "thyroid", label: "Thyroid axis", keywords: ["tsh", "free t4", "free t3"] },
      { id: "adrenal", label: "Adrenal androgens", keywords: ["dheas", "dhea-s", "dhea"] },
      { id: "sex", label: "Sex hormones", keywords: ["testosterone", "estradiol", "lh", "fsh"] },
      { id: "prolactin", label: "Prolactin", keywords: ["prolactin"] }
    ],
    expandParts: [
      { id: "adrenals", label: "Adrenal glands", short: "Adrenals" },
      { id: "pituitary", label: "Pituitary" },
      { id: "cortisol", label: "Cortisol axis" }
    ]
  },
  {
    slug: "reproductive",
    label: "Reproductive",
    sub: "Hormones & fertility",
    side: "right",
    overview:
      "Male reproductive health covers hormones, prostate comfort, fertility markers, and sexual vitality.",
    keywords: "Hormones • Prostate • Fertility",
    factors: [
      { id: "testosterone", label: "Testosterone", keywords: ["testosterone", "free testosterone"] },
      { id: "count", label: "Sperm count", keywords: ["sperm concentration", "total sperm count", "sperm"] },
      { id: "motility", label: "Motility", keywords: ["motility"] },
      { id: "fertility", label: "Fertility hormones", keywords: ["fsh", "lh", "prolactin"] }
    ],
    expandParts: [
      { id: "penis", label: "Penis" },
      { id: "testes", label: "Testes" },
      { id: "prostate", label: "Prostate" },
      { id: "scrotum", label: "Scrotum" },
      { id: "seminal", label: "Seminal vesicles", short: "Seminal ves." }
    ]
  },
  {
    slug: "muscles",
    label: "Muscles",
    sub: "Strength & function",
    side: "left",
    overview: "Muscle tissue supports strength, recovery, glucose use, and everyday mobility.",
    keywords: "Strength • Soreness • Recovery",
    synthetic: true,
    factors: [
      { id: "protein", label: "Protein status", keywords: ["albumin", "total protein"] },
      { id: "turnover", label: "Protein turnover", keywords: ["urea", "bun", "creatinine"] },
      { id: "recovery", label: "Recovery nutrients", keywords: ["vitamin d", "calcium"] }
    ],
    expandParts: [
      { id: "arms", label: "Arms" },
      { id: "core", label: "Core" },
      { id: "legs", label: "Legs" }
    ]
  },
  {
    slug: "bone",
    label: "Bones",
    sub: "Structure & density",
    side: "right",
    overview: "Bones store minerals and give the body its structure. Their strength depends on vitamin D, calcium and regular weight-bearing movement.",
    keywords: "Density • Minerals • Strength",
    factors: [
      { id: "vitd", label: "Vitamin D", keywords: ["vitamin d", "25-oh", "25 oh"] },
      { id: "calcium", label: "Calcium", keywords: ["calcium"] },
      { id: "phosphorus", label: "Phosphorus", keywords: ["phosphorus", "phosphate"] },
      { id: "albumin", label: "Albumin (calcium carrier)", keywords: ["albumin"] }
    ],
    expandParts: [
      { id: "spine", label: "Spine" },
      { id: "ribs", label: "Rib cage" },
      { id: "pelvis", label: "Pelvis" }
    ]
  },
  {
    slug: "joints",
    label: "Joints",
    sub: "Mobility & comfort",
    side: "left",
    overview: "Joints let you move. Inflammation, uric acid and recovery habits all affect how comfortable they feel.",
    keywords: "Mobility • Pain • Inflammation",
    factors: [
      { id: "uric", label: "Uric acid", keywords: ["uric acid", "urate"] },
      { id: "inflammation", label: "Joint inflammation", keywords: ["crp", "esr"] }
    ],
    expandParts: [
      { id: "shoulders", label: "Shoulders" },
      { id: "knees", label: "Knees" },
      { id: "hips", label: "Hips" }
    ]
  },
  {
    slug: "skin",
    label: "Skin",
    sub: "Barrier & repair",
    side: "left",
    overview: "Skin is your outer barrier. Hydration, nutrients, hormones and inflammation can all show here.",
    keywords: "Barrier • Repair • Hydration",
    factors: [
      { id: "vitamins", label: "Skin nutrients", keywords: ["vitamin d", "b12", "iron"] },
      { id: "thyroid", label: "Thyroid link", keywords: ["tsh", "free t4"] },
      { id: "inflammation", label: "Inflammation", keywords: ["crp", "ige"] }
    ]
  }
];

const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

/** Bounding box of an organ's regions, in % of the body stack. */
function glowFromRegions(regions: BodyMapRegion[]): BodyMapGlow {
  const left = Math.min(...regions.map((r) => r.cx - r.rx));
  const right = Math.max(...regions.map((r) => r.cx + r.rx));
  const top = Math.min(...regions.map((r) => r.cy - r.ry));
  const bottom = Math.max(...regions.map((r) => r.cy + r.ry));
  return {
    left: pct(left / BODY_VIEW_W),
    top: pct(top / BODY_VIEW_H),
    width: pct((right - left) / BODY_VIEW_W),
    height: pct((bottom - top) / BODY_VIEW_H),
    radius: "40%"
  };
}

/**
 * MALE geometry — derived 2026-08-02 against public/body-map/ui/male-layer-*.png.
 *
 * That figure is a head-to-MID-THIGH crop whose arms reach the frame edges: the
 * drawn silhouette spans VIEW x 14–383, y 14–598. Knees and feet are outside
 * the crop. Do not reuse these numbers for the female figure — see
 * FEMALE_GEOMETRY for why.
 *
 * Each organ was read off the plate the cinema view actually shows when that
 * organ is selected (see `cinemaLayerForSelection`): kidney + urinary parts
 * from `-layer-urinary`, reproductive from `-layer-reproductive`, the rest from
 * `-layer-organs`. The three male plates are registered to the pixel, so an
 * anchor derived on one lands correctly on the others.
 *
 * Re-derive with:  python scripts/body-map/derive-anchors.py --gender male --plate organs --verify
 */
const MALE_GEOMETRY: Record<Exclude<BodyMapSlug, "breasts">, OrganGeometry> = {
  brain: { ax: 200, ay: 42, regions: [{ cx: 200, cy: 42, rx: 34, ry: 22 }] },
  eyes: {
    ax: 186,
    ay: 82,
    ax2: 214,
    ay2: 82,
    regions: [
      { cx: 186, cy: 82, rx: 9, ry: 6 },
      { cx: 214, cy: 82, rx: 9, ry: 6 }
    ]
  },
  thyroid: { ax: 200, ay: 158, regions: [{ cx: 200, cy: 158, rx: 13, ry: 10 }] },
  lungs: {
    ax: 152,
    ay: 240,
    ax2: 247,
    ay2: 240,
    regions: [
      { cx: 152, cy: 240, rx: 34, ry: 50 },
      { cx: 247, cy: 240, rx: 34, ry: 50 }
    ]
  },
  heart: { ax: 201, ay: 254, regions: [{ cx: 201, cy: 254, rx: 28, ry: 34 }] },
  blood: {
    ax: 200,
    ay: 212,
    regions: [{ cx: 200, cy: 208, rx: 18, ry: 16 }],
    // RBC / WBC / platelets / plasma have no anatomical site — they are what
    // blood is made of, not where it is. They sit spread around the great
    // vessels above the heart, which is the one place the artwork does draw
    // circulation, and far enough apart that the four dots never stack.
    parts: {
      rbc: { ax: 176, ay: 198, regions: [{ cx: 176, cy: 198, rx: 9, ry: 9 }] },
      wbc: { ax: 224, ay: 198, regions: [{ cx: 224, cy: 198, rx: 9, ry: 9 }] },
      platelets: { ax: 176, ay: 224, regions: [{ cx: 176, cy: 224, rx: 9, ry: 9 }] },
      plasma: { ax: 224, ay: 224, regions: [{ cx: 224, cy: 224, rx: 9, ry: 9 }] }
    }
  },
  immune: {
    ax: 258,
    ay: 325,
    regions: [
      { cx: 258, cy: 325, rx: 14, ry: 20 },
      { cx: 200, cy: 188, rx: 13, ry: 11 }
    ],
    // Thymus and lymph nodes are not drawn on any plate; anchored where they
    // actually sit — behind the upper sternum, and the axillary chains.
    parts: {
      spleen: { ax: 258, ay: 325, regions: [{ cx: 258, cy: 325, rx: 14, ry: 20 }] },
      lymph: {
        ax: 137,
        ay: 215,
        ax2: 263,
        ay2: 215,
        regions: [
          { cx: 137, cy: 215, rx: 10, ry: 12 },
          { cx: 263, cy: 215, rx: 10, ry: 12 }
        ]
      },
      thymus: { ax: 200, ay: 188, regions: [{ cx: 200, cy: 188, rx: 13, ry: 11 }] }
    }
  },
  liver: { ax: 170, ay: 320, regions: [{ cx: 170, cy: 320, rx: 42, ry: 31 }] },
  gallbladder: { ax: 169, ay: 344, regions: [{ cx: 169, cy: 344, rx: 7, ry: 8 }] },
  stomach: { ax: 223, ay: 324, regions: [{ cx: 223, cy: 324, rx: 28, ry: 24 }] },
  pancreas: { ax: 205, ay: 356, regions: [{ cx: 205, cy: 356, rx: 27, ry: 12 }] },
  kidney: {
    ax: 240,
    ay: 327,
    ax2: 162,
    ay2: 328,
    regions: [
      { cx: 240, cy: 327, rx: 19, ry: 30 },
      { cx: 162, cy: 328, rx: 18, ry: 29 }
    ],
    parts: {
      "left-kidney": { ax: 162, ay: 328, regions: [{ cx: 162, cy: 328, rx: 18, ry: 29 }] },
      "right-kidney": { ax: 240, ay: 327, regions: [{ cx: 240, cy: 327, rx: 19, ry: 30 }] },
      bladder: { ax: 200, ay: 486, regions: [{ cx: 200, cy: 486, rx: 22, ry: 18 }] },
      ureters: {
        ax: 176,
        ay: 412,
        ax2: 226,
        ay2: 412,
        regions: [
          { cx: 176, cy: 412, rx: 7, ry: 46 },
          { cx: 226, cy: 412, rx: 7, ry: 46 }
        ]
      },
      // Not drawn — anchored on the superior pole of each kidney, where they sit.
      adrenals: {
        ax: 162,
        ay: 297,
        ax2: 240,
        ay2: 296,
        regions: [
          { cx: 162, cy: 297, rx: 11, ry: 8 },
          { cx: 240, cy: 296, rx: 11, ry: 8 }
        ]
      }
    }
  },
  intestines: {
    ax: 200,
    ay: 404,
    regions: [{ cx: 200, cy: 404, rx: 61, ry: 46 }],
    parts: {
      "small-intestine": { ax: 218, ay: 420, regions: [{ cx: 200, cy: 412, rx: 42, ry: 32 }] },
      "large-intestine": { ax: 158, ay: 400, regions: [{ cx: 200, cy: 398, rx: 60, ry: 44 }] },
      colon: { ax: 200, ay: 366, regions: [{ cx: 200, cy: 368, rx: 45, ry: 12 }] }
    }
  },
  hormones: {
    ax: 240,
    ay: 296,
    ax2: 162,
    ay2: 297,
    regions: [
      { cx: 200, cy: 158, rx: 13, ry: 10 },
      { cx: 240, cy: 296, rx: 11, ry: 8 },
      { cx: 162, cy: 297, rx: 11, ry: 8 },
      { cx: 200, cy: 500, rx: 20, ry: 16 }
    ],
    parts: {
      adrenals: {
        ax: 162,
        ay: 297,
        ax2: 240,
        ay2: 296,
        regions: [
          { cx: 162, cy: 297, rx: 11, ry: 8 },
          { cx: 240, cy: 296, rx: 11, ry: 8 }
        ]
      },
      // Not drawn — sella turcica, right below the brain on the midline.
      pituitary: { ax: 200, ay: 64, regions: [{ cx: 200, cy: 64, rx: 7, ry: 6 }] },
      // Offset off the midline so it does not land on the spine part.
      cortisol: { ax: 186, ay: 288, regions: [{ cx: 186, cy: 288, rx: 14, ry: 12 }] }
    }
  },
  reproductive: {
    ax: 200,
    ay: 505,
    regions: [{ cx: 200, cy: 505, rx: 24, ry: 34 }],
    parts: {
      penis: { ax: 200, ay: 522, regions: [{ cx: 200, cy: 522, rx: 11, ry: 24 }] },
      testes: {
        ax: 188,
        ay: 548,
        ax2: 212,
        ay2: 548,
        regions: [
          { cx: 188, cy: 548, rx: 9, ry: 11 },
          { cx: 212, cy: 548, rx: 9, ry: 11 }
        ]
      },
      prostate: { ax: 200, ay: 497, regions: [{ cx: 200, cy: 497, rx: 9, ry: 7 }] },
      scrotum: { ax: 200, ay: 566, regions: [{ cx: 200, cy: 566, rx: 23, ry: 15 }] },
      // Paired glands, so two anchors — also keeps them clear of the prostate.
      seminal: {
        ax: 182,
        ay: 487,
        ax2: 218,
        ay2: 487,
        regions: [
          { cx: 182, cy: 487, rx: 11, ry: 6 },
          { cx: 218, cy: 487, rx: 11, ry: 6 }
        ]
      }
    }
  },
  muscles: {
    ax: 100,
    ay: 275,
    ax2: 300,
    ay2: 275,
    regions: [
      { cx: 100, cy: 275, rx: 22, ry: 50 },
      { cx: 300, cy: 275, rx: 22, ry: 50 }
    ],
    parts: {
      arms: {
        ax: 100,
        ay: 275,
        ax2: 300,
        ay2: 275,
        regions: [
          { cx: 100, cy: 275, rx: 22, ry: 50 },
          { cx: 300, cy: 275, rx: 22, ry: 50 }
        ]
      },
      core: { ax: 240, ay: 390, regions: [{ cx: 200, cy: 380, rx: 46, ry: 44 }] },
      // Only the upper thigh survives this crop.
      legs: {
        ax: 173,
        ay: 562,
        ax2: 227,
        ay2: 562,
        regions: [
          { cx: 173, cy: 562, rx: 23, ry: 22 },
          { cx: 227, cy: 562, rx: 23, ry: 22 }
        ]
      }
    }
  },
  bone: {
    ax: 200,
    ay: 470,
    regions: [
      { cx: 200, cy: 255, rx: 68, ry: 62 },
      { cx: 200, cy: 470, rx: 52, ry: 30 }
    ],
    parts: {
      spine: { ax: 200, ay: 310, regions: [{ cx: 200, cy: 300, rx: 9, ry: 95 }] },
      // On the lateral rib cage — dead centre would sit on the heart anchor.
      ribs: { ax: 245, ay: 285, regions: [{ cx: 200, cy: 255, rx: 66, ry: 58 }] },
      pelvis: { ax: 200, ay: 470, regions: [{ cx: 200, cy: 470, rx: 50, ry: 28 }] }
    }
  },
  joints: {
    ax: 122,
    ay: 208,
    ax2: 278,
    ay2: 208,
    regions: [
      { cx: 122, cy: 208, rx: 18, ry: 18 },
      { cx: 278, cy: 208, rx: 18, ry: 18 },
      { cx: 162, cy: 478, rx: 18, ry: 18 },
      { cx: 238, cy: 478, rx: 18, ry: 18 }
    ],
    parts: {
      shoulders: {
        ax: 122,
        ay: 208,
        ax2: 278,
        ay2: 208,
        regions: [
          { cx: 122, cy: 208, rx: 18, ry: 18 },
          { cx: 278, cy: 208, rx: 18, ry: 18 }
        ]
      },
      // The knees fall below this crop; anchored at the lowest thigh the frame
      // still shows, which is as close as this artwork gets.
      knees: {
        ax: 176,
        ay: 588,
        ax2: 224,
        ay2: 588,
        regions: [
          { cx: 176, cy: 588, rx: 16, ry: 10 },
          { cx: 224, cy: 588, rx: 16, ry: 10 }
        ]
      },
      hips: {
        ax: 162,
        ay: 478,
        ax2: 238,
        ay2: 478,
        regions: [
          { cx: 162, cy: 478, rx: 17, ry: 17 },
          { cx: 238, cy: 478, rx: 17, ry: 17 }
        ]
      }
    }
  },
  // Anchored on the flank rather than the centre so the dot does not land on
  // top of the liver / intestine dots it shares the torso with.
  skin: { ax: 142, ay: 300, regions: [{ cx: 200, cy: 330, rx: 76, ry: 140 }] }
};

/**
 * FEMALE geometry — derived 2026-08-02 against public/body-map/ui/female-layer-*.png.
 *
 * A completely different framing from the male plates: a full head-to-FEET
 * figure occupying only the middle of the frame (VIEW x 86–308, y 8–578). The
 * torso is roughly 0.59× the male's vertical scale and 0.61× its width, so male
 * coordinates land in the thigh, at the knees, or in empty background. Legs are
 * visible here, unlike on the male crop.
 *
 * Re-derive with:  python scripts/body-map/derive-anchors.py --gender female --plate organs --verify
 */
const FEMALE_GEOMETRY: Record<BodyMapSlug, OrganGeometry> = {
  brain: { ax: 197, ay: 29, regions: [{ cx: 197, cy: 29, rx: 25, ry: 16 }] },
  eyes: {
    ax: 189,
    ay: 52,
    ax2: 209,
    ay2: 52,
    regions: [
      { cx: 189, cy: 52, rx: 6, ry: 4 },
      { cx: 209, cy: 52, rx: 6, ry: 4 }
    ]
  },
  thyroid: { ax: 198, ay: 96, regions: [{ cx: 198, cy: 96, rx: 10, ry: 8 }] },
  lungs: {
    ax: 179,
    ay: 140,
    ax2: 222,
    ay2: 140,
    regions: [
      { cx: 179, cy: 140, rx: 18, ry: 32 },
      { cx: 222, cy: 140, rx: 18, ry: 32 }
    ]
  },
  heart: { ax: 199, ay: 152, regions: [{ cx: 199, cy: 152, rx: 15, ry: 18 }] },
  blood: {
    ax: 198,
    ay: 128,
    regions: [{ cx: 198, cy: 124, rx: 14, ry: 14 }],
    parts: {
      rbc: { ax: 184, ay: 112, regions: [{ cx: 184, cy: 112, rx: 7, ry: 7 }] },
      wbc: { ax: 212, ay: 112, regions: [{ cx: 212, cy: 112, rx: 7, ry: 7 }] },
      platelets: { ax: 184, ay: 134, regions: [{ cx: 184, cy: 134, rx: 7, ry: 7 }] },
      plasma: { ax: 212, ay: 134, regions: [{ cx: 212, cy: 134, rx: 7, ry: 7 }] }
    }
  },
  immune: {
    ax: 233,
    ay: 207,
    regions: [
      { cx: 233, cy: 207, rx: 8, ry: 10 },
      { cx: 199, cy: 114, rx: 9, ry: 8 }
    ],
    parts: {
      spleen: { ax: 233, ay: 207, regions: [{ cx: 233, cy: 207, rx: 8, ry: 10 }] },
      lymph: {
        ax: 168,
        ay: 126,
        ax2: 230,
        ay2: 126,
        regions: [
          { cx: 168, cy: 126, rx: 7, ry: 8 },
          { cx: 230, cy: 126, rx: 7, ry: 8 }
        ]
      },
      thymus: { ax: 199, ay: 114, regions: [{ cx: 199, cy: 114, rx: 9, ry: 8 }] }
    }
  },
  liver: { ax: 192, ay: 189, regions: [{ cx: 192, cy: 189, rx: 30, ry: 17 }] },
  gallbladder: { ax: 178, ay: 208, regions: [{ cx: 178, cy: 208, rx: 5, ry: 5 }] },
  stomach: { ax: 216, ay: 200, regions: [{ cx: 216, cy: 200, rx: 18, ry: 16 }] },
  pancreas: { ax: 206, ay: 213, regions: [{ cx: 206, cy: 213, rx: 21, ry: 9 }] },
  kidney: {
    ax: 220,
    ay: 190,
    ax2: 180,
    ay2: 190,
    regions: [
      { cx: 220, cy: 190, rx: 12, ry: 18 },
      { cx: 180, cy: 190, rx: 12, ry: 18 }
    ],
    parts: {
      "left-kidney": { ax: 180, ay: 190, regions: [{ cx: 180, cy: 190, rx: 12, ry: 18 }] },
      "right-kidney": { ax: 220, ay: 190, regions: [{ cx: 220, cy: 190, rx: 12, ry: 18 }] },
      bladder: { ax: 200, ay: 279, regions: [{ cx: 200, cy: 279, rx: 16, ry: 13 }] },
      ureters: {
        ax: 189,
        ay: 240,
        ax2: 211,
        ay2: 240,
        regions: [
          { cx: 189, cy: 240, rx: 5, ry: 32 },
          { cx: 211, cy: 240, rx: 5, ry: 32 }
        ]
      },
      adrenals: {
        ax: 180,
        ay: 170,
        ax2: 220,
        ay2: 170,
        regions: [
          { cx: 180, cy: 170, rx: 8, ry: 6 },
          { cx: 220, cy: 170, rx: 8, ry: 6 }
        ]
      }
    }
  },
  intestines: {
    ax: 202,
    ay: 254,
    regions: [{ cx: 202, cy: 254, rx: 38, ry: 36 }],
    parts: {
      "small-intestine": { ax: 216, ay: 266, regions: [{ cx: 202, cy: 258, rx: 27, ry: 24 }] },
      "large-intestine": { ax: 176, ay: 252, regions: [{ cx: 202, cy: 248, rx: 37, ry: 33 }] },
      colon: { ax: 202, ay: 228, regions: [{ cx: 202, cy: 230, rx: 32, ry: 9 }] }
    }
  },
  hormones: {
    ax: 220,
    ay: 170,
    ax2: 180,
    ay2: 170,
    regions: [
      { cx: 198, cy: 96, rx: 10, ry: 8 },
      { cx: 180, cy: 170, rx: 8, ry: 6 },
      { cx: 220, cy: 170, rx: 8, ry: 6 },
      { cx: 179, cy: 273, rx: 7, ry: 7 },
      { cx: 221, cy: 273, rx: 7, ry: 7 }
    ],
    parts: {
      adrenals: {
        ax: 180,
        ay: 170,
        ax2: 220,
        ay2: 170,
        regions: [
          { cx: 180, cy: 170, rx: 8, ry: 6 },
          { cx: 220, cy: 170, rx: 8, ry: 6 }
        ]
      },
      pituitary: { ax: 198, ay: 42, regions: [{ cx: 198, cy: 42, rx: 5, ry: 4 }] },
      cortisol: { ax: 200, ay: 170, regions: [{ cx: 200, cy: 170, rx: 10, ry: 9 }] }
    }
  },
  reproductive: {
    ax: 200,
    ay: 278,
    regions: [
      { cx: 200, cy: 279, rx: 11, ry: 13 },
      { cx: 179, cy: 273, rx: 6, ry: 6 },
      { cx: 221, cy: 273, rx: 6, ry: 6 }
    ],
    // Six parts inside ~40 VIEW units. Regions stay centred on the drawn organ
    // so the spotlight is right; the anchors fan out within them so the dots
    // stay individually clickable.
    parts: {
      uterus: { ax: 200, ay: 281, regions: [{ cx: 200, cy: 279, rx: 11, ry: 13 }] },
      ovaries: {
        ax: 172,
        ay: 278,
        ax2: 228,
        ay2: 278,
        regions: [
          { cx: 179, cy: 273, rx: 10, ry: 9 },
          { cx: 221, cy: 273, rx: 10, ry: 9 }
        ]
      },
      cervix: { ax: 200, ay: 295, regions: [{ cx: 200, cy: 294, rx: 6, ry: 5 }] },
      vagina: { ax: 200, ay: 309, regions: [{ cx: 200, cy: 305, rx: 5, ry: 8 }] },
      cycle: { ax: 200, ay: 262, regions: [{ cx: 200, cy: 266, rx: 14, ry: 9 }] },
      fallopian: {
        ax: 182,
        ay: 266,
        ax2: 218,
        ay2: 266,
        regions: [
          { cx: 186, cy: 269, rx: 10, ry: 5 },
          { cx: 214, cy: 269, rx: 10, ry: 5 }
        ]
      }
    }
  },
  breasts: {
    ax: 183,
    ay: 150,
    ax2: 217,
    ay2: 150,
    regions: [
      { cx: 183, cy: 150, rx: 15, ry: 14 },
      { cx: 217, cy: 150, rx: 15, ry: 14 }
    ],
    parts: {
      "left-breast": { ax: 183, ay: 150, regions: [{ cx: 183, cy: 150, rx: 15, ry: 14 }] },
      "right-breast": { ax: 217, ay: 150, regions: [{ cx: 217, cy: 150, rx: 15, ry: 14 }] },
      mammary: { ax: 200, ay: 150, regions: [{ cx: 200, cy: 150, rx: 32, ry: 16 }] }
    }
  },
  muscles: {
    ax: 160,
    ay: 145,
    ax2: 240,
    ay2: 145,
    regions: [
      { cx: 160, cy: 145, rx: 11, ry: 32 },
      { cx: 240, cy: 145, rx: 11, ry: 32 }
    ],
    parts: {
      arms: {
        ax: 160,
        ay: 145,
        ax2: 240,
        ay2: 145,
        regions: [
          { cx: 160, cy: 145, rx: 11, ry: 32 },
          { cx: 240, cy: 145, rx: 11, ry: 32 }
        ]
      },
      core: { ax: 232, ay: 240, regions: [{ cx: 200, cy: 235, rx: 34, ry: 40 }] },
      legs: {
        ax: 180,
        ay: 345,
        ax2: 220,
        ay2: 345,
        regions: [
          { cx: 180, cy: 345, rx: 17, ry: 45 },
          { cx: 220, cy: 345, rx: 17, ry: 45 }
        ]
      }
    }
  },
  bone: {
    ax: 200,
    ay: 285,
    regions: [
      { cx: 200, cy: 148, rx: 42, ry: 45 },
      { cx: 200, cy: 285, rx: 34, ry: 24 }
    ],
    parts: {
      spine: { ax: 200, ay: 180, regions: [{ cx: 200, cy: 180, rx: 6, ry: 72 }] },
      ribs: { ax: 200, ay: 148, regions: [{ cx: 200, cy: 148, rx: 40, ry: 43 }] },
      pelvis: { ax: 200, ay: 285, regions: [{ cx: 200, cy: 285, rx: 33, ry: 23 }] }
    }
  },
  joints: {
    ax: 166,
    ay: 110,
    ax2: 234,
    ay2: 110,
    regions: [
      { cx: 166, cy: 110, rx: 12, ry: 12 },
      { cx: 234, cy: 110, rx: 12, ry: 12 },
      { cx: 181, cy: 402, rx: 12, ry: 12 },
      { cx: 219, cy: 402, rx: 12, ry: 12 }
    ],
    parts: {
      shoulders: {
        ax: 166,
        ay: 110,
        ax2: 234,
        ay2: 110,
        regions: [
          { cx: 166, cy: 110, rx: 12, ry: 12 },
          { cx: 234, cy: 110, rx: 12, ry: 12 }
        ]
      },
      knees: {
        ax: 181,
        ay: 402,
        ax2: 219,
        ay2: 402,
        regions: [
          { cx: 181, cy: 402, rx: 12, ry: 12 },
          { cx: 219, cy: 402, rx: 12, ry: 12 }
        ]
      },
      hips: {
        ax: 178,
        ay: 285,
        ax2: 222,
        ay2: 285,
        regions: [
          { cx: 178, cy: 285, rx: 12, ry: 12 },
          { cx: 222, cy: 285, rx: 12, ry: 12 }
        ]
      }
    }
  },
  skin: { ax: 168, ay: 230, regions: [{ cx: 200, cy: 202, rx: 48, ry: 100 }] }
};

/** Merge gender-neutral content with one figure's coordinates. */
function withGeometry(content: OrganContent, geo: OrganGeometry): BodyMapOrganDef {
  return {
    ...content,
    ax: geo.ax,
    ay: geo.ay,
    ax2: geo.ax2,
    ay2: geo.ay2,
    regions: geo.regions,
    glow: glowFromRegions(geo.regions),
    expandParts: content.expandParts
      ?.map((part): BodyMapExpandPart | null => {
        const pg = geo.parts?.[part.id];
        // A part with no coordinates for this figure is dropped rather than
        // silently pinned at (0,0). test-body-map.ts fails on the gap.
        return pg ? { ...part, ...pg } : null;
      })
      .filter((p): p is BodyMapExpandPart => p !== null)
  };
}

/** Male-resolved atlas. Kept for the legacy 2D renderer and the anchor tooling. */
export const BODY_MAP_ORGANS: BodyMapOrganDef[] = ORGAN_CONTENT.filter(
  (o) => o.slug !== "breasts"
).map((o) => withGeometry(o, MALE_GEOMETRY[o.slug as Exclude<BodyMapSlug, "breasts">]));

/** Female-only breast / chest wellness system (not shown on male atlas). */
const BREASTS_CONTENT: OrganContent = {
  slug: "breasts",
  label: "Breasts",
  sub: "Tissue & screening awareness",
  side: "left",
  overview:
    "Breast health covers tissue comfort, hormones and screening. Pair self-checks with your doctor's advice.",
  keywords: "Tissue • Hormones • Awareness",
  factors: [
    { id: "hormones", label: "Hormone influence", hero: "hormones", keywords: ["estradiol", "progesterone", "prolactin"] },
    { id: "thyroid", label: "Thyroid link", keywords: ["tsh", "free t4"] },
    { id: "nutrients", label: "Tissue nutrients", hero: "breasts", keywords: ["vitamin d", "b12"] }
  ],
  expandParts: [
    { id: "left-breast", label: "Left breast" },
    { id: "right-breast", label: "Right breast" },
    { id: "mammary", label: "Mammary tissue", short: "Mammary" }
  ]
};

/** Female reproductive content — different organs, so different copy and parts. */
const FEMALE_REPRODUCTIVE: Pick<
  OrganContent,
  "sub" | "overview" | "keywords" | "factors" | "expandParts"
> = {
  sub: "Cycle, hormones & fertility",
  overview:
    "Female reproductive health covers cycle rhythm, ovulation, fertility hormones, and hormonal balance over time.",
  keywords: "Cycle • Ovulation • Fertility • Hormones",
  factors: [
    { id: "cycle", label: "Cycle rhythm", hero: "cycle", keywords: ["estradiol", "progesterone", "fsh", "lh"] },
    { id: "estradiol", label: "Estradiol", keywords: ["estradiol", "oestradiol", "e2"] },
    { id: "progesterone", label: "Progesterone", keywords: ["progesterone"] },
    { id: "fertility", label: "Fertility hormones", keywords: ["fsh", "lh", "amh", "prolactin"] },
    { id: "thyroid", label: "Thyroid support", keywords: ["tsh", "free t4"] }
  ],
  expandParts: [
    { id: "uterus", label: "Uterus" },
    { id: "ovaries", label: "Ovaries" },
    { id: "cervix", label: "Cervix" },
    { id: "vagina", label: "Vagina" },
    { id: "cycle", label: "Menstrual cycle", short: "Cycle" },
    { id: "fallopian", label: "Fallopian tubes", short: "Fallopian" }
  ]
};

/**
 * Systems that start expanded on the cinema atlas.
 *
 * Empty on purpose: each expanded system adds 3–6 more callout cards to one
 * column, and with four of them open the columns overflowed and the labels
 * collided. Parts are one click away on the ▸ button, and selecting a system
 * expands it (see `selectRow` in BodyMapCinema).
 */
export const CINEMA_DEFAULT_EXPANDED: BodyMapSlug[] = [];

/** Organs for the active gender — shared content, per-figure coordinates. */
export function organsForGender(gender: BodyMapGender): BodyMapOrganDef[] {
  if (gender === "male") return BODY_MAP_ORGANS;

  const out: BodyMapOrganDef[] = [];
  for (const content of ORGAN_CONTENT) {
    if (content.slug === "breasts") continue;
    const merged =
      content.slug === "reproductive" ? { ...content, ...FEMALE_REPRODUCTIVE } : content;
    // Breasts sit with the other chest/abdomen systems, just above the liver.
    if (content.slug === "liver") {
      out.push(withGeometry(BREASTS_CONTENT, FEMALE_GEOMETRY.breasts));
    }
    out.push(withGeometry(merged, FEMALE_GEOMETRY[content.slug]));
  }
  return out;
}

export const BODY_MAP_BLURB: Record<BodyMapSlug, string> = Object.fromEntries(
  [...ORGAN_CONTENT, BREASTS_CONTENT].map((o) => [o.slug, o.sub])
) as Record<BodyMapSlug, string>;

export function bodyMapHero(slug: string, gender: BodyMapGender = "male"): string {
  if (slug === "reproductive" && gender === "female") {
    return `${BODY_MAP_CINEMA.heroesDir}/reproductive-female.png`;
  }
  return `${BODY_MAP_CINEMA.heroesDir}/${slug}.png`;
}

export function cinemaBodySrc(gender: BodyMapGender): string {
  return gender === "female" ? BODY_MAP_CINEMA.femaleBody : BODY_MAP_CINEMA.maleBody;
}

export function cinemaLayerSrc(gender: BodyMapGender, layer: CinemaAnatomyLayer): string {
  return BODY_MAP_CINEMA.layers[gender][layer];
}

/** Prefer the anatomy plate that matches the selected system / report tones. */
export function cinemaLayerForSelection(
  selected: BodyMapSlug | null | undefined,
  status?: Partial<Record<string, string>>
): CinemaAnatomyLayer {
  if (selected === "kidney") return "urinary";
  if (selected === "reproductive" || selected === "breasts") return "reproductive";
  if (!selected && status) {
    const kidney = status.kidney;
    const repro = status.reproductive;
    const kidneyHot = kidney && kidney !== "nodata" && kidney !== "good";
    const reproHot = repro && repro !== "nodata" && repro !== "good";
    if (kidneyHot && !reproHot) return "urinary";
    if (reproHot && !kidneyHot) return "reproductive";
  }
  return "organs";
}

export function cinemaAtlasSrc(gender: BodyMapGender): string {
  return gender === "female" ? BODY_MAP_CINEMA.femaleAtlas : BODY_MAP_CINEMA.maleAtlas;
}

export function findOrganDef(
  slug: string | null | undefined,
  gender: BodyMapGender = "male"
): BodyMapOrganDef | null {
  if (!slug) return null;
  return organsForGender(gender).find((o) => o.slug === slug) ?? null;
}

/** Every anchor an organ paints on the body — one, or two for bilateral systems. */
export function organAnchors(o: BodyMapOrganDef): { x: number; y: number; key: string }[] {
  const pts = [{ x: o.ax, y: o.ay, key: `${o.slug}-a` }];
  if (o.ax2 !== undefined && o.ay2 !== undefined) {
    pts.push({ x: o.ax2, y: o.ay2, key: `${o.slug}-b` });
  }
  return pts;
}

/**
 * CSS `mask-image` value that keeps only the organ's regions visible.
 * One soft-edged radial-gradient per lobe; layers union via the default
 * `add` mask compositing, so bilateral systems work without extra plumbing.
 */
export function regionMask(regions: BodyMapRegion[]): string {
  return regions
    .map((r) => {
      const cx = (r.cx / BODY_VIEW_W) * 100;
      const cy = (r.cy / BODY_VIEW_H) * 100;
      // Only a little padding, and the falloff starts late: at 1.35× with a
      // 52% hold the lit area ballooned well past the organ and read as a soft
      // ball of light. Hugging the shape is what makes the organ recognisable.
      const rx = ((r.rx * 1.14) / BODY_VIEW_W) * 100;
      const ry = ((r.ry * 1.14) / BODY_VIEW_H) * 100;
      return `radial-gradient(ellipse ${rx.toFixed(2)}% ${ry.toFixed(2)}% at ${cx.toFixed(
        2
      )}% ${cy.toFixed(2)}%, #000 0%, #000 58%, rgba(0,0,0,0) 100%)`;
    })
    .join(", ");
}

/** One callout row to place: its ideal centre and its real height, both in px. */
export type RowBox = {
  key: string;
  /** Where the row would sit if nothing else were in the way. */
  y: number;
  /** Measured card height plus its gutter. */
  h: number;
};

/**
 * Order-preserving de-overlap for a column of VARIABLE-height rows, in pixels.
 *
 * `layoutPins` below assumes every row is the same height, which was true when
 * callouts were single-line pins. They are now cards — three lines for a system,
 * one for a nested part — so a single pitch either overlaps the tall ones or
 * wastes space on the short ones. Expanding a system pushed a column to 15 rows
 * and the tall cards visibly collided.
 *
 * The column is allowed to grow past `spanPx` when the rows genuinely do not
 * fit; the caller sizes the column to the returned extent. That keeps every
 * label readable, and the leader lines still point at the true anchor.
 */
export function layoutRows(rows: RowBox[], spanPx: number): { key: string; y: number }[] {
  const sorted = [...rows].sort((a, b) => a.y - b.y);
  if (!sorted.length) return [];

  const total = sorted.reduce((sum, r) => sum + r.h, 0);
  const span = Math.max(spanPx, total);
  const ys = sorted.map((r) => r.y);

  // Push down so each row clears the previous row's bottom edge.
  for (let i = 1; i < ys.length; i += 1) {
    const need = ys[i - 1]! + sorted[i - 1]!.h / 2 + sorted[i]!.h / 2;
    if (ys[i]! < need) ys[i] = need;
  }
  // Pull back up from the bottom edge.
  ys[ys.length - 1] = Math.min(ys[ys.length - 1]!, span - sorted[ys.length - 1]!.h / 2);
  for (let i = ys.length - 2; i >= 0; i -= 1) {
    const max = ys[i + 1]! - sorted[i + 1]!.h / 2 - sorted[i]!.h / 2;
    if (ys[i]! > max) ys[i] = max;
  }
  // `span >= total` means the two passes always converge, but clamp the top
  // edge exactly so a rounding error can never push row 0 off the canvas.
  let floor = sorted[0]!.h / 2;
  for (let i = 0; i < ys.length; i += 1) {
    if (ys[i]! < floor) ys[i] = floor;
    floor = ys[i]! + sorted[i]!.h / 2 + (sorted[i + 1]?.h ?? 0) / 2;
  }

  return sorted.map((r, i) => ({ key: r.key, y: ys[i]! }));
}

export type PinLayout = {
  slug: BodyMapSlug;
  /** True organ position — where the leader line lands. */
  anchorY: number;
  /** Where the label actually sits after de-overlap. */
  labelY: number;
};

/**
 * Order-preserving label de-overlap for one callout column.
 *
 * Anchors bunch hard in the abdomen (immune 320 · stomach 320 · hormones 338 ·
 * pancreas 346 · kidney 351), so the raw `ay` values collapse five labels into
 * a few pixels. Push down, pull back from the bottom edge, and fall back to an
 * even stack if the column genuinely cannot fit them.
 *
 * `minGap` is in VIEW units; callers convert from a real pixel gap so labels
 * stay apart at every breakpoint.
 */
export function layoutPins(
  organs: BodyMapOrganDef[],
  minGap: number,
  viewH = BODY_VIEW_H
): PinLayout[] {
  const sorted = [...organs].sort((a, b) => a.ay - b.ay);
  if (!sorted.length) return [];

  const half = minGap / 2;
  const lo = half;
  const hi = Math.max(half, viewH - half);
  const ys = sorted.map((o) => Math.min(Math.max(o.ay, lo), hi));

  for (let i = 1; i < ys.length; i += 1) {
    if (ys[i] - ys[i - 1] < minGap) ys[i] = ys[i - 1] + minGap;
  }

  ys[ys.length - 1] = Math.min(ys[ys.length - 1], hi);
  for (let i = ys.length - 2; i >= 0; i -= 1) {
    if (ys[i + 1] - ys[i] < minGap) ys[i] = ys[i + 1] - minGap;
  }

  // More labels than the column can hold — stack evenly from the top instead
  // of letting them creep off the canvas.
  if (ys[0] < lo) {
    for (let i = 0; i < ys.length; i += 1) ys[i] = lo + i * minGap;
  }

  return sorted.map((o, i) => ({ slug: o.slug, anchorY: o.ay, labelY: ys[i] }));
}
