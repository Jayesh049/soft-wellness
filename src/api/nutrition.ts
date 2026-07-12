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
import { getDiseaseBySlug } from "../diseases/registry.js";

const TOP_K = Math.min(Math.max(Number(process.env.NUTRITION_TOP_K ?? "4"), 1), 10);
const MAX_CHUNKS_SCAN = Math.min(Math.max(Number(process.env.AYURVEDA_MAX_CHUNKS ?? "3000"), 100), 20_000);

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

export type NutritionPassage = { sourceId: string; sourceTitle: string; url?: string; quote: string };

function embeddingFromJson(value: Prisma.JsonValue | null): number[] | undefined {
  if (value === null || value === undefined || !Array.isArray(value)) return undefined;
  return value.every((x) => typeof x === "number") ? (value as number[]) : undefined;
}

export async function retrieveNutritionPassages(opts: { organ?: string; disease?: string }): Promise<NutritionPassage[]> {
  const diseaseName = opts.disease ? getDiseaseBySlug(opts.disease)?.name ?? opts.disease : "";
  const organTerm = opts.organ ? ORGAN_TERM[opts.organ] ?? opts.organ : "";
  const subject = [diseaseName, organTerm].filter(Boolean).join(" / ") || "general health";
  const query =
    `Diet, food, fruits, vegetables, drinks and pathya (wholesome diet) for ${subject} ` +
    `according to Ayurveda. ahara, pathya-apathya, nutrition, dosha-balancing foods.`;

  let queryVec: number[];
  try {
    queryVec = await embedText(query, { purpose: "query" });
  } catch {
    return [];
  }

  let corpus;
  try {
    corpus = await prisma.ragChunk.findMany({
      where: { question: { kind: QuestionKind.BANK, slug: { startsWith: "ayu_src_" } } },
      take: MAX_CHUNKS_SCAN,
      orderBy: { createdAt: "desc" }
    });
  } catch {
    return [];
  }

  const scored: Array<{ score: number; content: string; meta: any }> = [];
  for (const c of corpus) {
    const emb = embeddingFromJson(c.embedding);
    if (!emb?.length || emb.length !== queryVec.length) continue;
    scored.push({ score: cosineSimilarity(queryVec, emb), content: c.content, meta: c.meta });
  }
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, TOP_K).map((m) => {
    const meta = (m.meta ?? {}) as any;
    return {
      sourceId: String(meta.sourceId ?? "unknown"),
      sourceTitle: String(meta.sourceTitle ?? "Ayurveda text"),
      url: String(meta.sourceUrl ?? ""),
      quote: String(m.content).replace(/\s+/g, " ").trim().slice(0, 360)
    };
  });
}
