import type { DiseaseSummary, Evaluation, NotServedReason } from "./types";

/**
 * How to describe a model's evaluation honestly, in one place.
 *
 * A served imaging model shows its held-out accuracy with the sample size and
 * 95% interval, plus AUROC with its interval when the evaluation recorded one.
 * A model that is not served shows its status and the reason, never a number:
 * the API does not even send one. Rule-based diseases show implementation
 * tests, never an accuracy.
 */
export type EvaluationView = {
  /** Short label for badges: "91.6% held-out", "Withdrawn", "Not served", "Rules", "No model". */
  headline: string;
  /** One or two sentences for tables, tooltips and detail pages. */
  detail: string;
  /** A few words on why a model is not served, for table cells. */
  blockedBy: string | null;
  tone: "good" | "warning" | "muted";
  /** True when the model can answer predictions. */
  servable: boolean;
};

type HeldOut = Extract<Evaluation, { kind: "held-out" }>;
type NotServed = Extract<Evaluation, { kind: "not-served" }>;

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

/** The contract's user-facing text per code; the API sends the same sentence in `reason`. */
export const NOT_SERVED_TEXT: Record<NotServedReason, string> = {
  withdrawn: "Not available while this model is retrained.",
  leakage: "Not served: its test score can be explained by image size or file details, not the disease.",
  duplicates: "Not served: some test images also appear in its training data.",
  stale: "Not served: the model changed after it was evaluated.",
  "not-evaluated": "Not served: this model has not been evaluated on held-out images.",
  "no-model": "No model yet."
};

const SHORT: Record<NotServedReason, string> = {
  withdrawn: "withdrawn for retraining",
  leakage: "shortcut leakage",
  duplicates: "test images also in training",
  stale: "model changed since evaluation",
  "not-evaluated": "not evaluated",
  "no-model": "no model"
};

const HEADLINE: Record<NotServedReason, string> = {
  withdrawn: "Withdrawn",
  leakage: "Not served",
  duplicates: "Not served",
  stale: "Not served",
  "not-evaluated": "Not evaluated",
  "no-model": "No model"
};

export function leakageLabel(leakage: string): string {
  if (leakage === "ok") return "no metadata leakage";
  if (leakage === "bytes-signal") return "file size carries some class signal; the margin over that baseline is the real gain";
  return "leakage check not passed";
}

/** "95% CI 88.1–94.3%" for a served model's accuracy. */
export function accuracyCiLabel(e: HeldOut, digits = 1): string {
  return `95% CI ${pct(e.ci95[0], digits)}–${pct(e.ci95[1], digits)}`;
}

/** "AUROC 0.912 (95% CI 0.871–0.948)", or null when the evaluation recorded none. */
export function aurocLabel(e: HeldOut): string | null {
  if (e.auroc == null) return null;
  return `AUROC ${e.auroc.toFixed(3)}${e.aurocCi95 ? ` (95% CI ${e.aurocCi95[0].toFixed(3)}–${e.aurocCi95[1].toFixed(3)})` : ""}`;
}

/** The sentence a user sees for a model that is not served (withdrawn adds its reason). */
export function notServedSentence(e: NotServed): string {
  if (e.reason) return e.reason;
  const base = NOT_SERVED_TEXT[e.notServedReason] ?? NOT_SERVED_TEXT["not-evaluated"];
  return e.notServedReason === "withdrawn" && e.withdrawn?.reason ? `${base} ${e.withdrawn.reason}` : base;
}

export function describeEvaluation(e: Evaluation, category: DiseaseSummary["category"]): EvaluationView {
  if (e.kind === "held-out") {
    const auroc = aurocLabel(e);
    return {
      headline: `${pct(e.accuracy)} held-out`,
      detail: `${pct(e.accuracy)} accuracy on ${e.n} held-out images (${accuracyCiLabel(e)})${auroc ? `; ${auroc}` : ""}; ${leakageLabel(e.leakage)}.`,
      blockedBy: null,
      tone: e.leakage === "ok" ? "good" : "warning",
      servable: true
    };
  }
  if (e.kind === "not-served") {
    const code = e.notServedReason;
    return {
      headline: HEADLINE[code] ?? "Not served",
      detail: notServedSentence(e),
      blockedBy: SHORT[code] ?? "not served",
      tone: code === "no-model" ? "muted" : "warning",
      servable: false
    };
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
  // An imaging condition always comes as held-out or not-served; anything else is not served.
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
  if (d.category !== "imaging") return kindLabel;
  const e = d.evaluation;
  if ((e.kind === "not-served" && e.notServedReason === "no-model") || (e.kind === "not-evaluated" && !e.hasModel)) return "No model yet";
  return kindLabel;
}

/** Rounded held-out accuracy in percent, only when the model is measured and served. */
export function accuracyPercent(d: DiseaseSummary): number | null {
  return d.accuracy != null ? Math.round(d.accuracy * 100) : null;
}
