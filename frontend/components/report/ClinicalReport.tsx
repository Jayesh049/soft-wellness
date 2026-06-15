"use client";

import { Fragment, useMemo, useState } from "react";
import type {
  ElementOrganAnalysis,
  ReportAnalysisResult
} from "../../lib/types";

/* ── helpers ──────────────────────────────────────────────────────────── */

function isAbnormal(a: ElementOrganAnalysis): boolean {
  return (
    a.flag === "H" ||
    a.flag === "L" ||
    a.status === "low" ||
    a.status === "high" ||
    a.status === "abnormal"
  );
}

function valueClass(a: ElementOrganAnalysis): string {
  if (a.flag === "H" || a.status === "high") return "h";
  if (a.flag === "L" || a.status === "low") return "l";
  return "";
}

function flagBadge(a: ElementOrganAnalysis): { cls: string; label: string } {
  if (a.flag === "H" || a.status === "high") return { cls: "h", label: "H" };
  if (a.flag === "L" || a.status === "low") return { cls: "l", label: "L" };
  if (a.status === "abnormal") return { cls: "h", label: "!" };
  return { cls: "ok", label: "✓" };
}

function condClass(level?: "low" | "medium" | "high"): string {
  if (level === "high") return "r-high";
  if (level === "medium") return "r-med";
  return "r-low";
}

type OrganGroup = { organName: string; rows: ElementOrganAnalysis[]; abnormal: number };

function groupByOrgan(analyses: ElementOrganAnalysis[]): OrganGroup[] {
  const map = new Map<string, ElementOrganAnalysis[]>();
  for (const a of analyses) {
    const k = a.organName || "Other";
    (map.get(k) ?? map.set(k, []).get(k)!).push(a);
  }
  const groups: OrganGroup[] = [];
  for (const [organName, rows] of map) {
    rows.sort((x, y) => Number(isAbnormal(y)) - Number(isAbnormal(x)));
    groups.push({ organName, rows, abnormal: rows.filter(isAbnormal).length });
  }
  // Organs with abnormal values first.
  groups.sort((a, b) => Number(b.abnormal > 0) - Number(a.abnormal > 0));
  return groups;
}

/* ── component ────────────────────────────────────────────────────────── */

