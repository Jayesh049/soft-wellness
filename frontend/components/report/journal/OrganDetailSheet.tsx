"use client";

/**
 * Detail sheet for one body system: what it does, good to know, everyday
 * support, and the results from this report that relate to it.
 */
import type { RefObject } from "react";
import type { OrganReportEntry } from "../../../lib/types";
import {
  bodyMapHero,
  type BodyMapGender,
  type BodyMapOrganDef,
  type BodyMapSlug
} from "../../../lib/body-map-data";
import { organDetailContent, type OrganSupport } from "../../../lib/body-map-organ-detail";
import { BORROWED_SUMMARY, chipClass, toneLabel, type Tone } from "../../../lib/body-map-status";
import { isOutOfRange } from "../../../lib/needs-attention";
import { noDashes } from "./plain-copy";

function SupportIcon({ icon }: { icon: OrganSupport["icon"] }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const
  };
  switch (icon) {
    case "food":
      return (
        <svg {...common}>
          <path d="M12 3c2 4 3 6 3 9a3 3 0 1 1-6 0c0-3 1-5 3-9z" />
          <path d="M8 20h8" />
        </svg>
      );
    case "water":
      return (
        <svg {...common}>
          <path d="M12 3c-3 4-6 7-6 10a6 6 0 0 0 12 0c0-3-3-6-6-10z" />
        </svg>
      );
    case "limit":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M7 7l10 10" />
        </svg>
      );
    case "move":
      return (
        <svg {...common}>
          <circle cx="12" cy="5" r="2" />
          <path d="M8 22l2-8 2 3 2-7 2 12" />
        </svg>
      );
    case "sleep":
      return (
        <svg {...common}>
          <path d="M12 4a7 7 0 1 0 8 8 6 6 0 0 1-8-8z" />
        </svg>
      );
    case "calm":
      return (
        <svg {...common}>
          <path d="M4 14c2-2 4-3 8-3s6 1 8 3" />
          <path d="M8 10c1.2-1 2.5-1.5 4-1.5S14.8 9 16 10" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M8.5 12.5l2.2 2.2 4.8-5" />
        </svg>
      );
  }
}

type FactorRow = {
  id: string;
  label: string;
  value: string;
  tone: Tone;
  hero?: string;
  /** The test whose value the row shows, so a topic row ("Cycle rhythm") names its test. */
  test?: string;
};

type Props = {
  def: BodyMapOrganDef;
  gender: BodyMapGender;
  organEntry: OrganReportEntry | null;
  hasReport: boolean;
  measured: number;
  tone: Tone;
  factorRows: FactorRow[];
  onClose: () => void;
  onOpenLabs?: () => void;
  sheetRef: RefObject<HTMLElement | null>;
  /** The report is a child's (under 18): adult habit lines are left out of Everyday support. */
  child?: boolean;
};

