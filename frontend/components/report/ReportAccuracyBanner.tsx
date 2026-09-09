"use client";

import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api-base";

type DomainRow = {
  domain: string;
  extractionPct: string;
  flagsPct: string;
  mappingPct: string | null;
};

type BaselinesResponse = {
  summary?: string;
  detail?: {
    domains?: DomainRow[];
    headerSexPct?: string | null;
    gatePass?: boolean | null;
  };
  baselines?: {
    generatedAt?: string;
    corpusMeta?: { count?: number; holdoutFrac?: number };
    metrics?: {
      holdout?: {
        domains?: Record<string, { extraction?: { pct?: string }; flagAccuracy?: { pct?: string } }>;
        bloodDisease?: { precisionPct?: number | null; recallPct?: number | null };
      };
    };
  };
};

export function ReportAccuracyBanner() {
  const [data, setData] = useState<BaselinesResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(apiUrl("/api/report/accuracy/baselines"))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled && j) setData(j as BaselinesResponse);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data?.summary) return null;

  const hold = data.baselines?.metrics?.holdout;
  const disease = hold?.bloodDisease;

  return (
    <div
      className="report-accuracy-banner"
      style={{
        fontSize: 11,
        lineHeight: 1.45,
        color: "var(--txt2)",
        background: "color-mix(in srgb, var(--accent) 8%, transparent)",
        border: "1px solid color-mix(in srgb, var(--accent) 25%, transparent)",
        borderRadius: 8,
        padding: "8px 12px",
        marginBottom: 12
      }}
      title="Measured on synthetic labeled gold corpus (holdout fold). Not a claim for arbitrary unknown PDFs."
    >
      <strong style={{ color: "var(--txt1)", fontWeight: 600 }}>Reading accuracy (labeled gold):</strong>{" "}
      {data.summary}
      {disease?.precisionPct != null ? (
        <span style={{ display: "block", marginTop: 4, opacity: 0.9 }}>
          Disease inference is reported separately (precision/recall), not lumped into extraction/flags.
        </span>
      ) : null}
    </div>
  );
}
