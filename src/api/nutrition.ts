/**
 * Nutrition source retrieval — grounds the "Foods that heal" cards with real
 * quoted passages from the indexed Ayurveda corpus (RagChunk, slug `ayu_src_*`).
 *
 * Evidence uses a **fast keyword SQL path** (pg_trgm) so Render does not load
 * thousands of JSON embeddings per request. Full vector scan is optional
 * (`mode: "full"`) when quality matters more than latency.
 */
import type { Prisma } from "@prisma/client";
import { QuestionKind } from "@prisma/client";
import { Prisma as PrismaNS } from "@prisma/client";
import { prismaAyu } from "../lib/prisma.js";
import { embedText } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";
import { scanFileCorpus, lookupLines } from "../rag/fileCorpusStore.js";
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
let ayuCorpusCache: { at: number; rows: CorpusRow[] } | null = null;
let ayuWarmPromise: Promise<void> | null = null;

function embeddingToF32(value: Prisma.JsonValue | null): Float32Array | null {
  if (value === null || value === undefined || !Array.isArray(value)) return null;
  if (!value.every((x) => typeof x === "number")) return null;
  return Float32Array.from(value as number[]);
}

async function loadAyuCorpusRows(): Promise<CorpusRow[]> {
  if (ayuCorpusCache && Date.now() - ayuCorpusCache.at < AYU_CORPUS_TTL_MS) {
    return ayuCorpusCache.rows;
  }
  try {
    const rows = await prismaAyu.ragChunk.findMany({
      where: { question: { kind: QuestionKind.BANK, slug: { startsWith: "ayu_src_" } } },
      take: MAX_CHUNKS_SCAN,
      orderBy: { createdAt: "desc" },
      select: { embedding: true, content: true, meta: true },
    });
    const parsed: CorpusRow[] = rows.map((r) => ({
      vec: embeddingToF32(r.embedding),
      content: r.content,
      meta: r.meta,
    }));
    ayuCorpusCache = { at: Date.now(), rows: parsed };
    return parsed;
  } catch {
    return ayuCorpusCache?.rows ?? [];
  }
}

/** Preload corpus in the background so the first Evidence hit is not cold. */
export function warmAyuEvidenceIndex(): void {
  if (ayuWarmPromise) return;
  ayuWarmPromise = loadAyuCorpusRows()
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
 * Fast Evidence path: Postgres keyword filter (uses gin_trgm when migrated).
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

  const patterns = terms.map((t) => `%${t}%`);
  try {
    const orClauses = PrismaNS.join(
      patterns.map((p) => PrismaNS.sql`c.content ILIKE ${p}`),
      " OR "
    );
    const rows = await prismaAyu.$queryRaw<
      Array<{ content: string; meta: Prisma.JsonValue }>
    >`
      SELECT c.content, c.meta
      FROM "CorpusEntry" c
      INNER JOIN "Question" q ON q.id = c."questionId"
      WHERE q.kind = 'BANK'::"QuestionKind"
        AND q.slug LIKE 'ayu_src_%'
        AND (${orClauses})
      ORDER BY c."createdAt" DESC
      LIMIT ${Math.max(limit * 20, 80)}
    `;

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
   * `fast` (default): keyword SQL first — Evidence-friendly on Render.
   * `full`: force embedding scan (slower, higher recall).
   */
  mode?: "fast" | "full";
}): Promise<NutritionPassage[]> {
  const limit = Math.min(Math.max(opts.topK ?? TOP_K, 1), 40);
  const mode = opts.mode ?? "fast";

  if (mode === "fast" && !opts.queryText) {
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
    corpus = await loadAyuCorpusRows();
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
