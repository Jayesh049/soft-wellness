import type { FeatureExtractionPipeline } from "@huggingface/transformers";
import { geminiEmbedText, hasGeminiApiKey } from "./gemini.js";
import { fetchWithTimeout } from "../lib/fetchWithTimeout.js";

const OPENAI_EMBED_URL = "https://api.openai.com/v1/embeddings";
const DEFAULT_OPENAI_MODEL = "text-embedding-3-small";
const LOCAL_MODEL =
  process.env.RAG_LOCAL_EMBED_MODEL?.trim() || "Xenova/all-MiniLM-L6-v2";
const MAX_INPUT_CHARS = 12_000;

export type EmbedProvider = "openai" | "local" | "gemini";

export type EmbedTextOptions = {
  /** For Gemini only: corpus chunks vs user query (different task types). Ignored for OpenAI/local. */
  purpose?: "corpus" | "query";
};

function resolveProvider(): EmbedProvider {
  const mode = (process.env.RAG_EMBEDDING_PROVIDER ?? "auto").toLowerCase();
  if (mode === "gemini") return "gemini";
  if (mode === "openai") return "openai";
  if (mode === "local") return "local";
  if (mode === "auto") {
    if (hasGeminiApiKey()) return "gemini";
    if (process.env.OPENAI_API_KEY?.trim()) return "openai";
    return "local";
  }
  throw new Error(
    `Invalid RAG_EMBEDDING_PROVIDER "${process.env.RAG_EMBEDDING_PROVIDER}". Use auto, gemini, openai, or local.`
  );
}

/*
 * The stored local-provider vectors (data/corpus-index, local RagChunk rows) were
 * built with @xenova/transformers 2.x. Two of its defaults changed in
 * @huggingface/transformers 4.x, and each one moves every vector, so both are
 * pinned back here. Changing either one means re-embedding the stored corpus first.
 *
 * - Weights: 2.x loaded the 8-bit onnx/model_quantized.onnx (23 MB); 4.x on Node
 *   loads the fp32 onnx/model.onnx (90 MB) unless told otherwise.
 * - Accent stripping: 4.x drops every combining mark (Unicode Mn), which removes
 *   Devanagari vowel signs and viramas; 2.x dropped only U+0300 to U+036F. With the
 *   4.x rule, some Sanskrit chunks fell to cosine 0.39 against their own stored vectors.
 *
 * With both pinned, re-embedded chunks score 0.993 or more against their stored
 * vectors across all 80 sources (tests/test-embed-local.ts checks a sample).
 */
const LOCAL_DTYPE = "q8";

function keepLegacyAccentStripping(extractor: FeatureExtractionPipeline): void {
  const normalizer = (
    extractor.tokenizer as unknown as {
      _tokenizer?: { normalizer?: { strip_accents?: (text: string) => string } };
    }
  )._tokenizer?.normalizer;
  if (typeof normalizer?.strip_accents !== "function") {
    console.warn(
      `[embed] ${LOCAL_MODEL}: no BERT accent-stripping hook found; local vectors may not match the stored corpus.`
    );
    return;
  }
  normalizer.strip_accents = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

async function loadLocalExtractor(): Promise<FeatureExtractionPipeline> {
  // Loaded only when local embeddings are actually used: the ONNX runtime is
  // large and most deployments embed with Gemini or OpenAI.
  const { pipeline, env } = await import("@huggingface/transformers");
  // The library caches downloaded models under its own folder in node_modules,
  // which the container runtime user cannot write. The Dockerfiles point this
  // at a fixed writable directory instead.
  const cacheDir = process.env.TRANSFORMERS_CACHE_DIR?.trim();
  if (cacheDir) env.cacheDir = cacheDir;
  const extractor = (await pipeline("feature-extraction", LOCAL_MODEL, {
    dtype: LOCAL_DTYPE,
  })) as FeatureExtractionPipeline;
  keepLegacyAccentStripping(extractor);
  return extractor;
}

// The load is shared, not its result: concurrent first calls would otherwise each
// build their own pipeline and ONNX session.
let localExtractor: Promise<FeatureExtractionPipeline> | null = null;

function getLocalExtractor(): Promise<FeatureExtractionPipeline> {
  localExtractor ??= loadLocalExtractor().catch((err: unknown) => {
    // A failed load (for example a model download that timed out) is retried on the next call.
    localExtractor = null;
    throw err;
  });
  return localExtractor;
}

async function embedOpenAI(text: string): Promise<number[]> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) {
    throw new Error("OPENAI_API_KEY is required when RAG_EMBEDDING_PROVIDER=openai.");
  }
  const model = process.env.RAG_EMBEDDING_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
  const input =
    text.length > MAX_INPUT_CHARS ? text.slice(0, MAX_INPUT_CHARS) : text;

  const res = await fetchWithTimeout(OPENAI_EMBED_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify({ model, input })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      `OpenAI embeddings failed (${res.status}): ${errText.slice(0, 500)}`
    );
  }

  const data = (await res.json()) as {
    data?: Array<{ embedding: number[] }>;
  };
  const vec = data.data?.[0]?.embedding;
  if (!vec?.length) throw new Error("OpenAI embeddings response missing vector.");
  return vec;
}

async function embedLocal(text: string): Promise<number[]> {
  const input =
    text.length > MAX_INPUT_CHARS ? text.slice(0, MAX_INPUT_CHARS) : text;
  const extractor = await getLocalExtractor();
  const out = await extractor(input, { pooling: "mean", normalize: true });
  const data = out?.data;
  if (!data) throw new Error("Local embedding produced no tensor data.");
  return Array.from(data as Float32Array | number[]);
}

/**
 * Embeds text.
 * - **auto:** Gemini key → Gemini; else OpenAI key → OpenAI; else local Transformers.js.
 * - Use `purpose: "corpus"` when indexing chunks, `purpose: "query"` for the user question (Gemini only).
 */
export async function embedText(
  text: string,
  options?: EmbedTextOptions
): Promise<number[]> {
  const provider = resolveProvider();
  const purpose = options?.purpose ?? "corpus";
  if (provider === "openai") return embedOpenAI(text);
  if (provider === "gemini") return geminiEmbedText(text, purpose);
  return embedLocal(text);
}

export function getActiveEmbedProvider(): EmbedProvider {
  return resolveProvider();
}
