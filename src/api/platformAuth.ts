/**
 * Platform sessions.
 *
 * - Access token: a 15-minute HS256 JWT (issuer and audience pinned, `typ`
 *   "access") carrying the user's tokenVersion and the time they last proved
 *   who they are (`auth_time`). Browsers receive it only as an httpOnly
 *   cookie; non-browser clients may ask for it in the body (X-Auth-Mode: bearer)
 *   and send it as `Authorization: Bearer`.
 * - Refresh token: an opaque random value in a second httpOnly cookie scoped
 *   to /api/platform/auth, stored server-side as a hash and rotated on every
 *   use (src/api/platformSessions.ts).
 * - Other purposes get their own `typ` so one kind can never stand in for
 *   another: "2fa" (pending second factor, 10 minutes, single use) and
 *   "socket" (Socket.IO handshake ticket, 60 seconds).
 *
 * Revocation: changing the password or 2FA, or "sign out everywhere", bumps
 * PlatformUser.tokenVersion. Refresh refuses an older version at once; this
 * process also remembers the new version so its access tokens stop working
 * immediately rather than at expiry.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { MAX_ACCESS_TOKEN_SECONDS, durationSeconds } from "../config/env.js";

// Blank counts as unset, exactly as src/config/env.ts reads it. The process
// refuses to start in the API role without a real secret, so the fallback below
// is only reached by scripts and tests that never serve users.
const JWT_SECRET = process.env.JWT_SECRET?.trim() || process.env.PLATFORM_JWT_SECRET?.trim() || "change-me-in-production";

export const JWT_ISSUER = "soft-wellness-api";
export const JWT_AUDIENCE = "soft-wellness";
const ALGORITHMS: jwt.Algorithm[] = ["HS256"];

/**
 * Access token lifetime: JWT_EXPIRES_IN (read by the same grammar the boot
 * check validates; a bare number is seconds), default 15 minutes, between one
 * minute and 24 hours.
 */
export const ACCESS_TOKEN_TTL_SECONDS = Math.min(Math.max(durationSeconds(process.env.JWT_EXPIRES_IN) ?? 15 * 60, 60), MAX_ACCESS_TOKEN_SECONDS);

export const ACCESS_COOKIE = "sw_session";
export const REFRESH_COOKIE = "sw_refresh";
export const REFRESH_COOKIE_PATH = "/api/platform/auth";
/** Readable, non-secret: only when the access cookie runs out, so the page can renew it ahead of time. */
export const EXPIRY_COOKIE = "sw_exp";

export type Role = "DOCTOR" | "PATIENT";

export type PlatformJwtPayload = {
  /** Subject — platform user id */
  sub: string;
  userId: string;
  role: Role;
  email: string;
  name: string;
  /** tokenVersion of the user when the token was issued. */
  tv: number;
  /** Seconds since epoch when the person last authenticated (password, Google, 2FA). */
  authTime: number;
};

export function isJwtSecretConfigured(): boolean {
  const s = process.env.JWT_SECRET?.trim() || process.env.PLATFORM_JWT_SECRET?.trim();
  return Boolean(s && s.length >= 32 && s !== "change-me-in-production");
}

function sign(payload: Record<string, unknown>, typ: string, expiresIn: SignOptions["expiresIn"], extra?: SignOptions): string {
  return jwt.sign({ ...payload, typ }, JWT_SECRET, {
    algorithm: "HS256",
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn,
    ...extra
  });
}

type Verified = { ok: true; claims: JwtPayload & Record<string, unknown> } | { ok: false; code: "missing" | "expired" | "invalid" };

function verify(token: string, typ: string): Verified {
  if (!token?.trim()) return { ok: false, code: "missing" };
  try {
    const claims = jwt.verify(token.trim(), JWT_SECRET, {
      algorithms: ALGORITHMS,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE
    }) as JwtPayload & Record<string, unknown>;
    if (claims.typ !== typ) return { ok: false, code: "invalid" };
    return { ok: true, claims };
  } catch (e) {
    return { ok: false, code: e instanceof jwt.TokenExpiredError ? "expired" : "invalid" };
  }
}

// ---------------------------------------------------------------------------
// Revocation inside this process
// ---------------------------------------------------------------------------

const knownVersions = new Map<string, number>();

/** Record a user's current tokenVersion; access tokens with an older one are refused from now on. */
export function noteTokenVersion(userId: string, version: number): void {
  const prev = knownVersions.get(userId);
  if (prev === undefined || version > prev) knownVersions.set(userId, version);
}

// ---------------------------------------------------------------------------
// Access tokens
// ---------------------------------------------------------------------------

