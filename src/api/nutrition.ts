/**
 * Nutrition source retrieval — grounds the "Foods that heal" cards with real
 * quoted passages from the indexed Ayurveda corpus (RagChunk, slug `ayu_src_*`).
 *
 * This is best-effort and offline-safe: if the corpus isn't indexed or the
 * embedding provider is unavailable, it returns an empty list (the frontend
 * curated KB still renders). Mirrors the retrieval in ../ayurveda/recommend.ts
 * but skips the LLM synthesis — we just return the top matching passages.
 */
import type { Prisma } from "@prisma/client";
import { QuestionKind } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { embedText } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";
import { scanFileCorpus, lookupLines } from "../rag/fileCorpusStore.js";
import { getDiseaseBySlug } from "../diseases/registry.js";

const TOP_K = Math.min(Math.max(Number(process.env.NUTRITION_TOP_K ?? "4"), 1), 10);
// Default raised for the full-ingest corpus (80+ books) so retrieval actually
// sees the newer texts; still env-tunable on small machines.
const MAX_CHUNKS_SCAN = Math.min(Math.max(Number(process.env.AYURVEDA_MAX_CHUNKS ?? "12000"), 100), 50_000);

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
  "asana","pranayama","yoga","breath","posture","kumbhaka","bandha","mudra","dhyana","meditat",
  "nadi","kapalabhati","bhastrika","anuloma","surya","salutation"
];

/** Keep only passages that genuinely talk about food OR yoga; classify which. */
export function classifyPassage(text: string): "food" | "yoga" | null {
  const lower = text.toLowerCase();
  const hasDev = DEVANAGARI.test(text);
  const foodHits = FOOD_TERMS.filter((w) => lower.includes(w)).length;
  const yogaHits = YOGA_TERMS.filter((w) => lower.includes(w)).length;
  if (yogaHits >= 2 && yogaHits > foodHits) return "yoga";
  if (foodHits >= 2) return "food";
  // Devanagari passages retrieved by a food/yoga query are on-topic even if the
  // Latin term match is weak — default them to the query's intent (food).
  if (hasDev && (foodHits >= 1 || yogaHits >= 1)) return yogaHits > foodHits ? "yoga" : "food";
  return null;
}

function embeddingFromJson(value: Prisma.JsonValue | null): number[] | undefined {
  if (value === null || value === undefined || !Array.isArray(value)) return undefined;
  return value.every((x) => typeof x === "number") ? (value as number[]) : undefined;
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
}): Promise<NutritionPassage[]> {
  const limit = Math.min(Math.max(opts.topK ?? TOP_K, 1), 40);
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
    return [];
  }

  // Postgres is optional: if Neon is suspended/quota'd, still scan the file
  // store (80 books, DB-independent) — the corpus must not go dark when the DB is.
  let corpus: Array<{ embedding: Prisma.JsonValue | null; content: string; meta: Prisma.JsonValue }> = [];
  try {
    corpus = await prisma.ragChunk.findMany({
      where: { question: { kind: QuestionKind.BANK, slug: { startsWith: "ayu_src_" } } },
      take: MAX_CHUNKS_SCAN,
      orderBy: { createdAt: "desc" }
    });
  } catch {
    corpus = [];
  }

  const scored: Array<{ score: number; content: string; meta: any }> = [];
  for (const c of corpus) {
    const emb = embeddingFromJson(c.embedding);
    if (!emb?.length || emb.length !== queryVec.length) continue;
    scored.push({ score: cosineSimilarity(queryVec, emb), content: c.content, meta: c.meta });
  }
  // Merge the post-freeze file store (books trained after the Postgres cap).
  for (const hit of scanFileCorpus(queryVec, Math.max(limit * 3, 30))) {
    scored.push({ score: hit.score, content: hit.content, meta: hit.meta });
  }
  scored.sort((a, b) => b.score - a.score);
  // A source can exist in both stores if a transient DB error skipped the
  // resume check — dedupe on (sourceId, chunkIndex).
  const seen = new Set<string>();
  const deduped = scored.filter((m) => {
    const meta = (m.meta ?? {}) as any;
    const key = `${meta.sourceId ?? "?"}:${meta.chunkIndex ?? "?"}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return deduped.slice(0, limit).map((m) => {
    const meta = (m.meta ?? {}) as any;
    const sourceId = String(meta.sourceId ?? "unknown");
    const chunkIndex = typeof meta.chunkIndex === "number" ? meta.chunkIndex : undefined;
    // Line provenance: file-store chunks carry offsets; PG chunks use sidecars.
    const lines =
      meta.lineStart != null
        ? { lineStart: Number(meta.lineStart), lineEnd: Number(meta.lineEnd ?? meta.lineStart) }
        : lookupLines(sourceId, chunkIndex);
    return {
      sourceId,
      sourceTitle: String(meta.sourceTitle ?? "Ayurveda text"),
      url: String(meta.sourceUrl ?? ""),
      quote: cleanQuote(String(m.content)),
      score: Math.max(0, Math.min(1, m.score)),
      chunkIndex,
      lineStart: lines?.lineStart,
      lineEnd: lines?.lineEnd,
      localPath: `data/ayurveda-books/${sourceId}.txt`
    };
  });
}
