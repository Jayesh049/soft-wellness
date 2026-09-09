/**
 * File-based corpus store — the storage layer for books trained AFTER the
 * Postgres 512MB limit was reached (user decision: PG stays frozen as-is,
 * nothing deleted; new books live here and sync to S3).
 *
 * Layout (per source) under data/corpus-index/ayurveda/:
 *   {sourceId}.jsonl     — one JSON line per chunk: { content, meta }
 *   {sourceId}.emb.bin   — Float32 embeddings, dims × count, chunk order
 *   {sourceId}.info.json — { sourceId, title, count, dims }
 *
 * Retrieval loads sources lazily into an in-memory cache and scans with the
 * same cosine similarity as the Postgres path — results from both stores are
 * merged by the callers.
 */
import fs from "node:fs";
import path from "node:path";
import { cosineSimilarity } from "./similarity.js";

const ROOT = path.join(process.cwd(), "data", "corpus-index", "ayurveda");
const LINEMAP_DIR = path.join(process.cwd(), "data", "corpus-index", "linemap");

export type FileCorpusHit = {
  content: string;
  meta: Record<string, unknown>;
  score: number;
};

type LoadedSource = {
  sourceId: string;
  chunks: Array<{ content: string; meta: Record<string, unknown> }>;
  embeddings: Float32Array;
  dims: number;
};

const cache = new Map<string, LoadedSource>();

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function infoPath(id: string) {
  return path.join(ROOT, `${id}.info.json`);
}

/** Chunk count for a source in the file store (0 when absent). */
export function fileSourceCount(sourceId: string): number {
  try {
    if (!fs.existsSync(infoPath(sourceId))) return 0;
    const info = JSON.parse(fs.readFileSync(infoPath(sourceId), "utf-8")) as { count?: number };
    return info.count ?? 0;
  } catch {
    return 0;
  }
}

/** All sources present in the file store with their chunk counts. */
export function listFileSources(): Array<{ sourceId: string; count: number }> {
  try {
    if (!fs.existsSync(ROOT)) return [];
    return fs
      .readdirSync(ROOT)
      .filter((f) => f.endsWith(".info.json"))
      .map((f) => {
        const id = f.replace(/\.info\.json$/, "");
        return { sourceId: id, count: fileSourceCount(id) };
      })
      .filter((s) => s.count > 0);
  } catch {
    return [];
  }
}

/** Remove a source (fresh re-ingest). */
export function clearFileSource(sourceId: string): void {
  cache.delete(sourceId);
  for (const ext of [".jsonl", ".emb.bin", ".info.json"]) {
    const p = path.join(ROOT, `${sourceId}${ext}`);
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      /* ignore */
    }
  }
}

/** Append a batch of chunks (called by ingest; chunk order = append order). */
export function appendFileChunks(
  sourceId: string,
  title: string,
  rows: Array<{ content: string; meta: Record<string, unknown>; embedding: number[] }>
): void {
  if (!rows.length) return;
  ensureDir(ROOT);
  cache.delete(sourceId);

  const jsonl = rows.map((r) => JSON.stringify({ content: r.content, meta: r.meta })).join("\n") + "\n";
  fs.appendFileSync(path.join(ROOT, `${sourceId}.jsonl`), jsonl, "utf-8");

  const dims = rows[0]!.embedding.length;
  const f32 = new Float32Array(rows.length * dims);
  rows.forEach((r, i) => f32.set(r.embedding, i * dims));
  fs.appendFileSync(path.join(ROOT, `${sourceId}.emb.bin`), Buffer.from(f32.buffer));

  const prev = fileSourceCount(sourceId);
  fs.writeFileSync(
    infoPath(sourceId),
    JSON.stringify({ sourceId, title, count: prev + rows.length, dims }, null, 2),
    "utf-8"
  );
}

function loadSource(sourceId: string): LoadedSource | null {
  const cached = cache.get(sourceId);
  if (cached) return cached;
  try {
    const info = JSON.parse(fs.readFileSync(infoPath(sourceId), "utf-8")) as {
      count: number;
      dims: number;
    };
    const lines = fs
      .readFileSync(path.join(ROOT, `${sourceId}.jsonl`), "utf-8")
      .split("\n")
      .filter(Boolean);
    const chunks = lines.map((l) => JSON.parse(l) as { content: string; meta: Record<string, unknown> });
    const bin = fs.readFileSync(path.join(ROOT, `${sourceId}.emb.bin`));
    const embeddings = new Float32Array(bin.buffer, bin.byteOffset, bin.byteLength / 4);
    const loaded: LoadedSource = { sourceId, chunks, embeddings, dims: info.dims };
    cache.set(sourceId, loaded);
    return loaded;
  } catch {
    return null;
  }
}

/** Cosine-scan every file-store source; returns hits sorted desc by score. */
/**
 * Rank chunks against a query vector.
 * `onlySources` restricts the scan to specific books — used to give a
 * priority text (e.g. Vagbhata) its own shot at the top-k instead of being
 * crowded out by the whole corpus.
 */
export function scanFileCorpus(queryVec: number[], topK = 8, onlySources?: string[]): FileCorpusHit[] {
  const allow = onlySources && onlySources.length ? new Set(onlySources) : null;
  const hits: FileCorpusHit[] = [];
  for (const { sourceId } of listFileSources()) {
    if (allow && !allow.has(sourceId)) continue;
    const src = loadSource(sourceId);
    if (!src || src.dims !== queryVec.length) continue;
    const n = Math.min(src.chunks.length, Math.floor(src.embeddings.length / src.dims));
    for (let i = 0; i < n; i++) {
      const emb = Array.from(src.embeddings.subarray(i * src.dims, (i + 1) * src.dims));
      const score = cosineSimilarity(queryVec, emb);
      hits.push({ content: src.chunks[i]!.content, meta: src.chunks[i]!.meta, score });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, topK);
}

/* ── line-number sidecars for the Postgres-trained sources ─────────────── */

export type LineInfo = { lineStart: number; lineEnd: number; charStart: number };

const linemapCache = new Map<string, Record<string, LineInfo> | null>();

/** Write a source's chunkIndex→lines sidecar (backfill script). */
export function writeLinemap(sourceId: string, map: Record<string, LineInfo>): void {
  ensureDir(LINEMAP_DIR);
  linemapCache.delete(sourceId);
  fs.writeFileSync(path.join(LINEMAP_DIR, `${sourceId}.json`), JSON.stringify(map), "utf-8");
}

/** chunkIndex → line info for a PG-trained source (null when no sidecar). */
export function lookupLines(sourceId: string, chunkIndex: number | undefined): LineInfo | null {
  if (chunkIndex === undefined || chunkIndex === null) return null;
  if (!linemapCache.has(sourceId)) {
    try {
      const p = path.join(LINEMAP_DIR, `${sourceId}.json`);
      linemapCache.set(
        sourceId,
        fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf-8")) as Record<string, LineInfo>) : null
      );
    } catch {
      linemapCache.set(sourceId, null);
    }
  }
  const map = linemapCache.get(sourceId);
  return map?.[String(chunkIndex)] ?? null;
}
