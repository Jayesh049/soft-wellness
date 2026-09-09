"use client";

/**
 * Organ Detail sheet — KEY FUNCTIONS · hero · INSIGHTS · SUPPORT · lab status.
 * Matches Soft Wellness dark/gold Organ Detail mockup.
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
import { chipClass, toneLabel, type Tone } from "../../../lib/body-map-status";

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
};

type Props = {
  def: BodyMapOrganDef;
  gender: BodyMapGender;
  index: number;
  organEntry: OrganReportEntry | null;
  hasReport: boolean;
  score: number;
  measured: number;
  tone: Tone;
  factorRows: FactorRow[];
  onClose: () => void;
  onOpenLabs?: () => void;
  sheetRef: RefObject<HTMLElement | null>;
};

export function OrganDetailSheet({
  def,
  gender,
  index,
  organEntry,
  hasReport,
  score,
  measured,
  tone,
  factorRows,
  onClose,
  onOpenLabs,
  sheetRef
}: Props) {
  const detail = organDetailContent(def.slug as BodyMapSlug, gender);
  const insightHeading = `${def.label.toUpperCase()} INSIGHTS`;
  const supportHeading = `SUPPORT YOUR ${def.label.toUpperCase()}`;

  return (
    <aside ref={sheetRef} className="hj-org-sheet hj-org-detail" aria-live="polite">
      <button type="button" className="hj-org-sheet-close" aria-label="Close" onClick={onClose}>
        ×
      </button>

      <div className="hj-org-detail-top">
        <button type="button" className="hj-org-back" onClick={onClose}>
          ← Organ Detail
        </button>
      </div>

      <div className="hj-org-detail-grid">
        <div className="hj-org-detail-left">
          <div className="hj-org-title-row">
            <span className="hj-org-index">{index}</span>
            <div>
              <h3>{def.label}</h3>
              <p className="hj-org-keywords">{def.keywords}</p>
            </div>
          </div>
          <p className="hj-org-overview">{def.overview}</p>

          <h4 className="hj-org-section-label">Key Functions</h4>
          <ul className="hj-org-functions">
            {detail.functions.map((fn) => (
              <li key={fn}>
                <span className="hj-org-check" aria-hidden>
                  ✓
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
          <h4 className="hj-org-section-label">{insightHeading}</h4>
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
        <h4 className="hj-org-section-label">{supportHeading}</h4>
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
          <h4>System Status</h4>
          <div className="hj-org-status-legend" aria-hidden>
            <span className="optimal" title="Optimal" />
            <span className="monitor" title="Monitor" />
            <span className="attention" title="Attention" />
            <span className="care" title="Needs Care" />
          </div>
        </div>

        {organEntry?.hasData ? (
          <div className="hj-org-score">
            <strong>{score}</strong>
            <span>/ 100</span>
            <small className="hj-org-score-basis">
              from {measured} marker{measured === 1 ? "" : "s"}
            </small>
            <em className={`chip ${chipClass(tone)}`}>{toneLabel(tone)}</em>
            <div className="hj-org-score-bar">
              <i style={{ width: `${score}%` }} />
            </div>
          </div>
        ) : (
          <p className="hj-org-nodata">
            {hasReport
              ? "No matching labs for this system yet — factors below show what we track."
              : "Analyze a lab report to fill scores. You can still explore every system."}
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
                <small>{row.value}</small>
              </div>
              <em className={`chip ${chipClass(row.tone)}`}>{toneLabel(row.tone)}</em>
            </li>
          ))}
        </ul>

        <footer className="hj-org-foot">
          <p>
            {organEntry?.summary ||
              "Focus on the factors marked Monitor or Needs Care, then recheck with your clinician."}
          </p>
          {onOpenLabs ? (
            <button type="button" className="hj-org-cta" onClick={onOpenLabs}>
              View Full Details →
            </button>
          ) : (
            <span className="hj-org-cta muted">View Full Details →</span>
          )}
        </footer>
      </div>
    </aside>
  );
}