export function ClinicalReport({
  result,
  onOpenBodyMap
}: {
  result: ReportAnalysisResult;
  onOpenBodyMap?: () => void;
}) {
  const analyses = result.medicalAnalysis ?? [];
  const [open, setOpen] = useState<string | null>(null);

  const groups = useMemo(() => groupByOrgan(analyses), [analyses]);
  const abnormalCount = analyses.filter(isAbnormal).length;
  const totalTests = result.labCatalog?.length || analyses.length;
  const conditions = result.detectedDiseases ?? [];
  const otherRows = (result.labCatalog ?? []).filter((r) => !r.elementKey);
  const canOpenBodyMap = Boolean(result.organReport?.organs?.length) && Boolean(onOpenBodyMap);

  const yoga = result.yogaRecommendation;
  const exercises = result.carePlan?.exercises ?? [];
  const hasCare = exercises.length > 0 || (yoga?.asanas?.length ?? 0) > 0 || (yoga?.pranayama?.length ?? 0) > 0;

  if (analyses.length === 0 && conditions.length === 0) return null;

  return (
    <div className="cr">
      {/* Summary */}
      <div className="cr-summary">
        <div className="cr-sum-top">
          <div className="cr-counts">
            <div className="cr-count">
              <b>{totalTests}</b>
              <span>tests read</span>
            </div>
            <div className={`cr-count ${abnormalCount > 0 ? "abn" : "ok"}`}>
              <b>{abnormalCount}</b>
              <span>out of range</span>
            </div>
          </div>
          <span className="cr-method">⚙ reference-range + rules</span>
        </div>

        {conditions.length > 0 && (
          <>
            <div className="cr-cond-label">Likely conditions (educational)</div>
            <div className="cr-conditions">
              {conditions.map((c) => (
                <span key={c.slug} className={`cr-cond ${condClass(c.riskLevel)}`}>
                  {c.name}
                  <i>{Math.round(c.score * 100)}%</i>
                </span>
              ))}
            </div>
          </>
        )}

        <div className="cr-disclaimer">
          <span aria-hidden>ⓘ</span>
          <span>
            Values are flagged against reference ranges (your report&apos;s printed range when present,
            else standard clinical ranges). Flags are educational signals, not a diagnosis — review with a doctor.
          </span>
        </div>
      </div>

      {/* Results grouped by organ */}
      {groups.map((g) => (
        <div className="cr-organ" key={g.organName}>
          <div className="cr-organ-head">
            <span className={`cr-organ-dot ${g.abnormal > 0 ? "abn" : ""}`} />
            <span className="cr-organ-name">{g.organName}</span>
            <span className="cr-organ-count">
              {g.abnormal > 0 ? `${g.abnormal} of ${g.rows.length} flagged` : `${g.rows.length} normal`}
            </span>
          </div>
          <div className="cr-thead">
            <span>Test</span>
            <span style={{ textAlign: "right" }}>Value</span>
            <span style={{ textAlign: "right" }}>Reference</span>
            <span style={{ textAlign: "right" }}>Flag</span>
          </div>
          {g.rows.map((a) => {
            const badge = flagBadge(a);
            const id = `${g.organName}:${a.elementKey}`;
            const expanded = open === id;
            const valueText =
              a.measuredValue !== undefined
                ? `${a.measuredValue}${a.measuredUnit ? " " + a.measuredUnit : ""}`
                : "—";
            return (
              <Fragment key={id}>
                <button
                  type="button"
                  className={`cr-row ${isAbnormal(a) ? "abn" : ""}`}
                  aria-expanded={expanded}
                  onClick={() => setOpen(expanded ? null : id)}
                >
                  <span className="cr-test">{a.elementName}</span>
                  <span className={`cr-val ${valueClass(a)}`}>{valueText}</span>
                  <span className="cr-ref">{a.referenceText || "—"}</span>
                  <span className={`cr-flag ${badge.cls}`}>{badge.label}</span>
                </button>
                {expanded && (
                  <div className="cr-detail">
                    <p>{a.whatItMeans}</p>
                    {a.howToFix.length > 0 && (
                      <ul className="cr-detail-fixes">
                        {a.howToFix.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    )}
                    {a.citations?.[0]?.sourceTitle && (
                      <div className="cr-detail-src">Source: {a.citations[0].sourceTitle}</div>
                    )}
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      ))}

      {/* Other parsed values that don't map to a known marker */}
      {otherRows.length > 0 && (
        <details className="cr-fold">
          <summary>Other parsed values ({otherRows.length})</summary>
          <div className="cr-fold-body">
            {otherRows.map((r, i) => (
              <div className="cr-other-row" key={`${r.testName}-${i}`}>
                <span>{r.testName}</span>
                <span>
                  {r.valueRaw}
                  {r.unit ? ` ${r.unit}` : ""}
                  {r.refText ? ` · ref ${r.refText}` : ""}
                  {r.printedFlag ? ` (${r.printedFlag})` : ""}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Care guidance (collapsible) */}
      {hasCare && (
        <details className="cr-fold">
          <summary>🌿 Care guidance &amp; yoga</summary>
          <div className="cr-fold-body">
            {exercises.length > 0 && (
              <>
                <div className="cr-care-h">Lifestyle</div>
                <div className="cr-chiprow">
                  {exercises.slice(0, 8).map((e, i) => (
                    <span className="cr-chip" key={i}>
                      {e.name}
                    </span>
                  ))}
                </div>
              </>
            )}
            {yoga && (yoga.asanas?.length > 0 || yoga.pranayama?.length > 0) && (
              <>
                <div className="cr-care-h">Yoga &amp; pranayama{yoga.diseaseName ? ` · ${yoga.diseaseName}` : ""}</div>
                <div className="cr-chiprow">
                  {[...(yoga.asanas ?? []), ...(yoga.pranayama ?? [])].slice(0, 10).map((p, i) => (
                    <span className="cr-chip" key={i}>
                      {p.name}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        </details>
      )}

      {/* Body map CTA */}
      {canOpenBodyMap && (
        <div className="oh-report-cta">
          <div>
            <div className="oh-cta-title">Body Health Map</div>
            <p className="oh-cta-sub">See every organ — click an organ for its values and what each marker means.</p>
          </div>
          <button type="button" className="btn btn-p" onClick={onOpenBodyMap}>
            Open Body Map →
          </button>
        </div>
      )}
    </div>
  );
}
