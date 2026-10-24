import type { Prisma } from "@prisma/client";
import { QuestionKind } from "@prisma/client";
import { prismaAyu, readAyuDb } from "../lib/prisma.js";
import { getDiseaseBySlug } from "../diseases/registry.js";
import { embedText, getActiveEmbedProvider } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";
import { listFileSources, missingFileSources, scanFileCorpus } from "../rag/fileCorpusStore.js";
import { AYURVEDA_SOURCES } from "./sources.js";
import { LlmRefusedError, synthesizeFreeLlm } from "../llm/freeLlm.js";
import { ValidationError } from "../diseases/errors.js";
import { getStaticYogaForDisease } from "./diseaseYogaKnowledge.js";
import { CHILD_ACTIVITY_GUIDES, childActivityGroup } from "../care/childActivity.js";
import { ageBandOf, ageInDays, isChildBand, type Patient } from "../report/interpretLab.js";
import { avoidInPregnancy } from "../lifestyle/buildProtocol.js";

const TOP_K = Math.min(Math.max(Number(process.env.AYURVEDA_TOP_K ?? "6"), 1), 20);
const MAX_CHUNKS_SCAN = Math.min(
  Math.max(Number(process.env.AYURVEDA_MAX_CHUNKS ?? "3000"), 100),
  20_000
);

function embeddingFromJson(value: Prisma.JsonValue | null): number[] | undefined {
  if (value === null || value === undefined) return undefined;
  if (!Array.isArray(value)) return undefined;
  return value.every((x) => typeof x === "number") ? (value as number[]) : undefined;
}

function extractFirstJsonObject(text: string): any {
  const t = text.trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("Model output did not contain JSON.");
  const candidate = t.slice(start, end + 1);
  return JSON.parse(candidate);
}

function coerceCitations(
  citationsRaw: unknown,
  topMatches: Array<{ meta: any; content: string }>
): AyurvedaYogaRecommendation["citations"] {
  const citations = Array.isArray(citationsRaw) ? (citationsRaw as any[]) : [];
  const out: AyurvedaYogaRecommendation["citations"] = [];
  for (const c of citations) {
    const sourceId = String(c?.sourceId ?? "");
    let resolved = sourceId;
    const m = sourceId.match(/^SOURCE_(\d+)$/i);
    if (m) {
      const idx = Math.max(0, Number(m[1]) - 1);
      const meta = (topMatches[idx]?.meta ?? {}) as any;
      resolved = String(meta.sourceId ?? sourceId);
    }
    out.push({
      sourceId: resolved || sourceId || "unknown",
      sourceTitle: String(c?.sourceTitle ?? ""),
      url: String(c?.url ?? ""),
      quote: String(c?.quote ?? "")
    });
  }
  return out;
}

export type AyurvedaYogaRecommendation = {
  diseaseSlug: string;
  diseaseName: string;
  intent: string;
  asanas: Array<{
    name: string;
    purpose?: string;
    howTo?: string;
    duration?: string;
    frequency?: string;
  }>;
  pranayama: Array<{
    name: string;
    purpose?: string;
    howTo?: string;
    duration?: string;
    frequency?: string;
  }>;
  contraindications: string[];
  citations: Array<{
    sourceId: string;
    sourceTitle: string;
    url: string;
    quote: string;
  }>;
  meta: {
    llmProvider: string;
    embeddingProvider: string;
    indexedChunksScanned: number;
  };
};

/**
 * A child's version of the recommendation, in the same shape: the WHO activity
 * plan for the child's age in place of asanas (care/childActivity.ts, the one
 * source the journal and the care plan read too), no pranayama (forceful
 * breathing such as Kapalabhati is not for children), and the WHO guidelines as
 * sources.
 */
