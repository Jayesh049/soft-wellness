/**
 * Trained reference-range knowledge base — the "correct measurement" for each
 * lab element, WITH the source it was trained from.
 *
 * This is the authoritative store the analyzer uses to decide whether a value
 * is ✓ normal / ↑ high / ↓ low (and which graded band it falls in). Every entry
 * carries a `source` so the user can cross-check where the range came from.
 *
 * Seeded from report.pdf (Tata 1mg / NABL "Personal Health Smart Report") whose
 * printed intervals + graded interpretation tables cite ADA, NCEP ATP III / LAI,
 * the American Thyroid Association and NGSP; expanded to further common analytes
 * from recognised standard references (Mayo Clinic Laboratories, WHO, KDIGO,
 * Endocrine Society, AACC). Educational reference — not a diagnosis.
 *
 * Keys reuse `src/report/organPanels.ts` element keys where they overlap so the
 * analyzer's element matching keeps working; new keys fill the gaps.
 */

export type RefStatus = "low" | "normal" | "borderline" | "high" | "critical";

/**
 * One band of a reference scale. A value belongs to a band when
 * (min === undefined || value >= min) && (max === undefined || value < max),
 * or value <= max for a band marked `maxInclusive`. Bands are listed low→high
 * and must tile the number line without gaps.
 */
export type RefBand = {
  min?: number;
  max?: number;
  /**
   * The upper limit belongs to this band. Set on the normal band of a printed
   * reference interval (between, atMost): a reference interval includes its
   * limits (CLSI EP28), so bilirubin 1.2 in 0.3 - 1.2 is normal. Guideline
   * decision bands (ADA HbA1c 5.7, NCEP LDL 100) stay half-open.
   */
  maxInclusive?: boolean;
  label: string;
  status: RefStatus;
};

/** Where a range was trained from — mandatory; the train step rejects entries without it. */
export type RefSource = {
  org: string;
  guideline?: string;
  year?: number;
  url?: string;
};

export type RefVariant = {
  sex?: "M" | "F";
  ageMin?: number;
  ageMax?: number;
  /**
   * Menstrual-cycle phase this interval belongs to. A report almost never states
   * the phase, so the analyzer cannot select on it — it is carried so the UI can
   * show the full picture instead of implying one interval is the only normal.
   */
  phase?: "follicular" | "ovulatory" | "luteal" | "postmenopausal";
  bands: RefBand[];
  source: RefSource;
};

export type ReferenceRange = {
  key: string;
  name: string;
  aliases: string[];
  unit: string;
  /** Coarse panel, for grouping in the provenance library. */
  panel: string;
  bands: RefBand[];
  source: RefSource;
  variants?: RefVariant[];
  note?: string;
};

/* ── band builders ─────────────────────────────────────────────────────────
 * Keep entries terse and consistent. Every element ends up with an ordered set
 * of bands that tile (-∞, +∞), so any value classifies into exactly one.       */

/**
 * Normal within [low, high], both limits included; below = Low, above = High.
 * A range that starts at 0 (ESR 0 to 10, AST 0 to 34) has no Low side: these
 * values cannot read below zero, so it is an upper limit only (atMost). The
 * Low band it used to get ("below 0") was shown in the reference library.
 */
function between(low: number, high: number): RefBand[] {
  if (low <= 0) return atMost(high);
  return [
    { max: low, label: "Low", status: "low" },
    { min: low, max: high, maxInclusive: true, label: "Normal", status: "normal" },
    { min: high, label: "High", status: "high" }
  ];
}
/** Upper-bound only: Normal ≤ max (the limit included), else High (e.g. LDL, GGT, CRP). */
function atMost(max: number): RefBand[] {
  return [
    { max, maxInclusive: true, label: "Normal", status: "normal" },
    { min: max, label: "High", status: "high" }
  ];
}
/** Lower-bound only: Normal ≥ min, else Low (e.g. HDL, eGFR). */
function atLeast(min: number): RefBand[] {
  return [
    { max: min, label: "Low", status: "low" },
    { min, label: "Normal", status: "normal" }
  ];
}
/**
 * Lower-bound marker graded by how far below the limit the value sits — used
 * where "Low" alone is not informative enough (semen parameters: 9% and 29%
 * progressive motility are both "low" but clinically far apart).
 *
 *   value < severeBelow            → "Severe"
 *   severeBelow ≤ value < lowBelow → "Low"
 *   lowBelow ≤ value < normalMin   → "Borderline"
 *   value ≥ normalMin              → "Normal"   (and > max, when given → "High")
 */
function gradedLow(normalMin: number, severeBelow: number, lowBelow: number, max?: number): RefBand[] {
  const bands: RefBand[] = [
    { max: severeBelow, label: "Severe", status: "low" },
    { min: severeBelow, max: lowBelow, label: "Low", status: "low" },
    { min: lowBelow, max: normalMin, label: "Borderline", status: "low" },
    { min: normalMin, max, label: "Normal", status: "normal" }
  ];
  if (max !== undefined) bands.push({ min: max, label: "High", status: "high" });
  return bands;
}

/* ── sources (report.pdf cites these authorities) ──────────────────────────── */
const S_TATA: RefSource = { org: "Tata 1mg Labs (NABL)", guideline: "Printed bio-reference interval", year: 2026 };
const S_ADA: RefSource = { org: "American Diabetes Association", guideline: "Standards of Care", year: 2023, url: "https://diabetes.org" };
const S_NCEP: RefSource = { org: "NCEP ATP III + Lipid Association of India", guideline: "Dyslipidemia guideline", year: 2020 };
const S_ATA: RefSource = { org: "American Thyroid Association", guideline: "Thyroid reference intervals" };
const S_NGSP: RefSource = { org: "NGSP", guideline: "HbA1c standardisation", url: "https://ngsp.org" };
const S_MAYO: RefSource = { org: "Mayo Clinic Laboratories", guideline: "Reference values" };
const S_WHO: RefSource = { org: "WHO", guideline: "Pulse Oximetry Training Manual", year: 2011 };
/** Women's red cell ranges; the library's single band was the men's one. */
const S_MEDLINE_F: RefSource = { org: "MedlinePlus (NIH)", guideline: "Normal results for women" };
const S_AACC: RefSource = { org: "AACC / clinical practice", guideline: "Standard adult reference values" };
const S_ENDO: RefSource = { org: "Endocrine Society", guideline: "Adult hormone reference intervals" };
const S_WHO_SEMEN: RefSource = {
  org: "WHO",
  guideline: "Laboratory Manual for the Examination and Processing of Human Semen, 6th ed. — lower reference limits (5th centile)",
  year: 2021,
  url: "https://www.who.int/publications/i/item/9789240030787"
};

