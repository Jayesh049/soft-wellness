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
  { id: "body", label: "1. Body", hint: "Poora sharir — kis hisse par click karein" },
  { id: "organ", label: "2. Organ", hint: "Aapki report se is organ ka data" },
  {
    id: "elements",
    label: "3. Elements",
    hint: "Kaun si cheez responsible hai · kitni healthy hai · kyu perfect hai"
  }
];
