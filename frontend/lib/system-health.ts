import { getServerApiBase } from "./api-base";

export type SystemHealth = {
  ok: boolean;
  detail: string;
};

/** Probe the API health endpoint for user-facing downtime copy. */
export async function probeSystemHealth(): Promise<SystemHealth> {
  const base = getServerApiBase();
  try {
    const res = await fetch(`${base}/api/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000)
    });
    const text = await res.text();
    let body: { ok?: boolean; db?: string; error?: string; service?: string } = {};
    try {
      body = JSON.parse(text) as typeof body;
    } catch {
      /* non-JSON */
    }
    if (!res.ok) {
      return {
        ok: false,
        detail: body.error || `API returned HTTP ${res.status}.`
      };
    }
    if (body.ok === false || body.db === "down") {
      return {
        ok: false,
        detail: body.error || "Database is unreachable."
      };
    }
    return {
      ok: true,
      detail: body.service ? `${body.service} is reachable.` : "API is reachable."
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Could not reach the API.";
    return {
      ok: false,
      detail: msg.includes("fetch") || msg.includes("ECONNREFUSED")
        ? "Cannot reach the API server (connection refused)."
        : msg
    };
  }
}
