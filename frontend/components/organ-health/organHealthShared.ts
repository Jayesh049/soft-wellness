import type { ElementStatus } from "../../lib/types";

export type WizardStep = "body" | "organ" | "elements";

export const STATUS_LABEL: Record<ElementStatus, string> = {
  normal: "In range",
  high: "High",
  low: "Low",
  "not-found": "No data"
};

export function statusColor(status: ElementStatus): string {
  switch (status) {
    case "normal":
      return "var(--organ-ok, #16a34a)";
    case "high":
    case "low":
      return "var(--organ-warn, #dc2626)";
    default:
      return "var(--organ-dim, #94a3b8)";
  }
}

export const WIZARD_STEPS: { id: WizardStep; label: string; hint: string }[] = [
  { id: "body", label: "Body", hint: "Choose an organ on the body" },
  { id: "organ", label: "Organ", hint: "Results for this organ from your report" },
  {
    id: "elements",
    label: "Tests",
    hint: "Each test for this organ: what it means and what may help"
  }
];