/* ════════════════════════════════════════════════════════════════════════════
 * PHASE 1 — every element in report.pdf, with graded bands where the report
 * provides them and the report's cited authority as the source.
 * ══════════════════════════════════════════════════════════════════════════ */

export const REFERENCE_RANGES: ReferenceRange[] = [
  /* ── Complete Blood Count ─────────────────────────────────────────────── */
  {
    key: "hemoglobin", name: "Hemoglobin", aliases: ["hb", "haemoglobin"], unit: "g/dL", panel: "Complete Blood Count",
    bands: between(13.0, 17.0), source: S_TATA,
    variants: [
      { sex: "M", bands: between(13.0, 17.0), source: { org: "WHO", guideline: "Male Hb reference" } },
      { sex: "F", bands: between(12.0, 15.0), source: { org: "WHO", guideline: "Female Hb reference" } }
    ],
    note: "Low haemoglobin = anaemia."
  },
  {
    key: "rbc", name: "RBC Count", aliases: ["red blood cell", "rbc count"], unit: "10^6/µL", panel: "Complete Blood Count", bands: between(4.5, 5.5), source: S_TATA,
    variants: [
      { sex: "M", bands: between(4.5, 5.5), source: S_TATA },
      { sex: "F", bands: between(4.2, 5.4), source: S_MEDLINE_F }
    ]
  },
  {
    key: "hematocrit", name: "Hematocrit (HCT)", aliases: ["hct", "pcv", "packed cell volume"], unit: "%", panel: "Complete Blood Count", bands: between(40, 50), source: S_TATA,
    variants: [
      { sex: "M", bands: between(40, 50), source: S_TATA },
      { sex: "F", bands: between(36, 48), source: S_MEDLINE_F }
    ]
  },
  { key: "mcv", name: "MCV", aliases: ["mean corpuscular volume"], unit: "fL", panel: "Complete Blood Count", bands: between(83, 101), source: S_TATA, note: "Low MCV → iron deficiency; high MCV → B12/folate deficiency." },
  { key: "mch", name: "MCH", aliases: ["mean corpuscular hemoglobin"], unit: "pg", panel: "Complete Blood Count", bands: between(27, 32), source: S_TATA },
  { key: "mchc", name: "MCHC", aliases: ["mean corpuscular hemoglobin concentration"], unit: "g/dL", panel: "Complete Blood Count", bands: between(31.5, 34.5), source: S_TATA },
  { key: "rdw-cv", name: "RDW-CV", aliases: ["rdw", "red cell distribution width"], unit: "%", panel: "Complete Blood Count", bands: between(11.5, 14), source: S_TATA, note: "High RDW = mixed/early nutrient deficiency." },
  { key: "wbc", name: "Total Leucocyte Count", aliases: ["tlc", "total leucocyte count", "wbc count", "leucocyte"], unit: "10^3/µL", panel: "Complete Blood Count", bands: between(4, 10), source: S_TATA },
  { key: "neutrophils", name: "Neutrophils", aliases: ["neutrophil"], unit: "%", panel: "Complete Blood Count", bands: between(40, 80), source: S_TATA },
  { key: "lymphocytes", name: "Lymphocytes", aliases: ["lymphocyte"], unit: "%", panel: "Complete Blood Count", bands: between(20, 40), source: S_TATA },
  { key: "monocytes", name: "Monocytes", aliases: ["monocyte"], unit: "%", panel: "Complete Blood Count", bands: between(2, 10), source: S_TATA },
  { key: "eosinophils", name: "Eosinophils", aliases: ["eosinophil"], unit: "%", panel: "Complete Blood Count", bands: between(1, 6), source: S_TATA },
  { key: "basophils", name: "Basophils", aliases: ["basophil"], unit: "%", panel: "Complete Blood Count", bands: between(0, 2), source: S_TATA },
  { key: "absolute-neutrophils", name: "Absolute Neutrophil Count", aliases: ["anc", "absolute neutrophil"], unit: "10^3/µL", panel: "Complete Blood Count", bands: between(2, 7), source: S_TATA },
  { key: "absolute-lymphocytes", name: "Absolute Lymphocyte Count", aliases: ["alc", "absolute lymphocyte"], unit: "10^3/µL", panel: "Complete Blood Count", bands: between(1, 3), source: S_TATA },
  { key: "absolute-monocytes", name: "Absolute Monocyte Count", aliases: ["amc", "absolute monocyte"], unit: "10^3/µL", panel: "Complete Blood Count", bands: between(0.2, 1), source: S_TATA },
  { key: "absolute-eosinophils", name: "Absolute Eosinophil Count", aliases: ["aec", "absolute eosinophil"], unit: "10^3/µL", panel: "Complete Blood Count", bands: between(0.02, 0.5), source: S_TATA },
  { key: "absolute-basophils", name: "Absolute Basophil Count", aliases: ["abc", "absolute basophil"], unit: "10^3/µL", panel: "Complete Blood Count", bands: between(0.02, 0.1), source: S_TATA },
  { key: "platelets", name: "Platelet Count", aliases: ["platelet", "plt"], unit: "10^3/µL", panel: "Complete Blood Count", bands: between(150, 410), source: S_TATA },
  { key: "mpv", name: "MPV", aliases: ["mean platelet volume"], unit: "fL", panel: "Complete Blood Count", bands: between(6.5, 12), source: S_TATA },
  { key: "pdw", name: "PDW", aliases: ["platelet distribution width"], unit: "fL", panel: "Complete Blood Count", bands: between(9, 17), source: S_TATA },

  /* ── Inflammatory markers ─────────────────────────────────────────────── */
  { key: "esr", name: "Erythrocyte Sedimentation Rate", aliases: ["esr", "sedimentation"], unit: "mm/hr", panel: "Inflammatory markers", bands: between(0, 10), source: S_TATA },
  { key: "crp", name: "C-Reactive Protein (Quantitative)", aliases: ["crp", "c-reactive protein"], unit: "mg/L", panel: "Inflammatory markers", bands: between(0, 3.3), source: S_TATA },

  /* ── Iron studies ─────────────────────────────────────────────────────── */
  { key: "iron-serum", name: "Iron, Serum", aliases: ["iron serum", "serum iron"], unit: "µg/dL", panel: "Iron Studies", bands: between(65, 175), source: S_TATA },
  { key: "uibc", name: "Unsaturated Iron Binding Capacity", aliases: ["uibc", "unsaturated iron binding capacity", "unsaturated iron binding", "unsaturated iron"], unit: "µg/dL", panel: "Iron Studies", bands: between(120, 470), source: S_TATA },
  { key: "tibc", name: "Total Iron Binding Capacity", aliases: ["tibc", "total iron binding capacity"], unit: "µg/dL", panel: "Iron Studies", bands: between(250, 460), source: S_TATA },
  { key: "transferrin-saturation", name: "Transferrin Saturation", aliases: ["transferrin saturation", "tsat"], unit: "%", panel: "Iron Studies", bands: between(20, 50), source: S_TATA },
  {
    key: "ferritin", name: "Ferritin", aliases: ["ferritin", "s ferritin"], unit: "ng/mL", panel: "Iron Studies",
    bands: between(30, 400), source: S_MAYO,
    note: "Low ferritin = earliest sign of iron deficiency. Menstruating women run lower than men.",
    variants: [
      { sex: "M", bands: between(30, 400), source: S_MAYO },
      { sex: "F", bands: between(15, 150), source: S_MAYO }
    ]
  },

  /* ── Diabetes ─────────────────────────────────────────────────────────── */
  {
    key: "hba1c", name: "HbA1c (Glycosylated Hemoglobin)", aliases: ["hba1c", "glycosylated hemoglobin", "glycated"], unit: "%", panel: "Diabetes",
    bands: [
      { max: 5.7, label: "Normal", status: "normal" },
      { min: 5.7, max: 6.5, label: "At risk (pre-diabetes)", status: "borderline" },
      { min: 6.5, label: "Diabetes", status: "high" }
    ],
    source: { ...S_ADA, guideline: "HbA1c interpretation (NGSP-certified)" },
    note: "ADA clinical bands (≤5.6 Normal · 5.7–6.4 At risk · ≥6.5 Diabetes). Tata lab print often shows biological interval 4.0–5.6%."
  },
  {
    key: "fasting-glucose", name: "Glucose, Fasting", aliases: ["glucose fasting", "fasting glucose", "fbs", "fasting blood sugar"], unit: "mg/dL", panel: "Diabetes",
    bands: [
      { max: 70, label: "Low", status: "low" },
      { min: 70, max: 100, label: "Normal", status: "normal" },
      { min: 100, max: 126, label: "Pre-diabetes (IGT)", status: "borderline" },
      { min: 126, label: "Diabetes", status: "high" }
    ],
    source: { ...S_ADA, guideline: "Fasting plasma glucose" },
    note: "99 or below Normal · 100–125 Pre-diabetes · 126+ Diabetes (ADA)."
  },
  { key: "estimated-average-glucose", name: "Estimated Average Glucose (eAG)", aliases: ["eag", "estimated average glucose"], unit: "mg/dL", panel: "Diabetes", bands: atMost(126), source: { ...S_ADA, guideline: "eAG from HbA1c" }, note: "Derived from HbA1c." },

  /* ── Lipid profile (NCEP ATP III / LAI graded bands) ──────────────────── */
  {
    key: "total-cholesterol", name: "Cholesterol – Total", aliases: ["total cholesterol", "cholesterol total", "cholesterol - total"], unit: "mg/dL", panel: "Lipid Profile",
    bands: [
      { max: 200, label: "Desirable", status: "normal" },
      { min: 200, max: 240, label: "Borderline", status: "borderline" },
      { min: 240, label: "High", status: "high" }
    ],
    source: S_NCEP
  },
  {
    key: "triglycerides", name: "Triglycerides", aliases: ["triglyceride", "tg"], unit: "mg/dL", panel: "Lipid Profile",
    bands: [
      { max: 150, label: "Normal", status: "normal" },
      { min: 150, max: 200, label: "Borderline", status: "borderline" },
      { min: 200, max: 500, label: "High", status: "high" },
      { min: 500, label: "Very high", status: "critical" }
    ],
    source: S_NCEP
  },
  {
    key: "hdl", name: "Cholesterol – HDL", aliases: ["hdl", "hdl cholesterol", "cholesterol - hdl"], unit: "mg/dL", panel: "Lipid Profile",
    bands: [
      { max: 40, label: "Low (high risk)", status: "low" },
      { min: 40, label: "Protective", status: "normal" }
    ],
    source: S_NCEP,
    note: "Higher HDL is better and has no upper limit; <40 (men) / <50 (women) mg/dL is a cardiovascular risk factor.",
    variants: [
      { sex: "M", bands: [{ max: 40, label: "Low (high risk)", status: "low" }, { min: 40, label: "Protective", status: "normal" }], source: S_NCEP },
      { sex: "F", bands: [{ max: 50, label: "Low (high risk)", status: "low" }, { min: 50, label: "Protective", status: "normal" }], source: S_NCEP }
    ]
  },
  {
    key: "ldl", name: "Cholesterol – LDL", aliases: ["ldl", "ldl cholesterol", "cholesterol - ldl"], unit: "mg/dL", panel: "Lipid Profile",
    bands: [
      { max: 100, label: "Desirable", status: "normal" },
      { min: 100, max: 130, label: "Above desirable", status: "borderline" },
      { min: 130, max: 160, label: "Borderline high", status: "borderline" },
      { min: 160, max: 190, label: "High", status: "high" },
      { min: 190, label: "Very high", status: "critical" }
    ],
    source: S_NCEP
  },
  { key: "vldl", name: "Cholesterol – VLDL", aliases: ["vldl", "vldl cholesterol"], unit: "mg/dL", panel: "Lipid Profile", bands: atMost(30), source: S_NCEP },
  {
    key: "non-hdl-cholesterol", name: "Non-HDL Cholesterol", aliases: ["non hdl cholesterol", "non-hdl"], unit: "mg/dL", panel: "Lipid Profile",
    bands: [
      { max: 130, label: "Desirable", status: "normal" },
      { min: 130, max: 160, label: "Above desirable", status: "borderline" },
      { min: 160, max: 190, label: "Borderline high", status: "borderline" },
      { min: 190, max: 220, label: "High", status: "high" },
      { min: 220, label: "Very high", status: "critical" }
    ],
    source: S_NCEP
  },
  {
    key: "chol-hdl-ratio", name: "Cholesterol : HDL Ratio", aliases: ["cholesterol : hdl", "chol/hdl", "cholesterol hdl ratio"], unit: "ratio", panel: "Lipid Profile",
    bands: [
      { max: 3.5, label: "Desirable", status: "normal" },
      { min: 3.5, max: 5, label: "Above desirable", status: "borderline" },
      { min: 5, label: "High risk", status: "high" }
    ],
    source: S_NCEP
  },
  {
    key: "ldl-hdl-ratio", name: "LDL : HDL Ratio", aliases: ["ldl : hdl", "ldl/hdl", "ldl hdl ratio"], unit: "ratio", panel: "Lipid Profile",
    bands: [
      { max: 3, label: "Desirable", status: "normal" },
      { min: 3, max: 3.5, label: "Above desirable", status: "borderline" },
      { min: 3.5, label: "High risk", status: "high" }
    ],
    source: S_NCEP
  },

  /* ── Liver function ───────────────────────────────────────────────────── */
  { key: "bilirubin", name: "Bilirubin – Total", aliases: ["bilirubin total", "total bilirubin", "bilirubin - total"], unit: "mg/dL", panel: "Liver Function", bands: between(0.3, 1.2), source: S_TATA },
  { key: "direct-bilirubin", name: "Bilirubin – Direct", aliases: ["direct bilirubin", "bilirubin direct", "conjugated bilirubin"], unit: "mg/dL", panel: "Liver Function", bands: between(0.0, 0.3), source: S_TATA },
  { key: "indirect-bilirubin", name: "Bilirubin – Indirect", aliases: ["indirect bilirubin", "bilirubin indirect", "unconjugated bilirubin"], unit: "mg/dL", panel: "Liver Function", bands: between(0.2, 0.8), source: S_TATA },
  { key: "total-protein", name: "Protein, Total", aliases: ["total protein", "protein total", "serum protein"], unit: "g/dL", panel: "Liver Function", bands: between(5.7, 8.2), source: S_TATA },
  { key: "albumin", name: "Albumin", aliases: ["albumin", "s albumin"], unit: "g/dL", panel: "Liver Function", bands: between(3.2, 4.8), source: S_TATA },
  { key: "globulin", name: "Globulin", aliases: ["globulin"], unit: "g/dL", panel: "Liver Function", bands: between(2.1, 3.9), source: S_TATA },
  { key: "ag-ratio", name: "A/G Ratio", aliases: ["a/g ratio", "albumin globulin ratio", "ag ratio"], unit: "ratio", panel: "Liver Function", bands: between(0.8, 2.1), source: S_TATA },
  { key: "ast", name: "AST (SGOT)", aliases: ["ast", "sgot", "aspartate"], unit: "U/L", panel: "Liver Function", bands: between(0, 34), source: S_TATA },
  { key: "alt", name: "ALT (SGPT)", aliases: ["alt", "sgpt", "alanine"], unit: "U/L", panel: "Liver Function", bands: between(10, 49), source: S_TATA },
  { key: "alp", name: "Alkaline Phosphatase", aliases: ["alp", "alkaline phosphatase"], unit: "U/L", panel: "Liver Function", bands: between(46, 116), source: S_TATA },
  { key: "ggt", name: "Gamma Glutamyltransferase (GGT)", aliases: ["ggt", "gamma glutamyl"], unit: "U/L", panel: "Liver Function", bands: between(0, 73), source: S_TATA },

  /* ── Kidney function ──────────────────────────────────────────────────── */
  { key: "bun", name: "Blood Urea Nitrogen", aliases: ["bun", "blood urea nitrogen", "urea nitrogen"], unit: "mg/dL", panel: "Kidney Function", bands: between(9.0, 23.0), source: S_TATA },
  { key: "urea", name: "Urea", aliases: ["urea", "blood urea", "serum urea"], unit: "mg/dL", panel: "Kidney Function", bands: between(19.26, 49.22), source: S_TATA },
  {
    key: "creatinine", name: "Creatinine", aliases: ["creatinine", "s creatinine"], unit: "mg/dL", panel: "Kidney Function",
    bands: between(0.7, 1.3), source: S_TATA,
    note: "Lower in women because creatinine tracks muscle mass.",
    variants: [
      { sex: "M", bands: between(0.7, 1.3), source: S_TATA },
      { sex: "F", bands: between(0.6, 1.1), source: S_TATA }
    ]
  },
  { key: "uric-acid", name: "Uric Acid", aliases: ["uric acid"], unit: "mg/dL", panel: "Kidney Function", bands: between(3.5, 7.2), source: S_TATA },
  { key: "sodium", name: "Sodium", aliases: ["sodium", "na+", "na"], unit: "mEq/L", panel: "Kidney Function", bands: between(136, 145), source: S_TATA },
  { key: "potassium", name: "Potassium", aliases: ["potassium", "k+", "k"], unit: "mEq/L", panel: "Kidney Function", bands: between(3.5, 5.1), source: S_TATA },
  { key: "chloride", name: "Chloride", aliases: ["chloride", "cl-", "cl"], unit: "mmol/L", panel: "Kidney Function", bands: between(98, 107), source: S_TATA },
  { key: "bun-creatinine-ratio", name: "BUN/Creatinine Ratio", aliases: ["bun/creatinine", "bun creatinine ratio"], unit: "ratio", panel: "Kidney Function", bands: between(12, 20), source: S_TATA },

  /* ── Calcium & bone ───────────────────────────────────────────────────── */
  { key: "calcium", name: "Calcium", aliases: ["calcium", "s calcium"], unit: "mg/dL", panel: "Calcium & Bone", bands: between(8.7, 10.4), source: S_TATA },
  {
    key: "vitamin-d", name: "Vitamin D (25-OH)", aliases: ["vitamin d", "25-oh", "25 hydroxy"], unit: "ng/mL", panel: "Vitamins",
    bands: [
      { max: 20, label: "Deficiency", status: "low" },
      { min: 20, max: 30, label: "Insufficiency", status: "borderline" },
      { min: 30, max: 100, label: "Sufficiency", status: "normal" },
      { min: 100, label: "Toxicity possible", status: "high" }
    ],
    source: { org: "Endocrine Society", guideline: "Vitamin D status bands" }
  },

  /* ── Vitamins ─────────────────────────────────────────────────────────── */
  { key: "vitamin-b12", name: "Vitamin B12", aliases: ["vitamin b12", "b12", "cobalamin"], unit: "pg/mL", panel: "Vitamins", bands: between(211, 911), source: S_TATA, note: "Vegetarians often run low; a supplement may be needed." },
  {
    key: "folate", name: "Vitamin B9 (Folic Acid)", aliases: ["vitamin b9", "folate", "folic acid"], unit: "ng/mL", panel: "Vitamins",
    bands: [
      { max: 3.38, label: "Deficient", status: "low" },
      { min: 3.38, max: 5.38, label: "Indeterminate", status: "borderline" },
      { min: 5.38, label: "Normal", status: "normal" }
    ],
    source: { ...S_TATA, guideline: "Folate CLIA assay bands" }
  },

  /* ── Thyroid ──────────────────────────────────────────────────────────── */
  { key: "t3", name: "T3, Total", aliases: ["t3 total", "total t3", "t3, total"], unit: "ng/mL", panel: "Thyroid", bands: between(0.60, 1.81), source: S_ATA },
  { key: "t4", name: "T4, Total", aliases: ["t4 total", "total t4", "t4, total"], unit: "µg/dL", panel: "Thyroid", bands: between(4.5, 12.6), source: S_ATA },
  { key: "tsh", name: "Thyroid Stimulating Hormone (Ultrasensitive)", aliases: ["tsh", "thyroid stimulating"], unit: "µIU/mL", panel: "Thyroid", bands: between(0.55, 4.78), source: S_ATA, note: "High TSH = underactive thyroid; low TSH = overactive." },

  /* ── Arthritis / autoimmune ───────────────────────────────────────────── */
  { key: "rheumatoid-factor", name: "Rheumatoid Factor (Quantitative)", aliases: ["rheumatoid factor", "rf"], unit: "IU/mL", panel: "Arthritis Screening", bands: atMost(14), source: S_TATA },

  /* ── Reproductive ─────────────────────────────────────────────────────── */
  {
    key: "testosterone", name: "Testosterone, Total", aliases: ["testosterone total", "total testosterone", "testosterone, total"], unit: "ng/dL", panel: "Reproductive",
    bands: between(240.24, 870.68), source: { org: "Assay reference (CMIA) / Tanner Stage V", guideline: "Adult male total testosterone" },
    variants: [
      { sex: "M", bands: between(240.24, 870.68), source: { org: "Tanner Stage V (male)", guideline: "Total testosterone" } },
      { sex: "F", bands: between(17.02, 98.78), source: { org: "Tanner Stage V (female)", guideline: "Total testosterone" } }
    ]
  },

  /* ── Urine routine & microscopy ───────────────────────────────────────── */
  { key: "urine-specific-gravity", name: "Urine Specific Gravity", aliases: ["specific gravity"], unit: "", panel: "Urine Routine", bands: between(1.000, 1.030), source: S_TATA },
  { key: "urine-ph", name: "Urine pH", aliases: ["urine ph", "ph"], unit: "", panel: "Urine Routine", bands: between(5.0, 8.0), source: S_TATA },
  { key: "urine-pus-cells", name: "Pus Cells (Urine)", aliases: ["pus cells", "pus cell"], unit: "/hpf", panel: "Urine Routine", bands: atMost(5), source: S_TATA },
  { key: "urine-rbc", name: "Red Blood Cells (Urine)", aliases: ["red blood cell urine", "urine rbc"], unit: "/hpf", panel: "Urine Routine", bands: atMost(2), source: S_TATA },
  { key: "urine-epithelial", name: "Epithelial Cells (Urine)", aliases: ["epithelial cells"], unit: "/hpf", panel: "Urine Routine", bands: atMost(5), source: S_TATA },
  { key: "urine-bacteria", name: "Bacteria (Urine)", aliases: ["bacteria"], unit: "/hpf", panel: "Urine Routine", bands: atMost(80), source: S_TATA },

  /* ══════════════════════════════════════════════════════════════════════════
   * PHASE 2 — common analytes beyond report.pdf, each from a recognised source.
   * Standard adult reference values; educational, not a diagnosis.
   * ════════════════════════════════════════════════════════════════════════ */

  /* ── Cardiac markers ──────────────────────────────────────────────────── */
  { key: "troponin", name: "Troponin I", aliases: ["troponin", "troponin i", "trop i", "ctni"], unit: "ng/mL", panel: "Cardiac", bands: [{ max: 0.04, label: "Normal", status: "normal" }, { min: 0.04, label: "Elevated (myocardial injury)", status: "critical" }], source: S_AACC, note: "Any elevation warrants urgent attention." },
  { key: "troponin-t", name: "Troponin T", aliases: ["troponin t", "ctnt"], unit: "ng/mL", panel: "Cardiac", bands: atMost(0.01), source: S_AACC },
  { key: "ck-mb", name: "CK-MB", aliases: ["ck-mb", "ckmb", "creatine kinase mb"], unit: "ng/mL", panel: "Cardiac", bands: atMost(5), source: S_MAYO },
  { key: "ck-total", name: "Creatine Kinase (Total)", aliases: ["ck", "cpk", "creatine kinase"], unit: "U/L", panel: "Cardiac", bands: between(30, 200), source: S_MAYO },
  { key: "bnp", name: "BNP", aliases: ["bnp", "b-type natriuretic"], unit: "pg/mL", panel: "Cardiac", bands: atMost(100), source: S_AACC },
  { key: "nt-probnp", name: "NT-proBNP", aliases: ["nt-probnp", "nt probnp"], unit: "pg/mL", panel: "Cardiac", bands: atMost(125), source: S_AACC },
  { key: "homocysteine", name: "Homocysteine", aliases: ["homocysteine"], unit: "µmol/L", panel: "Cardiac", bands: between(5, 15), source: S_MAYO },
  { key: "lipoprotein-a", name: "Lipoprotein(a)", aliases: ["lipoprotein a", "lp(a)", "lpa"], unit: "mg/dL", panel: "Cardiac", bands: atMost(30), source: S_NCEP },
  { key: "apolipoprotein-b", name: "Apolipoprotein B", aliases: ["apo b", "apolipoprotein b"], unit: "mg/dL", panel: "Cardiac", bands: atMost(90), source: S_NCEP },
  { key: "hs-crp", name: "hs-CRP (cardiac)", aliases: ["hs-crp", "high sensitivity crp"], unit: "mg/L", panel: "Cardiac", bands: [{ max: 1, label: "Low risk", status: "normal" }, { min: 1, max: 3, label: "Average risk", status: "borderline" }, { min: 3, label: "High risk", status: "high" }], source: S_AACC },

  /* ── Coagulation ──────────────────────────────────────────────────────── */
  { key: "pt-inr", name: "INR", aliases: ["inr", "pt-inr", "prothrombin"], unit: "ratio", panel: "Coagulation", bands: between(0.8, 1.2), source: S_MAYO, note: "On warfarin the target is usually 2.0–3.0." },
  { key: "pt", name: "Prothrombin Time", aliases: ["pt", "prothrombin time"], unit: "sec", panel: "Coagulation", bands: between(11, 13.5), source: S_MAYO },
  { key: "aptt", name: "aPTT", aliases: ["aptt", "ptt", "activated partial"], unit: "sec", panel: "Coagulation", bands: between(25, 35), source: S_MAYO },
  { key: "fibrinogen", name: "Fibrinogen", aliases: ["fibrinogen"], unit: "mg/dL", panel: "Coagulation", bands: between(200, 400), source: S_MAYO },
  { key: "d-dimer", name: "D-Dimer", aliases: ["d-dimer", "d dimer"], unit: "µg/mL FEU", panel: "Coagulation", bands: atMost(0.5), source: S_AACC },

  /* ── Endocrine / hormones ─────────────────────────────────────────────── */
  { key: "free-t4", name: "Free T4", aliases: ["free t4", "ft4"], unit: "ng/dL", panel: "Thyroid", bands: between(0.8, 1.8), source: S_ATA },
  { key: "free-t3", name: "Free T3", aliases: ["free t3", "ft3"], unit: "pg/mL", panel: "Thyroid", bands: between(2.3, 4.2), source: S_ATA },
  { key: "anti-tpo", name: "Anti-TPO Antibody", aliases: ["anti-tpo", "anti tpo", "tpo antibody"], unit: "IU/mL", panel: "Thyroid", bands: atMost(35), source: S_MAYO },
  { key: "fasting-insulin", name: "Fasting Insulin", aliases: ["fasting insulin", "insulin fasting"], unit: "µIU/mL", panel: "Diabetes", bands: between(2, 25), source: S_ENDO },
  { key: "c-peptide", name: "C-Peptide", aliases: ["c-peptide", "c peptide"], unit: "ng/mL", panel: "Diabetes", bands: between(0.8, 3.85), source: S_MAYO },
  { key: "post-prandial-glucose", name: "Post-Prandial Glucose", aliases: ["post prandial glucose", "pp glucose", "2 hour glucose"], unit: "mg/dL", panel: "Diabetes", bands: [{ max: 140, label: "Normal", status: "normal" }, { min: 140, max: 200, label: "Impaired", status: "borderline" }, { min: 200, label: "Diabetes", status: "high" }], source: S_ADA },
  { key: "cortisol-am", name: "Cortisol (Morning)", aliases: ["cortisol", "cortisol am", "morning cortisol"], unit: "µg/dL", panel: "Endocrine", bands: between(6, 23), source: S_ENDO },
  { key: "prolactin", name: "Prolactin", aliases: ["prolactin", "prl"], unit: "ng/mL", panel: "Endocrine", bands: between(4, 15.2), source: S_ENDO, variants: [{ sex: "M", bands: between(4, 15.2), source: S_ENDO }, { sex: "F", bands: between(4.8, 23.3), source: S_ENDO }] },
  { key: "pth", name: "Parathyroid Hormone (PTH)", aliases: ["pth", "parathyroid"], unit: "pg/mL", panel: "Endocrine", bands: between(15, 65), source: S_ENDO },
  // Female gonadotropins and sex steroids swing by an order of magnitude across
  // the cycle. A single unisex interval mislabels most premenopausal panels, so
  // each carries per-phase variants; the cycling default is the follicular-to-
  // luteal envelope, because a report rarely states which day the draw was on.
  {
    key: "fsh", name: "FSH", aliases: ["fsh", "follicle stimulating"], unit: "mIU/mL", panel: "Reproductive",
    bands: between(1.5, 12.4), source: S_ENDO,
    note: "Female FSH depends on cycle phase; a postmenopausal rise is expected, not abnormal.",
    variants: [
      { sex: "M", bands: between(1.5, 12.4), source: S_ENDO },
      { sex: "F", ageMin: 51, phase: "postmenopausal", bands: between(25.8, 134.8), source: S_ENDO },
      { sex: "F", phase: "follicular", bands: between(3.5, 12.5), source: S_ENDO },
      { sex: "F", phase: "ovulatory", bands: between(4.7, 21.5), source: S_ENDO },
      { sex: "F", phase: "luteal", bands: between(1.7, 7.7), source: S_ENDO },
      { sex: "F", bands: between(1.7, 21.5), source: S_ENDO }
    ]
  },
  {
    key: "lh", name: "LH", aliases: ["lh", "luteinizing"], unit: "mIU/mL", panel: "Reproductive",
    bands: between(1.7, 8.6), source: S_ENDO,
    note: "Female LH peaks sharply at ovulation; interpret against the cycle day.",
    variants: [
      { sex: "M", bands: between(1.7, 8.6), source: S_ENDO },
      { sex: "F", ageMin: 51, phase: "postmenopausal", bands: between(7.7, 58.5), source: S_ENDO },
      { sex: "F", phase: "follicular", bands: between(2.4, 12.6), source: S_ENDO },
      { sex: "F", phase: "ovulatory", bands: between(14, 95.6), source: S_ENDO },
      { sex: "F", phase: "luteal", bands: between(1.0, 11.4), source: S_ENDO },
      { sex: "F", bands: between(1.0, 95.6), source: S_ENDO }
    ]
  },
  {
    key: "estradiol", name: "Estradiol", aliases: ["estradiol", "e2"], unit: "pg/mL", panel: "Reproductive",
    bands: between(10, 40), source: S_ENDO,
    note: "Female ranges vary widely by menstrual phase.",
    variants: [
      { sex: "M", bands: between(7.6, 42.6), source: S_ENDO },
      { sex: "F", ageMin: 51, phase: "postmenopausal", bands: atMost(54.7), source: S_ENDO },
      { sex: "F", phase: "follicular", bands: between(12.5, 166), source: S_ENDO },
      { sex: "F", phase: "ovulatory", bands: between(85.8, 498), source: S_ENDO },
      { sex: "F", phase: "luteal", bands: between(43.8, 211), source: S_ENDO },
      { sex: "F", bands: between(12.5, 498), source: S_ENDO }
    ]
  },
  {
    key: "progesterone", name: "Progesterone", aliases: ["progesterone"], unit: "ng/mL", panel: "Reproductive",
    bands: atMost(0.5), source: S_ENDO,
    note: "Female luteal-phase ranges are much higher; a mid-luteal rise confirms ovulation.",
    variants: [
      { sex: "M", bands: atMost(0.5), source: S_ENDO },
      { sex: "F", ageMin: 51, phase: "postmenopausal", bands: atMost(0.2), source: S_ENDO },
      { sex: "F", phase: "follicular", bands: atMost(1.0), source: S_ENDO },
      { sex: "F", phase: "luteal", bands: between(1.8, 23.9), source: S_ENDO },
      { sex: "F", bands: atMost(23.9), source: S_ENDO }
    ]
  },
  { key: "dheas", name: "DHEA-S", aliases: ["dheas", "dhea-s", "dhea sulfate"], unit: "µg/dL", panel: "Endocrine", bands: between(80, 560), source: S_ENDO },
  { key: "shbg", name: "SHBG", aliases: ["shbg", "sex hormone binding"], unit: "nmol/L", panel: "Reproductive", bands: between(10, 57), source: S_ENDO },
  { key: "amh", name: "Anti-Müllerian Hormone (AMH)", aliases: ["amh", "anti-mullerian"], unit: "ng/mL", panel: "Reproductive", bands: between(1.0, 4.0), source: S_ENDO },

  /* ── Tumor markers ────────────────────────────────────────────────────── */
  { key: "psa", name: "PSA (Total)", aliases: ["psa", "prostate specific antigen"], unit: "ng/mL", panel: "Tumor Markers", bands: [{ max: 4, label: "Normal", status: "normal" }, { min: 4, max: 10, label: "Borderline", status: "borderline" }, { min: 10, label: "High", status: "high" }], source: S_AACC },
  { key: "cea", name: "CEA", aliases: ["cea", "carcinoembryonic"], unit: "ng/mL", panel: "Tumor Markers", bands: atMost(3), source: S_AACC, note: "Higher cut-off (~5) in smokers." },
  { key: "afp", name: "Alpha-Fetoprotein (AFP)", aliases: ["afp", "alpha fetoprotein"], unit: "ng/mL", panel: "Tumor Markers", bands: atMost(10), source: S_AACC },
  { key: "ca-125", name: "CA-125", aliases: ["ca-125", "ca 125"], unit: "U/mL", panel: "Tumor Markers", bands: atMost(35), source: S_AACC },
  { key: "ca-19-9", name: "CA 19-9", aliases: ["ca 19-9", "ca19-9"], unit: "U/mL", panel: "Tumor Markers", bands: atMost(37), source: S_AACC },
  { key: "ca-15-3", name: "CA 15-3", aliases: ["ca 15-3", "ca15-3"], unit: "U/mL", panel: "Tumor Markers", bands: atMost(30), source: S_AACC },
  { key: "beta-hcg", name: "Beta-hCG", aliases: ["beta hcg", "b-hcg", "beta-hcg"], unit: "mIU/mL", panel: "Tumor Markers", bands: atMost(5), source: S_AACC, note: "Elevated in pregnancy (physiological)." },

  /* ── Minerals & vitamins ──────────────────────────────────────────────── */
  { key: "magnesium", name: "Magnesium", aliases: ["magnesium", "mg"], unit: "mg/dL", panel: "Minerals", bands: between(1.7, 2.2), source: S_MAYO },
  { key: "phosphorus", name: "Phosphorus", aliases: ["phosphorus", "phosphate"], unit: "mg/dL", panel: "Minerals", bands: between(2.5, 4.5), source: S_MAYO },
  { key: "zinc", name: "Zinc", aliases: ["zinc"], unit: "µg/dL", panel: "Minerals", bands: between(70, 120), source: S_MAYO },
  { key: "copper", name: "Copper", aliases: ["copper"], unit: "µg/dL", panel: "Minerals", bands: between(70, 140), source: S_MAYO },
  { key: "vitamin-b6", name: "Vitamin B6", aliases: ["vitamin b6", "pyridoxine"], unit: "µg/L", panel: "Vitamins", bands: between(5, 50), source: S_MAYO },
  { key: "vitamin-b1", name: "Vitamin B1 (Thiamine)", aliases: ["vitamin b1", "thiamine"], unit: "nmol/L", panel: "Vitamins", bands: between(70, 180), source: S_MAYO },
  { key: "vitamin-a", name: "Vitamin A (Retinol)", aliases: ["vitamin a", "retinol"], unit: "µg/dL", panel: "Vitamins", bands: between(30, 65), source: S_MAYO },
  { key: "vitamin-e", name: "Vitamin E", aliases: ["vitamin e", "tocopherol"], unit: "mg/L", panel: "Vitamins", bands: between(5.5, 17), source: S_MAYO },

  /* ── Arterial blood gas ───────────────────────────────────────────────── */
  { key: "blood-ph", name: "Blood pH (ABG)", aliases: ["blood ph", "arterial ph"], unit: "", panel: "Blood Gas", bands: between(7.35, 7.45), source: S_MAYO },
  { key: "pco2", name: "pCO₂", aliases: ["pco2", "partial pressure co2"], unit: "mmHg", panel: "Blood Gas", bands: between(35, 45), source: S_MAYO },
  { key: "po2", name: "pO₂", aliases: ["po2", "partial pressure o2"], unit: "mmHg", panel: "Blood Gas", bands: between(80, 100), source: S_MAYO },
  { key: "bicarbonate", name: "Bicarbonate (HCO₃)", aliases: ["bicarbonate", "hco3"], unit: "mEq/L", panel: "Blood Gas", bands: between(22, 29), source: S_MAYO },
  { key: "spo2", name: "Oxygen Saturation (SpO₂)", aliases: ["spo2", "oxygen saturation", "o2 sat"], unit: "%", panel: "Blood Gas", bands: atLeast(95), source: S_WHO },

  /* ── Diabetes/liver extras ────────────────────────────────────────────── */
  { key: "amylase", name: "Amylase", aliases: ["amylase"], unit: "U/L", panel: "Pancreas", bands: between(30, 110), source: S_MAYO },
  { key: "lipase", name: "Lipase", aliases: ["lipase"], unit: "U/L", panel: "Pancreas", bands: between(10, 140), source: S_MAYO },
  { key: "ldh", name: "LDH", aliases: ["ldh", "lactate dehydrogenase"], unit: "U/L", panel: "Liver Function", bands: between(140, 280), source: S_MAYO },

  /* ── Semen analysis ────────────────────────────────────────────────────────
   * WHO 2021 (6th ed.) publishes a single *lower reference limit* (the 5th
   * centile of fertile men) — it does not define severity tiers. A bare
   * pass/fail hides the difference between 29% and 9% motility, so each marker
   * is graded into four bands. The limit itself is WHO's; the sub-thresholds
   * below it follow the severity language andrology reports already use
   * (mild / moderate / severe oligozoospermia etc.) and are labelled as such.  */
  {
    key: "semen-volume", name: "Semen Volume", aliases: ["semen volume", "ejaculate volume", "seminal volume"],
    unit: "mL", panel: "Semen Analysis", bands: gradedLow(1.4, 0.5, 1.0, 5.5), source: S_WHO_SEMEN,
    note: "WHO lower limit 1.4 mL; lab prints often cite 1.4–5.5 mL. Below 1.4 mL is hypospermia."
  },
  {
    key: "sperm-concentration", name: "Sperm Concentration", aliases: ["sperm concentration", "sperm density"],
    unit: "million/mL", panel: "Semen Analysis", bands: gradedLow(16, 5, 10), source: S_WHO_SEMEN,
    note: "Below 16 million/mL is oligozoospermia; below 5 is severe."
  },
  {
    key: "total-sperm-count", name: "Total Sperm Count", aliases: ["total sperm count", "total sperm number"],
    unit: "million/ejaculate", panel: "Semen Analysis", bands: gradedLow(39, 10, 25), source: S_WHO_SEMEN
  },
  {
    key: "total-motility", name: "Total Motility", aliases: ["total motility", "motility total"],
    unit: "%", panel: "Semen Analysis", bands: gradedLow(42, 20, 35), source: S_WHO_SEMEN
  },
  {
    key: "progressive-motility", name: "Progressive Motility (PR)", aliases: ["progressive motility", "pr motility"],
    unit: "%", panel: "Semen Analysis", bands: gradedLow(30, 10, 25), source: S_WHO_SEMEN,
    note: "Progressive motility is the fertility-relevant movement measure."
  },
  {
    key: "sperm-morphology", name: "Sperm Morphology (% Normal)", aliases: ["sperm morphology", "normal forms", "morphology"],
    unit: "%", panel: "Semen Analysis", bands: gradedLow(4, 1, 3), source: S_WHO_SEMEN
  },
  {
    key: "sperm-vitality", name: "Sperm Vitality", aliases: ["sperm vitality", "vitality", "live sperm"],
    unit: "%", panel: "Semen Analysis", bands: gradedLow(54, 30, 45), source: S_WHO_SEMEN
  }
];

