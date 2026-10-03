/**
 * fetch for the signed-in session.
 *
 * The session lives in two httpOnly cookies set by the API: a 15-minute
 * access cookie and a refresh cookie scoped to /api/platform/auth. Script
 * never sees either. Requests go same-origin through the Next.js /api proxy,
 * so the browser attaches the cookies itself.
 *
 * The API also sets `sw_exp`, a readable cookie holding only the time the
 * access cookie runs out. Routes that work signed in or anonymous (chat,
 * report analysis) cannot answer 401 when the access cookie has quietly gone,
 * so the session is renewed ahead of time: before each sessionFetch call and
 * from a keep-alive while a page is open. A 401 still triggers one refresh
 * and one retry.
 *
 * A small, non-secret "signed in" hint in localStorage lets pages render the
 * right shell before /auth/me answers. It is a UI hint only; the API decides.
 */

const HINT_KEY = "platform_signed_in";
const EXPIRY_COOKIE = "sw_exp";
/** Renew when the access cookie has less than this left. */
const RENEW_BEFORE_MS = 60_000;

export function hasSessionHint(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSessionHint(on: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (on) window.localStorage.setItem(HINT_KEY, "1");
    else window.localStorage.removeItem(HINT_KEY);
    // Tokens kept in localStorage by earlier versions are dead weight now; never leave them readable.
    window.localStorage.removeItem("platform_token");
  } catch {
    /* storage unavailable */
  }
}

/** When the access cookie runs out (ms since epoch), or null when there is no session to renew. */
function accessExpiresAt(): number | null {
  if (typeof document === "undefined") return null;
  for (const part of document.cookie.split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === EXPIRY_COOKIE) {
      const seconds = Number(value);
      return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
    }
  }
  return null;
}

let refreshing: Promise<boolean> | null = null;

/** One refresh at a time; concurrent callers wait for the same answer. */
export function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch("/api/platform/auth/refresh", { method: "POST", credentials: "same-origin" })
      .then((r) => {
        // 409: another tab refreshed a moment earlier; the shared cookie jar already has the new pair.
        const ok = r.ok || r.status === 409;
        // Only a definite refusal ends the session here. A server or network
        // error leaves the cookies and the hint alone for the next attempt.
        if (ok || r.status === 401) setSessionHint(ok);
        return ok;
      })
      .catch(() => false)
      .finally(() => {
        // Let the next expiry trigger a fresh attempt.
        setTimeout(() => {
          refreshing = null;
        }, 0);
      });
  }
  return refreshing;
}

/** Renew the session if its access cookie is about to run out (or already has). */
export async function ensureFreshSession(): Promise<void> {
  const exp = accessExpiresAt();
  if (exp !== null && exp - Date.now() < RENEW_BEFORE_MS) await refreshSession();
}

let keepAliveStarted = false;

/**
 * Keep the access cookie fresh while a page is open, so calls made with a
 * plain fetch (report upload, hub pages) are still signed in after 15 idle
 * minutes. Runs once per page load; cheap when there is no session.
 */
export function startSessionKeepAlive(): void {
  if (keepAliveStarted || typeof window === "undefined") return;
  keepAliveStarted = true;
  const tick = () => void ensureFreshSession();
  window.setInterval(tick, 30_000);
  // Timers are throttled in background tabs and stop during sleep; check again on return.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") tick();
  });
  window.addEventListener("focus", tick);
  tick();
}

function isAuthPath(input: RequestInfo | URL): boolean {
  const u = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  return /\/api\/platform\/auth\/(refresh|login|register|google|2fa\/verify|logout)/.test(u);
}

/** Same-origin fetch with the session cookies, renewed ahead of expiry and retried once after a refresh on 401. */
export async function sessionFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const go = () => fetch(input, { ...init, credentials: "same-origin" });
  if (isAuthPath(input)) return go();
  await ensureFreshSession();
  const res = await go();
  if (res.status !== 401) return res;
  return (await refreshSession()) ? go() : res;
}

/**
 * Sign out this device on the server, which revokes the refresh token and
 * clears the httpOnly cookies. Returns false when the server did not confirm
 * it (offline, server error): the caller must say so, because the refresh
 * cookie would otherwise keep the session alive for up to 30 days.
 */
export async function serverLogout(): Promise<boolean> {
  let ok = false;
  try {
    const r = await fetch("/api/platform/auth/logout", { method: "POST", credentials: "same-origin" });
    ok = r.ok;
  } catch {
    ok = false;
  }
  if (ok) setSessionHint(false);
  return ok;
}
