/**
 * Sessions and sign-in hardening, against a real in-process server and the
 * local dev database:
 *   - cookie sessions: flags, no tokens in browser bodies, bearer opt-in
 *   - JWT pinning: algorithm, issuer, audience, purpose (roadmap test 10)
 *   - Google: unverified email refused, no silent link to a password account (11)
 *   - password change needs the current password or a fresh sign-in (12)
 *   - 2FA enrol, re-enrol and disable need the password and a code (13)
 *   - the sixth wrong TOTP code is refused with 429 (14), codes cannot be replayed
 *   - refresh rotation, reuse detection, logout, sign out everywhere
 *   - socket tickets, socket revocation and the CSRF guard (login CSRF included)
 *   - 2FA seeds stay readable when TOTP_ENCRYPTION_KEY is added later
 * Every account it creates is deleted at the end.
 * Run:  node scripts/run-env-cmd.mjs npx tsx tests/security/test-sessions.ts
 */
import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { generateSync } from "otplib";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

// Pick the database the way every command does (USE_PRODUCTION_DB=0 means the local one), so
// the suite also runs as plain `USE_PRODUCTION_DB=0 npx tsx tests/security/test-sessions.ts`.
await import("../../scripts/load-env-override.mjs");

// Fixed, test-only configuration, set before the app modules read it.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "sessions-test-secret-0123456789abcdef-0123456789";
delete process.env.PLATFORM_JWT_SECRET;
delete process.env.JWT_EXPIRES_IN;
delete process.env.TOTP_ENCRYPTION_KEY;
delete process.env.SESSION_COOKIE_SAMESITE;
delete process.env.SESSION_COOKIE_SECURE;
delete process.env.TRUST_PROXY;
process.env.CORS_ORIGINS = "https://app.example.test";
process.env.GOOGLE_CLIENT_ID = "sessions-test.apps.googleusercontent.com";

// This suite creates and deletes accounts, so it only ever runs against a database on this machine.
const dbHost = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    return "";
  }
})();
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(dbHost)) {
  console.log(`✗ DATABASE_URL points at "${dbHost || "nothing"}"; this suite runs only against a local database.`);
  process.exit(1);
}
// The local prisma dev server takes about ten connections in all, and the dev API
// may already hold some: this process keeps to three.
process.env.DATABASE_URL = (process.env.DATABASE_URL ?? "").replace(/connection_limit=\d+/, "connection_limit=3");

// Google's verifier is swapped for one that trusts the test's own claims: the "ID token" here is JSON.
(OAuth2Client.prototype as unknown as { verifyIdToken: unknown }).verifyIdToken = async function ({ idToken }: { idToken: string }) {
  const claims = JSON.parse(idToken) as Record<string, unknown>;
  return { getPayload: () => claims };
};

const { createMcpServer } = await import("../../src/mcp/server.js");
const { startHttpTransport } = await import("../../src/mcp/httpServer.js");
const { prisma } = await import("../../src/lib/prisma.js");
const auth = await import("../../src/api/platformAuth.js");
const { openSecret, sealSecret, sealedWithCurrentKey } = await import("../../src/lib/secretBox.js");

const running = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
const base = `http://127.0.0.1:${running.port}`;

type Jar = Record<string, string>;
type Reply = { status: number; body: Record<string, any>; setCookies: string[]; jar: Jar };

function jarFrom(setCookies: string[]): Jar {
  const jar: Jar = {};
  for (const c of setCookies) {
    const pair = c.split(";")[0] ?? "";
    const i = pair.indexOf("=");
    if (i > 0) jar[pair.slice(0, i).trim()] = decodeURIComponent(pair.slice(i + 1).trim());
  }
  return jar;
}

const cookieHeader = (jar: Jar) =>
  Object.entries(jar)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("; ");

async function call(
  path: string,
  opts: { method?: string; body?: unknown; jar?: Jar; bearer?: string; bearerMode?: boolean; headers?: Record<string, string> } = {}
): Promise<Reply> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.jar) headers.Cookie = cookieHeader(opts.jar);
  if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
  if (opts.bearerMode) headers["X-Auth-Mode"] = "bearer";
  const url = path.startsWith("/api/") ? `${base}${path}` : `${base}/api/platform${path}`;
  const res = await fetch(url, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  const text = await res.text();
  let body: Record<string, any> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, any>) : {};
  } catch {
    /* not JSON */
  }
  const setCookies = res.headers.getSetCookie();
  return { status: res.status, body, setCookies, jar: jarFrom(setCookies) };
}