/* ── lookup + classification ───────────────────────────────────────────────── */

const BY_KEY = new Map<string, ReferenceRange>();
const BY_ALIAS = new Map<string, ReferenceRange>();
for (const r of REFERENCE_RANGES) {
  BY_KEY.set(r.key, r);
  BY_ALIAS.set(r.name.toLowerCase(), r);
  for (const a of r.aliases) BY_ALIAS.set(a.toLowerCase(), r);
}

export function referenceForKey(key: string): ReferenceRange | undefined {
  return BY_KEY.get(key);
}
export function referenceForName(name: string): ReferenceRange | undefined {
  return BY_ALIAS.get(name.trim().toLowerCase());
}

/** Pick the sex/age-appropriate band set + its source. */
export function resolveBands(
  range: ReferenceRange,
  patient?: { sex?: "M" | "F"; age?: number }
): { bands: RefBand[]; source: RefSource } {
  if (range.variants?.length && patient?.sex) {
    for (const v of range.variants) {
      if (v.sex && v.sex !== patient.sex) continue;
      // A report does not say which cycle day the sample was taken, so a phase's
      // own interval is never picked: a cycling woman gets the whole-cycle range
      // listed after them (the postmenopausal one is picked by age instead).
      if (v.phase && v.phase !== "postmenopausal") continue;
      if (v.ageMin !== undefined && (patient.age ?? -1) < v.ageMin) continue;
      if (v.ageMax !== undefined && (patient.age ?? Number.MAX_SAFE_INTEGER) > v.ageMax) continue;
      return { bands: v.bands, source: v.source };
    }
  }
  if (range.variants?.some((v) => v.sex) && !patient?.sex) {
    const union = unionOfSexBands(range, patient);
    if (union) return union;
  }
  return { bands: range.bands, source: range.source };
}

