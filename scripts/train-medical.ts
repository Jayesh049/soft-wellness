/**
 * Medical MBBS Corpus Training Script
 *
 * Downloads (if needed) and indexes all public-domain MBBS textbooks into
 * the vector database for RAG-powered report analysis.
 *
 * Run:
 *   npm run db:train-medical
 *
 * Options (via env):
 *   MEDICAL_INCLUDE_DISABLED=1   Include optional books too
 *   MEDICAL_MAX_CHUNKS_PER_SOURCE=500   Limit chunks per book (default 1000)
 *   MEDICAL_EMBEDDING_PROVIDER=local    Use local Xenova embeddings (default)
 *   MEDICAL_BOOK_ID=grays_anatomy_1918  Train only one specific book
 *   MEDICAL_CATEGORY=anatomy            Train only books of one category
 */

import "./load-env-override.mjs";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MEDICAL_SOURCES, getEnabledMedicalSources } from "../src/medical/sources.js";
import { rebuildMedicalCorpusForSource } from "../src/medical/ingest.js";
import { prisma } from "../src/lib/prisma.js";
import type { MedicalSource } from "../src/medical/sources.js";

const BOOKS_DIR = join(process.cwd(), "data", "medical-books");

// Default to local embeddings for bulk indexing (no API needed).
process.env.RAG_EMBEDDING_PROVIDER =
  process.env.MEDICAL_EMBEDDING_PROVIDER?.trim() || process.env.RAG_EMBEDDING_PROVIDER || "local";

const label = process.env.MEDICAL_TRAIN_LABEL?.trim() || "mbbs-medical-corpus";
const includeDisabled = (process.env.MEDICAL_INCLUDE_DISABLED ?? "0") === "1";
const onlyId = process.env.MEDICAL_BOOK_ID?.trim();
const onlyCategory = process.env.MEDICAL_CATEGORY?.trim();

const BOLD = "\x1b[1m";
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";
const CYAN = "\x1b[36m";

function log(msg: string) { process.stdout.write(msg + "\n"); }

function fmt(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)}MB`;
}

function localBookPath(source: MedicalSource): string {
  return join(BOOKS_DIR, `${source.id}.txt`);
}

function isLocallyAvailable(source: MedicalSource): boolean {
  const p = localBookPath(source);
  return existsSync(p) && readFileSync(p).length > 1000;
}

/**
 * Ingest a source — uses local file if available, otherwise fetches from URL.
 */
async function ingestSource(source: MedicalSource): Promise<{
  chunksAdded: number;
  sourceUsed: "local" | "url";
  failures: Array<{ url: string; error: string }>;
}> {
  const localPath = localBookPath(source);

  if (isLocallyAvailable(source)) {
    // Use pre-downloaded file — faster and no network request
    const text = readFileSync(localPath, "utf-8");
    // Call ingest with URL overridden to a file:// reference
    const fileSource: MedicalSource = {
      ...source,
      urls: [`file://${localPath}`]
    };
    const result = await rebuildMedicalCorpusForSource(fileSource, text);
    return { ...result, sourceUsed: "local" };
  } else {
    // Fetch from archive.org
    const result = await rebuildMedicalCorpusForSource(source);
    return { ...result, sourceUsed: "url" };
  }
}

