/**
 * LLM spend control. Three independent switches, checked before any provider
 * is called:
 *
 *   LLM_DISABLED=1               kill switch: every LLM-backed route answers
 *                                503 llm_unavailable with a deterministic fallback
 *   LLM_USER_DAILY_LIMIT (50)    calls per user (or per client address when
 *                                anonymous) per UTC day
 *   LLM_GLOBAL_DAILY_LIMIT (2000) calls per process per UTC day, the spend cap
 *
 * Counters live in memory and roll over at midnight UTC. They bound the bill of
 * one instance; a shared store is the upgrade path for several.
 */

/** 1, true or yes (any case) switch every LLM call off. */
export function llmDisabled(): boolean {
  return ["1", "true", "yes"].includes((process.env.LLM_DISABLED ?? "").trim().toLowerCase());
}

export type QuotaDecision = { ok: true } | { ok: false; code: "llm_disabled" | "user_quota" | "global_quota"; message: string };

type Day = { date: string; perKey: Map<string, number>; total: number };

let day: Day = { date: today(), perKey: new Map(), total: 0 };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function rollover(): Day {
  const d = today();
  if (day.date !== d) day = { date: d, perKey: new Map(), total: 0 };
  return day;
}

function limit(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

/** Whether an LLM call may be made for this caller, counting it when yes. */
export function takeLlmQuota(callerKey: string): QuotaDecision {
  if (llmDisabled()) {
    return { ok: false, code: "llm_disabled", message: "Language-model answers are switched off on this server." };
  }
  const d = rollover();
  const globalLimit = limit("LLM_GLOBAL_DAILY_LIMIT", 2000);
  if (d.total >= globalLimit) {
    return { ok: false, code: "global_quota", message: "The daily language-model budget for this server is used up. Try again tomorrow." };
  }
  const userLimit = limit("LLM_USER_DAILY_LIMIT", 50);
  const used = d.perKey.get(callerKey) ?? 0;
  if (used >= userLimit) {
    return { ok: false, code: "user_quota", message: `You have used today's ${userLimit} language-model answers. Try again tomorrow.` };
  }
  d.perKey.set(callerKey, used + 1);
  d.total += 1;
  return { ok: true };
}

/** Usage so far today, for /api/health style reporting and tests. */
export function llmQuotaStatus(): { date: string; total: number; globalLimit: number; userLimit: number; disabled: boolean } {
  const d = rollover();
  return {
    date: d.date,
    total: d.total,
    globalLimit: limit("LLM_GLOBAL_DAILY_LIMIT", 2000),
    userLimit: limit("LLM_USER_DAILY_LIMIT", 50),
    disabled: llmDisabled()
  };
}

/** Tests only: forget today's counters. */
export function resetLlmQuota(): void {
  day = { date: today(), perKey: new Map(), total: 0 };
}
