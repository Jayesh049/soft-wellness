import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ReportLexiconModel } from "../training/reportLexiconBuilder.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let cached: ReportLexiconModel | null | undefined;

function lexiconPaths(): string[] {
  return [
    path.join(__dirname, "..", "..", "data", "report", "report-lexicon.json"),
    path.join(process.cwd(), "data", "report", "report-lexicon.json")
  ];
}

export function loadReportLexicon(): ReportLexiconModel | null {
  if (cached !== undefined) return cached;
  for (const p of lexiconPaths()) {
    try {
      if (!fs.existsSync(p)) continue;
      cached = JSON.parse(fs.readFileSync(p, "utf8")) as ReportLexiconModel;
      return cached;
    } catch {
      continue;
    }
  }
  cached = null;
  return cached;
}

/** Normalized test name → element key from PDF-trained lexicon. */
export function getReportLexiconNameMap(): Map<string, string> {
  const model = loadReportLexicon();
  const map = new Map<string, string>();
  if (!model?.entries) return map;
  for (const e of model.entries) {
    map.set(e.testNameNorm, e.elementKey);
  }
  return map;
}

export function getReportLexiconMeta(): {
  loaded: boolean;
  sourcePdf?: string;
  trainedAt?: string;
  matchedRows?: number;
} {
  const model = loadReportLexicon();
  if (!model) return { loaded: false };
  return {
    loaded: true,
    sourcePdf: model.sourcePdf,
    trainedAt: model.trainedAt,
    matchedRows: model.matchedRows
  };
}
