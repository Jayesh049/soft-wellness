/**
 * Deterministic lab-value interpreter — the single source of truth for whether
 * a measured value is low / normal / high.
 *
 * Priority for the reference range:
 *   1. The lab report's OWN printed reference range (most accurate, method- and
 *      lab-specific) — parsed in parseLabTableRows.ts.
 *   2. Built-in standard ranges (organPanels.ts), sex/age-specific when known.
 *
 * Flagging convention follows standard lab practice: a value outside the
 * reference interval is flagged H (above) or L (below); a few high-stakes
 * markers also carry "critical" (panic-value) thresholds. Flags are educational
 * signals, not a diagnosis.
 */

import type { OrganElement, ReferenceVariant } from "./organPanels.js";
import {
  referenceForKey,
  resolveBands,
  classifyValue,
  normalText as bandsNormalText,
  type RefBand,
  type RefSource
} from "./referenceRanges.js";

export type LabStatus =
  | "low"
  | "normal"
  | "high"
  | "critical-low"
  | "critical-high"
  | "unknown";

export type Patient = { sex?: "M" | "F"; age?: number };

export type InterpretedRange = {
  low?: number;
  high?: number;
  text: string;
  /** "trained" = our sourced KB (verdict authority); "printed"/"builtin" = fallbacks. */
  source: "trained" | "printed" | "builtin" | "none";
};

export type Interpretation = {
  status: LabStatus;
  flag: "H" | "L" | "";
  range: InterpretedRange;
  /** Graded band the value fell in (e.g. "Above desirable"), when the trained KB has one. */
  band?: { label: string; status: RefBand["status"] };
  /** Where the trained range came from — shown to the user for cross-checking. */
  rangeSource?: RefSource;
  /** The range the lab printed on the report (kept for display even when the trained KB decides the verdict). */
  printedRange?: { low?: number; high?: number; text: string };
};

/**
 * Critical ("panic") thresholds for a few high-stakes markers. Educational
 * approximations of common clinical critical-value conventions.
 */
const CRITICAL: Record<string, { low?: number; high?: number }> = {
  potassium: { low: 2.5, high: 6.5 }, // mEq/L
  sodium: { low: 120, high: 160 }, // mEq/L
  "fasting-glucose": { low: 40, high: 400 }, // mg/dL
  hemoglobin: { low: 7 }, // g/dL
  platelets: { low: 20000, high: 1000000 }, // /µL
  calcium: { low: 6.5, high: 13 }, // mg/dL
  troponin: { high: 0.04 } // ng/mL — any elevation warrants attention
};

export type LabRowLike = {
  value: number;
  unit?: string;
  refLow?: number;
  refHigh?: number;
  refText?: string;
};

function pickVariant(
  el: { variants?: ReferenceVariant[] },
  patient?: Patient
): ReferenceVariant | undefined {
  if (!el.variants?.length || !patient?.sex) return undefined;
  for (const v of el.variants) {
    if (v.sex && v.sex !== patient.sex) continue;
    if (v.ageMin !== undefined && (patient.age ?? -1) < v.ageMin) continue;
    if (v.ageMax !== undefined && (patient.age ?? Number.MAX_SAFE_INTEGER) > v.ageMax) continue;
    return v;
  }
  return undefined;
}

/** Which side of "normal" a graded band sits on, so borderline/critical map to a flag. */
function bandToStatus(band: RefBand, bands: RefBand[]): LabStatus {
  if (band.status === "normal") return "normal";
  const idx = bands.indexOf(band);
  const normalIdx = bands.findIndex((b) => b.status === "normal");
  const aboveNormal = normalIdx === -1 ? band.status === "high" : idx > normalIdx;
  if (band.status === "critical") return aboveNormal ? "critical-high" : "critical-low";
  // low / high / borderline
  return aboveNormal ? "high" : "low";
}

export function interpretRow(
  row: LabRowLike,
  el: OrganElement | undefined,
  patient?: Patient
): Interpretation {
  const printedRange =
    row.refLow !== undefined || row.refHigh !== undefined || row.refText
      ? { low: row.refLow, high: row.refHigh, text: row.refText ?? "—" }
      : undefined;

  // ── Trained KB is the verdict authority (per design). ──────────────────────
  const trained = el ? referenceForKey(el.key) : undefined;
  if (trained) {
    const { bands, source } = resolveBands(trained, patient);
    const band = classifyValue(row.value, bands);
    if (band) {
      let status = bandToStatus(band, bands);
      // High-stakes panic thresholds still escalate.
      const crit = el ? CRITICAL[el.key] : undefined;
      if (crit) {
        if (crit.high !== undefined && row.value > crit.high) status = "critical-high";
        if (crit.low !== undefined && row.value < crit.low) status = "critical-low";
      }
      const flag: "H" | "L" | "" =
        status === "high" || status === "critical-high" ? "H" : status === "low" || status === "critical-low" ? "L" : "";
      return {
        status,
        flag,
        range: { text: bandsNormalText(bands, trained.unit), source: "trained" },
        band: { label: band.label, status: band.status },
        rangeSource: source,
        printedRange
      };
    }
  }

  // 1. Fall back to the lab's own printed reference range.
  let low = row.refLow;
  let high = row.refHigh;
  let text = row.refText ?? "";
  let source: InterpretedRange["source"] = "printed";

  // 2. Fall back to built-in standard ranges (sex/age-specific when known).
  if (low === undefined && high === undefined && el) {
    const variant = pickVariant(el, patient);
    low = variant?.low ?? el.normalLow;
    high = variant?.high ?? el.normalHigh;
    text = variant?.text ?? el.normalText;
    source = "builtin";
  }

  if (low === undefined && high === undefined) {
    return { status: "unknown", flag: "", range: { text: text || "—", source: "none" }, printedRange };
  }

  let status: LabStatus = "normal";
  let flag: "H" | "L" | "" = "";
  if (high !== undefined && row.value > high) {
    status = "high";
    flag = "H";
  } else if (low !== undefined && row.value < low) {
    status = "low";
    flag = "L";
  }

  const crit = el ? CRITICAL[el.key] : undefined;
  if (crit) {
    if (crit.high !== undefined && row.value > crit.high) status = "critical-high";
    if (crit.low !== undefined && row.value < crit.low) status = "critical-low";
  }

  return { status, flag, range: { low, high, text: text || "—", source }, printedRange };
}

export function isAbnormal(status: LabStatus): boolean {
  return (
    status === "low" ||
    status === "high" ||
    status === "critical-low" ||
    status === "critical-high"
  );
}

/** Collapse the 6 statuses to the 4 the UI/medical-analysis type uses. */
export function toSimpleStatus(status: LabStatus): "low" | "normal" | "high" | "abnormal" {
  switch (status) {
    case "low":
    case "critical-low":
      return "low";
    case "high":
    case "critical-high":
      return "high";
    case "normal":
      return "normal";
    default:
      return "abnormal";
  }
}
