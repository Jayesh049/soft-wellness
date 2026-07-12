/**
 * Ingest lawful de-identified report rows (rows.jsonl) into Postgres.
 * Run after: npm run train:report:download && npm run train:report:corpus
 *
 * Usage: npm run train:report:db
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { prisma, ensurePrismaReady } from "../lib/prisma.js";
import { indexElementsByAlias } from "../report/organPanels.js";
import { matchRowToElement } from "../report/matchLabRowToElement.js";
import { getReportLexiconNameMap } from "../report/reportLexicon.js";
import type { CorpusIndex } from "../report/corpusTypes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..");
const ROW_BATCH = Math.max(500, Number(process.env.REPORT_DB_ROW_BATCH ?? "2000"));
const DOC_BATCH = Math.max(50, Number(process.env.REPORT_DB_DOC_BATCH ?? "500"));

type CorpusRow = {
  document_id: string;
  test_name: string;
  value: number;
  unit?: string;
  loinc?: string;
};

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

function loadCorpusIndex(): CorpusIndex | null {
  const p = path.join(REPO_ROOT, "data", "report", "corpus-index.json");
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as CorpusIndex;
  } catch {
    return null;
  }
}

async function main() {
  const rowsPath =
    process.env.CORPUS_ROWS_PATH ??
    path.join(REPO_ROOT, "data", "report", "corpus", "nidaankosha", "rows.jsonl");
  const metaPath = path.join(path.dirname(rowsPath), "meta.json");

  if (!fs.existsSync(rowsPath)) {
    throw new Error(`Missing ${rowsPath}. Run: npm run train:report:download`);
  }

  const meta = fs.existsSync(metaPath)
    ? (JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        dataset?: string;
        maxReports?: number;
        uniqueDocuments?: number;
        rowsWritten?: number;
      })
    : {};

  const dataset = meta.dataset ?? process.env.CORPUS_HF_DATASET ?? "Yivo/NidaanKosha-100k-V1.0";
  const corpusIndex = loadCorpusIndex();
  const indexByDoc = new Map(
    (corpusIndex?.reports ?? []).map((r) => [r.documentId, r] as const)
  );

  process.stdout.write(`[train:report:db] Reading ${rowsPath}...\n`);
  const rows = await readJsonlRows(rowsPath);
  if (rows.length === 0) throw new Error("No rows to import.");

  await ensurePrismaReady();

  const elementIndex = indexElementsByAlias();
  const lexicon = getReportLexiconNameMap();

  const byDoc = new Map<string, CorpusRow[]>();
  for (const row of rows) {
    const list = byDoc.get(row.document_id) ?? [];
    list.push(row);
    byDoc.set(row.document_id, list);
  }

  process.stdout.write(
    `[train:report:db] Importing ${byDoc.size} documents / ${rows.length} rows into Postgres...\n`
  );

  const old = await prisma.reportCorpusBatch.findMany({
    where: { dataset },
    select: { id: true }
  });
  if (old.length > 0) {
    await prisma.reportCorpusBatch.deleteMany({ where: { id: { in: old.map((b) => b.id) } } });
    process.stdout.write(`[train:report:db] Replaced ${old.length} prior batch(es) for ${dataset}\n`);
  }

  const batch = await prisma.reportCorpusBatch.create({
    data: {
      dataset,
      maxReports: meta.maxReports ?? byDoc.size,
      uniqueDocuments: meta.uniqueDocuments ?? byDoc.size,
      rowsWritten: meta.rowsWritten ?? rows.length
    }
  });

  const docIds = [...byDoc.keys()].sort();
  for (let i = 0; i < docIds.length; i += DOC_BATCH) {
    const slice = docIds.slice(i, i + DOC_BATCH);
    await prisma.reportCorpusDocument.createMany({
      data: slice.map((documentId) => {
        const idx = indexByDoc.get(documentId);
        return {
          documentId,
          batchId: batch.id,
          testCount: idx?.testCount ?? byDoc.get(documentId)!.length,
          organsWithData: idx?.organsWithData ?? []
        };
      })
    });
    process.stdout.write(
      `[train:report:db]   documents ${Math.min(i + DOC_BATCH, docIds.length)}/${docIds.length}\n`
    );
  }

  let rowWritten = 0;
  const rowBuffer: Array<{
    documentId: string;
    testName: string;
    value: number;
    unit: string;
    loinc: string;
    elementKey: string | null;
    organSlug: string | null;
  }> = [];

  const flushRows = async () => {
    if (!rowBuffer.length) return;
    await prisma.reportCorpusRow.createMany({ data: rowBuffer });
    rowWritten += rowBuffer.length;
    rowBuffer.length = 0;
  };

  for (const row of rows) {
    const el = matchRowToElement(row.test_name, elementIndex, row.unit || undefined, lexicon);
    rowBuffer.push({
      documentId: row.document_id,
      testName: row.test_name,
      value: row.value,
      unit: row.unit ?? "",
      loinc: row.loinc ?? "",
      elementKey: el?.key ?? null,
      organSlug: el?.organSlug ?? null
    });
    if (rowBuffer.length >= ROW_BATCH) {
      await flushRows();
      if (rowWritten % (ROW_BATCH * 5) === 0) {
        process.stdout.write(`[train:report:db]   rows ${rowWritten}/${rows.length}\n`);
      }
    }
  }
  await flushRows();
  process.stdout.write(`[train:report:db]   rows ${rowWritten}/${rows.length}\n`);

  const counts = await prisma.reportCorpusDocument.count({
    where: { batchId: batch.id }
  });
  const rowCount = await prisma.reportCorpusRow.count({
    where: { document: { batchId: batch.id } }
  });

  process.stdout.write(
    `[train:report:db] Done — batch ${batch.id}: ${counts} documents, ${rowCount} rows in database.\n`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
