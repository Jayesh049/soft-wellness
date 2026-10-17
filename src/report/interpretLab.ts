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

/**
 * Age band: newborn under 28 days, infant under 1 year, toddler 1 to under 3,
 * child 3 to under 10, adolescent 10 to under 18, adult 18 and over.
 * No band when the age is unknown. Mirrored in frontend/lib/types.ts.
 */
export type AgeBand = "newborn" | "infant" | "toddler" | "child" | "adolescent" | "adult";

/** The patient as read from the report header (OrganReport.patient). Mirrored as ReportPatient in frontend/lib/types.ts. */
export type Patient = {
  sex?: "M" | "F";
  /** Age in years; fractional for a child. */
  age?: number;
  /** Age in whole days, when months, days or a date of birth were printed. */
  ageDays?: number;
  ageBand?: AgeBand;
  /** The age exactly as printed. */
  ageText?: string;
  /** "printed" age, "dob" with the report date, or "dob-analysis-date" when no report date was printed. */
  ageSource?: "printed" | "dob" | "dob-analysis-date";
  /** True only when the report states a pregnancy (never from a "pregnancy test" line). */
  pregnant?: boolean;
  trimester?: 1 | 2 | 3;
};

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
 * Is the printed range text unusable for display? True when it swallowed the
 * result value, carries table-border/OCR debris, or is simply too long to be a
 * reference interval.
 */
export function rangeTextIsNoisy(text: string, value: number): boolean {
  if (!text) return false;
  if (/[|_]|—\s*_|\bL\b\s*—/.test(text)) return true; // table borders / OCR debris
  if (text.length > 34) return true;
  // The result value appearing inside its own "range" means the columns merged.
  const valueToken = new RegExp(`(?:^|[^0-9.])${String(value).replace(".", "\\.")}(?![0-9])`);
  const bounds = text.match(/[0-9]+(?:\.[0-9]+)?/g) ?? [];
  return valueToken.test(text) && bounds.length > 1;
}

/** Render a reference interval from parsed bounds: "≥ 39 million/ejaculate". */
export function formatRange(low?: number, high?: number, unit?: string): string {
  // "%" reads as part of the number ("42%"), other units are spaced ("39 million").
  const u = !unit ? "" : unit === "%" ? "%" : ` ${unit}`;
  if (low !== undefined && high !== undefined) return `${low} – ${high}${u}`;
  if (low !== undefined) return `≥ ${low}${u}`;
  if (high !== undefined) return `≤ ${high}${u}`;
  return "—";
}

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

/**
 * Thresholds above are written in each element's own `unit` (organPanels).
 * The value they are compared against may have been converted into a
 * different unit first — the trained KB stores platelets as 10³/µL while the
 * table says /µL — so rebase the threshold into the same space. Without this,
 * a normal platelet count of 240 ×10³/µL tripped the 20000 /µL "critical low".
 */
function criticalIn(
  el: { key: string; unit: string } | undefined,
  targetUnit: string
): { low?: number; high?: number } | undefined {
  const crit = el ? CRITICAL[el.key] : undefined;
  if (!crit) return undefined;
  return {
    low: crit.low === undefined ? undefined : valueInKbUnit(crit.low, el!.unit, targetUnit),
    high: crit.high === undefined ? undefined : valueInKbUnit(crit.high, el!.unit, targetUnit)
  };
}

export type LabRowLike = {
  value: number;
  unit?: string;
  refLow?: number;
  refHigh?: number;
  refText?: string;
};

/**
 * Cell-count units, expressed as a multiple of "per µL".
 *
 * Labs print CBC counts either absolutely (8200 /µL, 240000 /cumm) or scaled
 * (8.2 ×10³/µL, 4.9 million/µL), and the trained KB stores the scaled form.
 * Without this, a perfectly normal WBC of 8200 /µL was compared against a
 * 4–10 ×10³/µL range and reported "high" — a false abnormal on both Lab
 * Results and the Body Map.
 */
function countScale(u: string): number | undefined {
  if (/^(cells)?\/?(µl|ul|cmm|cumm|mm3|mm\^3)$/.test(u)) return 1;
  if (/^(10\^?3|10³|k|thou|thousand)\/?(µl|ul|cmm|cumm)$/.test(u)) return 1e3;
  if (/^(10\^?6|10⁶|million|mill|mio)\/?(µl|ul|cmm|cumm)$/.test(u)) return 1e6;
  return undefined;
}

/**
 * Convert a measured value into the trained KB's unit when needed.
 * Testosterone labs sometimes print ng/mL while the KB is ng/dL (×100).
 */
