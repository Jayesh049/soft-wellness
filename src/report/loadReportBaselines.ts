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
    };
  };
  gate?: {
    holdout100PercentExtractionAndFlags?: Record<string, { extractionOk?: boolean; flagsOk?: boolean; mappingOk?: boolean }>;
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
  const blood = h.domains.blood;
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
