import type { DiseasePredictInput, Prediction } from "./types.js";
import { calculateClinicalRisk, type RiskResult } from "./riskCalculator.js";

function riskResultToPrediction(r: RiskResult): Prediction {
  return {
    classification: r.classification,
    confidence: r.confidence,
    riskLevel: r.riskLevel,
    signals: r.signals.map((s) => ({ label: s.label, value: s.value })),
    rationale: r.rationale
  };
}

/** Form-based diseases scored by a published rule (ADA, Framingham, CKD-EPI, ...). */
export function clinicalRiskPredict(slug: string) {
  return (input: DiseasePredictInput) => riskResultToPrediction(calculateClinicalRisk(slug, input.form ?? {}));
}