export function signAccessToken(
  user: { id: string; role: Role; email: string; name: string; tokenVersion?: number },
  authTime: Date
): { token: string; expiresIn: number } {
  const token = sign(
    {
      sub: user.id,
      userId: user.id,
      role: user.role,
      email: user.email,
      name: user.name,
      tv: user.tokenVersion ?? 0,
      auth_time: Math.floor(authTime.getTime() / 1000)
    },
    "access",
    ACCESS_TOKEN_TTL_SECONDS,
    { jwtid: randomUUID() }
  );
  return { token, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
}

export type VerifyResult =
  | { ok: true; payload: PlatformJwtPayload; via: "cookie" | "bearer" | "token" }
  | { ok: false; error: string; code: "missing" | "expired" | "invalid" | "revoked" };

const MESSAGES = {
  missing: "Sign in required",
  expired: "Session expired — please sign in again",
  invalid: "Invalid or tampered token",
  revoked: "This session was signed out"
} as const;

export function verifyPlatformToken(token: string, via: "cookie" | "bearer" | "token" = "token"): VerifyResult {
  const v = verify(token, "access");
  if (!v.ok) return { ok: false, error: MESSAGES[v.code], code: v.code };
  const c = v.claims;
  const userId = typeof c.sub === "string" ? c.sub : "";
  const role = c.role === "DOCTOR" || c.role === "PATIENT" ? c.role : null;
  if (!userId || !role) return { ok: false, error: "Invalid token payload", code: "invalid" };
  const tv = typeof c.tv === "number" ? c.tv : 0;
  const known = knownVersions.get(userId);
  if (known !== undefined && tv < known) return { ok: false, error: MESSAGES.revoked, code: "revoked" };
  return {
    ok: true,
    via,
    payload: {
      sub: userId,
      userId,
      role,
      email: typeof c.email === "string" ? c.email : "",
      name: typeof c.name === "string" ? c.name : "",
      tv,
      authTime: typeof c.auth_time === "number" ? c.auth_time : typeof c.iat === "number" ? c.iat : 0
    }
  };
}

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

/** Parse the Cookie header (no dependency; values are URL-decoded). */
export function readCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const name = part.slice(0, i).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[name] = part.slice(i + 1).trim();
    }
  }
  return out;
}

/** SESSION_COOKIE_SECURE as an explicit on/off, or null when unset (then production decides). */
function secureOverride(): boolean | null {
  const v = (process.env.SESSION_COOKIE_SECURE ?? "").trim().toLowerCase();
  if (["1", "true", "yes"].includes(v)) return true;
  if (["0", "false", "no"].includes(v)) return false;
  return null;
}

function sessionSameSite(): "Strict" | "None" | "Lax" {
  const sameSite = (process.env.SESSION_COOKIE_SAMESITE ?? "lax").trim().toLowerCase();
  return sameSite === "strict" ? "Strict" : sameSite === "none" ? "None" : "Lax";
}

/**
 * Whether session cookies carry Secure. Other cookies the API sets (the DigiLocker
 * bind cookie) follow the same rule, so they reach the same browsers.
 */
export function sessionCookiesSecure(): boolean {
  // SameSite=None is only honoured on Secure cookies. SESSION_COOKIE_SECURE=0
  // lets a plain-http production stack (compose on a LAN address) keep its session.
  return sessionSameSite() === "None" || (secureOverride() ?? process.env.NODE_ENV === "production");
}

function cookieFlags(httpOnly = true): string {
  return `${httpOnly ? "HttpOnly; " : ""}SameSite=${sessionSameSite()}${sessionCookiesSecure() ? "; Secure" : ""}`;
}

export function appendSetCookie(res: ServerResponse, cookie: string): void {
  const prev = res.getHeader("Set-Cookie");
  const list = Array.isArray(prev) ? prev.map(String) : prev ? [String(prev)] : [];
  res.setHeader("Set-Cookie", [...list, cookie]);
}

export function setSessionCookies(res: ServerResponse, access: { token: string; expiresIn: number }, refresh?: { token: string; maxAgeSeconds: number }): void {
  appendSetCookie(res, `${ACCESS_COOKIE}=${encodeURIComponent(access.token)}; Path=/; Max-Age=${access.expiresIn}; ${cookieFlags()}`);
  if (refresh) {
    appendSetCookie(res, `${REFRESH_COOKIE}=${encodeURIComponent(refresh.token)}; Path=${REFRESH_COOKIE_PATH}; Max-Age=${refresh.maxAgeSeconds}; ${cookieFlags()}`);
  }
  // Lives as long as the session can be renewed, so a page that sat idle past
  // the access cookie still knows to refresh before its next call.
  const expiresAt = Math.floor(Date.now() / 1000) + access.expiresIn;
  appendSetCookie(res, `${EXPIRY_COOKIE}=${expiresAt}; Path=/; Max-Age=${refresh?.maxAgeSeconds ?? access.expiresIn}; ${cookieFlags(false)}`);
}

