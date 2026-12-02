"use client";

import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api-base";

type Tally = { ok?: number; total?: number; pct?: string };

type BaselinesResponse = {
  summary?: string;
  /** null until the corpus has been scored (npm run report:score). */
  baselines?: null | {
    generatedAt?: string;
    corpusMeta?: { count?: number; holdoutFrac?: number };
    metrics?: {
      holdout?: {
        domains?: Record<string, { extraction?: Tally; flagAccuracy?: Tally }>;
      };
    };
  };
};

/** Whole-number percent of ok over total across every report type, or null when nothing was counted. */
function percent(tallies: (Tally | undefined)[]): number | null {
  let ok = 0;
  let total = 0;
  for (const t of tallies) {
    if (typeof t?.ok === "number" && typeof t.total === "number") {
      ok += t.ok;
      total += t.total;
    }
  }
  return total > 0 ? Math.floor((ok / total) * 1000) / 10 : null;
}

/**
 * One plain line on how well test reports are read, measured on the reports
 * kept aside for testing, with its limit said in the same place: they are
 * sample reports written for testing, not every lab's layout.
 */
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

  const domains = Object.values(data?.baselines?.metrics?.holdout?.domains ?? {});
  const read = percent(domains.map((d) => d.extraction));
  const flagged = percent(domains.map((d) => d.flagAccuracy));
  if (read === null || flagged === null) return null;

  const meta = data?.baselines?.corpusMeta;
  const tested = meta?.count && meta.holdoutFrac ? Math.round(meta.count * meta.holdoutFrac) : null;

  return (
    <div className="report-accuracy-banner ds-callout ds-callout--info">
      <div>
        <strong>How accurately we read test reports:</strong> on {tested ? `${tested.toLocaleString()} ` : ""}sample reports kept
        aside for testing, {read}% of results were read and {flagged}% were marked high, low or in range as expected. These are
        reports we wrote with known answers, not every lab&apos;s layout, so check important values against your paper report.
      </div>
    </div>
  );
}
