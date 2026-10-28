"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { fetchMe, isSignedInHint } from "../../lib/platform-client";
import { fetchAnswerHistory, extractQaFromRow } from "../../lib/answer-history";
import { loadHistory } from "../../lib/history";
import { imagingHistoryMeta } from "../../lib/score";
import { loadReportOrganSession } from "../../lib/report-organ-session";

/* ---- Signed-in platform user (optional — the medical workspace works for guests) ---- */
export type SessionUser = { name: string; email: string; role: "DOCTOR" | "PATIENT" } | null;

export function useSessionUser(): { user: SessionUser; loading: boolean } {
  const [user, setUser] = useState<SessionUser>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    if (!isSignedInHint()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the sign-in hint is in browser storage (read after mount); signed in, this effect asks /auth/me
      setLoading(false);
      return;
    }
    // /auth/me never redirects; an expired session simply leaves us as a guest.
    fetchMe()
      .then((d) => {
        if (!cancelled && d?.user) setUser({ name: d.user.name, email: d.user.email, role: d.user.role });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return { user, loading };
}

/* ---- Live system status from the real API probes ------------------------------------- */
export type SystemHealth = {
  state: "checking" | "online" | "degraded" | "offline";
  api: boolean | null;
  db: boolean | null;
  llmProvider: string | null;
  detail: string;
  checkedAt: number | null;
};

async function probe(path: string, timeoutMs = 5000): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(path, { cache: "no-store", signal: ctrl.signal });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok && body.ok !== false, body };
  } catch {
    return { ok: false, body: {} };
  } finally {
    window.clearTimeout(t);
  }
}

export function useSystemHealth(pollMs = 60_000, enabled = true): SystemHealth & { refresh: () => void } {
  const [h, setH] = useState<SystemHealth>({ state: "checking", api: null, db: null, llmProvider: null, detail: "Checking services…", checkedAt: null });

  const run = useCallback(async () => {
    const [api, ready] = await Promise.all([probe("/api/health"), probe("/api/ready")]);
    const llm = typeof api.body.llmProvider === "string" && api.body.llmProvider !== "none" ? (api.body.llmProvider as string) : null;
    if (!api.ok) {
      setH({ state: "offline", api: false, db: null, llmProvider: null, detail: "API unreachable — start the backend on :3333", checkedAt: Date.now() });
    } else if (!ready.ok) {
      setH({ state: "degraded", api: true, db: false, llmProvider: llm, detail: "Database unreachable — history & RAG paused", checkedAt: Date.now() });
    } else {
      setH({ state: "online", api: true, db: true, llmProvider: llm, detail: llm ? `API · Database · ${llm[0]!.toUpperCase()}${llm.slice(1)}` : "API · Database", checkedAt: Date.now() });
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- polls the health endpoints (now, on an interval and on focus); run() sets state when they answer
    void run();
    const id = window.setInterval(() => void run(), pollMs);
    const onFocus = () => void run();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [run, pollMs, enabled]);

  return { ...h, refresh: () => void run() };
}

/* ---- Shared shell state (one health poller for the whole app) ------------------------ */
export type ShellShared = { health: SystemHealth & { refresh: () => void }; user: SessionUser };

export const ShellContext = createContext<ShellShared | null>(null);

/** Health from the app shell when available; polls on its own only outside the shell. */
export function useSharedSystemHealth(): SystemHealth & { refresh: () => void } {
  const shared = useContext(ShellContext);
  const own = useSystemHealth(60_000, !shared);
  return shared?.health ?? own;
}

/** Signed-in user from the app shell (null for guests or outside the shell). */
export function useShellUser(): SessionUser {
  return useContext(ShellContext)?.user ?? null;
}

/* ---- Recent activity: stored Q&A + detections on this device + last report ----------- */
export type ActivityItem = {
  id: string;
  kind: "chat" | "imaging" | "clinical" | "report";
  title: string;
  meta: string;
  at: number;
  href: string;
};

export function useRecentActivity(
  categoryOf: (slug: string) => "imaging" | "clinical" | "signal" | undefined,
  limit = 6
): { items: ActivityItem[]; loading: boolean; error: boolean; reload: () => void } {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const out: ActivityItem[] = [];
    for (const h of loadHistory().slice(0, limit)) {
      const cat = categoryOf(h.slug);
      out.push({
        id: `det-${h.at}`,
        kind: cat === "imaging" ? "imaging" : "clinical",
        title: `${h.name} — ${h.classification.replace(/[_-]+/g, " ")}`,
        // An imaging score is not a calibrated probability: score and band, never a percentage.
        meta: cat === "imaging" ? imagingHistoryMeta(h.score, h.riskLevel) : `${Math.round(h.confidence * 100)}% confidence · ${h.riskLevel} risk`,
        at: new Date(h.at).getTime(),
        href: `/diseases/${h.slug}`
      });
    }
    const rep = loadReportOrganSession();
    if (rep) {
      out.push({
        id: `rep-${rep.analyzedAt}`,
        kind: "report",
        title: rep.filename ? `Lab report analyzed — ${rep.filename}` : "Lab report analyzed",
        meta: `${rep.organReport.organsWithData} organ systems · ${rep.organReport.totalMeasured} values`,
        at: rep.analyzedAt,
        href: "/report/results/overview"
      });
    }
    let failed = false;
    try {
      const rows = await fetchAnswerHistory(limit);
      for (const r of rows) {
        const { question } = extractQaFromRow(r);
        out.push({
          id: `qa-${r.id}`,
          kind: "chat",
          title: question,
          meta: "Patient Chat",
          at: new Date(r.createdAt).getTime(),
          href: `/history?open=${encodeURIComponent(`qa-${r.id}`)}`
        });
      }
    } catch {
      failed = true;
    }
    out.sort((a, b) => b.at - a.at);
    setItems(out.slice(0, limit));
    setError(failed && out.length === 0);
    setLoading(false);
  }, [categoryOf, limit]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads recent activity from browser storage and the API after mount; load() marks it as loading
    void load();
  }, [load]);

  return { items, loading, error, reload: () => void load() };
}
