"use client";

import type { ElementStatus, OrganReport, OrganReportEntry } from "../../lib/types";
import { BODY_VIEWBOX, ORGAN_CALLOUTS, resolveOrganSlug } from "./bodyDiagramLayout";
import { statusColor, STATUS_LABEL } from "./organHealthShared";

type Props = {
  report: OrganReport;
  onSelectOrgan: (slug: string) => void;
};

function organBySlug(report: OrganReport, slug: string): OrganReportEntry | undefined {
  return report.organs.find((o) => o.organSlug === slug);
}

function calloutStatus(
  report: OrganReport,
  slug: string,
  supported: boolean
): ElementStatus {
  if (!supported) return "not-found";
  const organ = organBySlug(report, slug);
  if (!organ) return "not-found";
  return organ.overallStatus;
}

export function BodyDiagramStep({ report, onSelectOrgan }: Props) {
  function handleClick(slug: string, supported: boolean) {
    const resolved = resolveOrganSlug(slug);
    if (!resolved || !supported) return;
    onSelectOrgan(resolved);
  }

  return (
    <div className="oh-step oh-step-body">
      <div className="oh-step-head">
        <h2 className="oh-step-title">Poora sharir — kis hisse par click karein</h2>
        <p className="oh-step-sub">
          Har organ par click karke dekhein: aapki report se kya nikla, kaun si cheezein responsible hain, aur
          kitni healthy hain.
        </p>
      </div>

      <div className="oh-body-stage">
        <svg
          className="oh-body-svg"
          viewBox={`0 0 ${BODY_VIEWBOX.w} ${BODY_VIEWBOX.h}`}
          role="img"
          aria-label="Human body with organ callouts"
        >
          {/* Central silhouette */}
          <g className="oh-body-silhouette">
            <circle cx="300" cy="95" r="42" />
            <rect x="282" y="134" width="36" height="22" rx="8" />
            <path d="M228 158 Q300 148 372 158 L388 268 Q398 340 378 400 L348 400 L338 268 L262 268 L252 400 L222 400 Q202 340 212 268 Z" />
            <rect x="248" y="396" width="28" height="95" rx="10" />
            <rect x="324" y="396" width="28" height="95" rx="10" />
            <rect x="198" y="168" width="22" height="200" rx="10" />
            <rect x="380" y="168" width="22" height="200" rx="10" />
          </g>

          {/* Leader lines + callouts */}
          {ORGAN_CALLOUTS.map((c) => {
            const status = calloutStatus(report, c.slug, c.supported);
            const color = statusColor(status);
            const organ = c.supported ? organBySlug(report, c.slug) : undefined;
            const clickable = c.supported && !!organ;

            return (
              <g key={c.slug} className={clickable ? "oh-callout-group clickable" : "oh-callout-group disabled"}>
                <line
                  x1={c.ax}
                  y1={c.ay}
                  x2={c.cx}
                  y2={c.cy}
                  className="oh-leader"
                  stroke={color}
                  strokeWidth="1.5"
                  strokeOpacity={c.supported ? 0.7 : 0.25}
                />
                <g
                  role={clickable ? "button" : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  onClick={() => handleClick(c.slug, c.supported)}
                  onKeyDown={(e) => {
                    if (clickable && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      handleClick(c.slug, c.supported);
                    }
                  }}
                  style={{ cursor: clickable ? "pointer" : "default" }}
                >
                  <circle
                    cx={c.cx}
                    cy={c.cy}
                    r={36}
                    fill={c.supported ? "rgba(15,23,42,0.92)" : "rgba(30,41,59,0.6)"}
                    stroke={color}
                    strokeWidth={clickable ? 2.5 : 1}
                    strokeOpacity={c.supported ? 1 : 0.4}
                  />
                  <circle
                    cx={c.cx}
                    cy={c.cy - 8}
                    r={14}
                    fill={color}
                    fillOpacity={organ?.hasData ? 0.9 : 0.35}
                  />
                  <text
                    x={c.cx}
                    y={c.cy + 14}
                    textAnchor="middle"
                    className="oh-callout-label"
                    fill={c.supported ? "#f1f5f9" : "#64748b"}
                    fontSize="11"
                    fontWeight="600"
                  >
                    {c.label}
                  </text>
                  {c.supported && organ ? (
                    <text
                      x={c.cx}
                      y={c.cy + 28}
                      textAnchor="middle"
                      fill={color}
                      fontSize="9"
                      fontWeight="700"
                    >
                      {organ.hasData ? STATUS_LABEL[status] : "No data"}
                    </text>
                  ) : (
                    <text x={c.cx} y={c.cy + 28} textAnchor="middle" fill="#64748b" fontSize="8">
                      Soon
                    </text>
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="organ-legend oh-legend">
        <span>
          <i className="organ-dot ok" /> Perfect
        </span>
        <span>
          <i className="organ-dot warn" /> Out of range
        </span>
        <span>
          <i className="organ-dot dim" /> No data / coming soon
        </span>
      </div>
    </div>
  );
}
