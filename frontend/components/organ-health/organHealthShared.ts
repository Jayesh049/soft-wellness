import type { ElementStatus } from "../../lib/types";

export type WizardStep = "body" | "organ" | "elements";

export const STATUS_LABEL: Record<ElementStatus, string> = {
  normal: "Perfect",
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
  { id: "body", label: "1. Body", hint: "Full body — click a region" },
  { id: "organ", label: "2. Organ", hint: "Data for this organ from your report" },
  {
    id: "elements",
    label: "3. Elements",
    hint: "Which markers matter · how healthy · why it matters"
  }
];
