"use client";

import { useRef, useState } from "react";
import type { ElementStatus, OrganReport, OrganReportEntry } from "../../lib/types";

type Props = {
  report: OrganReport;
};

const STATUS_LABEL: Record<ElementStatus, string> = {
  normal: "Perfect",
  high: "High",
  low: "Low",
  "not-found": "No data"
};

/** Approximate organ hotspot positions on the body SVG (viewBox 0 0 200 440). */
const ORGAN_HOTSPOTS: Record<
  string,
  { cx: number; cy: number; rx: number; ry: number }
> = {
  thyroid: { cx: 100, cy: 70, rx: 12, ry: 7 },
  lungs: { cx: 100, cy: 120, rx: 34, ry: 26 },
  heart: { cx: 108, cy: 118, rx: 13, ry: 13 },
  liver: { cx: 84, cy: 165, rx: 22, ry: 15 },
  pancreas: { cx: 112, cy: 178, rx: 18, ry: 8 },
  kidney: { cx: 100, cy: 195, rx: 30, ry: 11 },
  blood: { cx: 100, cy: 250, rx: 16, ry: 16 },
  bone: { cx: 100, cy: 330, rx: 16, ry: 40 }
};

function statusColor(status: ElementStatus): string {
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

function OrganHotspot({
  organ,
  active,
  onSelect
}: {
  organ: OrganReportEntry;
  active: boolean;
  onSelect: (slug: string) => void;
}) {
  const spot = ORGAN_HOTSPOTS[organ.organSlug];
  if (!spot) return null;
  const color = statusColor(organ.overallStatus);
  return (
    <g
      className={`organ-hotspot${active ? " active" : ""}`}
      onClick={() => onSelect(organ.organSlug)}
      role="button"
      aria-label={`${organ.organName} — ${STATUS_LABEL[organ.overallStatus]}`}
    >
      <ellipse
        cx={spot.cx}
        cy={spot.cy}
        rx={spot.rx}
        ry={spot.ry}
        fill={color}
        fillOpacity={organ.hasData ? 0.85 : 0.35}
        stroke={active ? "#fff" : color}
        strokeWidth={active ? 2.5 : 1}
      />
    </g>
  );
}

function ElementRow({
  el
}: {
  el: OrganReportEntry["elements"][number];
}) {
  return (
    <div className={`organ-el organ-el-${el.status}`}>
      <div className="organ-el-head">
        <span className="organ-el-name">{el.name}</span>
        <span className={`organ-el-badge badge-${el.status}`}>
          {STATUS_LABEL[el.status]}
        </span>
      </div>
      <div className="organ-el-vals">
        <span className="organ-el-measured">
          {el.measuredValue !== undefined
            ? `Your value: ${el.measuredValue} ${el.measuredUnit ?? el.unit}`
            : "Your value: not in report"}
        </span>
        <span className="organ-el-normal">Normal: {el.normalText}</span>
      </div>
      <p className="organ-el-why">
        <strong>Why it&apos;s healthy:</strong> {el.whyNormalMatters}
      </p>
      <div className="organ-el-fixes">
        <span className="organ-el-fixes-label">Fix / keep it perfect with:</span>
        <div className="organ-el-chips">
          {el.fixes.map((f) => (
            <span key={f} className="organ-chip">
              {f}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function OrganBodyMap({ report }: Props) {
  const [active, setActive] = useState<string | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  function selectOrgan(slug: string) {
    setActive(slug);
    const node = cardRefs.current[slug];
    if (node) node.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  if (!report || report.organs.length === 0) return null;

  return (
    <div className="organ-map-root">
      <div className="sec-h" style={{ marginTop: 8 }}>
        <div>
          <div className="sec-title">Body Map — what&apos;s perfect &amp; why</div>
          <div className="sec-sub">
            Every organ, the elements that keep it healthy, your values, and how to fix them
          </div>
        </div>
        <span className="src-pill">
          {report.totalMeasured > 0
            ? `${report.totalMeasured} values read · ${report.organsWithData} organs`
            : "Reference view · no values detected"}
        </span>
      </div>

      <div className="organ-map-grid">
        <div className="organ-body-col">
          <svg
            className="organ-body-svg"
            viewBox="0 0 200 440"
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="Human body organ map"
          >
            {/* Body silhouette */}
            <g className="organ-body-outline">
              <circle cx="100" cy="38" r="22" />
              <rect x="90" y="58" width="20" height="16" rx="6" />
              <path d="M68 78 Q100 70 132 78 L142 150 Q150 200 138 250 L120 250 L116 150 L84 150 L80 250 L62 250 Q50 200 58 150 Z" />
              <rect x="78" y="246" width="18" height="150" rx="8" />
              <rect x="104" y="246" width="18" height="150" rx="8" />
              <rect x="56" y="84" width="14" height="120" rx="7" />
              <rect x="130" y="84" width="14" height="120" rx="7" />
            </g>
            {report.organs.map((organ) => (
              <OrganHotspot
                key={organ.organSlug}
                organ={organ}
                active={active === organ.organSlug}
                onSelect={selectOrgan}
              />
            ))}
          </svg>
          <div className="organ-legend">
            <span>
              <i className="organ-dot ok" /> Perfect
            </span>
            <span>
              <i className="organ-dot warn" /> Out of range
            </span>
            <span>
              <i className="organ-dot dim" /> No data
            </span>
          </div>
        </div>

        <div className="organ-cards-col">
          {report.organs.map((organ) => (
            <div
              key={organ.organSlug}
              ref={(n) => {
                cardRefs.current[organ.organSlug] = n;
              }}
              className={`organ-card${active === organ.organSlug ? " active" : ""} organ-card-${organ.overallStatus}`}
              onClick={() => setActive(organ.organSlug)}
            >
              <div className="organ-card-head">
                <div>
                  <div className="organ-card-name">{organ.organName}</div>
                  <div className="organ-card-summary">{organ.summary}</div>
                </div>
                <span className={`organ-el-badge badge-${organ.overallStatus}`}>
                  {organ.hasData ? STATUS_LABEL[organ.overallStatus] : "No data"}
                </span>
              </div>
              <div className="organ-el-list">
                {organ.elements.map((el) => (
                  <ElementRow key={el.key} el={el} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <p className="organ-disclaimer">
        Education / synthetic demo only — keyword-based extraction can miss or misread values.
        Not a diagnosis. Confirm with a qualified doctor.
      </p>
    </div>
  );
}
