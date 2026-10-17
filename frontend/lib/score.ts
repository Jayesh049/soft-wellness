import type { Evaluation } from "./types";
import { humanize } from "../components/ds/format";

/**
 * How the pages talk about an imaging model's output.
 *
 * No imaging model here was calibrated after training: the threshold comes from
 * validation images, and the held-out expected calibration error shows that scores
 * near 0 or 1 are wrong more often than they look. So an imaging answer shows the
 * raw model score from 0 to 1 (never a percentage), its risk band, and how often the
 * held-out images with the condition got the other answer. A percentage "confidence"
 * is shown only for answers that are not from an imaging model.
 */

/** A model score for display: three decimals, never a percentage. */
export function formatScore(v: number): string {
  return Math.max(0, Math.min(1, v)).toFixed(3);
}

/**
 * The short line for a saved imaging result: its model score when one was recorded,
 * and the risk band. Never a percentage confidence.
 */
export function imagingHistoryMeta(score: number | null | undefined, riskLevel: string): string {
  const s = typeof score === "number" && Number.isFinite(score) ? `model score ${formatScore(score)}, not a probability · ` : "";
  return `${s}${riskLevel} risk`;
}

/** The share of positive held-out images that got the negative answer, in words, or null. */
export function missedShare(sensitivity: number | null): string | null {
  if (sensitivity === null || !Number.isFinite(sensitivity) || sensitivity >= 1) return null;
  const miss = 1 - Math.max(0, sensitivity);
  const n = Math.round(1 / miss);
  return n <= 1 ? "Most" : `About 1 in ${n}`;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/**
 * One sentence on the held-out sensitivity of a served imaging model, for the reader
 * of either answer: for example "About 1 in 5 held-out images that should have been
 * “Malignant lesion likely” got “Benign lesion likely” (sensitivity 80.3%, 95% CI
 * 72.4% to 86.4%)." Null for a model that is not served (it carries no number).
 */
export function heldOutMissSentence(evaluation: Evaluation): string | null {
  if (evaluation.kind !== "held-out" || evaluation.sensitivity === null) return null;
  const ci = evaluation.sensitivityCi95;
  const figures = `sensitivity ${pct(evaluation.sensitivity)}` + (ci ? `, 95% CI ${pct(ci[0])} to ${pct(ci[1])}` : "");
  const missed = missedShare(evaluation.sensitivity);
  if (!missed) return `On held-out images it missed none of the cases with the condition (${figures}).`;
  const pos = evaluation.task?.positiveLabel;
  const neg = evaluation.task?.negativeLabel;
  return pos && neg
    ? `${missed} held-out images that should have been “${humanize(pos)}” got “${humanize(neg)}” (${figures}).`
    : `${missed} held-out images with the condition got the negative answer (${figures}).`;
}

/** Why the score is not a probability, with the held-out calibration error when the model is served. */
export function scoreNote(threshold: number | null, evaluation: Evaluation): string {
  const ece = evaluation.kind === "held-out" ? evaluation.ece : null;
  return (
    "The model score is the model's raw output from 0 to 1" +
    (threshold !== null ? `; at or above ${formatScore(threshold)} it gives the positive answer` : "") +
    ". It is not a calibrated probability and not the chance that the condition is present: no imaging model here was " +
    "calibrated, and on held-out images scores near 0 or 1 were wrong more often than they look" +
    (ece !== null ? ` (expected calibration error ${ece.toFixed(3)})` : "") +
    "."
  );
}