/**
 * With the sex not on the report, a range that differs by sex is the union of
 * the male and female normal bands: a value is flagged only when it is out of
 * range for both. The bands below normal come from the sex whose normal starts
 * lower, the bands above from the sex whose normal ends higher, so the graded
 * labels are kept and the bands still tile the number line. The default used to
 * be the male band, which called a woman's normal haemoglobin of 12.5 low.
 */
function unionOfSexBands(
  range: ReferenceRange,
  patient?: { age?: number }
): { bands: RefBand[]; source: RefSource } | undefined {
  const male = resolveBands(range, { ...patient, sex: "M" });
  const female = resolveBands(range, { ...patient, sex: "F" });
  const normalOf = (bands: RefBand[]) => bands.find((b) => b.status === "normal");
  const mN = normalOf(male.bands);
  const fN = normalOf(female.bands);
  if (!mN || !fN) return undefined;
  const lowFirst = (mN.min ?? -Infinity) <= (fN.min ?? -Infinity) ? male : female;
  const highLast = (mN.max ?? Infinity) >= (fN.max ?? Infinity) ? male : female;
  const lowN = normalOf(lowFirst.bands)!;
  const highN = normalOf(highLast.bands)!;
  const below = lowFirst.bands.slice(0, lowFirst.bands.indexOf(lowN));
  const above = highLast.bands.slice(highLast.bands.indexOf(highN) + 1);
  const normal: RefBand = {
    min: lowN.min,
    max: highN.max,
    ...(highN.maxInclusive ? { maxInclusive: true } : {}),
    label: lowN.label,
    status: "normal"
  };
  const org = male.source.org === female.source.org ? male.source.org : `${male.source.org}; ${female.source.org}`;
  return {
    bands: [...below, normal, ...above],
    source: { org, guideline: "Male and female intervals together (sex not on the report)" }
  };
}

