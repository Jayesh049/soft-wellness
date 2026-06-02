/**
 * Builds an organ-by-organ view of a report: for every organ in the
 * knowledge base, attaches the patient's extracted value (if any), computes
 * a low / normal / high status, and surfaces the "why" + fixing exercises.
 *
 * Every organ is returned (even with no data) so the full body can be shown.
 */

import { ORGAN_PANELS, type OrganBodyRegion } from "./organPanels.js";
import { extractMeasurements } from "./extractMeasurements.js";

export type ElementStatus = "low" | "normal" | "high" | "not-found";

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
};

export type OrganReport = {
  organs: OrganReportEntry[];
  /** Count of organs that had at least one measured value. */
  organsWithData: number;
  totalMeasured: number;
};

function classify(
  value: number,
  low?: number,
  high?: number
): ElementStatus {
  if (low !== undefined && value < low) return "low";
  if (high !== undefined && value > high) return "high";
  return "normal";
}

function statusNoteFor(
  name: string,
  status: ElementStatus,
  normalText: string
): string {
  switch (status) {
    case "normal":
      return `Perfect — your ${name} is within the healthy range (${normalText}).`;
    case "high":
      return `Your ${name} is above the healthy range (${normalText}). Worth attention.`;
    case "low":
      return `Your ${name} is below the healthy range (${normalText}). Worth attention.`;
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

export function buildOrganReport(text: string): OrganReport {
  const measurements = extractMeasurements(text);
  const byElement = new Map(measurements.map((m) => [m.elementKey, m]));

  let organsWithData = 0;
  let totalMeasured = 0;

  const organs: OrganReportEntry[] = ORGAN_PANELS.map((panel) => {
    let hasData = false;
    let overall: ElementStatus = "not-found";

    const elements: OrganElementResult[] = panel.elements.map((el) => {
      const measured = byElement.get(el.key);
      let status: ElementStatus = "not-found";

      if (measured) {
        hasData = true;
        totalMeasured += 1;
        status = classify(measured.value, el.normalLow, el.normalHigh);
        if (STATUS_SEVERITY[status] > STATUS_SEVERITY[overall]) {
          overall = status;
        }
      }

      return {
        key: el.key,
        name: el.name,
        unit: el.unit,
        normalText: el.normalText,
        whyNormalMatters: el.whyNormalMatters,
        fixes: el.fixes,
        measuredValue: measured?.value,
        measuredUnit: measured?.unit ?? (measured ? el.unit : undefined),
        status,
        statusNote: statusNoteFor(el.name, status, el.normalText)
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
      overallStatus: overall
    };
  });

  return { organs, organsWithData, totalMeasured };
}
