import "./load-env-override.mjs";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { AYURVEDA_SOURCES } from "../src/ayurveda/sources.js";
import { rebuildAyurvedaCorpusForSource } from "../src/ayurveda/ingest.js";
import { fileSourceCount } from "../src/rag/fileCorpusStore.js";
import { prisma, prismaAyu, ayurvedaUsesSeparateDatabase } from "../src/lib/prisma.js";

// Default to local embeddings for bulk indexing (faster + avoids external rate limits).
process.env.RAG_EMBEDDING_PROVIDER =
  process.env.AYURVEDA_EMBEDDING_PROVIDER?.trim() || process.env.RAG_EMBEDDING_PROVIDER || "local";

const label = process.env.AYURVEDA_TRAIN_LABEL?.trim() || "ayurveda-yoga-corpus";
const includeDisabled = (process.env.AYURVEDA_INCLUDE_DISABLED ?? "0") === "1";
const LOCAL_DIR = join(process.cwd(), "data", "ayurveda-books");

function loadLocalText(id: string): string | null {
  const p = join(LOCAL_DIR, `${id}.txt`);
  if (!existsSync(p)) return null;
  const txt = readFileSync(p, "utf-8");
  return txt.length > 2000 ? txt : null;
}

async function main() {
  // Training writes into the file store (DB-independent), so the run-tracking
  // row is best-effort — a suspended/quota'd Neon must not block ingest.
  let run: { id: string } | null = null;
  try {
    run = await prisma.ragTrainingRun.create({
      data: { label, status: "running", metrics: { kind: "ayurveda", includeDisabled } }
    });
  } catch {
    process.stdout.write("[train-ayurveda] warn: could not create run record (DB down) — continuing to file store\n");
  }

  const sources = AYURVEDA_SOURCES.filter((s) => includeDisabled || s.enabledByDefault);
  process.stdout.write(`[train-ayurveda] sources=${sources.length} includeDisabled=${includeDisabled}\n`);
  if (ayurvedaUsesSeparateDatabase()) {
    process.stdout.write("[train-ayurveda] AYURVEDA DB: DATABASE_URL_AYURVEDA (separate Neon)\n");
  } else {
    process.stdout.write("[train-ayurveda] AYURVEDA DB: same as DATABASE_URL (main)\n");
  }

  const results = [];
  let totalChunks = 0;
  let totalFailures = 0;

  // Resume support: sources already indexed (chunks > 0) are skipped unless
  // AYURVEDA_FORCE=1 — a crashed run restarts where it left off instead of
  // re-embedding everything.
  const force = (process.env.AYURVEDA_FORCE ?? "0") === "1";
  let skipped = 0;

  for (const s of sources) {
    const localText = loadLocalText(s.id);
    const tag = localText ? "[local]" : "[fetch]";

    if (!force) {
      // Resume across BOTH stores: Postgres (books trained before the 512MB
      // freeze) and the file store (books trained after).
      const fileCount = fileSourceCount(s.id);
      if (fileCount > 0) {
        skipped++;
        process.stdout.write(
          `[train-ayurveda] skip ${s.id} (already ${fileCount} chunks in file store — AYURVEDA_FORCE=1 to redo)\n`
        );
        continue;
      }
      try {
        const slug = `ayu_src_${s.id}`.replace(/[^a-zA-Z0-9_]+/g, "_");
        const existing = await prismaAyu.question.findUnique({
          where: { slug },
          select: { _count: { select: { chunks: true } } }
        });
        if ((existing?._count?.chunks ?? 0) > 0) {
          skipped++;
          process.stdout.write(
            `[train-ayurveda] skip ${s.id} (already ${existing!._count.chunks} chunks in Postgres — AYURVEDA_FORCE=1 to redo)\n`
          );
          continue;
        }
      } catch {
        // resume check is best-effort — fall through and ingest
      }
    }

    process.stdout.write(`[train-ayurveda] ingest ${s.id} ${tag}\n`);
    try {
      const r = await rebuildAyurvedaCorpusForSource(s, localText ?? undefined);
      results.push(r);
      totalChunks += r.chunksAdded;
      totalFailures += r.failures.length;
      process.stdout.write(
        `[train-ayurveda] done ${s.id}: urlsFetched=${r.urlsFetched} chunksAdded=${r.chunksAdded} failures=${r.failures.length}\n`
      );
      for (const f of r.failures.slice(0, 5)) {
        process.stdout.write(`  - fail ${f.url}: ${f.error}\n`);
      }
    } catch (e: any) {
      // One bad source (or a DB blip that outlived the retries) must not kill
      // the whole run — log it and move to the next book.
      totalFailures++;
      process.stdout.write(
        `[train-ayurveda] source-error ${s.id}: ${e?.message ? String(e.message).slice(0, 200) : String(e)}\n`
      );
    }
  }
  process.stdout.write(`[train-ayurveda] resume-skipped=${skipped}\n`);

  try {
    if (run) await prisma.ragTrainingRun.update({
      where: { id: run.id },
      data: {
        status: totalFailures ? "completed_with_warnings" : "completed",
        finishedAt: new Date(),
        metrics: { kind: "ayurveda", includeDisabled, totalChunks, totalFailures, results }
      }
    });
  } catch {
    // A DB blip at the very end must not turn a finished run into an "error".
    process.stdout.write(`[train-ayurveda] warn: could not record run status (DB unreachable)\n`);
  }

  process.stdout.write(`[train-ayurveda] complete totalChunks=${totalChunks} totalFailures=${totalFailures}\n`);
}

main()
  .catch(async (e) => {
    process.stderr.write(`[train-ayurveda] error: ${e?.message ? String(e.message) : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
