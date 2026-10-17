"use client";

import type { CorpusOrganAggregate } from "../../lib/types";
import { BODY_VIEWBOX, ORGAN_CALLOUTS, resolveOrganSlug } from "./bodyDiagramLayout";

type Props = {
  aggregate: CorpusOrganAggregate;
  onSelectOrgan: (slug: string) => void;
};

function organEntry(aggregate: CorpusOrganAggregate, slug: string) {
  return aggregate.organs.find((o) => o.organSlug === slug);
}

function abnormalPct(entry: { elements: { pctLow: number; pctHigh: number; valueCount: number }[] }): number {
  let weighted = 0;
  let total = 0;
  for (const el of entry.elements) {
    weighted += (el.pctLow + el.pctHigh) * el.valueCount;
    total += el.valueCount;
  }
  if (total === 0) return 0;
  return weighted / total / 2;
}

function corpusColor(reportCount: number, pctAbnormal: number): string {
  if (reportCount === 0) return "var(--organ-dim, #94a3b8)";
  if (pctAbnormal >= 35) return "var(--organ-warn, #dc2626)";
  if (pctAbnormal >= 20) return "#f59e0b";
  return "var(--organ-ok, #16a34a)";
}

export function BodyDiagramCorpusStep({ aggregate, onSelectOrgan }: Props) {
  function handleClick(slug: string, supported: boolean) {
    const resolved = resolveOrganSlug(slug);
    if (!resolved || !supported) return;
    onSelectOrgan(resolved);
  }

  return (
    <div className="oh-step oh-step-body">
      <div className="oh-step-head">
        <h2 className="oh-step-title">Report library: whole body</h2>
        <p className="oh-step-sub">
          A summary by organ from {aggregate.totalReports.toLocaleString()} de-identified lab reports. Select an
          organ to see which tests appeared in how many reports, with average values.
        </p>
      </div>

      <div className="oh-body-stage">
        <svg
          className="oh-body-svg"
          viewBox={`0 0 ${BODY_VIEWBOX.w} ${BODY_VIEWBOX.h}`}
          role="img"
          aria-label="Human body corpus aggregate"
        >
          <g className="oh-body-silhouette">
            <circle cx="300" cy="95" r="42" />
            <rect x="282" y="134" width="36" height="22" rx="8" />
            <path d="M228 158 Q300 148 372 158 L388 268 Q398 340 378 400 L348 400 L338 268 L262 268 L252 400 L222 400 Q202 340 212 268 Z" />
            <rect x="248" y="396" width="28" height="95" rx="10" />
            <rect x="324" y="396" width="28" height="95" rx="10" />
            <rect x="198" y="168" width="22" height="200" rx="10" />
            <rect x="380" y="168" width="22" height="200" rx="10" />
          </g>

          {ORGAN_CALLOUTS.map((c) => {
            const entry = c.supported ? organEntry(aggregate, c.slug) : undefined;
            const reportCount = entry?.reportCount ?? 0;
            const pctAb = entry ? abnormalPct(entry) : 0;
            const color = corpusColor(reportCount, pctAb);
            const clickable = c.supported && reportCount > 0;

            return (
              <g
                key={c.slug}
                className={clickable ? "oh-callout-group clickable" : "oh-callout-group disabled"}
              >
                <line
                  x1={c.ax}
                  y1={c.ay}
                  x2={c.cx}
                  y2={c.cy}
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
                  />
                  <text
                    x={c.cx}
                    y={c.cy + 6}
                    textAnchor="middle"
                    fill={c.supported ? "#f1f5f9" : "#64748b"}
                    fontSize="10"
                    fontWeight="600"
                  >
                    {c.label}
                  </text>
                  {c.supported ? (
                    <text x={c.cx} y={c.cy + 22} textAnchor="middle" fill={color} fontSize="9" fontWeight="700">
                      {reportCount > 0 ? `${reportCount} reports` : "No data"}
                    </text>
                  ) : (
                    <text x={c.cx} y={c.cy + 22} textAnchor="middle" fill="#64748b" fontSize="8">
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
          <i className="organ-dot ok" /> Mostly normal range
        </span>
        <span>
          <i className="organ-dot warn" /> Higher out-of-range %
        </span>
        <span>
          <i className="organ-dot dim" /> No mapped data
        </span>
      </div>
    </div>
  );
}
