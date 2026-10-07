import type { DiseaseSummary } from "./types";

export type TrainingPill = { className: string; label: string };

/** Short tag for how a disease is scored: the rule it follows, or the state of its model. */
export function trainingPill(d: DiseaseSummary): TrainingPill {
  if (d.category === "clinical") {
    if (d.slug === "diabetes") return { className: "tp-rule", label: "ADA 2024" };
    if (d.slug === "heart-disease") return { className: "tp-rule", label: "Framingham" };
    if (d.slug === "kidney-disease") return { className: "tp-rule", label: "CKD-EPI" };
    if (d.slug === "liver-disease") return { className: "tp-rule", label: "NAFLD" };
    if (d.slug === "hypertension") return { className: "tp-rule", label: "ACC/AHA" };
    if (d.slug === "stroke") return { className: "tp-rule", label: "CHA₂DS₂" };
    return { className: "tp-rule", label: "rule" };
  }
  if (d.category === "signal") {
    if (d.slug === "sleep-apnea") return { className: "tp-none", label: "STOP-BANG" };
    return { className: "tp-none", label: "heuristic" };
  }
  const e = d.evaluation;
  if (e.kind === "held-out") return { className: "tp-rule", label: "served" };
  if (e.kind === "not-served") {
    if (e.notServedReason === "withdrawn") return { className: "tp-stub", label: "withdrawn" };
    if (e.notServedReason === "no-model") return { className: "tp-stub", label: "no model" };
    if (e.notServedReason === "not-evaluated") return { className: "tp-stub", label: "not evaluated" };
    return { className: "tp-stub", label: "not served" };
  }
  if (e.kind === "not-evaluated" && e.hasModel) return { className: "tp-stub", label: "not evaluated" };
  return { className: "tp-stub", label: "no model" };
}