/** Which band a value falls in (bands tile the line, so exactly one matches). */
export function classifyValue(value: number, bands: RefBand[]): RefBand | undefined {
  for (const b of bands) {
    if (b.min !== undefined && value < b.min) continue;
    if (b.max !== undefined && (b.maxInclusive ? value > b.max : value >= b.max)) continue;
    return b;
  }
  return bands[bands.length - 1];
}

/**
 * Human "13.0 – 17.0" style summary of the normal band(s). An upper limit that
 * is not itself normal (HbA1c 5.7 % is "at risk", fasting glucose 100 mg/dL is
 * "pre-diabetes") reads "< 5.7 %" and "70 to under 100 mg/dL", so the text never
 * calls a value in range that the verdict marks high.
 */
export function normalText(bands: RefBand[], unit: string): string {
  const normal = bands.find((b) => b.status === "normal");
  if (!normal) return "—";
  const u = unit ? ` ${unit}` : "";
  if (normal.min !== undefined && normal.max !== undefined) {
    return normal.maxInclusive ? `${normal.min} – ${normal.max}${u}` : `${normal.min} to under ${normal.max}${u}`;
  }
  if (normal.max !== undefined) return `${normal.maxInclusive ? "≤" : "<"} ${normal.max}${u}`;
  if (normal.min !== undefined) return `≥ ${normal.min}${u}`;
  return normal.label;
}
