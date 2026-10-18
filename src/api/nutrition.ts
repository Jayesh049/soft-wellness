/**
 * Nutrition source retrieval — grounds the "Foods that heal" cards with real
 * quoted passages from the indexed Ayurveda corpus (RagChunk, slug `ayu_src_*`).
 *
 * Evidence uses a **fast keyword path** so Render does not load thousands of
 * JSON embeddings per request. Full vector scan is optional (`mode: "full"`)
 * when quality matters more than latency.
 *
 * Both paths read the local file store first (data/corpus-index/ayurveda, all
 * catalogued books with their vectors). The Ayurveda database is asked only
 * when a catalogued book is missing from the local store, and not for books the
 * store holds, through the breaker in lib/prisma.ts, so a failing database
 * never stalls a request. With every book local and queries embedded by the
 * local model, the in-memory vector scan is fast enough to answer directly.
 */
import type { Prisma } from "@prisma/client";
import { QuestionKind } from "@prisma/client";
import { Prisma as PrismaNS } from "@prisma/client";
import { prismaAyu, readAyuDb } from "../lib/prisma.js";
import { embedText, getActiveEmbedProvider } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";
import {
  scanFileCorpus,
  lookupLines,
  keywordScanFileCorpus,
  listFileSources,
  missingFileSources,
  warmFileCorpus
} from "../rag/fileCorpusStore.js";
import { AYURVEDA_SOURCES } from "../ayurveda/sources.js";
import { getDiseaseBySlug } from "../diseases/registry.js";

const TOP_K = Math.min(Math.max(Number(process.env.NUTRITION_TOP_K ?? "4"), 1), 10);
// Keep production (Render free) under memory/timeout limits — full 40k+ chunk
// scans OOM/502. Override with AYURVEDA_MAX_CHUNKS if you have more RAM.
const MAX_CHUNKS_SCAN = Math.min(Math.max(Number(process.env.AYURVEDA_MAX_CHUNKS ?? "2500"), 100), 50_000);

type CorpusRow = {
  vec: Float32Array | null;
  content: string;
  meta: Prisma.JsonValue;
};

/** Shared in-memory scan of `ayu_src_*` RagChunks — Float32 once, reused. */
const AYU_CORPUS_TTL_MS = 30 * 60_000;
let ayuCorpusCache: { at: number; key: string; rows: CorpusRow[] } | null = null;
let ayuWarmPromise: Promise<void> | null = null;

function embeddingToF32(value: Prisma.JsonValue | null): Float32Array | null {
  if (value === null || value === undefined || !Array.isArray(value)) return null;
  if (!value.every((x) => typeof x === "number")) return null;
  return Float32Array.from(value as number[]);
}

/** Database slug of a book (the same rule as ayurveda/ingest.ts). */
function ayuSlug(sourceId: string): string {
  return `ayu_src_${sourceId}`.replace(/[^a-zA-Z0-9_]+/g, "_");
}

/**
 * Catalogued books the local file store cannot answer for: absent, or (with
 * `dims`) stored with another vector size. Empty means the database adds nothing.
 */
export function ayurvedaSourcesMissingLocally(dims?: number): string[] {
  return missingFileSources(
    AYURVEDA_SOURCES.filter((s) => s.enabledByDefault).map((s) => s.id),
    dims
  );
}

/** Books the local file store answers for, so database rows for them are skipped. */
function heldLocally(dims?: number): Set<string> {
  return new Set(
    listFileSources()
      .filter((s) => dims === undefined || s.dims === dims)
      .map((s) => s.sourceId)
  );
}

/**
 * The local file store holds at least one book, so a skipped database read
 * still leaves an answer (its vector scan, or its keyword search when the
 * vectors do not fit). Without it the database is the only source.
 */
function localStoreCanAnswer(): boolean {
  return listFileSources().length > 0;
}

/**
 * True when queries are embedded with the local model, the one the local index
 * was built with. A cloud provider's vectors cannot be compared with that index.
 */
function queriesUseLocalModel(): boolean {
  try {
    return getActiveEmbedProvider() === "local";
  } catch {
    return false;
  }
}

async function loadAyuCorpusRows(dims?: number, background = false): Promise<CorpusRow[]> {
  // Every catalogued book is in the local index: nothing to fetch.
  if (!ayurvedaSourcesMissingLocally(dims).length) return [];
  const held = [...heldLocally(dims)].sort();
  const key = held.join(",");
  if (ayuCorpusCache && ayuCorpusCache.key === key && Date.now() - ayuCorpusCache.at < AYU_CORPUS_TTL_MS) {
    return ayuCorpusCache.rows;
  }
  const slug = held.length
    ? { startsWith: "ayu_src_", notIn: held.map(ayuSlug) }
    : { startsWith: "ayu_src_" };
  const rows = await readAyuDb(
    "corpus rows",
    () =>
      prismaAyu.ragChunk.findMany({
        where: { question: { kind: QuestionKind.BANK, slug } },
        take: MAX_CHUNKS_SCAN,
        orderBy: { createdAt: "desc" },
        select: { embedding: true, content: true, meta: true },
      }),
    { localFallback: localStoreCanAnswer(), background }
  );
  if (!rows) return ayuCorpusCache?.rows ?? [];
  const parsed: CorpusRow[] = rows.map((r) => ({
    vec: embeddingToF32(r.embedding),
    content: r.content,
    meta: r.meta,
  }));
  ayuCorpusCache = { at: Date.now(), key, rows: parsed };
  return parsed;
}

