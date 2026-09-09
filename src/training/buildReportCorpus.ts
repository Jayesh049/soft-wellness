/**
 * Build corpus-index.json and corpus-organ-aggregate.json from downloaded rows.
 * Usage: npm run train:report:corpus
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { ORGAN_PANELS, indexElementsByAlias } from "../report/organPanels.js";
import { matchRowToElement } from "../report/matchLabRowToElement.js";
import { getReportLexiconNameMap } from "../report/reportLexicon.js";
import type {
  CorpusElementStats,
  CorpusIndex,
  CorpusOrganAggregate,
  CorpusOrganAggregateEntry,
  CorpusReportIndexEntry,
  CorpusUnmappedTest
} from "../report/corpusTypes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..");

type CorpusRow = {
  document_id: string;
  test_name: string;
  value: number;
  unit?: string;
  loinc?: string;
};

function classify(value: number, low?: number, high?: number): "low" | "normal" | "high" {
  if (low !== undefined && value < low) return "low";
  if (high !== undefined && value > high) return "high";
  return "normal";
}

async function readJsonlRows(filePath: string): Promise<CorpusRow[]> {
  if (!fs.existsSync(filePath)) return [];
  const rows: CorpusRow[] = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: "utf8" }),
    crlfDelay: Infinity
  });
  for await (const line of rl) {
    const t = line.trim();
    if (!t) continue;
    try {
      const o = JSON.parse(t) as CorpusRow;
      if (o.document_id && o.test_name && Number.isFinite(o.value)) rows.push(o);
    } catch {
      /* skip */
    }
  }
  return rows;
}

export async function buildReportCorpusFromRows(
  rows: CorpusRow[],
  sources: string[]
): Promise<{ index: CorpusIndex; aggregate: CorpusOrganAggregate }> {
  const index = indexElementsByAlias();
  const lexicon = getReportLexiconNameMap();
  const builtAt = new Date().toISOString();

  const byDoc = new Map<string, CorpusRow[]>();
  for (const row of rows) {
    const list = byDoc.get(row.document_id) ?? [];
    list.push(row);
    byDoc.set(row.document_id, list);
  }

  type ElementAcc = {
    elementKey: string;
    name: string;
    unit: string;
    normalLow?: number;
    normalHigh?: number;
    reports: Set<string>;
    values: number[];
    low: number;
    high: number;
    normal: number;
  };

  const organAcc = new Map<string, Map<string, ElementAcc>>();
  const unmappedByOrgan = new Map<string, Map<string, number>>();

  for (const panel of ORGAN_PANELS) {
    organAcc.set(panel.organSlug, new Map());
    unmappedByOrgan.set(panel.organSlug, new Map());
  }

  const reportIndex: CorpusReportIndexEntry[] = [];

  for (const [documentId, docRows] of byDoc) {
    const organsHit = new Set<string>();

    for (const row of docRows) {
      const el = matchRowToElement(row.test_name, index, row.unit || undefined, lexicon);
      if (!el) continue;

      organsHit.add(el.organSlug);
      const organMap = organAcc.get(el.organSlug)!;
      let acc = organMap.get(el.key);
      if (!acc) {
        acc = {
          elementKey: el.key,
          name: el.name,
          unit: el.unit,
          normalLow: el.normalLow,
          normalHigh: el.normalHigh,
          reports: new Set(),
          values: [],
          low: 0,
          high: 0,
          normal: 0
        };
        organMap.set(el.key, acc);
      }
      acc.reports.add(documentId);
      acc.values.push(row.value);
      const st = classify(row.value, el.normalLow, el.normalHigh);
      if (st === "low") acc.low += 1;
      else if (st === "high") acc.high += 1;
      else acc.normal += 1;
    }

    reportIndex.push({
      documentId,
      testCount: docRows.length,
      organsWithData: [...organsHit]
    });
  }

  const organs: CorpusOrganAggregateEntry[] = ORGAN_PANELS.map((panel) => {
    const organMap = organAcc.get(panel.organSlug)!;
    const elements: CorpusElementStats[] = [];

    for (const acc of organMap.values()) {
      const n = acc.values.length;
      if (n === 0) continue;
      const sum = acc.values.reduce((a, b) => a + b, 0);
      elements.push({
        elementKey: acc.elementKey,
        name: acc.name,
        unit: acc.unit,
        reportCount: acc.reports.size,
        valueCount: n,
        avg: Math.round((sum / n) * 100) / 100,
        min: Math.min(...acc.values),
        max: Math.max(...acc.values),
        pctLow: Math.round((acc.low / n) * 1000) / 10,
        pctHigh: Math.round((acc.high / n) * 1000) / 10,
        pctNormal: Math.round((acc.normal / n) * 1000) / 10
      });
    }

    elements.sort((a, b) => b.reportCount - a.reportCount);

    const reportCount = new Set(
      reportIndex.filter((r) => r.organsWithData.includes(panel.organSlug)).map((r) => r.documentId)
    ).size;

    return {
      organSlug: panel.organSlug,
      organName: panel.organName,
      reportCount,
      elements,
      topUnmappedTests: [] as CorpusUnmappedTest[]
    };
  });

  const corpusIndex: CorpusIndex = {
    version: 1,
    builtAt,
    sources,
    reports: reportIndex.sort((a, b) => a.documentId.localeCompare(b.documentId))
  };

  const aggregate: CorpusOrganAggregate = {
    version: 1,
    builtAt,
    sources,
    totalReports: byDoc.size,
    totalRows: rows.length,
    organs
  };

  return { index: corpusIndex, aggregate };
}

async function main() {
  const rowsPath =
    process.env.CORPUS_ROWS_PATH ??
    path.join(REPO_ROOT, "data", "report", "corpus", "nidaankosha", "rows.jsonl");

  const rows = await readJsonlRows(rowsPath);
  const metaPath = path.join(path.dirname(rowsPath), "meta.json");
  let sources = ["Yivo/NidaanKosha-100k-V1.0"];
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { dataset?: string };
      if (meta.dataset) sources = [meta.dataset];
    } catch {
      /* ignore */
    }
  }

  if (rows.length === 0) {
    throw new Error(
      `No corpus rows at ${rowsPath}. Run: npm run train:report:download (requires pip install datasets)`
    );
  }

  const { index, aggregate } = await buildReportCorpusFromRows(rows, sources);
  const outDir = path.join(REPO_ROOT, "data", "report");
  await fs.promises.mkdir(outDir, { recursive: true });

  const indexPath = path.join(outDir, "corpus-index.json");
  const aggPath = path.join(outDir, "corpus-organ-aggregate.json");

  await fs.promises.writeFile(indexPath, JSON.stringify(index, null, 2), "utf8");
  await fs.promises.writeFile(aggPath, JSON.stringify(aggregate, null, 2), "utf8");

  process.stdout.write(`Wrote ${indexPath} (${index.reports.length} reports)\n`);
  process.stdout.write(`Wrote ${aggPath}\n`);
  for (const o of aggregate.organs.filter((x) => x.reportCount > 0)) {
    process.stdout.write(
      `  ${o.organSlug}: ${o.reportCount} reports, ${o.elements.length} element types\n`
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
