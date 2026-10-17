/**
 * Builds an organ-by-organ view of a report: for every organ in the
 * knowledge base, attaches the patient's extracted value (if any), computes
 * a low / normal / high status, and surfaces the "why" + fixing exercises.
 *
 * Every organ is returned (even with no data) so the full body can be shown.
 */

import { ORGAN_PANELS, fixesForValue, type OrganBodyRegion } from "./organPanels.js";
import { extractMeasurements } from "./extractMeasurements.js";
import {
  ageBandOf,
  ageInDays,
  CHILD_NOT_JUDGED,
  interpretRow,
  isChildBand,
  NO_CHILD_RANGE_TEXT,
  unitMayBeAssumed,
  type LabRowLike,
  type Patient
} from "./interpretLab.js";
import type { LabCatalogRow } from "./buildLabCatalog.js";

export type ElementStatus = "low" | "normal" | "high" | "not-found";

/**
 * How far out of range a value is — separate from which direction it went.
 * Direction alone is a bad severity signal: haemoglobin 6.5 (low) is far more
 * urgent than cholesterol 205 (high).
 */
export type ElementSeverity = "critical" | "out-of-range" | "borderline";

export type OrganElementResult = {
  key: string;
  name: string;
  unit: string;
  normalText: string;
  whyNormalMatters: string;
  fixes: string[];
  /** Patient's value from the report, if found. */
  measuredValue?: number;
  measuredUnit?: string;
  status: ElementStatus;
  /** Graded severity from the trained KB. Absent when the value is normal. */
  severity?: ElementSeverity;
  /** Trained-KB band label the value fell in, e.g. "Borderline high". */
  bandLabel?: string;
  /** The range the verdict was actually based on (trained / printed / builtin). */
  rangeText?: string;
  /** Plain-language status note. */
  statusNote: string;
};

export type OrganReportEntry = {
  organSlug: string;
  organName: string;
  bodyRegion: OrganBodyRegion;
  summary: string;
  elements: OrganElementResult[];
  /** True if at least one element had a value in the report. */
  hasData: boolean;
  /** Worst status across the organ for colour coding. */
  overallStatus: ElementStatus;
  /** True if any element crossed a critical ("panic") threshold. */
  hasCritical: boolean;
};

export type OrganReport = {
  organs: OrganReportEntry[];
  /** Count of organs that had at least one measured value. */
  organsWithData: number;
  totalMeasured: number;
  /** Sex/age parsed from the report header when available. */
  patient?: Patient;
};

type Grade = {
  status: ElementStatus;
  severity?: ElementSeverity;
  bandLabel?: string;
  rangeText?: string;
};

/**
 * Grade one measurement using the SAME authority as the Lab Results page
 * (`interpretRow`): trained reference bands, sex/age variants, unit conversion
 * and critical thresholds.
 *
 * This used to be a bare `value < low || value > high` against the generic
 * range, which made the Body Map disagree with Lab Results for the same
 * analyte — sex-specific markers (creatinine, haemoglobin, ferritin,
 * testosterone) were judged against the wrong interval, values reported in a
 * different unit were never converted, and critical results were graded the
 * same as a marginal one.
 */
function grade(
  el: { key: string; unit: string; normalText: string; normalLow?: number; normalHigh?: number },
  row: LabRowLike,
  patient?: Patient
): Grade {
  const interp = interpretRow(row, el as never, patient);

  let status: ElementStatus;
  switch (interp.status) {
    case "low":
    case "critical-low":
      status = "low";
      break;
    case "high":
    case "critical-high":
      status = "high";
      break;
    case "normal":
      status = "normal";
      break;
    default:
      // "unknown" — no usable range anywhere. Keep the value, drop the verdict.
      return { status: "not-found", rangeText: interp.range.text };
  }

  const isCritical =
    interp.status === "critical-low" ||
    interp.status === "critical-high" ||
    interp.band?.status === "critical";

  const severity: ElementSeverity | undefined = isCritical
    ? "critical"
    : interp.band?.status === "borderline"
      ? "borderline"
      : status === "normal"
        ? undefined
        : "out-of-range";

  return { status, severity, bandLabel: interp.band?.label, rangeText: interp.range.text };
}

