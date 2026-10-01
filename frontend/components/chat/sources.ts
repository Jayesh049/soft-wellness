import type { IconName } from "../ds/icons";
import { humanize } from "../ds/format";

/** What `sourcesUsed` ids from /api/chat/patient mean, in plain words. */
export type SourceInfo = {
  id: string;
  label: string;
  icon: IconName;
  kind: "retrieval" | "model" | "attachment" | "other";
  description: string;
};

const PROVIDERS: Record<string, string> = {
  groq: "Groq",
  gemini: "Gemini",
  anthropic: "Claude",
  openai: "OpenAI"
};

export function providerName(id: string | null | undefined): string | null {
  if (!id) return null;
  const k = id.toLowerCase();
  return PROVIDERS[k] ?? humanize(id);
}

export function describeSource(id: string, ragSource?: string | null): SourceInfo {
  switch (id) {
    case "care-tips-rag":
      return {
        id,
        label: "Care tips library",
        icon: "book-open-text",
        kind: "retrieval",
        description: "Passages retrieved from the built-in care-education tips."
      };
    case "web_rag":
      return {
        id,
        label: ragSource === "wikipedia_live" ? "Wikipedia · live" : "Wikipedia",
        icon: "globe",
        kind: "retrieval",
        description: "Background fetched from Wikipedia for this question."
      };
    case "pdf_excerpt":
      return {
        id,
        label: "Medical PDF excerpt",
        icon: "file-text",
        kind: "retrieval",
        description: "Excerpts from an indexed medical reference PDF."
      };
    case "image_attachment_meta":
      return { id, label: "Image attachment", icon: "image", kind: "attachment", description: "Details of an attached image." };
  }
  const llm = id.match(/^llm_(.+)$/i);
  if (llm) {
    const name = providerName(llm[1]) ?? "Language";
    return {
      id,
      label: `${name} LLM`,
      icon: "sparkles",
      kind: "model",
      description: `The answer was written by the ${name} language model from the retrieved context.`
    };
  }
  return { id, label: humanize(id), icon: "info", kind: "other", description: "Source reported by the API." };
}

/** Retrieval first, then the model — the order a reader checks provenance. */
export function orderedSources(ids: string[], ragSource?: string | null): SourceInfo[] {
  const rank = { retrieval: 0, attachment: 1, model: 2, other: 3 } as const;
  const seen = new Set<string>();
  return ids
    .filter((id) => (seen.has(id) ? false : (seen.add(id), true)))
    .map((id) => describeSource(id, ragSource))
    .sort((a, b) => rank[a.kind] - rank[b.kind]);
}
