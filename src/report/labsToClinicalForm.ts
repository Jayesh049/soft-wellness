/**
 * Bridge parsed lab values → clinical risk formulas.
 *
 * When a report contains the markers a clinical predictor needs (e.g. ALT/AST/
 * bilirubin for liver-disease, creatinine/eGFR for kidney-disease), we feed them
 * straight into the validated formula in riskCalculator.ts (NAFLD-FS, CKD-EPI,
 * Framingham, ADA logistic) and surface a calibrated risk band — so a PDF upload
 * computes the same answer as filling the clinical form by hand.
 *
 * A disease is only evaluated when at least one of its markers is present, and
 * only when the formula has every input it needs: a report with lipids but no
 * age, sex or blood pressure gets no Framingham score rather than one built on
 * assumed values. clinicalRiskGaps() lists what was skipped and why.
 */

import type { LabCatalogRow } from "./buildLabCatalog.js";
import { ageBandOf, ageInDays, isChildBand, valueInKbUnit, type Patient } from "./interpretLab.js";
import { ValidationError } from "../diseases/errors.js";
import { calculateClinicalRisk, type RiskLevel } from "../diseases/riskCalculator.js";
import { hba1cPercent } from "./inferDiseasesFromLabs.js";
import { indexElementsByKey } from "./organPanels.js";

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
  const elements = indexElementsByKey();
  for (const r of rows) {
    if (!r.elementKey || !Number.isFinite(r.value)) continue;
    // The ADA formula takes HbA1c in percent; an IFCC mmol/mol value is converted.
    // The other formulas take mg/dL, so an SI value (creatinine in umol/L,
    // glucose or cholesterol in mmol/L) is converted into the element's unit.
    const el = elements.get(r.elementKey);
    const value = r.elementKey === "hba1c" ? hba1cPercent(r).percent : el ? valueInKbUnit(r.value, r.unit, el.unit, r.elementKey) : r.value;
    m.set(r.elementKey, value);
  }
  return m;
}

/**
 * Formulas derived and validated in adults only: Framingham (ages 30 to 74),
 * CKD-EPI 2021 (adults; children use the bedside Schwartz equation with height)
 * and the NAFLD fibrosis score. For a child they are skipped and listed as a gap.
 */
const ADULT_ONLY = new Set(["heart-disease", "kidney-disease", "liver-disease"]);
const ADULT_ONLY_REASON = "validated for adults only, and this report is for a child.";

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
  // HbA1c and glucose are not read under 6 months (fetal haemoglobin; a young
  // infant's glucose norms differ), as in inferDiseasesFromLabs.ts.
  const days = ageInDays(patient);
  if (days !== undefined && days < 182) {
    v.delete("hba1c");
    v.delete("fasting-glucose");
  }
  if (!b.markers.some((k) => v.has(k))) return null;
  const form = b.form(v, patient);
  // Drop undefined keys; the formula decides whether what is left is enough.
  return Object.fromEntries(Object.entries(form).filter(([, val]) => val !== undefined));
}

export type ClinicalRiskGap = { slug: string; reason: string };

function runFormulas(rows: LabCatalogRow[], patient?: Patient): { risks: ClinicalRiskSignal[]; gaps: ClinicalRiskGap[] } {
  const risks: ClinicalRiskSignal[] = [];
  const gaps: ClinicalRiskGap[] = [];
  const child = isChildBand(ageBandOf(patient));
  for (const slug of Object.keys(BUILDERS)) {
    const form = labsToClinicalForm(slug, rows, patient);
    if (!form) continue;
    if (child && ADULT_ONLY.has(slug)) {
      gaps.push({ slug, reason: ADULT_ONLY_REASON });
      continue;
    }
    try {
      const r = calculateClinicalRisk(slug, form);
      risks.push({
        slug,
        riskLevel: r.riskLevel,
        score: LEVEL_SCORE[r.riskLevel] ?? 0.3,
        classification: r.classification,
        rationale: r.rationale
      });
    } catch (e) {
      // Not enough for the published formula: say so instead of assuming a value.
      if (e instanceof ValidationError) gaps.push({ slug, reason: e.message });
      else throw e;
    }
  }
  return { risks, gaps };
}

/** Every clinical formula that has all the lab data it needs, and the ones that had a marker but not every input. */
export function clinicalRisksAndGaps(rows: LabCatalogRow[], patient?: Patient): { risks: ClinicalRiskSignal[]; gaps: ClinicalRiskGap[] } {
  return runFormulas(rows, patient);
}

/** Run every clinical formula that has all the lab data it needs; return calibrated bands. */
export function clinicalRisksFromLabs(rows: LabCatalogRow[], patient?: Patient): ClinicalRiskSignal[] {
  return runFormulas(rows, patient).risks;
}

/** Formulas that had a marker in the report but not every input they need. */
export function clinicalRiskGaps(rows: LabCatalogRow[], patient?: Patient): ClinicalRiskGap[] {
  return runFormulas(rows, patient).gaps;
}