/**
 * Preload in the background so the first Evidence hit is not cold: the local
 * index first, then the database rows (only when the local index lacks a book).
 * The database read is a background read: a slow database delays only this
 * warm-up and does not open the breaker for the requests.
 */
export function warmAyuEvidenceIndex(): void {
  if (ayuWarmPromise) return;
  ayuWarmPromise = warmFileCorpus()
    .then(() => loadAyuCorpusRows(undefined, true))
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      ayuWarmPromise = null;
    });
}

/** Map organ slugs (organPanels.ts) to a search term. */
const ORGAN_TERM: Record<string, string> = {
  liver: "liver",
  kidney: "kidney",
  heart: "heart",
  pancreas: "diabetes and blood sugar (prameha/madhumeha)",
  thyroid: "thyroid",
  blood: "blood and anaemia",
  lungs: "lungs and respiration",
  bone: "bones and joints",
  immune: "immunity (ojas)",
  brain: "brain and nerves"
};

export type NutritionPassage = {
  sourceId: string;
  sourceTitle: string;
  url?: string;
  quote: string;
  /** Cosine similarity 0–1 — shown as "match %" in the UI. */
  score: number;
  chunkIndex?: number;
  /** 1-based line range in data/ayurveda-books/{sourceId}.txt for cross-checking. */
  lineStart?: number;
  lineEnd?: number;
  localPath?: string;
  /** Set by the extractor: "food" (pathya/ahara) or "yoga" (asana/pranayama). */
  kind?: "food" | "yoga";
  /** LLM-made plain-English meaning of a Sanskrit passage (null when unreadable). */
  english?: string;
  /** True for Vagbhata's texts — shown first, per user priority. */
  priority?: boolean;
};

/* ── passage quality + topic helpers (used by the organ-evidence extractor) ── */