export function valueInKbUnit(
  value: number,
  measuredUnit: string | undefined,
  kbUnit: string
): number {
  // PDF text (pdfjs) spells the micro sign U+00B5 as Greek mu U+03BC. Fold it
  // back so "/μL" counts are rescaled like "/µL" instead of compared raw.
  const m = (measuredUnit ?? "").toLowerCase().replace(/\s+/g, "").replace(/\u03bc/g, "\u00b5");
  const k = kbUnit.toLowerCase().replace(/\s+/g, "").replace(/\u03bc/g, "\u00b5");
  if (!m || !k || m === k) return value;

  const mCount = countScale(m);
  const kCount = countScale(k);
  if (mCount !== undefined && kCount !== undefined && mCount !== kCount) {
    return (value * mCount) / kCount;
  }

  if (/ng\/?ml/.test(m) && /ng\/?dl/.test(k)) return value * 100;
  if (/ng\/?dl/.test(m) && /ng\/?ml/.test(k)) return value / 100;
  if (/µg\/?ml|ug\/?ml|mcg\/?ml/.test(m) && /µg\/?dl|ug\/?dl|mcg\/?dl/.test(k)) return value * 100;
  if (/µg\/?dl|ug\/?dl|mcg\/?dl/.test(m) && /µg\/?ml|ug\/?ml|mcg\/?ml/.test(k)) return value / 100;
  return value;
}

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
    // Sex-specific analytes (testosterone): the lab already prints the sex-
    // appropriate interval. Prefer that whenever bounds exist — avoids wrong
    // male-default / mis-tagged sex, and keeps Nutrition/Lab Results aligned
    // with what the report actually shows (e.g. 742 ng/dL in 240–871 = normal).
    const needsSex = Boolean(trained.variants?.some((v) => v.sex));
    // Only a COMPLETE printed interval can override the KB. Scanned reports
    // routinely emit a single bound ("> 12 g/dL"), and treating that as the whole
    // range made hemoglobin 16.88 in a female read Normal, because nothing could
    // ever exceed an absent upper bound.
    const hasFullPrintedBounds = row.refLow != null && row.refHigh != null;
    if (needsSex && hasFullPrintedBounds) {
      // fall through to printed-range path below
    } else {
      const { bands, source } = resolveBands(trained, patient);
      const value = valueInKbUnit(row.value, row.unit, trained.unit);
      const band = classifyValue(value, bands);
      if (band) {
        let status = bandToStatus(band, bands);
        const crit = criticalIn(el, trained.unit);
        if (crit) {
          if (crit.high !== undefined && value > crit.high) status = "critical-high";
          if (crit.low !== undefined && value < crit.low) status = "critical-low";
        }
        const flag: "H" | "L" | "" =
          status === "high" || status === "critical-high"
            ? "H"
            : status === "low" || status === "critical-low"
              ? "L"
              : "";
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

  // On scanned reports the printed "range" column bleeds into the result column
  // and picks up OCR debris, e.g.
  //   "15.2 million | >39%/ejaculate"   (value + pipe + wrong unit)
  //   "34% | 8 >42%"                    (value + stray glyph)
  //   "4.0 Million/ml L — __>16 million/ml"
  // The parsed bounds are still right, so re-render the text from the bounds
  // instead of showing the debris to the user.
  if (source === "printed" && rangeTextIsNoisy(text, row.value)) {
    text = formatRange(low, high, row.unit ?? el?.unit);
  }

  if (low === undefined && high === undefined) {
    return { status: "unknown", flag: "", range: { text: text || "—", source: "none" }, printedRange };
  }

  // Builtin bounds live in the element's unit; printed bounds live in whatever
  // unit the report itself used, alongside the value. Only the former needs
  // the value converting (240000 /µL vs a 150000-450000 /µL builtin is fine,
  // but 240 ×10³/µL against the same bounds would read "low").
  const boundUnit = source === "builtin" && el ? el.unit : (row.unit ?? "");
  const value = source === "builtin" && el ? valueInKbUnit(row.value, row.unit, el.unit) : row.value;

  let status: LabStatus = "normal";
  let flag: "H" | "L" | "" = "";
  if (high !== undefined && value > high) {
    status = "high";
    flag = "H";
  } else if (low !== undefined && value < low) {
    status = "low";
    flag = "L";
  }

  const crit = criticalIn(el, boundUnit);
  if (crit) {
    if (crit.high !== undefined && value > crit.high) status = "critical-high";
    if (crit.low !== undefined && value < crit.low) status = "critical-low";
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

/**
 * Collapse the internal statuses to the ones the UI/medical-analysis type uses.
 *
 * "unknown" means *no reference range exists* for this marker — e.g. Non-Motile
 * Sperm and Non-Progressive Motility are reported for completeness and carry
 * `normalText: "Informational"` with no bounds. Mapping those to "abnormal"
 * made the UI badge them "Out Of Range" while the body text still read "this
 * marker is in a healthy range", and counted them as issues. They get their own
 * status so the UI can render them neutrally and exclude them from issue counts.
 */
export function toSimpleStatus(
  status: LabStatus
): "low" | "normal" | "high" | "abnormal" | "informational" {
  switch (status) {
    case "low":
    case "critical-low":
      return "low";
    case "high":
    case "critical-high":
      return "high";
    case "normal":
      return "normal";
    case "unknown":
      return "informational";
    default:
      return "abnormal";
  }
}
