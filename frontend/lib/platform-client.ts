/**
 * API client for /api/platform (proxied same-origin via next.config rewrites).
 *
 * The session is two httpOnly cookies the API sets on sign-in; this file
 * never sees a token. "Signed in" for rendering purposes is a non-secret hint
 * (session-fetch.ts); /auth/me is the authority.
 */
import { hasSessionHint, serverLogout, sessionFetch, setSessionHint } from "./session-fetch";
import { safeNextPath } from "./safe-redirect";

const PENDING_KEY = "platform_pending_2fa";

/** UI hint only: true after a sign-in on this browser until sign-out or a refused session. */
export function isSignedInHint(): boolean {
  return hasSessionHint();
}

/** Forget local session state (the hint and any pending 2FA step). The cookies are cleared by the server. */
export function clearPlatformAuth() {
  setSessionHint(false);
  try {
    sessionStorage.removeItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage unavailable */
  }
}

/**
 * Sign out this device: the server revokes the session and clears the
 * cookies. Returns false when the server did not confirm it; the caller tells
 * the person and stays put instead of pretending they are signed out.
 */
export async function signOut(): Promise<boolean> {
  const ok = await serverLogout();
  if (!ok) return false;
  clearPlatformAuth();
  try {
    const { disconnectConsultSocket } = await import("./consult-socket");
    disconnectConsultSocket();
  } catch {
    /* socket never opened */
  }
  return true;
}

/** What to tell someone whose sign-out the server did not confirm. */
export const SIGN_OUT_FAILED = "Sign-out did not complete. Check your connection and try again.";

// The pending 2FA token is a 10-minute, single-use pre-auth token; it lives in
// sessionStorage (this tab only) between the password step and the code step.
export function setPending2fa(token: string) {
  sessionStorage.setItem(PENDING_KEY, token);
}

export function getPending2fa(): string | null {
  try {
    return sessionStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}

export type PlatformUser = {
  id: string;
  name: string;
  email: string;
  role: "DOCTOR" | "PATIENT";
  initials?: string;
  twoFactorEnabled?: boolean;
  passwordSet?: boolean;
  hasGoogle?: boolean;
};

export type AuthResult =
  | { step: "complete"; user: PlatformUser; userId?: string }
  | { step: "2fa_required"; pendingToken: string; user: PlatformUser }
  | { step: "needs_role"; email: string; name: string; googleId: string }
  | {
      step: "registered";
      email: string;
      name: string;
      role: "DOCTOR" | "PATIENT";
      message: string;
    };

type ApiAuthPayload = {
  ok?: boolean;
  step?: string;
  pendingToken?: string;
  user?: PlatformUser;
  userId?: string;
  email?: string;
  name?: string;
  role?: "DOCTOR" | "PATIENT";
  message?: string;
  googleId?: string;
  error?: string;
};

/** Map API JSON to a typed auth result. A completed sign-in has already set the session cookies. */
export function normalizeAuthResult(data: ApiAuthPayload): AuthResult {
  if (data.step === "needs_role" && data.email && data.googleId) {
    return {
      step: "needs_role",
      email: data.email,
      name: data.name ?? data.email,
      googleId: data.googleId
    };
  }
  if (data.step === "registered" && data.email) {
    return {
      step: "registered",
      email: data.email,
      name: data.name ?? data.email,
      role: data.role === "DOCTOR" || data.role === "PATIENT" ? data.role : "PATIENT",
      message: data.message ?? "Your account has been set up successfully",
    };
  }
  if (data.step === "2fa_required" && data.pendingToken && data.user) {
    return { step: "2fa_required", pendingToken: data.pendingToken, user: data.user };
  }
  if (data.step === "complete" && data.user) {
    return { step: "complete", user: data.user, userId: data.userId ?? data.user.id };
  }
  throw new Error(data.error ?? "Unexpected auth response");
}

async function platformFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };

  let res: Response;
  try {
    res = await sessionFetch(`/api/platform${path}`, { ...init, headers });
  } catch {
    throw new Error(
      "Cannot reach the API. Start the backend with npm run dev (port 3333), then try again."
    );
  }

  const text = await res.text();
  let data: (T & { error?: string }) | null = null;
  if (text) {
    try {
      data = JSON.parse(text) as T & { error?: string };
    } catch {
      if (!res.ok) {
        throw new Error(
          res.status >= 500
            ? "Server error. If you use Neon, wake the project at console.neon.tech, restart the backend, then try again."
            : text.slice(0, 160) || res.statusText
        );
      }
      throw new Error("Server returned an unexpected response. Is the backend running on port 3333?");
    }
  }

  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/")) {
    clearPlatformAuth();
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.assign(`/login?next=${next}`);
    throw new Error("Session expired. Please sign in again.");
  }
  if (!res.ok) {
    const err = new Error(data?.error ?? (res.statusText || "Request failed")) as Error & {
      code?: string;
    };
    if (data && typeof data === "object" && "code" in data && typeof (data as { code?: unknown }).code === "string") {
      err.code = (data as { code: string }).code;
    }
    throw err;
  }
  if (!data) throw new Error("Empty response from server");
  return data;
}