/** Drop the OCR-header prefix `[Title]` and collapse whitespace. */
export function cleanQuote(raw: string, max = 420): string {
  return raw
    .replace(/^\[[^\]]{0,120}\]\s*/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

const DEVANAGARI = /[ऀ-ॿ]/;

/**
 * Reject OCR garbage: a readable English passage has mostly real words and few
 * stray single characters. Devanagari passages (the actual shastra text) are
 * kept as-is — they are valid even though the Latin-word heuristic can't judge
 * them.
 */
export function isReadablePassage(text: string): boolean {
  const t = text.trim();
  if (t.length < 60) return false;
  const devCount = (t.match(/[ऀ-ॿ]/g) || []).length;
  if (devCount > 40) return true; // genuine Devanagari shastra text
  const words = t.split(/\s+/);
  if (words.length < 12) return false;
  const realWords = words.filter((w) => /^[A-Za-z][A-Za-z'-]{2,}$/.test(w)).length;
  return realWords / words.length >= 0.5; // ≥50% look like real words
}

const FOOD_TERMS = [
  "food","diet","ahara","pathya","apathya","eat","fruit","vegetable","grain","milk","ghee","honey",
  "herb","juice","decoction","rice","barley","pulse","dal","meat","fish","water","drink","nourish",
  "digest","rasa","guna","wholesome","nutritio","tonic","rejuven","rasayana"
];
const YOGA_TERMS = [
  "asana","pranayama","yoga","yogic","breath","posture","kumbhaka","bandha","mudra","dhyana","meditat",
  "nadi","kapalabhati","bhastrika","anuloma","surya","salutation","prana","kriya","shatkarma","sadhana",
  "vyayama","exercise","physical activity","walking","abhyanga","massage","dinacharya","regimen",
  "daily routine"
];

/**
 * Coarse topic guard. `intent` is what the retrieval query asked for — a
 * Devanagari passage with a weak Latin signal is credited to that intent
 * instead of always defaulting to food.
 */
export function classifyPassage(
  text: string,
  intent: "food" | "yoga" = "food"
): "food" | "yoga" | null {
  const lower = text.toLowerCase();
  const hasDev = DEVANAGARI.test(text);
  const foodHits = FOOD_TERMS.filter((w) => lower.includes(w)).length;
  const yogaHits = YOGA_TERMS.filter((w) => lower.includes(w)).length;
  if (yogaHits >= 2 && yogaHits > foodHits) return "yoga";
  if (foodHits >= 2 && foodHits > yogaHits) return "food";
  if (foodHits >= 2) return intent;
  if (hasDev) {
    if (yogaHits > foodHits) return "yoga";
    if (foodHits > yogaHits) return "food";
    return intent;
  }
  return null;
}

function sanitizeSearchToken(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9\u0900-\u097F\s-]/g, " ").trim().slice(0, 48);
}

function buildSearchTerms(opts: {
  organ?: string;
  disease?: string;
  element?: string;
  foods?: string;
}): string[] {
  const out: string[] = ["pathya", "ahara", "diet"];
  if (opts.element) {
    for (const part of opts.element.split(/[\s/(),]+/)) {
      const t = sanitizeSearchToken(part);
      if (t.length >= 3) out.push(t);
    }
  }
  if (opts.disease) {
    const name = getDiseaseBySlug(opts.disease)?.name ?? opts.disease;
    for (const part of name.split(/[\s/(),]+/)) {
      const t = sanitizeSearchToken(part);
      if (t.length >= 3) out.push(t);
    }
  }
  if (opts.organ) {
    const organ = ORGAN_TERM[opts.organ] ?? opts.organ;
    for (const part of organ.split(/[\s/(),]+/)) {
      const t = sanitizeSearchToken(part);
      if (t.length >= 3) out.push(t);
    }
  }
  if (opts.foods) {
    for (const f of opts.foods.split(/[,;]/)) {
      const t = sanitizeSearchToken(f);
      if (t.length >= 3) out.push(t);
    }
  }
  return [...new Set(out.map((t) => t.toLowerCase()))].slice(0, 10);
}

function toPassage(
  content: string,
  meta: any,
  score: number
): NutritionPassage {
  const sourceId = String(meta?.sourceId ?? "unknown");
  const chunkIndex = typeof meta?.chunkIndex === "number" ? meta.chunkIndex : undefined;
  const lines =
    meta?.lineStart != null
      ? { lineStart: Number(meta.lineStart), lineEnd: Number(meta.lineEnd ?? meta.lineStart) }
      : lookupLines(sourceId, chunkIndex);
  return {
    sourceId,
    sourceTitle: String(meta?.sourceTitle ?? "Ayurveda text"),
    url: String(meta?.sourceUrl ?? ""),
    quote: cleanQuote(String(content)),
    score: Math.max(0, Math.min(1, score)),
    chunkIndex,
    lineStart: lines?.lineStart,
    lineEnd: lines?.lineEnd,
    localPath: `data/ayurveda-books/${sourceId}.txt`
  };
}

/**
 * Fast Evidence path: keyword filter over the local index, plus the Postgres
 * keyword query (uses gin_trgm when migrated) for books the local index lacks.
 * No embedding model load — typically hundreds of ms instead of tens of seconds.
 */
async function retrieveByKeyword(
  opts: {
    organ?: string;
    disease?: string;
    element?: string;
    foods?: string;
    onlySources?: string[];
  },
  limit: number
): Promise<NutritionPassage[]> {
  const terms = buildSearchTerms(opts);
  if (!terms.length) return [];

  const maxRows = Math.max(limit * 20, 80);
  try {
    const rows: Array<{ content: string; meta: unknown }> = keywordScanFileCorpus(terms, maxRows, opts.onlySources);
    if (ayurvedaSourcesMissingLocally().length) {
      const held = heldLocally();
      const patterns = terms.map((t) => `%${t}%`);
      const orClauses = PrismaNS.join(
        patterns.map((p) => PrismaNS.sql`c.content ILIKE ${p}`),
        " OR "
      );
      // Books the local index holds are left out in the query itself, so their
      // newer rows cannot fill the LIMIT ahead of the books it lacks.
      const notHeld = held.size
        ? PrismaNS.sql`AND q.slug NOT IN (${PrismaNS.join([...held].map(ayuSlug))})`
        : PrismaNS.empty;
      const dbRows = await readAyuDb(
        "keyword search",
        () =>
          prismaAyu.$queryRaw<Array<{ content: string; meta: Prisma.JsonValue }>>`
            SELECT c.content, c.meta
            FROM "CorpusEntry" c
            INNER JOIN "Question" q ON q.id = c."questionId"
            WHERE q.kind = 'BANK'::"QuestionKind"
              AND q.slug LIKE 'ayu_src_%'
              ${notHeld}
              AND (${orClauses})
            ORDER BY c."createdAt" DESC
            LIMIT ${maxRows}
          `,
        { localFallback: localStoreCanAnswer() }
      );
      // Safety net: a row for a locally held book is still dropped here.
      for (const r of dbRows ?? []) {
        if (!held.has(String((r.meta as any)?.sourceId ?? ""))) rows.push(r);
      }
    }

    const allow = opts.onlySources?.length ? new Set(opts.onlySources) : null;
    const scored: NutritionPassage[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const meta = (r.meta ?? {}) as any;
      if (allow && !allow.has(String(meta.sourceId ?? ""))) continue;
      if (!isReadablePassage(r.content)) continue;
      const key = `${meta.sourceId ?? "?"}:${meta.chunkIndex ?? "?"}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const lower = r.content.toLowerCase();
      const hits = terms.filter((t) => lower.includes(t)).length;
      scored.push(toPassage(r.content, meta, Math.min(0.95, 0.45 + hits * 0.08)));
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  } catch {
    return [];
  }
}

export async function retrieveNutritionPassages(opts: {
  organ?: string;
  disease?: string;
  /** Lab marker name, e.g. "LDL Cholesterol" — sharpens the query per card. */
  element?: string;
  /** Comma-separated food names shown on the card, to bias toward those items. */
  foods?: string;
  /** How many passages to return (default TOP_K). The extractor scans broadly. */
  topK?: number;
  /** Raw query override — the extractor passes its own food/yoga query. */
  queryText?: string;
  /**
   * Restrict the file-store scan to these books. Lets a priority text
   * (e.g. Vagbhata) compete for the top-k on its own instead of being
   * crowded out by the whole corpus.
   */
  onlySources?: string[];
  /**
   * `fast` (default): keyword search first (Evidence-friendly on Render), or the
   * in-memory vector scan when every book is local and queries use the local model.
   * `full`: force embedding scan (slower, higher recall).
   */
  mode?: "fast" | "full";
}): Promise<NutritionPassage[]> {
  const limit = Math.min(Math.max(opts.topK ?? TOP_K, 1), 40);
  const mode = opts.mode ?? "fast";

  // The keyword shortcut saves loading JSON embeddings from the database. When
  // the local index holds every book and queries use the local model it was
  // built with, its in-memory vector scan is about as fast and ranks by
  // meaning, so it answers directly. With a cloud embedding provider the
  // shortcut stays: its vectors do not fit the local index, and each query
  // would cost a paid embedding call. The local keyword search is also the
  // fallback when no query embedding can be made.
  const vectorFirst = queriesUseLocalModel() && !ayurvedaSourcesMissingLocally().length;
  if (mode === "fast" && !opts.queryText && !vectorFirst) {
    const quick = await retrieveByKeyword(opts, limit);
    if (quick.length >= Math.min(2, limit)) return quick;
  }

  const diseaseName = opts.disease ? getDiseaseBySlug(opts.disease)?.name ?? opts.disease : "";
  const organTerm = opts.organ ? ORGAN_TERM[opts.organ] ?? opts.organ : "";
  const elementTerm = opts.element?.trim().slice(0, 120) ?? "";
  const foodsTerm = opts.foods
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8)
    .join(", ") ?? "";
  const subject = [elementTerm, diseaseName, organTerm].filter(Boolean).join(" / ") || "general health";
  const query =
    opts.queryText ??
    (`Diet, food, fruits, vegetables, drinks and pathya (wholesome diet) for ${subject} ` +
      `according to Ayurveda. ahara, pathya-apathya, nutrition, dosha-balancing foods.` +
      (foodsTerm ? ` Properties and healing qualities of: ${foodsTerm}.` : ""));

  let queryVec: number[];
  try {
    queryVec = await embedText(query, { purpose: "query" });
  } catch {
    // Embedding unavailable — return whatever keyword found.
    return retrieveByKeyword(opts, limit);
  }

  let corpus: CorpusRow[] = [];
  try {
    corpus = await loadAyuCorpusRows(queryVec.length);
  } catch {
    corpus = [];
  }

  const allow = opts.onlySources?.length ? new Set(opts.onlySources) : null;
  const scored: Array<{ score: number; content: string; meta: any }> = [];
  for (const c of corpus) {
    if (!c.vec?.length || c.vec.length !== queryVec.length) continue;
    if (allow && !allow.has(String((c.meta as any)?.sourceId ?? ""))) continue;
    scored.push({ score: cosineSimilarity(queryVec, c.vec), content: c.content, meta: c.meta });
  }
  for (const hit of scanFileCorpus(queryVec, Math.max(limit * 3, 30), opts.onlySources)) {
    scored.push({ score: hit.score, content: hit.content, meta: hit.meta });
  }
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const deduped = scored.filter((m) => {
    const meta = (m.meta ?? {}) as any;
    const key = `${meta.sourceId ?? "?"}:${meta.chunkIndex ?? "?"}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const vectorHits = deduped.slice(0, limit).map((m) => toPassage(m.content, m.meta, m.score));
  if (vectorHits.length) return vectorHits;
  return retrieveByKeyword(opts, limit);
}