function statusNoteFor(
  name: string,
  status: ElementStatus,
  normalText: string,
  severity?: ElementSeverity
): string {
  const direction = status === "high" ? "above" : "below";
  switch (status) {
    case "normal":
      return `Perfect — your ${name} is within the healthy range (${normalText}).`;
    case "high":
    case "low":
      if (severity === "critical") {
        return `Your ${name} is far ${direction} the healthy range (${normalText}). Please speak to a clinician promptly.`;
      }
      if (severity === "borderline") {
        return `Your ${name} is just ${direction} the healthy range (${normalText}). Worth keeping an eye on.`;
      }
      return `Your ${name} is ${direction} the healthy range (${normalText}). Worth attention.`;
    default:
      return `Healthy range is ${normalText}. Not found in this report.`;
  }
}

const STATUS_SEVERITY: Record<ElementStatus, number> = {
  "not-found": 0,
  normal: 1,
  low: 2,
  high: 2
};

/**
 * @param patient Sex/age from the report header (see `parsePatient`). Without
 *   the sex, a sex-specific analyte is judged against both sexes' intervals;
 *   for a child the lab's printed range decides.
 * @param labCatalog The report's parsed lab rows. When a row exists for an
 *   element, its value, unit and printed range are graded, so the Body Map
 *   gives the same verdict as Lab Results for the same value.
 */
export function buildOrganReport(text: string, patient?: Patient, labCatalog?: LabCatalogRow[]): OrganReport {
  const measurements = extractMeasurements(text);
  const byElement = new Map<string, LabRowLike>(measurements.map((m) => [m.elementKey, { value: m.value, unit: m.unit }]));
  for (const r of labCatalog ?? []) {
    if (r.elementKey && Number.isFinite(r.value)) {
      byElement.set(r.elementKey, { value: r.value, unit: r.unit, refLow: r.refLow, refHigh: r.refHigh, refText: r.refText });
    }
  }
  const child = isChildBand(ageBandOf(patient));
  const ageDays = ageInDays(patient);

  let organsWithData = 0;
  let totalMeasured = 0;

  const organs: OrganReportEntry[] = ORGAN_PANELS.map((panel) => {
    let hasData = false;
    let hasCritical = false;
    let overall: ElementStatus = "not-found";

    const elements: OrganElementResult[] = panel.elements.map((el) => {
      const measured = byElement.get(el.key);
      let graded: Grade = { status: "not-found" };

      if (measured) {
        hasData = true;
        totalMeasured += 1;
        graded = grade(el, measured, patient);
        if (graded.severity === "critical") hasCritical = true;
        if (STATUS_SEVERITY[graded.status] > STATUS_SEVERITY[overall]) {
          overall = graded.status;
        }
      }

      return {
        key: el.key,
        name: el.name,
        unit: el.unit,
        normalText: el.normalText,
        whyNormalMatters: el.whyNormalMatters,
        fixes: fixesForValue(
          el.fixes,
          graded.status === "low" || graded.status === "high" ? graded.status : measured ? "none" : undefined,
          child,
          { fixesFor: el.fixesFor, ageDays }
        ),
        measuredValue: measured?.value,
        measuredUnit: measured?.unit ?? (measured && unitMayBeAssumed(el.key) ? el.unit : undefined),
        status: graded.status,
        severity: graded.severity,
        bandLabel: graded.bandLabel,
        rangeText: graded.rangeText,
        statusNote:
          measured && graded.status === "not-found"
            ? graded.rangeText === NO_CHILD_RANGE_TEXT
              ? `Your ${el.name} ${CHILD_NOT_JUDGED} (none is printed on the report). Ask the paediatrician what it means at the child's age.`
              : `Your ${el.name} is on the report but is not marked high or low: ${graded.rangeText ?? el.normalText}.`
            : statusNoteFor(el.name, graded.status, graded.rangeText ?? el.normalText, graded.severity)
      };
    });

    if (hasData) organsWithData += 1;

    return {
      organSlug: panel.organSlug,
      organName: panel.organName,
      bodyRegion: panel.bodyRegion,
      summary: panel.summary,
      elements,
      hasData,
      overallStatus: overall,
      hasCritical
    };
  });

  return {
    organs,
    organsWithData,
    totalMeasured,
    patient: patientForReport(patient)
  };
}

/** The parsed patient, with only the fields the report showed; undefined when it showed none. */
function patientForReport(patient?: Patient): Patient | undefined {
  if (!patient) return undefined;
  const shown = Object.fromEntries(Object.entries(patient).filter(([, v]) => v !== undefined)) as Patient;
  return Object.keys(shown).length ? shown : undefined;
}