export function OrganDetailSheet({
  def,
  gender,
  organEntry,
  hasReport,
  measured,
  tone,
  factorRows,
  onClose,
  onOpenLabs,
  sheetRef,
  child = false
}: Props) {
  const detail = organDetailContent(def.slug as BodyMapSlug, gender, child);
  const titleId = `hj-org-title-${def.slug}`;
  // "{n} of {m} results in range": the plain count, never a made-up score.
  const inRange = organEntry?.elements.filter((e) => e.status === "normal").length ?? 0;
  const share = measured > 0 ? Math.round((inRange / measured) * 100) : 0;
  const anyOut = organEntry?.elements.some((e) => isOutOfRange(e.status)) ?? false;
  const relatedShown = factorRows.some((row) => row.tone !== "nodata");
  // The backend's panel summary is not shown here: it repeats the overview
  // above and, for the reproductive panel, describes both sexes at once.
  const footNote =
    organEntry?.summary === BORROWED_SUMMARY
      ? BORROWED_SUMMARY
      : organEntry?.hasData && !anyOut
        ? "Keep going through these results with your doctor at your next visit."
        : "Start with any test marked Needs attention, and talk it over with your doctor.";

  // Focus moves to the title (tabIndex -1) when a reader picks a system, so
  // no live region is needed; it would read the whole sheet on every change.
  return (
    <aside ref={sheetRef} className="hj-org-sheet hj-org-detail" aria-labelledby={titleId}>
      <div className="hj-org-detail-top">
        <button type="button" className="hj-org-back" onClick={onClose}>
          <i className="ti ti-chevron-up" aria-hidden />
          Hide details
        </button>
      </div>

      <div className="hj-org-detail-grid">
        <div className="hj-org-detail-left">
          <div className="hj-org-title-row">
            <div>
              <h2 id={titleId} tabIndex={-1}>
                {def.label}
              </h2>
              <p className="hj-org-keywords">{def.keywords}</p>
            </div>
          </div>
          <p className="hj-org-overview">{def.overview}</p>

          <h3 className="hj-org-section-label">What it does</h3>
          <ul className="hj-org-functions">
            {detail.functions.map((fn) => (
              <li key={fn}>
                <span className="hj-org-check" aria-hidden>
                  <i className="ti ti-check" />
                </span>
                {fn}
              </li>
            ))}
          </ul>
        </div>

        <div className="hj-org-detail-center">
          <div className="hj-org-hero hj-org-hero-lg">
            <img src={bodyMapHero(def.slug, gender)} alt="" />
          </div>
        </div>

        <div className="hj-org-detail-right">
          <h3 className="hj-org-section-label">Good to know</h3>
          <ul className="hj-org-insights">
            {detail.insights.map((row) => (
              <li key={row.title}>
                <span className="hj-org-insight-dot" aria-hidden />
                <div>
                  <strong>{row.title}</strong>
                  <small>{row.detail}</small>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="hj-org-support hj-org-support-band">
        <h3 className="hj-org-section-label">Everyday support</h3>
        <ul>
          {detail.support.map((row) => (
            <li key={row.id}>
              <span className="hj-org-support-icon">
                <SupportIcon icon={row.icon} />
              </span>
              <span>{row.text}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="hj-org-status-card hj-org-status-wide">
        <div className="hj-org-status-head">
          <h3>Your results</h3>
        </div>

        {organEntry?.hasData ? (
          <div className="hj-org-score">
            <strong>
              {inRange} of {measured}
            </strong>
            <span>{measured === 1 ? "result in range" : "results in range"}</span>
            <em className={`chip ${chipClass(tone)}`}>{toneLabel(tone)}</em>
            <div className="hj-org-score-bar" aria-hidden>
              <i style={{ width: `${share}%` }} />
            </div>
          </div>
        ) : (
          <p className="hj-org-nodata">
            {!hasReport
              ? "Analyze a lab report to see results here. You can still explore every system."
              : relatedShown
                ? "No test on this report checks this system directly. Related results from other sections are listed below; they do not give this system a status."
                : "This report has no tests for this system. The list below shows which tests would relate to it."}
          </p>
        )}

        <ul className="hj-org-metrics">
          {factorRows.map((row) => (
            <li key={row.id}>
              <span
                className="hj-org-metric-icon"
                style={{
                  backgroundImage: `url(${bodyMapHero(row.hero || def.slug, gender)})`
                }}
                aria-hidden
              />
              <div>
                <strong>{row.label}</strong>
                <small>{row.test ? `${noDashes(row.test)}: ${row.value}` : row.value}</small>
              </div>
              <em className={`chip ${chipClass(row.tone)}`}>{toneLabel(row.tone)}</em>
            </li>
          ))}
        </ul>

        <footer className="hj-org-foot">
          <p>{footNote}</p>
          {onOpenLabs ? (
            <button type="button" className="hj-org-cta" onClick={onOpenLabs}>
              See these in Lab results
              <i className="ti ti-arrow-right" aria-hidden />
            </button>
          ) : null}
        </footer>
      </div>
    </aside>
  );
}
