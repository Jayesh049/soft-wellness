import { ModelUnavailableError, ValidationError } from "../errors.js";
import { evaluatedArtifactSha256, imagingEvaluation, isImagingModelServable, mayAnswer, taskSentence, unavailableReason } from "../evaluation.js";
import type { DiseasePredictInput, Prediction, RiskLevel } from "../types.js";
import { predictWithSidecar } from "./imagingSidecar.js";

export type ImagingPredictOpts = {
  slug: string;
  positiveLabel: string;
  negativeLabel: string;
  rationaleBase: string;
};

/**
 * Risk band and confidence for an image score, from the same decision the
 * classification uses. Each model has its own tuned threshold (alzheimers 0.17,
 * skin cancer 0.67), so fixed 0.33/0.66 bands would call a positive finding
 * "low risk" or a benign one "medium". Below the threshold the finding is
 * negative and the band is low; above it the band is high once the probability
 * is past the midpoint between the threshold and certainty, else medium. The
 * confidence is the score of the class that was chosen (p or 1 - p). It stays in
 * the API for the history and the tests, but no imaging model was calibrated, so
 * the pages show the raw score and the band instead of it (Prediction.score).
 */
export function imagingBands(p: number, threshold: number): { positive: boolean; riskLevel: RiskLevel; confidence: number } {
  const positive = p >= threshold;
  const highFrom = (threshold + 1) / 2;
  return {
    positive,
    riskLevel: positive ? (p >= highFrom ? "high" : "medium") : "low",
    confidence: Math.min(1, Math.max(0, positive ? p : 1 - p))
  };
}

/**
 * Imaging pipeline: the evaluated TorchScript model, served by the sidecar, or
 * nothing. "No model, no answer": when the model is not served the caller gets
 * a ModelUnavailableError and the API answers 503.
 */
export async function predictImagingDisease(
  opts: ImagingPredictOpts,
  input: DiseasePredictInput
): Promise<Prediction> {
  const { slug, positiveLabel, negativeLabel, rationaleBase } = opts;

  if (!input.imageBase64?.trim()) {
    throw new ValidationError("An image is required for this condition.");
  }
  if (!isImagingModelServable(slug)) {
    throw new ModelUnavailableError(slug, unavailableReason(slug));
  }

  const r = await predictWithSidecar(slug, input.imageBase64);
  // The summary may have been rebuilt while the sidecar ran (a model withdrawn, or
  // re-evaluated with another artifact). One snapshot taken now decides whether the
  // answer may be returned, which file it must come from, and what the rationale quotes.
  const evaluation = imagingEvaluation(slug);
  if (evaluation.kind !== "held-out" && !mayAnswer(evaluation)) {
    throw new ModelUnavailableError(slug, evaluation.reason);
  }
  if (evaluation.kind === "held-out" && r.modelSha256 !== evaluation.artifactSha256) {
    throw new ModelUnavailableError(
      slug,
      "The model being served is not the one that was evaluated, so its accuracy is unknown. Rebuild the metrics summary or redeploy the evaluated artifact."
    );
  }
  if (evaluation.kind !== "held-out") {
    // Research override: the sidecar's own hash check only covers served models, so
    // a measured-but-blocked model is still bound to the file that was evaluated.
    const evaluated = evaluatedArtifactSha256(slug);
    if (evaluated && r.modelSha256 !== evaluated) {
      throw new ModelUnavailableError(
        slug,
        "The model being served is not the one that was evaluated, so its accuracy is unknown. Rebuild the metrics summary or redeploy the evaluated artifact."
      );
    }
  }
  const p = r.positiveProbability;
  const { positive, riskLevel, confidence } = imagingBands(p, r.threshold);
  // A model promoted from its rebuilt dataset answers in the words of its own task
  // (for example benign vs malignant lesion, with no "normal" class); others keep theirs.
  const task = evaluation.task;
  const base = task ? `${taskSentence(task.task)} Dataset: ${task.dataset}.` : rationaleBase;
  const answerPositive = task?.positiveLabel ?? positiveLabel;
  const answerNegative = task?.negativeLabel ?? negativeLabel;
  const measured =
    evaluation.kind === "held-out"
      ? `Held-out accuracy ${(evaluation.accuracy * 100).toFixed(1)}% on ${evaluation.n} images ` +
        `(95% CI ${(evaluation.ci95[0] * 100).toFixed(1)}–${(evaluation.ci95[1] * 100).toFixed(1)}%).` +
        (evaluation.auroc !== null
          ? ` AUROC ${evaluation.auroc.toFixed(3)}` +
            (evaluation.aurocCi95 ? ` (95% CI ${evaluation.aurocCi95[0].toFixed(3)}–${evaluation.aurocCi95[1].toFixed(3)}).` : ".")
          : "")
      : `Answered under the research override although the model is not cleared to answer (${evaluation.reason}). No held-out number applies to this answer.`;
  // How often the negative answer is wrong matters most to the reader of a negative
  // answer, so the held-out sensitivity sits next to the answer, in words too.
  let sensitivityText = "";
  if (evaluation.kind === "held-out" && evaluation.sensitivity !== null) {
    const ci = evaluation.sensitivityCi95;
    const missed = missedShare(evaluation.sensitivity);
    sensitivityText =
      ` Held-out sensitivity ${pct(evaluation.sensitivity)}` +
      (ci ? ` (95% CI ${pct(ci[0])} to ${pct(ci[1])})` : "") +
      (missed ? `: ${missed} held-out images that should have been "${words(answerPositive)}" got "${words(answerNegative)}".` : ".");
  }
  const ece = evaluation.kind === "held-out" ? evaluation.ece : null;
  const calibrationText =
    " The score is the model's raw output from 0 to 1, not a calibrated probability" +
    (ece !== null ? ` (held-out expected calibration error ${ece.toFixed(3)}).` : ".");

  return {
    classification: positive ? answerPositive : answerNegative,
    confidence,
    riskLevel,
    score: { value: p, threshold: r.threshold, calibrated: false as const },
    signals: [
      { label: "Mode", value: r.mode },
      { label: "Model score (not a probability)", value: Number(p.toFixed(4)) },
      { label: "Decision threshold", value: r.threshold },
      ...(r.backbone ? [{ label: "Backbone", value: r.backbone }] : []),
      ...(r.modelSha256 ? [{ label: "Model artifact", value: `sha256:${r.modelSha256.slice(0, 12)}` }] : [])
    ],
    rationale: `${base} ${r.backbone ?? "Transfer-learned"} model. ${measured}${sensitivityText}${calibrationText} Educational triage only, not a diagnosis.`
  };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const words = (label: string) => label.replace(/[_-]+/g, " ").trim();

/**
 * The share of positive held-out images that got the negative answer (1 minus the
 * sensitivity), as "about 1 in N"; "most" when more than half were missed; null when
 * none were missed or no sensitivity was recorded.
 */
export function missedShare(sensitivity: number | null): string | null {
  if (sensitivity === null || !Number.isFinite(sensitivity) || sensitivity >= 1) return null;
  const miss = 1 - Math.max(0, sensitivity);
  const n = Math.round(1 / miss);
  return n <= 1 ? "most" : `about 1 in ${n}`;
}

/** Factory for registry DiseaseConfig.predict */
export function imagingMlPredict(opts: ImagingPredictOpts) {
  return (input: DiseasePredictInput) => predictImagingDisease(opts, input);
}