const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
const PASSWORD = "StrongPass!123";
let seq = 0;
const newEmail = (tag: string) => `sec_${stamp}_${tag}_${seq++}@example.test`;

async function register(tag: string, bearerMode = false) {
  const email = newEmail(tag);
  const reply = await call("/auth/register", { body: { email, password: PASSWORD, name: "Sec Test", role: "PATIENT" }, bearerMode });
  if (reply.status !== 201) throw new Error(`register ${tag}: ${reply.status} ${JSON.stringify(reply.body)}`);
  return { email, id: String(reply.body.userId), ...reply };
}

const login = (email: string, password = PASSWORD, bearerMode = false) => call("/auth/login", { body: { email, password }, bearerMode });
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const nowSeconds = () => Math.floor(Date.now() / 1000);
const totp = (seed: string, offsetSeconds = 0) => generateSync({ secret: seed, epoch: nowSeconds() + offsetSeconds });
/** Six digits that match none of the codes the server would accept right now. */
function wrongCode(seed: string): string {
  const valid = new Set([-30, 0, 30].map((o) => totp(seed, o)));
  for (let n = 123456; ; n = (n + 1) % 1_000_000) {
    const c = String(n).padStart(6, "0");
    if (!valid.has(c)) return c;
  }
}

/** Turn 2FA on for a freshly registered account and return the seed and the new session cookies. */
async function enableTwoFactor(jar: Jar): Promise<{ seed: string; jar: Jar; userId: string }> {
  const me = await call("/auth/me", { jar });
  const userId = String(me.body.user?.id);
  const setup = await call("/auth/2fa/setup", { method: "POST", body: {}, jar });
  if (setup.status !== 200) throw new Error(`2fa setup: ${setup.status}`);
  const row = await prisma.platformUser.findUniqueOrThrow({ where: { id: userId } });
  const seed = openSecret(row.totpPendingSecret!);
  const enable = await call("/auth/2fa/enable", { body: { password: PASSWORD, code: totp(seed) }, jar });
  if (enable.status !== 200) throw new Error(`2fa enable: ${enable.status} ${JSON.stringify(enable.body)}`);
  return { seed, jar: { ...jar, ...enable.jar }, userId };
}

