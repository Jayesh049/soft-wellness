/** Retrieve education tip passages from care-tips-rag RagChunks. */
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { embedText } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";

const SLUG = "care-tips-rag";
const TOP_K = 3;

function embeddingFromJson(value: Prisma.JsonValue | null): number[] | undefined {
  if (value === null || value === undefined) return undefined;
  if (!Array.isArray(value)) return undefined;
  if (!value.every((x) => typeof x === "number")) return undefined;
  return value as number[];
}

export type CareTipPassage = {
  content: string;
  tipSlug?: string;
  title?: string;
  tag?: string;
  source?: string;
  score: number;
};

export function isCareTipFollowUp(message: string): boolean {
  const m = message.trim();
  if (/^tell me more about\b/i.test(m)) return true;
  if (/^(what about|explain|more about)\b/i.test(m) && m.length < 120) return true;
  return false;
}

export async function retrieveCareTipPassages(query: string, limit = TOP_K): Promise<CareTipPassage[]> {
  const question = await prisma.question.findUnique({ where: { slug: SLUG } });
  if (!question) return [];

  const chunks = await prisma.ragChunk.findMany({
    where: { questionId: question.id },
    take: 400,
  });
  if (!chunks.length) return [];

  const qVec = await embedText(query);
  const scored: CareTipPassage[] = [];
  for (const c of chunks) {
    const vec = embeddingFromJson(c.embedding);
    if (!vec?.length) continue;
    const score = cosineSimilarity(qVec, vec);
    const meta = (c.meta && typeof c.meta === "object" ? c.meta : {}) as Record<string, unknown>;
    scored.push({
      content: c.content,
      tipSlug: typeof meta.tipSlug === "string" ? meta.tipSlug : undefined,
      title: typeof meta.title === "string" ? meta.title : undefined,
      tag: typeof meta.tag === "string" ? meta.tag : undefined,
      source: typeof meta.source === "string" ? meta.source : undefined,
      score,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

export function formatCareTipContext(passages: CareTipPassage[]): string {
  if (!passages.length) return "";
  return passages
    .map((p, i) => {
      const head = [p.title, p.tag, p.source].filter(Boolean).join(" · ");
      return `[Tip ${i + 1}${head ? ` — ${head}` : ""}]\n${p.content}`;
    })
    .join("\n\n");
}
