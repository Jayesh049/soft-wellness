import type { Prisma } from "@prisma/client";
import { QuestionKind } from "@prisma/client";
import { prismaAyu } from "../lib/prisma.js";
import { embedText } from "../rag/embed.js";
import { chunkTextWithOffsets } from "../rag/textChunks.js";
import { appendFileChunks, clearFileSource } from "../rag/fileCorpusStore.js";
import type { AyurvedaSource } from "./sources.js";

function ayurvedaQuestionSlug(sourceId: string): string {
  return `ayu_src_${sourceId}`.replace(/[^a-zA-Z0-9_]+/g, "_");
}

function stripHtmlToText(html: string): string {
  // Very small / dependency-free HTML->text. Good enough for sacred-texts pages.
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  const withBreaks = withoutScripts
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/li>/gi, "\n");
  const text = withBreaks.replace(/<[^>]+>/g, " ");
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchText(url: string): Promise<{ text: string; contentType?: string }> {
  const timeoutMs = Math.min(
    Math.max(Number(process.env.AYURVEDA_FETCH_TIMEOUT_MS ?? "20000"), 3000),
    120_000
  );
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  const res = await fetch(url, {
    signal: controller.signal,
    headers: {
      // Some sources block empty UA; keep it simple.
      "User-Agent": "agents-assemble-sharp-mcp/0.1 (ayurveda-ingest)",
      Accept: "text/plain,text/html,application/xhtml+xml"
    }
  }).finally(() => clearTimeout(t));
  const contentType = res.headers.get("content-type") ?? undefined;
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`Fetch failed ${res.status} for ${url}: ${raw.slice(0, 200)}`);
  }
  const isHtml =
    (contentType?.includes("text/html") ?? false) || /^\s*<!doctype html/i.test(raw);
  return { text: isHtml ? stripHtmlToText(raw) : raw.trim(), contentType };
}

async function ensureQuestionForSource(source: AyurvedaSource): Promise<{ id: string; slug: string }> {
  const slug = ayurvedaQuestionSlug(source.id);
  const existing = await prismaAyu.question.findUnique({ where: { slug }, select: { id: true, slug: true } });
  if (existing) return existing;
  const created = await prismaAyu.question.create({
    data: {
      slug,
      title: source.title,
      promptText: `Ayurveda/Yoga corpus source: ${source.title}`,
      kind: QuestionKind.BANK
    },
    select: { id: true, slug: true }
  });
  return created;
}

export type AyurvedaIngestResult = {
  sourceId: string;
  questionSlug: string;
  urlsFetched: number;
  chunksAdded: number;
  failures: Array<{ url: string; error: string }>;
};

export async function rebuildAyurvedaCorpusForSource(
  source: AyurvedaSource,
  preloadedText?: string
): Promise<AyurvedaIngestResult> {
  // Storage decision (user, 19 Jul): Postgres is frozen where it is (512MB
  // Neon cap, nothing deleted) — sources trained from now on go to the local
  // file store (data/corpus-index/, S3-syncable). AYURVEDA_STORE=pg restores
  // the old behaviour.
  const useFileStore = (process.env.AYURVEDA_STORE ?? "file") !== "pg";

  const q = useFileStore
    ? { id: "", slug: `ayu_src_${source.id}`.replace(/[^a-zA-Z0-9_]+/g, "_") }
    : await ensureQuestionForSource(source);
  if (useFileStore) {
    clearFileSource(source.id);
  } else {
    await withDbRetry(() => prismaAyu.ragChunk.deleteMany({ where: { questionId: q.id } }));
  }

  let urlsFetched = 0;
  let chunksAdded = 0;
  let chunkIndex = 0;
  const failures: AyurvedaIngestResult["failures"] = [];
  const maxChunks = Math.min(
    Math.max(Number(process.env.AYURVEDA_MAX_CHUNKS_PER_SOURCE ?? "800"), 50),
    20_000
  );

  // Serverless poolers (Neon) drop long-lived connections mid-run; batched
  // createMany + retry keeps bulk indexing alive and cuts network round trips
  // from one-per-chunk to one-per-batch.
  const BATCH = Math.min(Math.max(Number(process.env.AYURVEDA_DB_BATCH ?? "25"), 1), 200);

  async function withDbRetry<T>(fn: () => Promise<T>): Promise<T> {
    // Neon serverless can suspend and take ~30s to wake — the backoff window
    // must outlive that (2+5+10+20+40+60 ≈ 2.3 min total). Declared inside the
    // hoisted function so early callers never hit the const's dead zone.
    const delays = [2000, 5000, 10_000, 20_000, 40_000, 60_000];
    let lastError: unknown;
    for (const delay of delays) {
      try {
        return await fn();
      } catch (e) {
        lastError = e;
        await new Promise((r) => setTimeout(r, delay));
      }
    }
    throw lastError;
  }

  async function ingestText(text: string, sourceUrl: string) {
    if (!text.trim()) return;
    const pieces = chunkTextWithOffsets(text, 1400);
    let batch: Prisma.RagChunkCreateManyInput[] = [];

    const flush = async () => {
      if (!batch.length) return;
      const rows = batch;
      batch = [];
      if (useFileStore) {
        appendFileChunks(
          source.id,
          source.title,
          rows.map((r) => ({
            content: r.content as string,
            meta: r.meta as Record<string, unknown>,
            embedding: r.embedding as unknown as number[]
          }))
        );
      } else {
        await withDbRetry(() => prismaAyu.ragChunk.createMany({ data: rows }));
      }
      chunksAdded += rows.length;
    };

    for (const piece of pieces) {
      if (chunksAdded + batch.length >= maxChunks) break;
      const content = `[${source.title}]\n${piece.text}`;
      const vec = await embedText(content, { purpose: "corpus" });
      const meta: Prisma.InputJsonValue = {
        kind: "ayurveda-source-chunk",
        sourceId: source.id,
        sourceTitle: source.title,
        sourceUrl,
        license: source.license,
        chunkIndex: chunkIndex++,
        charStart: piece.charStart,
        lineStart: piece.lineStart,
        lineEnd: piece.lineEnd
      };
      batch.push({
        questionId: q.id,
        content,
        meta,
        embedding: vec as unknown as Prisma.InputJsonValue
      });
      if (batch.length >= BATCH) await flush();
    }
    await flush();
  }

  if (preloadedText && preloadedText.length > 2000) {
    // Use local file — no network fetch needed
    await ingestText(preloadedText, `local:data/ayurveda-books/${source.id}.txt`);
    urlsFetched = 1;
  } else {
    for (const url of source.urls) {
      try {
        const { text } = await fetchText(url);
        urlsFetched++;
        await ingestText(text, url);
      } catch (e: any) {
        failures.push({ url, error: e?.message ? String(e.message) : "Unknown error" });
      }
    }
  }

  return {
    sourceId: source.id,
    questionSlug: q.slug,
    urlsFetched,
    chunksAdded,
    failures
  };
}

