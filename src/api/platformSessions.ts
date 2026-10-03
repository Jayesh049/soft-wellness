/**
 * Refresh-token sessions (PlatformSession rows).
 *
 * The refresh token is 32 random bytes, sent once to the client and stored
 * only as its SHA-256. Each refresh marks the presented row revoked, links it
 * to its replacement and issues a new one in the same family. Presenting a
 * token that was already rotated means it leaked (the legitimate client holds
 * the newer one), so the whole family is revoked. The one exception is a
 * token rotated a few seconds ago: that is a second browser tab refreshing at
 * the same moment as the first, and it is refused without ending the family.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { getConsultIo } from "../realtime/consultSocket.js";
import {
  REFRESH_COOKIE,
  clearSessionCookies,
  noteTokenVersion,
  readCookies,
  setSessionCookies,
  signAccessToken,
  type Role
} from "./platformAuth.js";

export const REFRESH_TTL_SECONDS = 30 * 24 * 3600;
/** Two tabs that both saw the access cookie expire refresh within moments of each other. */
const ROTATION_GRACE_MS = 10_000;

type SessionUser = { id: string; role: Role; email: string; name: string; tokenVersion: number };

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

function userAgentOf(req: IncomingMessage): string | null {
  const ua = req.headers["user-agent"];
  return typeof ua === "string" ? ua.slice(0, 200) : null;
}

export type IssuedSession = { accessToken: string; refreshToken: string; expiresIn: number };

/** Start a new session family after the person authenticated. Sets both cookies. */
export async function startSession(req: IncomingMessage, res: ServerResponse, user: SessionUser, authTime: Date): Promise<IssuedSession> {
  const refreshToken = randomBytes(32).toString("base64url");
  // Expired rows can no longer be refreshed or replayed; drop this user's before adding one.
  await prisma.platformSession.deleteMany({ where: { userId: user.id, expiresAt: { lt: new Date() } } });
  await prisma.platformSession.create({
    data: {
      userId: user.id,
      tokenHash: hash(refreshToken),
      familyId: randomUUID(),
      tokenVersion: user.tokenVersion,
      authTime,
      expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
      userAgent: userAgentOf(req)
    }
  });
  noteTokenVersion(user.id, user.tokenVersion);
  const access = signAccessToken(user, authTime);
  setSessionCookies(res, access, { token: refreshToken, maxAgeSeconds: REFRESH_TTL_SECONDS });
  return { accessToken: access.token, refreshToken, expiresIn: access.expiresIn };
}

export type RefreshOutcome =
  | { ok: true; session: IssuedSession; user: SessionUser & { twoFactorEnabled: boolean } }
  | { ok: false; reason: "missing" | "unknown" | "reused" | "rotated" | "expired" | "revoked" };

/** The refresh token presented by this request: the cookie, else (bearer clients) the body value. */
export function presentedRefreshToken(req: IncomingMessage, bodyToken?: unknown): string | null {
  const cookie = readCookies(req)[REFRESH_COOKIE];
  if (cookie) return cookie;
  return typeof bodyToken === "string" && bodyToken.trim() ? bodyToken.trim() : null;
}

/** Rotate: revoke the presented token, issue its successor, set both cookies. */
export async function refreshSession(req: IncomingMessage, res: ServerResponse, token: string | null): Promise<RefreshOutcome> {
  if (!token) return { ok: false, reason: "missing" };
  const row = await prisma.platformSession.findUnique({
    where: { tokenHash: hash(token) },
    include: { user: { select: { id: true, role: true, email: true, name: true, tokenVersion: true, twoFactorEnabled: true } } }
  });
  if (!row) return { ok: false, reason: "unknown" };
  if (row.revokedAt) {
    // Rotated moments ago by a parallel request from the same browser: refuse, keep the family.
    if (row.replacedById && Date.now() - row.revokedAt.getTime() < ROTATION_GRACE_MS) return { ok: false, reason: "rotated" };
    // A rotated token came back later: someone else holds a copy. End the whole family.
    await prisma.platformSession.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    return { ok: false, reason: "reused" };
  }
  if (row.expiresAt.getTime() <= Date.now()) return { ok: false, reason: "expired" };
  if (row.tokenVersion !== row.user.tokenVersion) {
    await prisma.platformSession.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
    noteTokenVersion(row.user.id, row.user.tokenVersion);
    return { ok: false, reason: "revoked" };
  }

  const nextToken = randomBytes(32).toString("base64url");
  const next = await prisma.$transaction(async (tx) => {
    // Only one concurrent refresh may win; the loser sees revokedAt set and fails.
    const claimed = await tx.platformSession.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (claimed.count !== 1) return null;
    const created = await tx.platformSession.create({
      data: {
        userId: row.userId,
        tokenHash: hash(nextToken),
        familyId: row.familyId,
        tokenVersion: row.tokenVersion,
        authTime: row.authTime,
        expiresAt: row.expiresAt,
        userAgent: userAgentOf(req)
      }
    });
    await tx.platformSession.update({ where: { id: row.id }, data: { replacedById: created.id } });
    return created;
  });
  if (!next) return { ok: false, reason: "rotated" };

  const user = { ...row.user, role: row.user.role as Role };
  noteTokenVersion(user.id, user.tokenVersion);
  const access = signAccessToken(user, row.authTime);
  const maxAge = Math.max(1, Math.floor((row.expiresAt.getTime() - Date.now()) / 1000));
  setSessionCookies(res, access, { token: nextToken, maxAgeSeconds: maxAge });
  return { ok: true, session: { accessToken: access.token, refreshToken: nextToken, expiresIn: access.expiresIn }, user };
}

/** Sign out this device: revoke the presented token's family and clear the cookies. */
export async function endSession(req: IncomingMessage, res: ServerResponse, bodyToken?: unknown): Promise<void> {
  // Cookies first: even if the database is unreachable, this browser no longer holds the session.
  clearSessionCookies(res);
  const token = presentedRefreshToken(req, bodyToken);
  if (token) {
    const row = await prisma.platformSession.findUnique({ where: { tokenHash: hash(token) }, select: { familyId: true } });
    if (row) await prisma.platformSession.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}

/**
 * Invalidate every session of the user (password change, 2FA change, sign out
 * everywhere): bump tokenVersion and revoke all refresh tokens. Returns the
 * new version so the caller can start a fresh session for the current device.
 */
export async function revokeAllSessions(userId: string): Promise<number> {
  const [user] = await prisma.$transaction([
    prisma.platformUser.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } }, select: { tokenVersion: true } }),
    prisma.platformSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })
  ]);
  noteTokenVersion(userId, user.tokenVersion);
  // Live sockets were authenticated once, at the handshake: close them too.
  try {
    getConsultIo()?.in(`user:${userId}`).disconnectSockets(true);
  } catch {
    /* no socket server in this process */
  }
  return user.tokenVersion;
}
