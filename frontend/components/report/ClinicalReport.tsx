"use client";

import { useMemo } from "react";
import type {
  ElementOrganAnalysis,
  ReportAnalysisResult
} from "../../lib/types";
import { ElementFoods } from "./ElementFoods";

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
  result
}: {
  result: ReportAnalysisResult;
  /** kept for callers; the body map is now reached via the overview card */
  onOpenBodyMap?: () => void;
}) {
  const analyses = result.medicalAnalysis ?? [];

  const groups = useMemo(() => groupByOrgan(analyses), [analyses]);
  const abnormalCount = analyses.filter(isAbnormal).length;
  const totalTests = result.labCatalog?.length || analyses.length;
  const conditions = result.detectedDiseases ?? [];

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

      {/* Problems detected — only flagged elements, each with WHY + which SOURCE flags it */}
      {abnormalCount > 0 ? (
        <div className="cr-problems">
          <div className="cr-problems-h">
            ⚠ Problems detected — {abnormalCount} marker{abnormalCount === 1 ? "" : "s"} out of range
          </div>
          {groups
            .filter((g) => g.abnormal > 0)
            .map((g) => (
              <div className="cr-organ" key={g.organName}>
                <div className="cr-organ-head">
                  <span className="cr-organ-dot abn" />
                  <span className="cr-organ-name">{g.organName}</span>
                  <span className="cr-organ-count">{g.abnormal} flagged</span>
                </div>
                {g.rows.filter(isAbnormal).map((a) => {
                  const badge = flagBadge(a);
                  const valueText =
                    a.measuredValue !== undefined
                      ? `${a.measuredValue}${a.measuredUnit ? " " + a.measuredUnit : ""}`
                      : "—";
                  return (
                    <div className="cr-problem" key={`${g.organName}:${a.elementKey}`}>
                      <div className="cr-row abn">
                        <span className="cr-test">{a.elementName}</span>
                        <span className={`cr-val ${valueClass(a)}`}>{valueText}</span>
                        <span className="cr-ref">{a.referenceText || "—"}</span>
                        <span className={`cr-flag ${badge.cls}`}>{badge.label}</span>
                      </div>
                      <div className="cr-detail">
                        <p>
                          <strong>Why it&apos;s a problem:</strong> {a.whatItMeans}
                        </p>
                        {a.howToFix.length > 0 && (
                          <ul className="cr-detail-fixes">
                            {a.howToFix.map((f, i) => (
                              <li key={i}>{f}</li>
                            ))}
                          </ul>
                        )}
                        {a.citations?.[0]?.sourceTitle && (
                          <div className="cr-recognised">🔎 Recognised by: {a.citations[0].sourceTitle}</div>
                        )}
                      </div>
                      <ElementFoods elementKey={a.elementKey} status={a.status} />
                    </div>
                  );
                })}
              </div>
            ))}
        </div>
      ) : (
        <div className="cr-noproblems">
          ✅ No markers out of range — everything looks healthy. Explore your foods, yoga and body map from the cards above.
        </div>
      )}
    </div>
  );
}