async function main() {
  let sources = includeDisabled ? MEDICAL_SOURCES : getEnabledMedicalSources();

  if (onlyId) {
    sources = sources.filter(s => s.id === onlyId);
    if (sources.length === 0) {
      log(`${RED}Book not found: MEDICAL_BOOK_ID="${onlyId}"${RESET}`);
      process.exit(1);
    }
  }

  if (onlyCategory) {
    sources = sources.filter(s => s.category === onlyCategory);
    if (sources.length === 0) {
      log(`${RED}No books for category: MEDICAL_CATEGORY="${onlyCategory}"${RESET}`);
      process.exit(1);
    }
  }

  const localCount = sources.filter(isLocallyAvailable).length;

  log(`\n${"═".repeat(64)}`);
  log(`  ${BOLD}Medical MBBS Corpus Training${RESET}`);
  log(`${"═".repeat(64)}`);
  log(`  Books to train   : ${BOLD}${sources.length}${RESET}`);
  log(`  Pre-downloaded   : ${GREEN}${localCount}${RESET} (will use local files)`);
  log(`  Will fetch live  : ${YELLOW}${sources.length - localCount}${RESET} (archive.org)`);
  log(`  Embedding engine : ${CYAN}${process.env.RAG_EMBEDDING_PROVIDER || "local"}${RESET}`);
  log(`  Label            : ${DIM}${label}${RESET}`);
  log(`${"═".repeat(64)}\n`);

  if (sources.length - localCount > 0) {
    log(`${YELLOW}Tip:${RESET} Run download script first for faster training:`);
    log(`  npx tsx scripts/download-medical-books.ts\n`);
  }

  const run = await prisma.ragTrainingRun.create({
    data: {
      label,
      status: "running",
      metrics: {
        kind: "medical",
        includeDisabled,
        totalSources: sources.length,
        localSources: localCount
      }
    }
  });

  const results = [];
  let totalChunks = 0;
  let totalFailures = 0;
  // Resume: skip sources that already have chunks unless MEDICAL_FORCE=1
  const force = (process.env.MEDICAL_FORCE ?? "0") === "1";
  let skipped = 0;

  for (let i = 0; i < sources.length; i++) {
    const s = sources[i]!;
    const local = isLocallyAvailable(s);
    const sourceTag = local ? `${GREEN}[local]${RESET}` : `${YELLOW}[fetch]${RESET}`;

    if (!force) {
      try {
        const slug = `med_src_${s.id}`.replace(/[^a-zA-Z0-9_]+/g, "_");
        const existing = await prisma.question.findUnique({
          where: { slug },
          select: { _count: { select: { chunks: true } } },
        });
        if ((existing?._count?.chunks ?? 0) > 0) {
          skipped++;
          log(
            `[${i + 1}/${sources.length}] ${BOLD}${s.id}${RESET} ${DIM}skip (already ${existing!._count.chunks} chunks — MEDICAL_FORCE=1 to redo)${RESET}`
          );
          log("");
          continue;
        }
      } catch {
        /* best-effort resume */
      }
    }

    log(`[${i + 1}/${sources.length}] ${BOLD}${s.id}${RESET} ${sourceTag}`);
    log(`  ${DIM}${s.title.slice(0, 70)} (${s.category})${RESET}`);

    const r = await ingestSource(s);
    results.push({ ...r, sourceId: s.id });
    totalChunks += r.chunksAdded;
    totalFailures += r.failures.length;

    const statusColor = r.chunksAdded > 0 ? GREEN : (r.failures.length > 0 ? RED : YELLOW);
    log(`  ${statusColor}chunks=${r.chunksAdded}${RESET} source=${r.sourceUsed} failures=${r.failures.length}`);

    for (const f of r.failures.slice(0, 2)) {
      log(`  ${RED}✗${RESET} ${f.url.slice(0, 60)}: ${f.error}`);
    }
    log("");
  }

  await prisma.ragTrainingRun.update({
    where: { id: run.id },
    data: {
      status: totalFailures === sources.length ? "completed_with_warnings" : "completed",
      finishedAt: new Date(),
      metrics: {
        kind: "medical",
        includeDisabled,
        totalSources: sources.length,
        localSources: localCount,
        totalChunks,
        totalFailures,
        results
      }
    }
  });

  log(`${"═".repeat(64)}`);
  log(`  ${BOLD}TRAINING COMPLETE${RESET}`);
  log(`${"═".repeat(64)}`);
  log(`  ${GREEN}Total chunks indexed : ${totalChunks}${RESET}`);
  log(`  Books trained        : ${sources.length - skipped}`);
  if (skipped > 0) {
    log(`  ${DIM}Skipped (already in DB): ${skipped}${RESET}`);
  }
  if (totalFailures > 0) {
    log(`  ${RED}Failures             : ${totalFailures}${RESET}`);
  }

  if (totalChunks > 0) {
    log(`\n  ${GREEN}✓ Medical MBBS corpus is ready!${RESET}`);
    log(`  Restart the server to enable AI-powered lab report analysis`);
    log(`  with organ explanations + textbook citations.\n`);
  } else {
    log(`\n  ${RED}✗ No chunks indexed. Check network or run the download script first.${RESET}\n`);
  }
  log(`${"═".repeat(64)}\n`);
}

main()
  .catch(async (e) => {
    log(`${RED}[train-medical] error: ${e?.message ?? String(e)}${RESET}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
