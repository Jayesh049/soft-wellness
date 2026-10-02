/**
 * riskCalculator.ts
 *
 * Clinical risk formulas for the form-based diseases. Each one mirrors a
 * published scoring rule (ADA thresholds, Framingham, CKD-EPI with KDIGO
 * staging, NAFLD fibrosis score, ACC/AHA blood-pressure stages, CHA₂DS₂-VASc),
 * simplified for education. Nothing here is a validated clinical tool and the
 * rationale of every result says so.
 *
 * Honesty rules:
 *   - A value the formula needs is never invented. When it is missing the
 *     function throws ValidationError naming the field, and the API answers 400.
 *   - Optional factors (smoking, diabetes, family history) only count when they
 *     were given; a missing boolean means "not reported", not "no".
 *   - Imaging has no formula and no fallback here. Image predictions come only
 *     from the evaluated model served by the sidecar (predictors/predictImaging.ts).
 */
import { ValidationError } from "./errors.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type RiskLevel = "low" | "medium" | "high";

export type RiskSignal = { label: string; value: number | string };

export type RiskResult = {
  classification: string;
  confidence: number; // 0..1
  riskLevel: RiskLevel;
  signals: RiskSignal[];
  rationale: string;
};

type FormFields = Record<string, string | number | boolean | undefined>;

// ---------------------------------------------------------------------------
// Input helpers
// ---------------------------------------------------------------------------
function bandToRiskLevel(score: number): RiskLevel {
  if (score < 0.35) return "low";
  if (score < 0.65) return "medium";
  return "high";
}

