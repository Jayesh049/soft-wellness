/**
 * Line-number provenance for the Postgres-trained books — WITHOUT touching the
 * database (Neon is at its 512MB cap; row updates would copy rows and fail).
 *
 * For every ayu_src_* source with a local book file: recompute chunks with
 * chunkTextWithOffsets, match DB rows by chunkIndex + exact content equality,
 * and write a SIDECAR linemap (data/corpus-index/linemap/{sourceId}.json:
 * chunkIndex → {lineStart, lineEnd, charStart}). Retrieval merges it at read
 * time; file-store books carry offsets natively.
 *
 * Run:  node scripts/run-env-cmd.mjs npx tsx scripts/backfill-chunk-lines.ts
 * Flags: --dry (report only)   --id <sourceId> (one source)
 */
import "./load-env-override.mjs";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AYURVEDA_SOURCES } from "../src/ayurveda/sources.js";
import { chunkTextWithOffsets } from "../src/rag/textChunks.js";
import { writeLinemap, type LineInfo } from "../src/rag/fileCorpusStore.js";
import { prisma } from "../src/lib/prisma.js";

const DRY = process.argv.includes("--dry");
const ONLY = process.argv.find((_, i) => process.argv[i - 1] === "--id");
const LOCAL_DIR = join(process.cwd(), "data", "ayurveda-books");

async function withDbRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [2000, 5000, 10_000, 20_000];
  let lastError: unknown;
  for (const delay of delays) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastError;
}

async function main() {
  let sources = AYURVEDA_SOURCES;
  if (ONLY) sources = sources.filter((s) => s.id === ONLY);

  let mappedTotal = 0;
  let mismatchTotal = 0;
  let skippedSources = 0;

  for (const source of sources) {
    const slug = `ayu_src_${source.id}`.replace(/[^a-zA-Z0-9_]+/g, "_");
    const q = await withDbRetry(() =>
      prisma.question.findUnique({ where: { slug }, select: { id: true } })
    );
    if (!q) continue;

    // Read-only: content + chunkIndex only (embedding column untouched).
    const rows = await withDbRetry(() =>
      prisma.ragChunk.findMany({
        where: { questionId: q.id },
        select: { content: true, meta: true }
      })
    );
    if (!rows.length) continue;

    const localPath = join(LOCAL_DIR, `${source.id}.txt`);
    if (!existsSync(localPath)) {
      console.log(`[backfill] no-local ${source.id} — ${rows.length} chunks from live fetch; skipping`);
      skippedSources++;
      continue;
    }

    const text = readFileSync(localPath, "utf-8");
    const pieces = chunkTextWithOffsets(text, 1400);
    const contentByIndex = new Map<number, string>();
    for (const r of rows) {
      const idx = (r.meta as any)?.chunkIndex;
      if (typeof idx === "number") contentByIndex.set(idx, r.content);
    }

    const map: Record<string, LineInfo> = {};
    let mismatches = 0;
    pieces.forEach((piece, i) => {
      const dbContent = contentByIndex.get(i);
      if (dbContent === undefined) return;
      if (dbContent !== `[${source.title}]\n${piece.text}`) {
        mismatches++;
        return;
      }
      map[String(i)] = { lineStart: piece.lineStart, lineEnd: piece.lineEnd, charStart: piece.charStart };
    });

    const mapped = Object.keys(map).length;
    if (DRY) {
      console.log(`[backfill] DRY ${source.id}: would map ${mapped}/${rows.length}, mismatches=${mismatches}`);
    } else {
      writeLinemap(source.id, map);
      console.log(`[backfill] linemap ${source.id}: mapped=${mapped}/${rows.length} mismatches=${mismatches}`);
    }
    mappedTotal += mapped;
    mismatchTotal += mismatches;
  }

  console.log(`[backfill] complete mapped=${mappedTotal} mismatches=${mismatchTotal} liveFetchSkipped=${skippedSources}`);
}

main()
  .catch((e) => {
    console.error("[backfill] error:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect().catch(() => {}));
