import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export type ReportAccuracyBaselines = {
  generatedAt: string;
  corpusMeta?: { count?: number; holdoutFrac?: number };
  metrics?: {
    holdout?: {
      domains?: Record<
        string,
        {
          extraction?: { pct?: string };
          flagAccuracy?: { pct?: string };
          elementRecognition?: { pct?: string } | null;
        }
      >;
      bloodDisease?: {
        precisionPct?: number | null;
        recallPct?: number | null;
      };
      headerParse?: {
        cases?: number;
        sex?: { pct?: string };
        age?: { pct?: string };
      };
    };
  };
  gate?: {
    enabled?: boolean;
    pass?: boolean;
    checks?: { name: string; measured: number; required: number; pass: boolean }[];
  };
};

const BASELINES_PATH = join(process.cwd(), "data", "report-corpus", "baselines.json");

export function loadReportAccuracyBaselines(): ReportAccuracyBaselines | null {
  if (!existsSync(BASELINES_PATH)) return null;
  try {
    return JSON.parse(readFileSync(BASELINES_PATH, "utf8")) as ReportAccuracyBaselines;
  } catch {
    return null;
  }
}

export function reportAccuracySummary(b: ReportAccuracyBaselines | null): string | null {
  if (!b?.metrics?.holdout?.domains) return null;
  const h = b.metrics.holdout;
  const blood = h.domains?.blood;
  const n = b.corpusMeta?.count;
  const date = b.generatedAt?.slice(0, 10);
  const extraction = blood?.extraction?.pct ?? "—";
  const flags = blood?.flagAccuracy?.pct ?? "—";
  const diseaseP = h.bloodDisease?.precisionPct;
  const diseaseR = h.bloodDisease?.recallPct;
  const disease =
    diseaseP != null && diseaseR != null
      ? ` Disease inference (separate): P ${diseaseP}% / R ${diseaseR}%.`
      : "";
  return `Labeled eval corpus${n ? ` (N=${n})` : ""}${date ? `, ${date}` : ""}: holdout extraction ${extraction}, flags ${flags}.${disease}`;
}

export type ReportAccuracyDomainRow = {
  domain: string;
  extractionPct: string;
  flagsPct: string;
  mappingPct: string | null;
};

/**
 * Every measured holdout figure, so the UI can render what the harness actually
 * produced instead of a number written into a component by hand.
 */
export function reportAccuracyDetail(b: ReportAccuracyBaselines | null): {
  domains: ReportAccuracyDomainRow[];
  headerSexPct: string | null;
  gatePass: boolean | null;
} | null {
  const h = b?.metrics?.holdout;
  if (!h?.domains) return null;
  const domains: ReportAccuracyDomainRow[] = Object.entries(h.domains).map(([domain, d]) => ({
    domain,
    extractionPct: d?.extraction?.pct ?? "—",
    flagsPct: d?.flagAccuracy?.pct ?? "—",
    mappingPct: d?.elementRecognition?.pct ?? null
  }));
  return {
    domains,
    headerSexPct: h.headerParse?.sex?.pct ?? null,
    gatePass: b?.gate?.pass ?? null
  };
}
