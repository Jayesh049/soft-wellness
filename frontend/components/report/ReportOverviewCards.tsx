"use client";

/**
 * The report's 4-section overview — Body Health Map · Foods · Yoga · Element
 * Details. Shown to the right of the PDF-input box once a report is analyzed.
 * Self-computes live stats from the analyzed result.
 */
import { useMemo } from "react";
import type { ReportAnalysisResult, ElementOrganAnalysis } from "../../lib/types";
import { nutritionForReport } from "../../lib/nutrition-kb";

function isAbnormal(a: ElementOrganAnalysis): boolean {
  return a.flag === "H" || a.flag === "L" || a.status === "low" || a.status === "high" || a.status === "abnormal";
}

type Card = { href: string; emoji: string; title: string; sub: string; feat?: boolean };

export function ReportOverviewCards({ result }: { result: ReportAnalysisResult }) {
  const cards = useMemo<Card[]>(() => {
    const analyses = result.medicalAnalysis ?? [];
    const abnormal = analyses.filter(isAbnormal).length;
    const totalTests = result.labCatalog?.length || analyses.length;
    const orgWith = result.organReport?.organsWithData ?? 0;
    const orgFlag = (result.organReport?.organs ?? []).filter(
      (o) => o.hasData && (o.overallStatus === "high" || o.overallStatus === "low")
    ).length;
    const food = nutritionForReport(result.organReport, result.detectedDiseases);
    const foodPlans = food.byDisease.length + food.byOrgan.length;
    const yogaPlans = Math.max((result.detectedDiseases ?? []).length, 1);
    const pl = (n: number) => (n === 1 ? "" : "s");
    return [
      { href: "/report/organs", emoji: "🧬", title: "Body Health Map", sub: `${orgWith} organ system${pl(orgWith)} · ${orgFlag} flagged`, feat: true },
      { href: "/care/foods", emoji: "🥗", title: "Foods & Nutrition", sub: `${foodPlans} personalised plan${pl(foodPlans)}` },
      { href: "/care/yoga", emoji: "🧘", title: "Yoga & Exercises", sub: `${yogaPlans} practice plan${pl(yogaPlans)}` },
      { href: "/care/elements", emoji: "🔬", title: "Element Details", sub: `${totalTests} value${pl(totalTests)} · ${abnormal} flagged` }
    ];
  }, [result]);

  return (
    <div className="report-overview">
      <div className="cr-overview-h">Your report — explore in detail</div>
      <div className="cr-ov-panel">
        {cards.map((c) => (
          <a key={c.href} href={c.href} className={`cr-ov-card${c.feat ? " feat" : ""}`}>
            <span className="cr-ov-emoji">{c.emoji}</span>
            <span className="cr-ov-tx">
              <span className="cr-ov-title">{c.title}</span>
              <span className="cr-ov-sub">{c.sub}</span>
            </span>
            <span className="cr-ov-arrow" aria-hidden>→</span>
          </a>
        ))}
      </div>
    </div>
  );
}