export function clearSessionCookies(res: ServerResponse): void {
  appendSetCookie(res, `${ACCESS_COOKIE}=; Path=/; Max-Age=0; ${cookieFlags()}`);
  appendSetCookie(res, `${REFRESH_COOKIE}=; Path=${REFRESH_COOKIE_PATH}; Max-Age=0; ${cookieFlags()}`);
  appendSetCookie(res, `${EXPIRY_COOKIE}=; Path=/; Max-Age=0; ${cookieFlags(false)}`);
}

/**
 * Non-browser clients opt into receiving tokens in the response body. Never
 * for a request that carries a session cookie: page script (an injected one
 * included) could otherwise read the tokens the httpOnly cookies exist to hide.
 */
export function wantsBearerTokens(req: IncomingMessage): boolean {
  const mode = req.headers["x-auth-mode"];
  if ((Array.isArray(mode) ? mode[0] : mode)?.trim().toLowerCase() !== "bearer") return false;
  const cookies = readCookies(req);
  return !cookies[ACCESS_COOKIE] && !cookies[REFRESH_COOKIE];
}

/** The session of this request: the session cookie, else a Bearer header. */
export function verifyTokenFromRequest(req: IncomingMessage): VerifyResult {
  const cookie = readCookies(req)[ACCESS_COOKIE];
  if (cookie) return verifyPlatformToken(cookie, "cookie");
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return verifyPlatformToken(auth.slice(7), "bearer");
  return { ok: false, error: MESSAGES.missing, code: "missing" };
}

// ---------------------------------------------------------------------------
// Pending second factor (single use)
// ---------------------------------------------------------------------------

const usedPendingIds = new Map<string, number>();
const pendingInFlight = new Set<string>();

function sweepUsed(now: number): void {
  if (usedPendingIds.size < 1000) return;
  for (const [id, exp] of usedPendingIds) if (exp < now) usedPendingIds.delete(id);
}

/** Short-lived token between password/Google login and 2FA verification (10 min). */
export function signPending2faToken(userId: string, authTime: Date = new Date()): string {
  return sign({ sub: userId, auth_time: Math.floor(authTime.getTime() / 1000) }, "2fa", "10m", { jwtid: randomUUID() });
}

export function verifyPending2faToken(token: string): { userId: string; jti: string; exp: number } | null {
  const v = verify(token, "2fa");
  if (!v.ok) return null;
  const { sub, jti, exp } = v.claims;
  if (typeof sub !== "string" || typeof jti !== "string" || typeof exp !== "number") return null;
  if (usedPendingIds.has(jti)) return null;
  return { userId: sub, jti, exp };
}

/**
 * One request at a time per pending token: taken synchronously before any
 * database work, so two simultaneous submissions cannot both complete.
 */
export function holdPending2faToken(jti: string): boolean {
  if (pendingInFlight.has(jti) || usedPendingIds.has(jti)) return false;
  pendingInFlight.add(jti);
  return true;
}

export function releasePending2faToken(jti: string): void {
  pendingInFlight.delete(jti);
}

/** After a successful second factor the pending token cannot be used again. */
export function consumePending2faToken(p: { jti: string; exp: number }): void {
  const now = Math.floor(Date.now() / 1000);
  sweepUsed(now);
  usedPendingIds.set(p.jti, p.exp);
}

// ---------------------------------------------------------------------------
// Socket.IO handshake tickets
// ---------------------------------------------------------------------------

/** A 60-second ticket the browser fetches (cookie-authenticated) and hands to the socket handshake. */
export function signSocketTicket(payload: PlatformJwtPayload): string {
  return sign({ sub: payload.userId, role: payload.role, name: payload.name, tv: payload.tv }, "socket", 60);
}

export function verifySocketTicket(ticket: string): { userId: string; role: Role; name: string } | null {
  const v = verify(ticket, "socket");
  if (!v.ok) return null;
  const c = v.claims;
  const role = c.role === "DOCTOR" || c.role === "PATIENT" ? c.role : null;
  if (typeof c.sub !== "string" || !role) return null;
  const known = knownVersions.get(c.sub);
  if (known !== undefined && typeof c.tv === "number" && c.tv < known) return null;
  return { userId: c.sub, role, name: typeof c.name === "string" ? c.name : "" };
}
