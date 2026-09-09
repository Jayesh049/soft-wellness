/**
 * Hybrid Care Team search intent: lexicon, then LLM interpret, then MiniLM.
 * Chat-style: summarize what the user meant, then route to an organ/specialty.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { embedText } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";
import { synthesizeFreeLlm } from "../llm/freeLlm.js";

export type SearchIntent = {
  organ: string;
  slug: string;
  label: string;
  specialties: string[];
  confidence: number;
  source: "lexicon" | "embed" | "llm";
  understood: string;
};

export type SearchSuggestion = {
  query: string;
  organ: string;
  slug: string;
  label: string;
  specialties: string[];
};

type IntentRow = {
  id: string;
  organ: string;
  slug: string;
  label: string;
  specialties: string[];
  aliases: string[];
};

const EMBED_ACCEPT = 0.38;

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/care/search-intents.json");

let embedDocs: Array<{ row: IntentRow; vec: number[] }> | null = null;

function loadIntents(): IntentRow[] {
  const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as { intents?: IntentRow[] };
  return Array.isArray(raw.intents) ? raw.intents : [];
}

function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function defaultUnderstood(query: string, row: IntentRow) {
  const spec = row.specialties[0] || row.label;
  return `${query.trim()} is usually looked up as ${spec} (${row.organ}) care. Navigation help only, not a diagnosis.`;
}

function toIntent(
  row: IntentRow,
  confidence: number,
  source: SearchIntent["source"],
  understood?: string,
  query?: string
): SearchIntent {
  return {
    organ: row.organ,
    slug: row.slug,
    label: row.label,
    specialties: row.specialties,
    confidence,
    source,
    understood: understood || defaultUnderstood(query || row.label, row),
  };
}

function lexiconHit(q: string, rawQuery: string, rows: IntentRow[]): SearchIntent | null {
  const exact = rows.find((r) => r.aliases.some((a) => norm(a) === q) || norm(r.label) === q || norm(r.organ) === q);
  if (exact) return toIntent(exact, 1, "lexicon", undefined, rawQuery);
  const contained = rows.find((r) =>
    r.aliases.some((a) => {
      const al = norm(a);
      if (al.length < 4 && q !== al) return false;
      return q.includes(al) || (q.length >= 4 && al.startsWith(q));
    })
  );
  return contained ? toIntent(contained, 0.92, "lexicon", undefined, rawQuery) : null;
}

function intentDocument(row: IntentRow) {
  return [
    row.label,
    row.organ,
    row.specialties.join(" "),
    row.aliases.join(", "),
    `symptoms and body parts: ${row.aliases.slice(0, 12).join(", ")}`,
    `hospitals for ${row.label}`,
  ].join(". ");
}

async function embedRank(q: string, rows: IntentRow[]): Promise<{ row: IntentRow; score: number } | null> {
  try {
    if (!embedDocs) {
      embedDocs = [];
      for (const row of rows) {
        const vec = await embedText(intentDocument(row), { purpose: "corpus" });
        embedDocs.push({ row, vec });
      }
    }
    const queryVec = await embedText(q, { purpose: "query" });
    let best: { row: IntentRow; score: number } | null = null;
    for (const d of embedDocs) {
      if (d.vec.length !== queryVec.length) continue;
      const score = cosineSimilarity(queryVec, d.vec);
      if (!best || score > best.score) best = { row: d.row, score };
    }
    return best;
  } catch {
    return null;
  }
}

async function llmInterpret(
  query: string,
  rows: IntentRow[]
): Promise<{ row: IntentRow; understood: string } | null> {
  const allowed = rows.map((c) => c.organ).join(", ");
  try {
    const { text } = await synthesizeFreeLlm(
      "You help a wellness app understand a hospital search. The user typed a symptom or body-part phrase. Reply with JSON only: {\"organ\":\"<one allowed organ>\",\"understood\":\"<one sentence naming the body region/organ this likely refers to, then which specialty to look up>\"}. No diagnosis, no urgency, no invented hospitals. Navigation only.",
      `User typed: ${query}\nAllowed organs: ${allowed}`
    );
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const parsed = JSON.parse(m[0]) as { organ?: string; understood?: string };
    const organ = norm(parsed.organ || "");
    const row = rows.find((c) => c.organ === organ) || null;
    if (!row) return null;
    const understood = (parsed.understood || "").trim() || defaultUnderstood(query, row);
    return { row, understood };
  } catch {
    return null;
  }
}

export function listSearchIntentSuggestions(prefix: string, limit = 8): SearchSuggestion[] {
  const rows = loadIntents();
  const p = norm(prefix);
  const out: SearchSuggestion[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const terms = [row.organ, row.label, ...row.aliases];
    for (const term of terms) {
      const t = term.trim();
      if (!t) continue;
      const nt = norm(t);
      if (p) {
        const prefixOk = nt.startsWith(p) || (p.length >= 4 && (nt.includes(p) || p.includes(nt)));
        if (!prefixOk) continue;
      }
      const key = `${nt}|${row.organ}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        query: t,
        organ: row.organ,
        slug: row.slug,
        label: row.label,
        specialties: row.specialties,
      });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export async function resolveSearchIntent(query: string): Promise<SearchIntent | null> {
  const raw = query.trim();
  const q = norm(raw);
  if (q.length < 2) return null;
  const rows = loadIntents();
  if (!rows.length) return null;

  const lex = lexiconHit(q, raw, rows);
  if (lex) return lex;

  const llm = await llmInterpret(raw, rows);
  if (llm) return toIntent(llm.row, 0.8, "llm", llm.understood, raw);

  const ranked = await embedRank(q, rows);
  if (ranked && ranked.score >= EMBED_ACCEPT) {
    return toIntent(ranked.row, ranked.score, "embed", undefined, raw);
  }
  return null;
}