try {
  console.log("cookie sessions");
  {
    const reg = await register("cookie");
    const access = reg.setCookies.find((c) => c.startsWith(`${auth.ACCESS_COOKIE}=`)) ?? "";
    const refresh = reg.setCookies.find((c) => c.startsWith(`${auth.REFRESH_COOKIE}=`)) ?? "";
    check(/;\s*HttpOnly/i.test(access) && /;\s*HttpOnly/i.test(refresh), "both session cookies are HttpOnly");
    check(/SameSite=Lax/.test(access) && /SameSite=Lax/.test(refresh), "both session cookies are SameSite=Lax by default");
    check(/Path=\/;/.test(access) && /Max-Age=900\b/.test(access), "the access cookie is site-wide and lives 15 minutes");
    check(refresh.includes(`Path=${auth.REFRESH_COOKIE_PATH}`), "the refresh cookie is only sent to /api/platform/auth");
    check(!/;\s*Secure/i.test(access), "no Secure flag outside production (plain-http localhost keeps working)");
    check(reg.body.token === undefined && reg.body.refreshToken === undefined, "a browser sign-in never puts a token in the body");
    const expiry = reg.setCookies.find((c) => c.startsWith(`${auth.EXPIRY_COOKIE}=`)) ?? "";
    const expiresAt = Number(reg.jar[auth.EXPIRY_COOKIE]);
    check(Boolean(expiry) && !/HttpOnly/i.test(expiry) && Math.abs(expiresAt - (nowSeconds() + 900)) <= 5, "a readable sw_exp cookie says when the access cookie runs out (and nothing else)");
    check(/Max-Age=2592000\b/.test(expiry), "sw_exp lives as long as the refresh cookie, so an idle page still knows to renew");

    const me = await call("/auth/me", { jar: reg.jar });
    check(me.status === 200 && me.body.session?.via === "cookie", "the session cookie alone authenticates /auth/me");
    const leaked = ["passwordHash", "totpSecret", "totpPendingSecret", "totpLastStep", "tokenVersion", "googleId"].filter((k) => k in (me.body.user ?? {}));
    check(leaked.length === 0, `the user object carries no secrets (${leaked.join(", ") || "none"})`);

    const bearer = await login(reg.email, PASSWORD, true);
    check(typeof bearer.body.token === "string" && typeof bearer.body.refreshToken === "string", "X-Auth-Mode: bearer returns the tokens in the body");
    const withCookie = await call("/auth/login", { body: { email: reg.email, password: PASSWORD }, bearerMode: true, jar: reg.jar });
    check(withCookie.status === 200 && withCookie.body.token === undefined && withCookie.body.refreshToken === undefined, "bearer mode on a request that carries session cookies returns no tokens (page script cannot read them)");
    const refreshWithCookie = await call("/auth/refresh", { method: "POST", bearerMode: true, jar: { [auth.REFRESH_COOKIE]: withCookie.jar[auth.REFRESH_COOKIE]! } });
    check(refreshWithCookie.status === 200 && refreshWithCookie.body.refreshToken === undefined, "nor does a cookie refresh that asks for bearer mode");
    const viaBearer = await call("/auth/me", { bearer: bearer.body.token });
    check(viaBearer.status === 200 && viaBearer.body.session?.via === "bearer", "a Bearer access token still works for API clients");
    const anon = await call("/auth/me");
    check(anon.status === 401 && anon.body.code === "missing", "no cookie and no Bearer is 401 missing");
  }

  console.log("\nJWT pinning (roadmap test 10)");
  {
    const reg = await register("jwt", true);
    const secret = process.env.JWT_SECRET!;
    const claims = { sub: reg.id, userId: reg.id, role: "PATIENT", email: reg.email, name: "Sec Test", tv: 0, auth_time: nowSeconds() };
    const sign = (payload: object, opts: jwt.SignOptions = {}, key = secret) =>
      jwt.sign(payload, key, { algorithm: "HS256", issuer: auth.JWT_ISSUER, audience: auth.JWT_AUDIENCE, expiresIn: 300, ...opts });
    const status = async (token: string) => (await call("/auth/me", { bearer: token })).status;

    check((await status(sign({ ...claims, typ: "access" }))) === 200, "control: a correctly pinned access token is accepted");
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const exp = nowSeconds() + 300;
    const none = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...claims, typ: "access", iss: auth.JWT_ISSUER, aud: auth.JWT_AUDIENCE, exp })}.`;
    check((await status(none)) === 401, "alg=none is refused");
    check((await status(sign({ ...claims, typ: "access" }, { algorithm: "HS512" }))) === 401, "another HMAC algorithm with the same secret is refused");
    check((await status(sign({ ...claims, typ: "access" }, {}, "some-other-secret-0123456789abcdef0123"))) === 401, "a token signed with another secret is refused");
    check((await status(sign({ ...claims, typ: "access" }, { audience: "someone-else" }))) === 401, "a wrong audience is refused");
    check((await status(sign({ ...claims, typ: "access" }, { issuer: "someone-else" }))) === 401, "a wrong issuer is refused");
    check((await status(sign(claims))) === 401, "a token without a purpose (typ) is refused");
    const expired = await call("/auth/me", { bearer: jwt.sign({ ...claims, typ: "access", exp: nowSeconds() - 60 }, secret, { algorithm: "HS256", issuer: auth.JWT_ISSUER, audience: auth.JWT_AUDIENCE }) });
    check(expired.status === 401 && expired.body.code === "expired", "an expired token is 401 expired");
    check((await status(auth.signPending2faToken(reg.id))) === 401, "a pending-2FA token cannot be used as a session");
    const ticket = auth.signSocketTicket({ sub: reg.id, userId: reg.id, role: "PATIENT", email: reg.email, name: "Sec Test", tv: 0, authTime: nowSeconds() });
    check((await status(ticket)) === 401, "a socket ticket cannot be used as a session");
  }

  console.log("\nGoogle sign-in (roadmap test 11)");
  {
    const unverifiedEmail = newEmail("gunverified");
    const unverified = await call("/auth/google", {
      body: { idToken: JSON.stringify({ sub: `g-unv-${stamp}`, email: unverifiedEmail, email_verified: false, name: "G" }), role: "PATIENT" }
    });
    check(unverified.status === 403 && unverified.body.code === "EMAIL_NOT_VERIFIED", "an unverified Google email is refused (403)");
    check((await prisma.platformUser.count({ where: { email: unverifiedEmail } })) === 0, "and no account was created for it");

    const owner = await register("glink");
    const link = await call("/auth/google", { body: { idToken: JSON.stringify({ sub: `g-link-${stamp}`, email: owner.email, email_verified: true, name: "G" }) } });
    check(link.status === 409 && link.body.code === "LINK_REQUIRES_PASSWORD", "a Google account cannot walk into an existing password account (409)");
    check(!link.jar[auth.ACCESS_COOKIE], "and no session cookie is set");
    const row = await prisma.platformUser.findUniqueOrThrow({ where: { email: owner.email } });
    check(row.googleId === null, "the password account was not linked");

    const boundEmail = newEmail("gbound");
    await prisma.platformUser.create({
      data: { email: boundEmail, name: "Sec Bound", role: "PATIENT", passwordHash: "unusable", passwordSet: false, googleId: `g-first-${stamp}`, patient: { create: {} } }
    });
    const other = await call("/auth/google", { body: { idToken: JSON.stringify({ sub: `g-second-${stamp}`, email: boundEmail, email_verified: true, name: "G" }) } });
    check(other.status === 409 && other.body.code === "GOOGLE_ACCOUNT_MISMATCH" && !other.jar[auth.ACCESS_COOKIE], "a second Google identity with the same email cannot enter an account bound to the first");

    const fresh = await call("/auth/google", { body: { idToken: JSON.stringify({ sub: `g-new-${stamp}`, email: newEmail("gnew"), email_verified: true, name: "G" }) } });
    check(fresh.status === 200 && fresh.body.step === "needs_role", "a verified new Google email is asked for a role");
  }

  console.log("\npassword change (roadmap test 12)");
  {
    const reg = await register("pw");
    const noCurrent = await call("/auth/password", { body: { newPassword: "NewStrongPass!456" }, jar: reg.jar });
    check(noCurrent.status === 400 && noCurrent.body.code === "password_required", "changing a password without the current one is refused");
    const wrong = await call("/auth/password", { body: { newPassword: "NewStrongPass!456", currentPassword: "not-it" }, jar: reg.jar });
    check(wrong.status === 403 && wrong.body.code === "wrong_password", "a wrong current password is refused");
    const ok = await call("/auth/password", { body: { newPassword: "NewStrongPass!456", currentPassword: PASSWORD }, jar: reg.jar });
    check(ok.status === 200 && Boolean(ok.jar[auth.ACCESS_COOKIE]), "the right current password changes it and renews this device's session");
    const old = await call("/auth/me", { jar: reg.jar });
    check(old.status === 401, "the session from before the change is signed out");
    check((await call("/auth/me", { jar: ok.jar })).status === 200, "the renewed session works");
    check((await login(reg.email, "NewStrongPass!456")).status === 200, "the new password signs in");

    const googleOnly = await prisma.platformUser.create({
      data: { email: newEmail("gonly"), name: "Sec Google", role: "PATIENT", passwordHash: "unusable", passwordSet: false, googleId: `g-only-${stamp}`, patient: { create: {} } }
    });
    const stale = auth.signAccessToken({ ...googleOnly, role: "PATIENT" }, new Date(Date.now() - 20 * 60_000)).token;
    const staleTry = await call("/auth/password", { body: { newPassword: "NewStrongPass!456" }, bearer: stale });
    check(staleTry.status === 403 && staleTry.body.code === "reauth_required", "a Google-only account must have signed in recently to set a password");
    const recent = auth.signAccessToken({ ...googleOnly, role: "PATIENT" }, new Date()).token;
    check((await call("/auth/password", { body: { newPassword: "NewStrongPass!456" }, bearer: recent })).status === 200, "after a fresh sign-in it can");

    // Google accounts created before passwordSet existed were given passwordSet=true and a random password nobody knows.
    const legacy = await prisma.platformUser.create({
      data: { email: newEmail("glegacy"), name: "Sec Legacy", role: "PATIENT", passwordHash: "unknowable", passwordSet: true, googleId: `g-legacy-${stamp}`, patient: { create: {} } }
    });
    const legacyStale = auth.signAccessToken({ ...legacy, role: "PATIENT" }, new Date(Date.now() - 20 * 60_000)).token;
    const legacyTry = await call("/auth/password", { body: { newPassword: "NewStrongPass!456" }, bearer: legacyStale });
    check(legacyTry.status === 403 && legacyTry.body.code === "reauth_required", "a Google-linked account without the password needs a recent sign-in");
    const legacyFresh = auth.signAccessToken({ ...legacy, role: "PATIENT" }, new Date()).token;
    check((await call("/auth/password", { body: { newPassword: "NewStrongPass!456" }, bearer: legacyFresh })).status === 200, "and with one it can set a password it never knew");

    const script = await register("pwbearer", true);
    const scripted = await call("/auth/password", { body: { newPassword: "NewStrongPass!456", currentPassword: PASSWORD }, bearer: String(script.body.token), bearerMode: true });
    check(scripted.status === 200 && typeof scripted.body.token === "string" && typeof scripted.body.refreshToken === "string", "a bearer client gets its replacement tokens after a password change");
    check((await call("/auth/me", { bearer: String(scripted.body.token) })).status === 200, "and they work");
  }

  console.log("\ntwo-factor authentication (roadmap tests 13, 14)");
  {
    const reg = await register("2fa");
    const setup = await call("/auth/2fa/setup", { method: "POST", body: {}, jar: reg.jar });
    const pendingRow = await prisma.platformUser.findUniqueOrThrow({ where: { id: reg.id } });
    const seed = openSecret(pendingRow.totpPendingSecret!);
    check(setup.status === 200 && typeof setup.body.qrDataUrl === "string", "setup returns a QR code");
    check(!JSON.stringify(setup.body).includes(seed) && !("secret" in setup.body), "setup never returns the seed as text");
    check(pendingRow.totpPendingSecret!.startsWith("v1:") && !pendingRow.totpPendingSecret!.includes(seed), "the seed is stored encrypted");
    check(!pendingRow.twoFactorEnabled, "2FA is not on until a code confirms the scan");

    const noPw = await call("/auth/2fa/enable", { body: { code: totp(seed) }, jar: reg.jar });
    check(noPw.status === 400 && noPw.body.code === "password_required", "turning 2FA on needs the password");
    const enableCode = totp(seed);
    const enabled = await call("/auth/2fa/enable", { body: { password: PASSWORD, code: enableCode }, jar: reg.jar });
    check(enabled.status === 200 && enabled.body.user?.twoFactorEnabled === true, "password and a valid code turn 2FA on (and the reply says so)");
    check((await call("/auth/me", { jar: reg.jar })).status === 401, "turning 2FA on signs out sessions opened without it");
    let jar = { ...reg.jar, ...enabled.jar };
    check((await call("/auth/me", { jar })).status === 200, "this device keeps a fresh session");

    const first = await login(reg.email);
    check(first.body.step === "2fa_required" && typeof first.body.pendingToken === "string", "a password sign-in now stops at the second factor");
    check(!first.jar[auth.ACCESS_COOKIE], "no session cookie before the code");
    const preview = Object.keys(first.body.user ?? {}).sort().join(",");
    check(preview === "email,id,name,role", `nothing from the profile or health record before the code (${preview})`);
    const replay = await call("/auth/2fa/verify", { body: { pendingToken: first.body.pendingToken, code: enableCode } });
    check(replay.status === 401, "the code already used to turn 2FA on cannot be replayed to sign in");
    const verified = await call("/auth/2fa/verify", { body: { pendingToken: first.body.pendingToken, code: totp(seed, 30) } });
    check(verified.status === 200 && Boolean(verified.jar[auth.ACCESS_COOKIE]), "a new code completes the sign-in with a session cookie");
    // The last accepted code fixes the next usable time step; clearing it stands in for waiting 30 seconds.
    const nextWindow = () => prisma.platformUser.update({ where: { id: reg.id }, data: { totpLastStep: null } });

    await nextWindow();
    const again = await call("/auth/2fa/verify", { body: { pendingToken: first.body.pendingToken, code: totp(seed, 30) } });
    check(again.status === 401 && again.body.code === "pending_expired", "the pending token works once (refused as used, with a code that would otherwise pass)");
    jar = verified.jar;

    await nextWindow();
    const raced = (await login(reg.email)).body.pendingToken as string;
    const racedCode = totp(seed);
    const pair = await Promise.all([
      call("/auth/2fa/verify", { body: { pendingToken: raced, code: racedCode } }),
      call("/auth/2fa/verify", { body: { pendingToken: raced, code: racedCode } })
    ]);
    const statuses = pair.map((r) => r.status).sort().join(",");
    check(statuses === "200,401", `two simultaneous submissions of one code complete one sign-in (${statuses})`);

    const reNoPw = await call("/auth/2fa/setup", { method: "POST", body: { code: totp(seed) }, jar });
    check(reNoPw.status === 400 && reNoPw.body.code === "password_required", "re-enrolling needs the password");
    await nextWindow();
    const reNoCode = await call("/auth/2fa/setup", { method: "POST", body: { password: PASSWORD, code: wrongCode(seed) }, jar });
    check(reNoCode.status === 401, "re-enrolling needs a current code");
    const re = await call("/auth/2fa/setup", { method: "POST", body: { password: PASSWORD, code: totp(seed) }, jar });
    const reRow = await prisma.platformUser.findUniqueOrThrow({ where: { id: reg.id } });
    check(re.status === 200 && reRow.totpPendingSecret !== null && reRow.twoFactorEnabled, "password and code start a re-enrolment");
    check(openSecret(reRow.totpSecret!) === seed, "the old authenticator keeps working until the new one is confirmed");

    await nextWindow();
    const disNoPw = await call("/auth/2fa/disable", { body: { code: totp(seed) }, jar });
    check(disNoPw.status === 400 && disNoPw.body.code === "password_required", "turning 2FA off needs the password");
    const disWrongPw = await call("/auth/2fa/disable", { body: { password: "not-it", code: totp(seed) }, jar });
    check(disWrongPw.status === 403, "a wrong password does not turn 2FA off");
    const disWrongCode = await call("/auth/2fa/disable", { body: { password: PASSWORD, code: wrongCode(seed) }, jar });
    check(disWrongCode.status === 401, "a wrong code does not turn 2FA off");
    const disabled = await call("/auth/2fa/disable", { body: { password: PASSWORD, code: totp(seed) }, jar });
    const offRow = await prisma.platformUser.findUniqueOrThrow({ where: { id: reg.id } });
    check(disabled.status === 200 && !offRow.twoFactorEnabled && offRow.totpSecret === null && offRow.totpPendingSecret === null, "password and code turn 2FA off and erase the seeds");

    const victim = await register("lockout");
    const { seed: victimSeed } = await enableTwoFactor(victim.jar);
    const pending = (await login(victim.email)).body.pendingToken as string;
    const wrongs: number[] = [];
    for (let i = 0; i < 5; i++) wrongs.push((await call("/auth/2fa/verify", { body: { pendingToken: pending, code: wrongCode(victimSeed) } })).status);
    check(wrongs.every((s) => s === 401), `five wrong codes are each refused (${wrongs.join(",")})`);
    const sixth = await call("/auth/2fa/verify", { body: { pendingToken: pending, code: wrongCode(victimSeed) } });
    check(sixth.status === 429, "the sixth wrong code is 429");
    const rightButLocked = await call("/auth/2fa/verify", { body: { pendingToken: pending, code: totp(victimSeed, 30) } });
    check(rightButLocked.status === 429, "while locked, even a right code is refused");
  }

  console.log("\nrefresh rotation and reuse detection");
  {
    const reg = await register("refresh", true);
    const r1 = String(reg.body.refreshToken);
    const refresh = (token: string) => call("/auth/refresh", { body: { refreshToken: token }, bearerMode: true });
    const second = await refresh(r1);
    const r2 = String(second.body.refreshToken);
    check(second.status === 200 && r2 !== r1 && typeof second.body.token === "string", "a refresh returns a new access token and a new refresh token");
    const parallel = await refresh(r1);
    check(parallel.status === 409 && parallel.body.code === "rotated", "the same token again within seconds is a parallel tab: refused, family kept");
    const third = await refresh(r2);
    check(third.status === 200, "the newer token still refreshes");
    const r3 = String(third.body.refreshToken);

    await prisma.platformSession.update({ where: { tokenHash: sha256(r1) }, data: { revokedAt: new Date(Date.now() - 60_000) } });
    const stolen = await refresh(r1);
    check(stolen.status === 401 && stolen.body.code === "reused", "an old rotated token coming back later is detected as reuse");
    check((await refresh(r3)).status === 401, "reuse ends the whole family, including the newest token");
    const family = await prisma.platformSession.findMany({ where: { userId: reg.id } });
    check(family.length >= 3 && family.every((s) => s.revokedAt !== null), "every session row of the family is revoked");

    const smuggled = await call("/auth/refresh", { body: { refreshToken: r3 } });
    check(smuggled.status === 401 && smuggled.body.code === "missing", "a body refresh token is ignored unless the client asked for bearer mode");

    const browser = await register("refreshcookie");
    const rotated = await call("/auth/refresh", { method: "POST", jar: { [auth.REFRESH_COOKIE]: browser.jar[auth.REFRESH_COOKIE]! } });
    check(rotated.status === 200 && rotated.body.token === undefined, "a browser refresh answers without tokens in the body");
    check(
      Boolean(rotated.jar[auth.ACCESS_COOKIE]) && Boolean(rotated.jar[auth.REFRESH_COOKIE]) && rotated.jar[auth.REFRESH_COOKIE] !== browser.jar[auth.REFRESH_COOKIE],
      "and sets a new pair of cookies"
    );
  }

  console.log("\nlogout and sign out everywhere");
  {
    const reg = await register("logout");
    const out = await call("/auth/logout", { method: "POST", jar: reg.jar });
    const cleared = out.setCookies.filter((c) => /Max-Age=0\b/.test(c)).map((c) => c.split("=")[0]);
    check(out.status === 200 && cleared.includes(auth.ACCESS_COOKIE) && cleared.includes(auth.REFRESH_COOKIE), "logout clears both cookies");
    const after = await call("/auth/refresh", { method: "POST", jar: { [auth.REFRESH_COOKIE]: reg.jar[auth.REFRESH_COOKIE]! } });
    check(after.status === 401, "the refresh token is dead after logout");

    const acct = await register("everywhere", true);
    const deviceA = await login(acct.email, PASSWORD, true);
    const deviceB = await login(acct.email, PASSWORD, true);
    const all = await call("/auth/logout-all", { method: "POST", bearer: String(deviceA.body.token) });
    check(all.status === 200, "sign out everywhere answers 200");
    const bMe = await call("/auth/me", { bearer: String(deviceB.body.token) });
    check(bMe.status === 401 && bMe.body.code === "revoked", "another device's access token stops working at once");
    check((await call("/auth/socket-ticket", { bearer: String(deviceB.body.token) })).status === 401, "including on routes that do not read the database");
    check((await call("/auth/refresh", { body: { refreshToken: deviceB.body.refreshToken }, bearerMode: true })).status === 401, "and its refresh token is dead");
  }

  console.log("\nsocket tickets");
  {
    const reg = await register("socket");
    const t = await call("/auth/socket-ticket", { jar: reg.jar });
    const ticket = String(t.body.ticket);
    check(t.status === 200 && auth.verifySocketTicket(ticket)?.userId === reg.id, "a signed-in browser gets a ticket for its own user");
    check((await call("/auth/socket-ticket")).status === 401, "no session, no ticket");
  }

  console.log("\nCSRF guard on cookie requests");
  {
    const reg = await register("csrf");
    const post = (headers: Record<string, string>, jar: Jar = reg.jar) => call("/auth/socket-ticket", { method: "POST", jar, headers });
    const evil = await post({ Origin: "https://evil.example" });
    check(evil.status === 403 && evil.body.code === "csrf", "a cookie POST from another site is 403 csrf");
    check((await post({ "Sec-Fetch-Site": "cross-site" })).status === 403, "so is one marked cross-site by the browser without an Origin");
    check((await post({ Origin: "https://app.example.test" })).status !== 403, "the configured app origin passes");
    check((await post({ Origin: base })).status !== 403, "the API's own origin passes");
    check((await post({ "Sec-Fetch-Site": "same-origin" })).status !== 403, "a same-origin fetch without an Origin passes");
    const predict = await call("/api/diseases/diabetes/predict", { body: { form: {} }, jar: reg.jar, headers: { Origin: "https://evil.example" } });
    check(predict.status === 403, "the guard covers every API route, not only sign-in");
    const forgedLogin = await call("/auth/login", { body: { email: reg.email, password: PASSWORD }, headers: { Origin: "https://evil.example" } });
    check(forgedLogin.status === 403 && forgedLogin.body.code === "csrf" && !forgedLogin.jar[auth.ACCESS_COOKIE], "a forged sign-in from another site is refused even without cookies (login CSRF)");
    const scriptLogin = await call("/auth/login", { body: { email: reg.email, password: PASSWORD } });
    check(scriptLogin.status === 200, "a client that sends no Origin (a script) still signs in");
    const savedOrigins = process.env.CORS_ORIGINS;
    process.env.CORS_ORIGINS = "*";
    try {
      const wildcard = await post({ Origin: "https://evil.example" });
      check(wildcard.status === 403, "CORS_ORIGINS=* never vouches for a cross-site write");
      const read = await fetch(`${base}/api/health`, { headers: { Origin: "https://evil.example" } });
      check(read.headers.get("access-control-allow-origin") === "*" && read.headers.get("access-control-allow-credentials") === null, "and the wildcard is never paired with credentials");
    } finally {
      process.env.CORS_ORIGINS = savedOrigins;
    }
    const read = await call("/auth/me", { jar: reg.jar, headers: { Origin: "https://evil.example" } });
    check(read.status === 200, "a GET is never blocked (it changes nothing)");
  }
  console.log("\nsocket revocation");
  {
    const reg = await register("socketrevoke", true);
    const ticket = String((await call("/auth/socket-ticket", { bearer: String(reg.body.token) })).body.ticket);
    // Engine.IO v4 long-polling by hand: open, send the Socket.IO CONNECT with the ticket, read the answer.
    const eio = (q: string) => `${base}/socket.io/?EIO=4&transport=polling${q}&t=${Date.now()}`;
    const open = await (await fetch(eio(""))).text();
    const sid = (JSON.parse(open.slice(open.indexOf("{"))) as { sid: string }).sid;
    await fetch(eio(`&sid=${sid}`), { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: `40${JSON.stringify({ token: ticket })}` });
    const connected = await (await fetch(eio(`&sid=${sid}`))).text();
    check(connected.includes("40{"), "a ticket opens the live socket");
    await call("/auth/logout-all", { method: "POST", bearer: String(reg.body.token) });
    const after = await fetch(eio(`&sid=${sid}`));
    const afterText = await after.text();
    // Engine.IO separates packets with U+001E; "1" closes the transport, "41" disconnects the namespace.
    const closed = afterText.split("\u001e").some((p) => p === "1" || p.startsWith("41"));
    check(after.status === 400 || closed,`signing out everywhere closes the open socket too (${after.status} ${afterText.slice(0, 20)})`);
  }

  console.log("\n2FA seed storage");
  {
    const before = sealSecret("JBSWY3DPEHPK3PXP");
    check(before.startsWith("v1:") && openSecret(before) === "JBSWY3DPEHPK3PXP", "a seed sealed with the key derived from JWT_SECRET opens");
    process.env.TOTP_ENCRYPTION_KEY = "a".repeat(64);
    try {
      check(openSecret(before) === "JBSWY3DPEHPK3PXP", "after TOTP_ENCRYPTION_KEY is added, older seeds still open");
      check(!sealedWithCurrentKey(before), "and are recognised as due for re-sealing");
      const after = sealSecret("JBSWY3DPEHPK3PXP");
      check(sealedWithCurrentKey(after) && openSecret(after) === "JBSWY3DPEHPK3PXP", "new seeds are sealed with the dedicated key");
    } finally {
      delete process.env.TOTP_ENCRYPTION_KEY;
    }
  }
} catch (e) {
  failed++;
  console.log(`  FAIL  unexpected error: ${e instanceof Error ? e.stack : String(e)}`);
} finally {
  const removed = await prisma.platformUser.deleteMany({ where: { email: { startsWith: `sec_${stamp}_` } } }).catch(() => ({ count: -1 }));
  console.log(`\n(cleaned up ${removed.count} test accounts)`);
  await running.close();
  await prisma.$disconnect();
}

console.log(failed === 0 ? "\n✓ session checks passed" : `\n✗ ${failed} session check(s) failed`);
process.exit(failed ? 1 : 0);
