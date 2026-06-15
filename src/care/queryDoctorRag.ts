/**
 * RAG-based doctor lookup: embed a disease query, cosine-sort the
 * doctor-profile chunks, fetch the top MedicalDoctor DB records, and
 * return them sorted by rating.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { embedText } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";

const DOCTOR_RAG_SLUG = "doctor-rag-index";

export type RawDbDoctor = {
  id: string;
  name: string;
  specialty: string;
  subspecialty: string | null;
  hospital: string;
  city: string;
  state: string;
  yearsOfExperience: number;
  rating: number;
  reviewCount: number;
  bio: string;
  diseases: Prisma.JsonValue;
};

function embeddingFromJson(value: Prisma.JsonValue | null): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((x) => typeof x === "number") ? (value as number[]) : undefined;
}

/**
 * Returns the top `limit` verified doctors most relevant to the given disease,
 * ranked first by semantic similarity then by rating.
 */
export async function getTopDoctorsForDisease(
  diseaseSlug: string,
  diseaseName: string,
  limit = 5
): Promise<RawDbDoctor[]> {
  try {
    const question = await prisma.question.findUnique({
      where: { slug: DOCTOR_RAG_SLUG },
      include: { chunks: { select: { id: true, embedding: true, meta: true } } }
    });

    if (!question || question.chunks.length === 0) {
      return await fallbackTopRated(limit);
    }

    const query = `top specialist for ${diseaseName} ${diseaseSlug} treatment India`;
    const queryVec = await embedText(query, { purpose: "query" });

    const scored: Array<{ score: number; doctorId: string }> = [];
    for (const chunk of question.chunks) {
      const emb = embeddingFromJson(chunk.embedding);
      if (!emb?.length || emb.length !== queryVec.length) continue;
      const meta = chunk.meta as Record<string, unknown> | null;
      const doctorId = meta?.doctorId as string | undefined;
      if (!doctorId) continue;
      scored.push({ score: cosineSimilarity(queryVec, emb), doctorId });
    }

    scored.sort((a, b) => b.score - a.score);

    // Unique doctor IDs — top 10 by similarity, then re-rank by DB rating
    const seen = new Set<string>();
    const candidateIds: string[] = [];
    for (const s of scored) {
      if (!seen.has(s.doctorId)) {
        seen.add(s.doctorId);
        candidateIds.push(s.doctorId);
        if (candidateIds.length >= 10) break;
      }
    }

    if (candidateIds.length === 0) {
      return await fallbackTopRated(limit);
    }

    const doctors = await prisma.medicalDoctor.findMany({
      where: { id: { in: candidateIds }, isActive: true }
    });
    doctors.sort((a, b) => b.rating - a.rating);
    return (doctors.slice(0, limit) as unknown as RawDbDoctor[]);
  } catch {
    return await fallbackTopRated(limit);
  }
}

async function fallbackTopRated(limit: number): Promise<RawDbDoctor[]> {
  try {
    return (await prisma.medicalDoctor.findMany({
      where: { isActive: true },
      orderBy: { rating: "desc" },
      take: limit
    })) as unknown as RawDbDoctor[];
  } catch {
    return [];
  }
}
