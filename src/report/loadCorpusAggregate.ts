import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CorpusOrganAggregate } from "./corpusTypes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let cached: CorpusOrganAggregate | null | undefined;

function aggregatePaths(): string[] {
  return [
    path.join(__dirname, "..", "..", "data", "report", "corpus-organ-aggregate.json"),
    path.join(process.cwd(), "data", "report", "corpus-organ-aggregate.json")
  ];
}

export function loadCorpusOrganAggregate(): CorpusOrganAggregate | null {
  if (cached !== undefined) return cached;
  for (const p of aggregatePaths()) {
    try {
      if (!fs.existsSync(p)) continue;
      cached = JSON.parse(fs.readFileSync(p, "utf8")) as CorpusOrganAggregate;
      return cached;
    } catch {
      continue;
    }
  }
  cached = null;
  return null;
}

export function getCorpusAggregateMeta(): {
  loaded: boolean;
  totalReports?: number;
  builtAt?: string;
  sources?: string[];
} {
  const model = loadCorpusOrganAggregate();
  if (!model) return { loaded: false };
  return {
    loaded: true,
    totalReports: model.totalReports,
    builtAt: model.builtAt,
    sources: model.sources
  };
}