function childActivityRecommendation(diseaseSlug: string, diseaseName: string, patient: Patient): AyurvedaYogaRecommendation {
  const days = ageInDays(patient);
  const group = childActivityGroup(days === undefined ? 0 : days / 365.25);
  const guide = CHILD_ACTIVITY_GUIDES[group];
  return {
    diseaseSlug,
    diseaseName,
    intent: "Play and movement for the child's age (WHO), not an adult yoga programme. Follow the paediatrician's advice for the child's condition.",
    asanas: guide.items.map((a) => ({ name: a.name, purpose: a.description, frequency: a.frequency })),
    pranayama: [],
    contraindications: [
      "Yoga breathing techniques such as Kapalabhati, Bhastrika and breath holding are not for children.",
      "Adult exercise targets (for example 150 minutes a week of aerobic exercise) do not apply to a child."
    ],
    citations: [{ sourceId: `who_child_activity_${group}`, sourceTitle: guide.source, url: guide.sourceUrl, quote: "" }],
    meta: {
      llmProvider: "static-who-child-activity",
      embeddingProvider: "none",
      indexedChunksScanned: 0
    }
  };
}

/**
 * Instant, synchronous yoga recommendation from the static knowledge base.
 * Works even when the Ayurveda RAG corpus has not been trained.
 * Returns an AyurvedaYogaRecommendation shaped object for direct frontend use.
 * For a child (from the report's patient) it returns the child's activity plan
 * in the same shape instead of adult yoga.
 */
export function getInstantYogaRecommendation(diseaseSlug: string, patient?: Patient): AyurvedaYogaRecommendation | null {
  const entry = getStaticYogaForDisease(diseaseSlug);
  if (!entry) return null;
  if (patient && isChildBand(ageBandOf(patient))) return childActivityRecommendation(diseaseSlug, entry.diseaseName, patient);
  const adult = adultYogaRecommendation(diseaseSlug, entry);
  return patient?.pregnant && patient.sex !== "M" ? pregnancyVersion(adult) : adult;
}

/** The first caution of a pregnancy's card (review 2026-10-24; the registry's "Avoid ... in pregnancy" cautions). */
export const PREGNANCY_YOGA_LINE =
  "In pregnancy, poses on the belly, deep twists, pressure on the abdomen and forceful breathing such as Kapalabhati are left out; do not hold the breath, and ask your obstetrician before starting yoga.";

/**
 * A pregnancy's version of the card, as a child's is swapped: the practices whose registry caution
 * says to avoid them in pregnancy are left out and named, with one caution line first.
 */