/** First finite number found under any of the given keys, else undefined. */
function optionalNumber(form: FormFields, keys: string[]): number | undefined {
  for (const key of keys) {
    const v = form[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

/**
 * Like optionalNumber, but a missing value is a validation error, never a default.
 * With `positive`, zero or a negative number is refused too: the formulas take
 * logarithms and ratios of these inputs, and a non-positive value would turn
 * the score into NaN or infinity instead of an answer.
 */
function requireNumber(form: FormFields, keys: string[], label: string, opts?: { positive?: boolean }): number {
  const v = optionalNumber(form, keys);
  if (v === undefined) throw new ValidationError(`${label} is required.`);
  if (opts?.positive && v <= 0) throw new ValidationError(`${label} must be greater than zero.`);
  return v;
}

function optionalSex(form: FormFields): "male" | "female" | undefined {
  const raw = form.sex ?? form.gender;
  if (typeof raw !== "string") return undefined;
  const s = raw.trim().toLowerCase();
  if (s === "male" || s === "m") return "male";
  if (s === "female" || s === "f") return "female";
  return undefined;
}

function requireSex(form: FormFields): "male" | "female" {
  const s = optionalSex(form);
  if (!s) throw new ValidationError("Sex (male or female) is required.");
  return s;
}

/** True only when the caller said yes; absent means "not reported" and counts as no. */
function flag(form: FormFields, keys: string[]): 0 | 1 {
  for (const key of keys) {
    const v = form[key];
    if (v === true || v === 1 || v === "1") return 1;
    if (typeof v === "string" && ["yes", "true"].includes(v.trim().toLowerCase())) return 1;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// CLINICAL RISK CALCULATORS
// ---------------------------------------------------------------------------

/**
 * Diabetes: ADA 2024 diagnostic thresholds. Needs fasting glucose, HbA1c, or both.
 * BMI, age and family history only nudge the confidence, never the band.
 */
export function calcDiabetesRisk(form: FormFields): RiskResult {
  const glucose = optionalNumber(form, ["fastingGlucose", "glucose", "FastingGlucose"]);
  const hba1c = optionalNumber(form, ["a1c", "hba1c", "HbA1c"]);
  if (glucose === undefined && hba1c === undefined) {
    throw new ValidationError("Fasting glucose or HbA1c is required.");
  }
  const bmi = optionalNumber(form, ["bmi", "BMI"]);
  const age = optionalNumber(form, ["age", "Age"]);
  const familyHistory = flag(form, ["familyHistory", "FamilyHistory"]);

  //   HbA1c ≥6.5% or FPG ≥126 mg/dL → diabetes
  //   HbA1c 5.7–6.4% or FPG 100–125 → prediabetes
  let level: RiskLevel;
  let classification: string;
  if ((hba1c ?? 0) >= 6.5 || (glucose ?? 0) >= 126) {
    level = "high";
    classification = "diabetes_likely";
  } else if ((hba1c ?? 0) >= 5.7 || (glucose ?? 0) >= 100) {
    level = "medium";
    classification = "prediabetes_risk";
  } else {
    level = "low";
    classification = "normal_glucose";
  }
  const riskFactors = (bmi !== undefined && bmi >= 30 ? 1 : 0) + (age !== undefined && age >= 45 ? 1 : 0) + familyHistory;
  // The band is a deterministic threshold, so "confidence" is a fixed figure
  // per band (the prediabetes band is the one the ADA calls borderline), with a
  // small nudge for each extra risk factor. It is not a per-value probability.
  const baseConfidence = level === "medium" ? 0.7 : 0.85;

  return {
    classification,
    confidence: Math.min(1, baseConfidence + riskFactors * 0.03),
    riskLevel: level,
    signals: [
      { label: "Fasting glucose (mg/dL)", value: glucose ?? "not provided" },
      { label: "HbA1c (%)", value: hba1c ?? "not provided" },
      { label: "BMI", value: bmi ?? "not provided" },
      { label: "ADA band", value: classification.replace(/_/g, " ") }
    ],
    rationale:
      `ADA 2024 thresholds: HbA1c ≥6.5% or fasting glucose ≥126 mg/dL = diabetes; 5.7–6.4% or 100–125 = prediabetes. ` +
      `Given: glucose=${glucose ?? "n/a"}, HbA1c=${hba1c ?? "n/a"}%. Educational only, not a diagnosis.`
  };
}

/**
 * Heart disease: Framingham-style 10-year risk.
 * Needs age, sex, total cholesterol, HDL and systolic blood pressure.
 */
export function calcHeartDiseaseRisk(form: FormFields): RiskResult {
  const age = requireNumber(form, ["age"], "Age", { positive: true });
  const sex = requireSex(form);
  const totalChol = requireNumber(form, ["totalCholesterol", "chol"], "Total cholesterol", { positive: true });
  const hdl = requireNumber(form, ["hdl"], "HDL cholesterol", { positive: true });
  const sbp = requireNumber(form, ["systolicBP", "systolicBp", "systolic", "trestbps"], "Systolic blood pressure", { positive: true });
  const smoker = flag(form, ["smoker"]);
  const diabetic = flag(form, ["diabetic"]);
  const cp = optionalNumber(form, ["chestPain", "cp"]) ?? 0; // 0-3

  let z: number;
  if (sex === "male") {
    z =
      3.06117 * Math.log(age) +
      1.1237 * Math.log(totalChol) -
      0.93263 * Math.log(hdl) +
      1.99881 * Math.log(sbp) +
      0.65451 * smoker +
      0.57367 * diabetic -
      23.9802;
  } else {
    z =
      2.32888 * Math.log(age) +
      1.20904 * Math.log(totalChol) -
      0.70833 * Math.log(hdl) +
      2.76157 * Math.log(sbp) +
      0.52873 * smoker +
      0.69154 * diabetic -
      26.1931;
  }

  const tenYearRisk = 1 - Math.pow(sex === "male" ? 0.9402 : 0.9827, Math.exp(z));
  const score = Math.max(0, Math.min(1, tenYearRisk * 5)); // scale to 0-1

  // Chest pain modifier. The label and the band come from the same final score.
  const cpBoost = cp >= 2 ? 0.1 : 0;
  const finalScore = Math.min(1, score + cpBoost);
  const level = bandToRiskLevel(finalScore);

  return {
    classification: level === "high" ? "heart_disease_likely" : level === "medium" ? "elevated_cardiac_risk" : "low_cardiac_risk",
    confidence: Math.abs(finalScore - 0.5) * 2,
    riskLevel: level,
    signals: [
      { label: "Age", value: age },
      { label: "Systolic BP (mmHg)", value: sbp },
      { label: "Total Cholesterol", value: totalChol },
      { label: "10-yr risk (Framingham)", value: `${(tenYearRisk * 100).toFixed(1)}%` }
    ],
    rationale:
      `Simplified Framingham Heart Study scoring. 10-year risk: ${(tenYearRisk * 100).toFixed(1)}%. ` +
      `Educational model only, not a validated clinical tool.`
  };
}

/**
 * Kidney disease: KDIGO staging from eGFR and proteinuria.
 * Needs a measured eGFR, or creatinine with age and sex for CKD-EPI 2021.
 */
export function calcKidneyDiseaseRisk(form: FormFields): RiskResult {
  const providedEgfr = optionalNumber(form, ["egfr", "eGFR"]);
  const creatinine = optionalNumber(form, ["creatinine"]);
  const proteinuria = flag(form, ["proteinuria"]) === 1 || (optionalNumber(form, ["uacr"]) ?? 0) > 30 ? 1 : 0;
  const diabetic = flag(form, ["diabetic"]);
  const hypertensive = flag(form, ["hypertension"]);

  let eGFR: number;
  let basis: string;
  if (providedEgfr !== undefined && providedEgfr > 0) {
    eGFR = providedEgfr;
    basis = "measured eGFR as reported";
  } else {
    if (creatinine === undefined) throw new ValidationError("eGFR, or serum creatinine with age and sex, is required.");
    if (creatinine <= 0) throw new ValidationError("Serum creatinine must be greater than zero.");
    const age = requireNumber(form, ["age"], "Age (needed to estimate eGFR from creatinine)", { positive: true });
    const sex = requireSex(form);
    // CKD-EPI 2021 eGFR estimation
    const kappa = sex === "female" ? 0.7 : 0.9;
    const alpha = sex === "female" ? -0.241 : -0.302;
    const creatRatio = creatinine / kappa;
    eGFR =
      142 *
      Math.pow(Math.min(creatRatio, 1), alpha) *
      Math.pow(Math.max(creatRatio, 1), -1.2) *
      Math.pow(0.9938, age) *
      (sex === "female" ? 1.012 : 1.0);
    basis = "CKD-EPI 2021 from creatinine, age and sex";
  }

  // KDIGO risk: eGFR + proteinuria
  let score: number;
  if (eGFR >= 90) score = 0.1;
  else if (eGFR >= 60) score = 0.25 + proteinuria * 0.15;
  else if (eGFR >= 45) score = 0.5 + proteinuria * 0.15;
  else if (eGFR >= 30) score = 0.7;
  else score = 0.9;

  score = Math.min(1, score + diabetic * 0.05 + hypertensive * 0.05);

  return {
    classification: eGFR < 60 ? "ckd_likely" : eGFR < 90 ? "reduced_kidney_function" : "normal_kidney_function",
    confidence: Math.abs(score - 0.5) * 2,
    riskLevel: bandToRiskLevel(score),
    signals: [
      { label: "Creatinine (mg/dL)", value: creatinine ?? "not provided" },
      { label: "eGFR (mL/min/1.73m²)", value: Math.round(eGFR) },
      { label: "Proteinuria", value: proteinuria ? "Yes" : "No" },
      { label: "KDIGO stage", value: eGFR >= 90 ? "G1" : eGFR >= 60 ? "G2" : eGFR >= 45 ? "G3a" : eGFR >= 30 ? "G3b" : "G4+" }
    ],
    rationale: `eGFR = ${Math.round(eGFR)} mL/min/1.73m² (${basis}). KDIGO category from eGFR and proteinuria. Educational only.`
  };
}

/** Upper limits of normal for ALT and AST (U/L), the same ones the lab-report reader uses. */
export const ALT_ULN = 56;
export const AST_ULN = 48;

/**
 * Liver disease. Needs ALT and AST. The enzyme elevation always sets a floor on
 * the band: an ALT several times the upper limit is never "normal liver
 * function". The NAFLD fibrosis score, computed only when age, BMI, platelets
 * and albumin are also given, can raise the band further; it estimates the
 * probability of advanced fibrosis and says nothing about enzyme levels.
 */
export function calcLiverDiseaseRisk(form: FormFields): RiskResult {
  const alt = requireNumber(form, ["alt", "ALT"], "ALT", { positive: true });
  const ast = requireNumber(form, ["ast", "AST"], "AST", { positive: true });
  const bilirubin = optionalNumber(form, ["bilirubin"]);
  const albumin = optionalNumber(form, ["albumin"]);
  const platelets = optionalNumber(form, ["platelets"]);
  const age = optionalNumber(form, ["age"]);
  const bmi = optionalNumber(form, ["bmi"]);
  const diabetic = flag(form, ["diabetic"]);

  // AST/ALT ratio (> 2 suggests advanced disease)
  const astAltRatio = ast / Math.max(alt, 1);

  // Enzyme band: how far above the upper limit of normal the worse enzyme sits.
  const elevation = Math.max(alt / ALT_ULN, ast / AST_ULN);
  const enzymeBand = elevation > 3 ? 0.75 : elevation > 1 ? 0.45 : 0.15;

  const canScoreFibrosis = age !== undefined && bmi !== undefined && platelets !== undefined && albumin !== undefined;
  let nfs: number | null = null;
  let score = enzymeBand;
  let basis: string;
  if (canScoreFibrosis) {
    nfs = -1.675 + 0.037 * age + 0.094 * bmi + 1.13 * diabetic + 0.99 * astAltRatio - 0.013 * platelets - 0.66 * albumin;
    const fibrosisBand = nfs < -1.455 ? 0.15 : nfs > 0.676 ? 0.82 : 0.45; // low / high / indeterminate
    score = Math.max(enzymeBand, fibrosisBand);
    basis =
      `ALT ${alt}, AST ${ast} U/L (${elevation.toFixed(1)}x the upper limit of normal). ` +
      `NAFLD Fibrosis Score = ${nfs.toFixed(2)} (< -1.455 low, > 0.676 high probability of advanced fibrosis` +
      `${diabetic ? "" : "; diabetes not reported, counted as absent"}); it estimates fibrosis, not enzyme elevation, so the higher of the two bands applies`;
  } else {
    basis = `enzyme elevation only (ALT ${alt}, AST ${ast} U/L, ${elevation.toFixed(1)}x the upper limit of normal); the NAFLD fibrosis score needs age, BMI, platelets and albumin`;
  }

  // Bilirubin modifier
  if (bilirubin !== undefined && bilirubin > 2.0) score = Math.min(1, score + 0.15);

  return {
    classification: score > 0.65 ? "liver_disease_likely" : score > 0.35 ? "liver_risk_moderate" : "normal_liver_function",
    confidence: Math.abs(score - 0.5) * 2,
    riskLevel: bandToRiskLevel(score),
    signals: [
      { label: "ALT (U/L)", value: alt },
      { label: "AST (U/L)", value: ast },
      { label: "AST/ALT ratio", value: astAltRatio.toFixed(2) },
      { label: "Bilirubin (mg/dL)", value: bilirubin ?? "not provided" },
      { label: "NAFLD fibrosis score", value: nfs !== null ? nfs.toFixed(3) : "not computed" }
    ],
    rationale: `${basis}. Educational only.`
  };
}

/**
 * Hypertension: ACC/AHA 2017 blood-pressure stages. Needs systolic and diastolic.
 */
export function calcHypertensionRisk(form: FormFields): RiskResult {
  const sbp = requireNumber(form, ["systolicBP", "systolicBp", "systolic", "sbp"], "Systolic blood pressure");
  const dbp = requireNumber(form, ["diastolicBP", "diastolic", "dbp"], "Diastolic blood pressure");
  const ageOver60 = flag(form, ["ageOver60"]) === 1 || (optionalNumber(form, ["age"]) ?? 0) > 60;
  const smoker = flag(form, ["smoker"]);
  const diabetic = flag(form, ["diabetic"]);
  const familyHistory = flag(form, ["familyHistory"]);

  // ACC/AHA 2017 staging
  let stageScore: number;
  if (sbp >= 180 || dbp >= 120) stageScore = 0.95; // Crisis
  else if (sbp >= 140 || dbp >= 90) stageScore = 0.75; // Stage 2
  else if (sbp >= 130 || dbp >= 80) stageScore = 0.5; // Stage 1
  else if (sbp >= 120) stageScore = 0.25; // Elevated
  else stageScore = 0.1; // Normal

  const riskBoost = (ageOver60 ? 0.05 : 0) + smoker * 0.05 + diabetic * 0.05 + familyHistory * 0.03;
  const score = Math.min(1, stageScore + riskBoost);

  const stageLabel =
    sbp >= 180 || dbp >= 120
      ? "hypertensive_crisis"
      : sbp >= 140 || dbp >= 90
        ? "stage_2_hypertension"
        : sbp >= 130 || dbp >= 80
          ? "stage_1_hypertension"
          : sbp >= 120
            ? "elevated_bp"
            : "normal_bp";

  return {
    classification: stageLabel,
    confidence: Math.abs(score - 0.5) * 2,
    riskLevel: bandToRiskLevel(score),
    signals: [
      { label: "Systolic BP (mmHg)", value: sbp },
      { label: "Diastolic BP (mmHg)", value: dbp },
      { label: "ACC/AHA Stage", value: stageLabel.replace(/_/g, " ") }
    ],
    rationale: `ACC/AHA 2017 BP classification. SBP=${sbp}, DBP=${dbp}. Classified as: ${stageLabel.replace(/_/g, " ")}. Educational only.`
  };
}

/**
 * Stroke: CHA₂DS₂-VASc. Needs age and sex; the other factors count when reported.
 */
export function calcStrokeRisk(form: FormFields): RiskResult {
  const age = requireNumber(form, ["age"], "Age");
  const sex = requireSex(form);
  const heartFailure = flag(form, ["heartFailure"]);
  const afib = flag(form, ["afib"]);
  const hypertension = flag(form, ["hypertension"]);
  const diabetic = flag(form, ["diabetic", "diabetes"]);
  const priorStroke = flag(form, ["priorStroke"]) * 2;
  const vascularDisease = flag(form, ["vascularDisease"]);
  const smoker = flag(form, ["smoker"]);

  // The published score (0-9). Smoking is not one of its components, so it is
  // reported separately and never moves the band.
  let score = 0;
  if (age >= 75) score += 2;
  else if (age >= 65) score += 1;
  if (sex === "female") score += 1;
  score += heartFailure + afib + hypertension + diabetic + priorStroke + vascularDisease;
  const maxScore = 9;

  return {
    classification: score >= 4 ? "high_stroke_risk" : score >= 2 ? "moderate_stroke_risk" : "low_stroke_risk",
    confidence: score / maxScore,
    riskLevel: score >= 4 ? "high" : score >= 2 ? "medium" : "low",
    signals: [
      { label: "CHA₂DS₂-VASc score", value: score },
      { label: "Age", value: age },
      { label: "Risk category", value: score >= 4 ? "High" : score >= 2 ? "Moderate" : "Low" },
      { label: "Current smoker (not part of the score)", value: smoker ? "Yes" : "No" }
    ],
    rationale:
      `CHA₂DS₂-VASc score = ${score} of ${maxScore}. Used for stroke risk stratification. ` +
      `${smoker ? "Smoking was reported; it raises stroke risk but is not part of this score. " : ""}Educational only.`
  };
}

// ---------------------------------------------------------------------------
// Router: the right calculator for a disease slug
// ---------------------------------------------------------------------------
export function calculateClinicalRisk(slug: string, form: FormFields = {}): RiskResult {
  switch (slug) {
    case "diabetes":
      return calcDiabetesRisk(form);
    case "heart-disease":
      return calcHeartDiseaseRisk(form);
    case "kidney-disease":
      return calcKidneyDiseaseRisk(form);
    case "liver-disease":
      return calcLiverDiseaseRisk(form);
    case "hypertension":
      return calcHypertensionRisk(form);
    case "stroke":
      return calcStrokeRisk(form);
    default:
      throw new Error(`No clinical risk formula is implemented for ${slug}.`);
  }
}
