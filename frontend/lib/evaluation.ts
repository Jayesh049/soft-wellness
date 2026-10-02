import type { DiseaseSummary, Evaluation } from "./types";

/**
 * How to describe a model's evaluation honestly, in one place.
 *
 * Held-out numbers are shown with their sample size and 95% interval. A model
 * blocked by the leakage check is shown as "not served", with the reason it
 * is blocked and never as an accuracy. Rule-based diseases show implementation
 * tests, never an accuracy.
 */
export type EvaluationView = {
  /** Short label for badges: "91.6% held-out", "Not served", "Rules", "No model". */
  headline: string;
  /** One sentence for tables and detail pages. */
  detail: string;
  /** A few words on why a model is not served, for table cells. */
  blockedBy: string | null;
  tone: "good" | "warning" | "muted";
  /** True when the model can answer predictions. */
  servable: boolean;
};

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

export function leakageLabel(leakage: string): string {
  if (leakage === "ok") return "no metadata leakage";
  if (leakage === "bytes-signal") return "file size carries some class signal; the margin over that baseline is the real gain";
  if (leakage === "suspect") return "image metadata alone separates the classes";
  if (leakage === "invalid") return "image metadata alone explains the accuracy";
  return "leakage check not run";
}

/** Why a measured model is not served, in a few words and in a sentence. */
function blockedReason(e: Extract<Evaluation, { kind: "held-out" }>): { short: string; long: string } {
  const measured = `Measured ${pct(e.accuracy)} on ${e.n} held-out images`;
  if (e.leakage === "invalid") {
    return {
      short: "metadata explains the score",
      long: `${measured}, but image metadata alone reaches ${e.metadataOnlyAccuracy != null ? pct(e.metadataOnlyAccuracy) : "a similar score"}, so the model has not learned the condition. Not served until retrained on a single-source dataset.`
    };
  }
  if (e.leakage === "suspect") {
    return {
      short: "metadata leakage",
      long: `${measured}, but image metadata alone separates the classes (${e.metadataOnlyAccuracy != null ? pct(e.metadataOnlyAccuracy) : "a high score"} from file size and dimensions), so part of that number is the data source, not the disease. Not served until retrained on a single-source dataset.`
    };
  }
  if (e.leakage === "unknown") {
    return { short: "leakage check not run", long: `${measured}, but the metadata leakage check has not been run. Not served until the evaluation is re-run.` };
  }
  return {
    short: "evaluation gate",
    long: e.note ?? `${measured}, but the model did not pass the evaluation gate. Not served.`
  };
}

export function describeEvaluation(e: Evaluation, category: DiseaseSummary["category"]): EvaluationView {
  if (e.kind === "held-out") {
    const ci = `95% CI ${pct(e.ci95[0])}–${pct(e.ci95[1])}`;
    if (e.servable) {
      return {
        headline: `${pct(e.accuracy)} held-out`,
        detail: `${pct(e.accuracy)} accuracy on ${e.n} held-out images (${ci}); ${leakageLabel(e.leakage)}.`,
        blockedBy: null,
        tone: e.leakage === "ok" ? "good" : "warning",
        servable: true
      };
    }
    const why = blockedReason(e);
    return { headline: "Not served", detail: why.long, blockedBy: why.short, tone: "warning", servable: false };
  }
  if (e.kind === "rule-tests") {
    return {
      headline: "Rules",
      detail: `${e.passed} of ${e.total} implementation tests pass. ${e.note}`,
      blockedBy: null,
      tone: "muted",
      servable: true
    };
  }
  if (category !== "imaging") {
    return { headline: "Not evaluated", detail: e.reason, blockedBy: null, tone: "muted", servable: true };
  }
  // An imaging condition with no artifact, or one whose artifact was never
  // evaluated (or changed since), is not served either way.
  return {
    headline: e.hasModel ? "Not evaluated" : "No model",
    detail: e.reason,
    blockedBy: e.hasModel ? "not evaluated" : "no model",
    tone: "muted",
    servable: false
  };
}

export function evaluationOf(d: DiseaseSummary): EvaluationView {
  return describeEvaluation(d.evaluation, d.category);
}

/** The model column: what kind of model answers, or that none exists yet. */
export function modelLabelOf(d: DiseaseSummary, kindLabel: string): string {
  if (d.category === "imaging" && d.evaluation.kind === "not-evaluated" && !d.evaluation.hasModel) return "No model yet";
  return kindLabel;
}

/** Rounded held-out accuracy in percent, only when the model is measured and served. */
export function accuracyPercent(d: DiseaseSummary): number | null {
  return d.accuracy != null ? Math.round(d.accuracy * 100) : null;
}
