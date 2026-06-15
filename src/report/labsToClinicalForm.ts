/**
 * Bridge parsed lab values → clinical risk formulas.
 *
 * When a report contains the markers a clinical predictor needs (e.g. ALT/AST/
 * bilirubin for liver-disease, creatinine/eGFR for kidney-disease), we feed them
 * straight into the validated formula in riskCalculator.ts (NAFLD-FS, CKD-EPI,
 * Framingham, ADA logistic) and surface a calibrated risk band — so a PDF upload
 * computes the same answer as filling the clinical form by hand.
 *
 * A disease is only evaluated when at least one of its markers is present, so we
 * never emit a spurious "normal" risk from all-default inputs.
 */

import type { LabCatalogRow } from "./buildLabCatalog.js";
import type { Patient } from "./interpretLab.js";
import { calculateClinicalRisk, type RiskLevel } from "../diseases/riskCalculator.js";

export type ClinicalRiskSignal = {
  slug: string;
  riskLevel: RiskLevel;
  score: number;
  classification: string;
  rationale: string;
};

type FormFields = Record<string, string | number | boolean | undefined>;

function valueMap(rows: LabCatalogRow[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    if (r.elementKey && Number.isFinite(r.value)) m.set(r.elementKey, r.value);
  }
  return m;
}

function sexStr(p?: Patient): string | undefined {
  return p?.sex === "F" ? "female" : p?.sex === "M" ? "male" : undefined;
}

const BUILDERS: Record<
  string,
  { markers: string[]; form: (v: Map<string, number>, p?: Patient) => FormFields }
> = {
  "liver-disease": {
    markers: ["alt", "ast", "bilirubin", "albumin"],
    form: (v, p) => ({
      alt: v.get("alt"),
      ast: v.get("ast"),
      bilirubin: v.get("bilirubin"),
      albumin: v.get("albumin"),
      platelets: v.get("platelets"),
      age: p?.age
    })
  },
  "kidney-disease": {
    markers: ["creatinine", "egfr"],
    form: (v, p) => ({
      creatinine: v.get("creatinine"),
      egfr: v.get("egfr"),
      age: p?.age,
      sex: sexStr(p)
    })
  },
  diabetes: {
    markers: ["hba1c", "fasting-glucose"],
    form: (v, p) => ({
      hba1c: v.get("hba1c"),
      glucose: v.get("fasting-glucose"),
      age: p?.age
    })
  },
  "heart-disease": {
    markers: ["total-cholesterol", "hdl", "ldl", "triglycerides"],
    form: (v, p) => ({
      totalCholesterol: v.get("total-cholesterol"),
      hdl: v.get("hdl"),
      age: p?.age,
      sex: sexStr(p)
    })
  }
};

const LEVEL_SCORE: Record<RiskLevel, number> = { low: 0.2, medium: 0.5, high: 0.8 };

/** Build the clinical-predictor form for one disease from parsed labs (markers only). */
export function labsToClinicalForm(
  slug: string,
  rows: LabCatalogRow[],
  patient?: Patient
): FormFields | null {
  const b = BUILDERS[slug];
  if (!b) return null;
  const v = valueMap(rows);
  if (!b.markers.some((k) => v.has(k))) return null;
  const form = b.form(v, patient);
  // Drop undefined keys so the formula uses its own defaults where needed.
  return Object.fromEntries(Object.entries(form).filter(([, val]) => val !== undefined));
}

/** Run every clinical formula that has enough lab data; return calibrated bands. */
export function clinicalRisksFromLabs(
  rows: LabCatalogRow[],
  patient?: Patient
): ClinicalRiskSignal[] {
  const out: ClinicalRiskSignal[] = [];
  for (const slug of Object.keys(BUILDERS)) {
    const form = labsToClinicalForm(slug, rows, patient);
    if (!form) continue;
    const r = calculateClinicalRisk(slug, form);
    out.push({
      slug,
      riskLevel: r.riskLevel,
      score: LEVEL_SCORE[r.riskLevel] ?? 0.3,
      classification: r.classification,
      rationale: r.rationale
    });
  }
  return out;
}