function pregnancyVersion(rec: AyurvedaYogaRecommendation): AyurvedaYogaRecommendation {
  const removed: string[] = [];
  const keep = <T extends { name: string }>(items: T[]) =>
    items.filter((p) => {
      const out = avoidInPregnancy(p.name);
      if (out) removed.push(p.name);
      return !out;
    });
  const asanas = keep(rec.asanas);
  const pranayama = keep(rec.pranayama);
  // A caution about a practice that is now left out ("Avoid Kapalabhati if ...") no longer applies.
  const removedWords = removed.map((name) => name.split(/[\s(]/)[0]!.toLowerCase());
  const cautions = rec.contraindications.filter((c) => !removedWords.some((w) => c.toLowerCase().includes(w)));
  return {
    ...rec,
    asanas,
    pranayama,
    contraindications: [PREGNANCY_YOGA_LINE, ...(removed.length ? [`Left out in pregnancy: ${removed.join(", ")}.`] : []), ...cautions]
  };
}

function adultYogaRecommendation(diseaseSlug: string, entry: NonNullable<ReturnType<typeof getStaticYogaForDisease>>): AyurvedaYogaRecommendation {
  return {
    diseaseSlug,
    diseaseName: entry.diseaseName,
    intent: entry.intent,
    asanas: entry.asanas.map((a) => ({
      name: a.name,
      purpose: a.purpose,
      howTo: a.howTo,
      duration: a.duration,
      frequency: a.frequency
    })),
    pranayama: entry.pranayama.map((p) => ({
      name: p.name,
      purpose: p.purpose,
      howTo: p.howTo,
      duration: p.duration,
      frequency: p.frequency
    })),
    contraindications: entry.contraindications,
    citations: entry.sources.map((src, i) => ({
      sourceId: `static_${diseaseSlug}_${i}`,
      sourceTitle: src,
      url: "",
      quote: ""
    })),
    meta: {
      llmProvider: "static-vedic-knowledge",
      embeddingProvider: "none",
      indexedChunksScanned: 0
    }
  };
}

type Practice = AyurvedaYogaRecommendation["asanas"][number];

/** At most eight practices, each with a name and short string fields. */
function coercePractices(raw: unknown): Practice[] {
  if (!Array.isArray(raw)) return [];
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  return raw
    .filter((p): p is Record<string, unknown> => !!p && typeof p === "object" && typeof (p as { name?: unknown }).name === "string")
    .slice(0, 8)
    .map((p) => ({
      name: text(p.name, 120),
      purpose: text(p.purpose, 300),
      howTo: text(p.howTo, 600),
      duration: text(p.duration, 80),
      frequency: text(p.frequency, 80),
    })) as Practice[];
}

/**
 * The corpus-grounded recommendation when a model can write one, else the
 * curated static guide for the same condition (every registry disease has
 * one). The caller is told which it got. Roadmap finding BE-11.
 */
export async function suggestAyurvedaYogaWithFallback(
  diseaseSlug: string
): Promise<{ result: AyurvedaYogaRecommendation; fallback: false } | { result: AyurvedaYogaRecommendation; fallback: true; reason: string }> {
  if (!getDiseaseBySlug(diseaseSlug)) throw new ValidationError(`Unknown disease slug: ${diseaseSlug}`);
  try {
    return { result: await suggestAyurvedaYogaForDisease(diseaseSlug), fallback: false };
  } catch (e) {
    const fallback = getInstantYogaRecommendation(diseaseSlug);
    if (!fallback) throw e;
    const reason = e instanceof LlmRefusedError ? e.code : "generation_failed";
    console.warn(`[ayurveda/yoga] static guide for ${diseaseSlug} (${reason}):`, e instanceof Error ? e.message : e);
    return { result: fallback, fallback: true, reason };
  }
}

export async function suggestAyurvedaYogaForDisease(
  diseaseSlug: string
): Promise<AyurvedaYogaRecommendation> {
  const disease = getDiseaseBySlug(diseaseSlug);
  if (!disease) throw new ValidationError(`Unknown disease slug: ${diseaseSlug}`);

  const query =
    `${disease.name}. Suggest yoga asanas and pranayama suitable for this condition ` +
    `from classical yoga/ayurveda texts, including precautions and contraindications.`;

  const queryVec = await embedText(query, { purpose: "query" });

  // The local index first (every catalogued book, Float32 vectors); the
  // database only for books it lacks, through the breaker, so a failing
  // database does not hold up the answer.
  const local = listFileSources().filter((s) => s.dims === queryVec.length);
  const localChunks = local.reduce((n, s) => n + s.count, 0);
  const missing = missingFileSources(
    AYURVEDA_SOURCES.filter((s) => s.enabledByDefault).map((s) => s.id),
    queryVec.length
  );
  const heldSlugs = local.map((s) => `ayu_src_${s.sourceId}`.replace(/[^a-zA-Z0-9_]+/g, "_"));
  // Without local books of this vector size the database is the only grounding,
  // so its read gets the longer time limit and the short cooldown.
  const corpus = missing.length
    ? ((await readAyuDb(
        "yoga corpus",
        () =>
          prismaAyu.ragChunk.findMany({
            where: {
              question: {
                kind: QuestionKind.BANK,
                slug: heldSlugs.length ? { startsWith: "ayu_src_", notIn: heldSlugs } : { startsWith: "ayu_src_" }
              }
            },
            take: MAX_CHUNKS_SCAN,
            orderBy: { createdAt: "desc" }
          }),
        { localFallback: local.length > 0 }
      )) ?? [])
    : [];

  const matches: Array<{
    id: string;
    score: number;
    content: string;
    meta: any;
  }> = [];

  for (const c of corpus) {
    const emb = embeddingFromJson(c.embedding);
    if (!emb?.length || emb.length !== queryVec.length) continue;
    matches.push({
      id: c.id,
      score: cosineSimilarity(queryVec, emb),
      content: c.content,
      meta: c.meta
    });
  }
  for (const hit of scanFileCorpus(queryVec, TOP_K)) {
    matches.push({
      id: `${String(hit.meta.sourceId ?? "unknown")}:${String(hit.meta.chunkIndex ?? "?")}`,
      score: hit.score,
      content: hit.content,
      meta: hit.meta
    });
  }

  matches.sort((a, b) => b.score - a.score);
  const top = matches.slice(0, TOP_K);
  if (!top.length) {
    throw new Error(
      "Ayurveda corpus is empty (or embedding mismatch). Run `npm run db:train-ayurveda` with the same RAG_EMBEDDING_PROVIDER, then retry."
    );
  }

  const context = top
    .map((m, i) => {
      const meta = (m.meta ?? {}) as any;
      const srcTitle = String(meta.sourceTitle ?? "Unknown source");
      const srcId = String(meta.sourceId ?? "unknown");
      const url = String(meta.sourceUrl ?? "");
      const quote = String(m.content).slice(0, 700);
      return [
        `SOURCE_${i + 1}`,
        `sourceId: ${srcId}`,
        `sourceTitle: ${srcTitle}`,
        `url: ${url}`,
        `quote: ${quote}`
      ].join("\n");
    })
    .join("\n");

  const system = [
    "You are an Ayurveda-aligned yoga and pranayama recommender.",
    "You must output ONLY valid JSON (no markdown, no extra text).",
    "Do NOT suggest gym/exercise routines. Only yoga asanas and pranayama/breathwork.",
    "Be conservative: include contraindications and safety notes.",
    "Use the provided sources as grounding. Every recommendation must cite at least one source.",
    "",
    "Return JSON with this exact shape:",
    "{",
    '  "diseaseSlug": string,',
    '  "diseaseName": string,',
    '  "intent": string,',
    '  "asanas": [{"name": string, "purpose"?: string, "howTo"?: string, "duration"?: string, "frequency"?: string}],',
    '  "pranayama": [{"name": string, "purpose"?: string, "howTo"?: string, "duration"?: string, "frequency"?: string}],',
    '  "contraindications": string[],',
    '  "citations": [{"sourceId": string, "sourceTitle": string, "url": string, "quote": string}]',
    "}",
    "",
    "Rules:",
    "- Provide 3–8 asanas, 2–6 pranayama items.",
    "- citations.sourceId MUST be one of the provided sourceId values above (NOT SOURCE_1, SOURCE_2, ...).",
    "- citations.quote MUST be copied exactly (or a contiguous substring) from the provided quote blocks (not invented).",
    "- If sources do not explicitly mention a disease, infer conservatively and cite general guidance passages about pranayama/asana safety.",
  ].join("\n");

  const user = [
    `Disease: ${disease.name} (slug: ${disease.slug})`,
    "",
    "Grounding sources:",
    context
  ].join("\n");

  const llm = await synthesizeFreeLlm(system, user);
  if (llm.refused) throw new LlmRefusedError(llm.refused, llm.lastError ?? "Language-model answers are not available right now.");
  if (!llm.text) {
    throw new Error(
      `No LLM configured (or call failed). Set GROQ_API_KEY (preferred) or GEMINI_API_KEY. ${llm.lastError ? `Last error: ${llm.lastError}` : ""}`.trim()
    );
  }

  const parsed = extractFirstJsonObject(llm.text);

  // The model's arrays are coerced to the documented shape; an answer with no
  // usable asana is a failed generation, not an empty recommendation.
  const asanas = coercePractices(parsed.asanas);
  if (asanas.length === 0) throw new Error("Model output had no usable asanas.");
  const result: AyurvedaYogaRecommendation = {
    diseaseSlug: disease.slug,
    diseaseName: disease.name,
    intent: String(parsed.intent ?? "Yoga and pranayama suggestions (educational).").slice(0, 400),
    asanas,
    pranayama: coercePractices(parsed.pranayama),
    contraindications: Array.isArray(parsed.contraindications)
      ? parsed.contraindications.filter((c: unknown): c is string => typeof c === "string").slice(0, 10).map((c: string) => c.slice(0, 300))
      : [],
    citations: coerceCitations(parsed.citations, top),
    meta: {
      llmProvider: llm.provider,
      embeddingProvider: getActiveEmbedProvider(),
      indexedChunksScanned: corpus.length + localChunks
    }
  };

  return result;
}

