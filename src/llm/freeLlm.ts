import { fetchWithTimeout } from "../lib/fetchWithTimeout.js";
import { currentCallerKey } from "../lib/requestContext.js";
import { takeLlmQuota, type QuotaDecision } from "./quota.js";

export type FreeLlmProvider = "anthropic" | "groq" | "gemini" | "none";

/** Every provider call gets the same deadline (roadmap: 15 s on every LLM call). */
export const LLM_TIMEOUT_MS = 15_000;

/** Thrown by callers that cannot answer without the model, so the API can say why (429 quota, 503 switched off). */
export class LlmRefusedError extends Error {
  readonly status: 429 | 503;
  constructor(
    readonly code: Exclude<QuotaDecision, { ok: true }>["code"],
    message: string
  ) {
    super(message);
    this.name = "LlmRefusedError";
    this.status = code === "llm_disabled" ? 503 : 429;
  }
}

/**
 * Gemini 2.5 and later count their thinking against maxOutputTokens, so a small
 * limit can leave the visible reply cut off after a few words (the yoga guide's
 * JSON stopped after 54 tokens once thinking had used 1342 of 1400). Every Gemini
 * call leaves this much room, and a reply that still stops at the limit is an
 * error, never a half answer.
 */
export const GEMINI_MAX_OUTPUT_TOKENS = 4096;

type GeminiReply = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
};

export function geminiReplyText(data: GeminiReply): string {
  const candidate = data.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") {
    throw new Error("Gemini stopped at its output limit, so the reply was cut off.");
  }
  return candidate?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
}

/** Groq models to try: GROQ_MODEL first, then the current defaults (Llama 3.x was retired in Aug 2026). */
export function groqModelCandidates(): string[] {
  const preferred = process.env.GROQ_MODEL?.trim();
  const out: string[] = preferred ? [preferred] : [];
  for (const m of ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]) {
    if (!out.includes(m)) out.push(m);
  }
  return out;
}

/**
 * Output settings for one Groq model. The gpt-oss models reason before they
 * answer, inside max_tokens: at 2048 the reasoning alone used 2046 tokens on the
 * yoga prompt and no answer came back, so they get low effort and more room.
 */
export function groqOutputLimits(model: string): { max_tokens: number; reasoning_effort?: "low" } {
  return model.startsWith("openai/gpt-oss") ? { max_tokens: 4096, reasoning_effort: "low" } : { max_tokens: 2048 };
}

export type FreeLlmChatMessage = {
  role: "user" | "assistant";
  content: string;
};

function providerChain(): FreeLlmProvider[] {
  const chain: FreeLlmProvider[] = [];
  // Claude (Haiku) is preferred when configured.
  if (process.env.ANTHROPIC_API_KEY?.trim()) chain.push("anthropic");
  if (process.env.GROQ_API_KEY?.trim()) chain.push("groq");
  if (process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim()) chain.push("gemini");
  return chain;
}

async function callAnthropic(system: string, user: string): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set.");
  const model = process.env.ANTHROPIC_MODEL?.trim() || "claude-haiku-4-5-20251001";
  const res = await fetchWithTimeout("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json"
    },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      temperature: 0.2,
      system,
      messages: [{ role: "user", content: user }]
    })
  });
  const raw = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Anthropic error (${res.status}): ${raw.slice(0, 400)}`);
  const data = JSON.parse(raw) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  return (data.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("")
    .trim();
}

async function callGroq(system: string, user: string): Promise<string> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new Error("GROQ_API_KEY is not set.");
  // A model Groq no longer serves (an old GROQ_MODEL) falls through to the defaults.
  let lastError = "";
  for (const model of groqModelCandidates()) {
    const res = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        ...groqOutputLimits(model),
        temperature: 0.2,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
        ]
      })
    });
    const raw = await res.text().catch(() => "");
    if (!res.ok) {
      lastError = `Groq ${model} (${res.status}): ${raw.slice(0, 300)}`;
      continue;
    }
    const data = JSON.parse(raw) as {
      choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
    };
    if (data.choices?.[0]?.finish_reason === "length") {
      lastError = `Groq ${model} stopped at its output limit, so the reply was cut off.`;
      continue;
    }
    return data.choices?.[0]?.message?.content?.trim() ?? "";
  }
  throw new Error(`Groq error: ${lastError}`);
}

async function callGemini(system: string, user: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  if (!key) throw new Error("GEMINI_API_KEY (or GOOGLE_API_KEY) is not set.");
  const model = process.env.GEMINI_GENERATE_MODEL?.trim() || "gemini-3.6-flash";
  // The key travels in a header, never in the URL (URLs end up in logs and proxies).
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS
        }
      })
    },
    LLM_TIMEOUT_MS
  );
  const raw = await res.text().catch(() => "");
  if (!res.ok) throw new Error(`Gemini error (${res.status}): ${raw.slice(0, 400)}`);
  return geminiReplyText(JSON.parse(raw) as GeminiReply);
}

export async function synthesizeFreeLlm(system: string, user: string): Promise<{
  provider: FreeLlmProvider;
  text: string;
  lastError?: string;
  /** Set when no provider was called because the caller is over quota or the switch is off. */
  refused?: Exclude<QuotaDecision, { ok: true }>["code"];
}> {
  const chain = providerChain();
  if (chain.length > 0) {
    const quota = takeLlmQuota(currentCallerKey() ?? "anonymous");
    if (!quota.ok) return { provider: "none", text: "", lastError: quota.message, refused: quota.code };
  }
  let lastError: string | undefined;
  for (const p of chain) {
    try {
      const text =
        p === "anthropic"
          ? await callAnthropic(system, user)
          : p === "groq"
            ? await callGroq(system, user)
            : await callGemini(system, user);
      if (text.trim()) return { provider: p, text: text.trim() };
      lastError = `${p}: empty response`;
    } catch (e: any) {
      lastError = e?.message ? String(e.message) : String(e);
    }
  }
  return { provider: "none", text: "", lastError };
}