export async function loginEmail(email: string, password: string): Promise<ApiAuthPayload> {
  return platformFetch<ApiAuthPayload>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function registerUser(body: Record<string, unknown>): Promise<ApiAuthPayload> {
  return platformFetch<ApiAuthPayload>("/auth/register", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function loginGoogle(
  idToken: string,
  role?: "DOCTOR" | "PATIENT",
  extra?: Record<string, unknown>
): Promise<ApiAuthPayload> {
  return platformFetch<ApiAuthPayload>("/auth/google", {
    method: "POST",
    body: JSON.stringify({ idToken, role, ...extra }),
  });
}

export async function setOrChangePassword(body: {
  newPassword: string;
  currentPassword?: string;
}): Promise<{ ok: boolean; passwordSet?: boolean; message?: string }> {
  return platformFetch("/auth/password", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function verify2fa(pendingToken: string, code: string): Promise<ApiAuthPayload> {
  return platformFetch<ApiAuthPayload>("/auth/2fa/verify", {
    method: "POST",
    body: JSON.stringify({ pendingToken, code }),
  });
}

/** The signed-in user (the session cookie is sent automatically; one refresh is tried on 401). */
export async function fetchMe(): Promise<{ user: PlatformUser }> {
  return platformFetch("/auth/me");
}

/**
 * True only when the API accepts this browser's session. Clears the local
 * hint when it does not (prevents "ghost" redirects to /platform after a
 * sign-out elsewhere or a database reset).
 */
export async function verifyPlatformSession(): Promise<boolean> {
  try {
    const data = await fetchMe();
    const ok = Boolean(data?.user);
    setSessionHint(ok);
    return ok;
  } catch {
    clearPlatformAuth();
    return false;
  }
}

/**
 * Finish sign-in in the browser. Confirms the httpOnly session cookie is
 * actually readable by this origin before leaving /login — otherwise the
 * platform gate bounces people straight back and it looks like login is stuck.
 */
export async function completeAuth(result: AuthResult, nextPath?: string | null): Promise<void> {
  if (result.step === "complete") {
    setSessionHint(true);
    const ok = await verifyPlatformSession();
    if (!ok) {
      setSessionHint(false);
      throw new Error(
        "Signed in on the server, but this browser did not keep the session cookie. Allow cookies for this site, then try again."
      );
    }
    window.location.href = safeNextPath(nextPath, "/platform");
    return;
  }
  if (result.step === "2fa_required") {
    setPending2fa(result.pendingToken);
    const next = nextPath ? safeNextPath(nextPath, "") : "";
    window.location.href = `/verify-2fa${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  }
}
