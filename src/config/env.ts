/**
 * Boot-time configuration check. The server refuses to start on a setting
 * that would make it unsafe (no real JWT secret, a research override in
 * production, a malformed port or URL), and warns about settings that are
 * ignored or inconsistent. Modules keep reading process.env; this file only
 * decides whether the process may run at all.
 *
 * Call checkEnv() with any object to test it; validateEnvOrExit() is what
 * src/index.ts calls once the .env files are loaded.
 */
import { z } from "zod";
import { onRealPatientDatabase } from "../payments/mode.js";

export type EnvReport = { errors: string[]; warnings: string[] };

const WEAK_SECRETS = new Set(["change-me-in-production", "secret", "password", "jwt_secret", "changeme", "default"]);

/** Settings the code no longer reads. Their presence usually means a stale .env. */
const RETIRED = [
  "IMAGING_SHOW_ALL",
  "IMAGING_STRICT_GATE",
  "IMAGING_ALLOW_SUSPECT_MODELS",
  "IMAGING_ML_PYTHON",
  "HF_PNEUMONIA_MODEL_ID",
  "HF_PNEUMONIA_MODEL",
  "HF_TB_MODEL_ID",
  "TB_ML_PYTHON"
];

const flag = z.enum(["0", "1", "true", "false", "yes", "no"]).optional();
/** 0/1/true/false/yes/no, or a hop count (how many trusted proxies append to X-Forwarded-For). */
const proxyHops = z.string().regex(/^(\d{1,2}|true|false|yes|no)$/, "must be 0, 1 (or a hop count), true or false").optional();
const port = z
  .string()
  .regex(/^\d{1,5}$/, "must be a port number")
  .refine((v) => Number(v) >= 1 && Number(v) <= 65535, "must be between 1 and 65535")
  .optional();
const httpUrl = z.string().url("must be an http(s) URL").refine((v) => /^https?:\/\//.test(v), "must start with http:// or https://").optional();
// Prisma also accepts its own schemes: prisma+postgres:// (prisma dev) and prisma:// (Accelerate).
const postgresUrl = z
  .string()
  .refine((v) => /^(postgres(ql)?|prisma(\+postgres)?):\/\//.test(v), "must be a postgres:// (or prisma+postgres://) URL")
  .optional();
const positiveInt = z.string().regex(/^\d+$/, "must be a whole number").optional();

const DURATION_UNITS: Record<string, number> = {
  ms: 0.001, msec: 0.001, msecs: 0.001, millisecond: 0.001, milliseconds: 0.001,
  s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
  m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
  h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
  d: 86400, day: 86400, days: 86400,
  w: 604800, week: 604800, weeks: 604800,
  y: 31557600, yr: 31557600, yrs: 31557600, year: 31557600, years: 31557600
};

/** A duration such as 900, 15m, 12h or "30 days" in whole seconds (a bare number is seconds), or null when unreadable. */
export function durationSeconds(raw: string | undefined): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/i.exec(raw?.trim() ?? "");
  if (!m) return null;
  const unit = m[2] ? DURATION_UNITS[m[2].toLowerCase()] : 1;
  return unit === undefined ? null : Math.round(Number(m[1]) * unit);
}

/** Access tokens never live longer than this, whatever JWT_EXPIRES_IN says; the refresh cookie keeps people signed in. */
export const MAX_ACCESS_TOKEN_SECONDS = 24 * 3600;

/**
 * The DigiLocker callback as the browser sees it, through the frontend's /api
 * proxy. The cookie that binds a DigiLocker sign-in to the browser that started
 * it is scoped to this path (src/api/doctorPlatformApi.ts), so
 * DIGILOCKER_REDIRECT_URI must point here on the frontend origin.
 */
export const DIGILOCKER_CALLBACK_PATH = "/api/platform/doctors/digilocker/callback";

const Schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).optional(),
  PORT: port,
  MCP_HTTP_PORT: port,
  MCP_TRANSPORT: z.enum(["http", "stdio"]).optional(),
  // Required only for the role that signs sessions (see checkEnv); its strength is checked whenever it is set.
  JWT_SECRET: z.string().min(32, "must be at least 32 characters (openssl rand -hex 32)").optional(),
  // Access-token lifetime: 900 (seconds), 15m, 12h, "30 days", 1.5h, 2w, 1y. Capped at 24 hours.
  JWT_EXPIRES_IN: z
    .string()
    .refine((v) => (durationSeconds(v) ?? 0) > 0, "must be a duration like 900, 15m, 12h or 30 days")
    .optional(),
  USE_PRODUCTION_DB: z.enum(["0", "1", "2"]).optional(),
  DATABASE_URL: postgresUrl,
  DATABASE_URL_DEV: postgresUrl,
  DATABASE_URL_PRODUCTION: postgresUrl,
  DATABASE_URL_AYURVEDA: postgresUrl,
  FEATURE_MARKETPLACE: flag,
  TRUST_PROXY: proxyHops,
  CORS_ORIGINS: z.string().optional(),
  FRONTEND_URL: httpUrl,
  APP_URL: httpUrl,
  PLATFORM_PUBLIC_URL: httpUrl,
  IMAGING_ML_URL: httpUrl,
  DISEASE_ML_URL: httpUrl,
  AGENT_RAG_URL: httpUrl,
  REDIS_URL: z.string().regex(/^rediss?:\/\//, "must be a redis:// URL").optional(),
  IMAGING_SERVE_UNVALIDATED: flag,
  LLM_DISABLED: flag,
  LLM_USER_DAILY_LIMIT: positiveInt,
  LLM_GLOBAL_DAILY_LIMIT: positiveInt,
  PAYMENTS_MODE: z
    .string()
    .refine((v) => ["disabled", "sandbox", "test", "live"].includes(v.trim().toLowerCase()), "must be disabled, sandbox, test or live")
    .optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional()
});

type Env = Record<string, string | undefined>;

/** Treat empty strings as unset, which is what a blank line in .env means. */
function compact(env: Env): Env {
  const out: Env = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === "string" && v.trim() !== "") out[k] = v.trim();
  return out;
}

function on(v: string | undefined): boolean {
  return v === "1" || v === "true" || v === "yes";
}

function urlOrNull(v: string | undefined): URL | null {
  try {
    return v ? new URL(v) : null;
  } catch {
    return null;
  }
}

/** Comma separated key list, the way src/mcp/httpServer.ts reads it. */
function keyList(v: string | undefined): string[] {
  return (v ?? "").split(",").map((k) => k.trim()).filter(Boolean);
}

/**
 * Which process is starting:
 *   api       src/index.ts over HTTP: REST API (signs sessions) + /mcp
 *   mcp-only  src/index-mcp-http.ts: /mcp and /health, no sessions
 *   stdio     src/index.ts launched by a local MCP client
 */
export type ServerRole = "api" | "mcp-only" | "stdio";

export function checkEnv(raw: Env, opts: { role?: ServerRole } = {}): EnvReport {
  const env = compact(raw);
  const role: ServerRole = opts.role ?? "api";
  // The legacy name still works; the check runs on whichever is set.
  if (!env.JWT_SECRET && env.PLATFORM_JWT_SECRET) env.JWT_SECRET = env.PLATFORM_JWT_SECRET;

  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".") || "env";
      errors.push(`${key}: ${issue.message}`);
    }
  }
  // Only the API signs and verifies sessions; the MCP-only and stdio roles never touch the secret.
  if (role === "api" && !env.JWT_SECRET) {
    errors.push("JWT_SECRET: must be at least 32 characters (openssl rand -hex 32) (not set)");
  }

  // /mcp keys: the gate silently ignores entries under 16 characters, so say so here.
  const apiKeys = keyList(env.MCP_API_KEYS);
  const adminKeys = keyList(env.MCP_ADMIN_KEYS);
  for (const [name, keys] of [["MCP_API_KEYS", apiKeys], ["MCP_ADMIN_KEYS", adminKeys]] as const) {
    if (keys.some((k) => k.length < 16)) errors.push(`${name}: every key must be at least 16 characters`);
  }
  if (adminKeys.some((k) => !apiKeys.includes(k))) {
    warnings.push("MCP_ADMIN_KEYS contains a key that is not in MCP_API_KEYS; it cannot open a session");
  }

  const production = env.NODE_ENV === "production";
  const secret = env.JWT_SECRET ?? "";
  if (secret && WEAK_SECRETS.has(secret.toLowerCase())) errors.push("JWT_SECRET: is a well-known placeholder value");
  if (secret && new Set(secret).size < 8) errors.push("JWT_SECRET: has too little variety to be a real secret");

  if (production) {
    if (on(env.IMAGING_SERVE_UNVALIDATED)) errors.push("IMAGING_SERVE_UNVALIDATED: research override must not be set in production");
    if (env.USE_PRODUCTION_DB === "0") warnings.push("USE_PRODUCTION_DB=0 in production points the server at a dev database");
    if (role === "api" && !env.CORS_ORIGINS && !env.FRONTEND_URL) {
      warnings.push(
        "CORS_ORIGINS is not set: a frontend on another origin (NEXT_PUBLIC_MCP_API_BASE_URL pointing here) gets no CORS grant and its live socket is refused; only a same-origin proxy works"
      );
    }
    const httpMode = role !== "stdio" && (env.MCP_TRANSPORT === "http" || Boolean(env.PORT) || Boolean(env.MCP_HTTP_PORT));
    if (httpMode && apiKeys.length === 0) warnings.push("MCP_API_KEYS not set: /mcp will refuse every request");
    if (role === "api" && trustedProxyHops(env.TRUST_PROXY) === 0) {
      warnings.push("TRUST_PROXY is not set: behind a load balancer every client shares one rate-limit key (set it to the number of proxies that append X-Forwarded-For)");
    }
    if (role === "api" && !env.TOTP_ENCRYPTION_KEY) {
      warnings.push(
        "TOTP_ENCRYPTION_KEY is not set: 2FA seeds are encrypted with a key derived from JWT_SECRET. Set it once (openssl rand -hex 32); existing seeds stay readable while JWT_SECRET is unchanged and are re-sealed with the new key at their next use"
      );
    }
    if (role === "api" && ["0", "false", "no"].includes((env.SESSION_COOKIE_SECURE ?? "").toLowerCase())) {
      warnings.push("SESSION_COOKIE_SECURE=0 in production: session cookies are sent over plain http");
    }
  }

  if ((durationSeconds(env.JWT_EXPIRES_IN) ?? 0) > MAX_ACCESS_TOKEN_SECONDS) {
    warnings.push("JWT_EXPIRES_IN is longer than 24 hours; access tokens are capped at 24 hours (the refresh cookie keeps people signed in)");
  }
  if (env.TOTP_ENCRYPTION_KEY) {
    const k = env.TOTP_ENCRYPTION_KEY;
    const bytes = /^[0-9a-f]{64}$/i.test(k) ? 32 : Buffer.from(k, "base64").length;
    if (bytes !== 32) errors.push("TOTP_ENCRYPTION_KEY: must be 32 bytes (openssl rand -hex 32)");
  }
  if (env.SESSION_COOKIE_SAMESITE && !["lax", "strict", "none"].includes(env.SESSION_COOKIE_SAMESITE.toLowerCase())) {
    errors.push("SESSION_COOKIE_SAMESITE: must be lax, strict or none");
  }
  if (env.SESSION_COOKIE_SECURE && !["0", "1", "true", "false", "yes", "no"].includes(env.SESSION_COOKIE_SECURE.toLowerCase())) {
    errors.push("SESSION_COOKIE_SECURE: must be 0 or 1");
  }
  if (env.SESSION_COOKIE_SAMESITE?.toLowerCase() === "none") {
    warnings.push("SESSION_COOKIE_SAMESITE=none sends the session cookie on cross-site requests; prefer serving the API through the frontend's /api proxy");
  }

  if (env.CORS_ORIGINS) {
    for (const o of env.CORS_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (o !== "*" && !/^https?:\/\/[^/\s]+$/.test(o)) errors.push(`CORS_ORIGINS: "${o}" is not an origin (scheme://host[:port], no path)`);
    }
    if (production && env.CORS_ORIGINS.split(",").some((s) => s.trim() === "*")) warnings.push("CORS_ORIGINS contains '*': every website may call the API from a browser");
  }

  // Per-minute limits read with envInt (src/lib/rateLimit.ts): anything but a whole number above 0 keeps the default.
  for (const [name, value] of Object.entries(env)) {
    if (!/^RATE_[A-Z_]+_PER_MINUTE$/.test(name)) continue;
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) warnings.push(`${name} is not a whole number above 0; the default limit is used`);
  }

  // A DigiLocker sign-in is accepted only with the bind cookie set when it started, which
  // the browser sends to DIGILOCKER_CALLBACK_PATH on the frontend's host and nowhere else.
  // Warnings only: a bad value breaks DigiLocker sign-in, not the rest of the server.
  if (env.DIGILOCKER_REDIRECT_URI) {
    const redirect = urlOrNull(env.DIGILOCKER_REDIRECT_URI);
    const frontend = urlOrNull(env.PLATFORM_PUBLIC_URL ?? env.FRONTEND_URL ?? env.APP_URL);
    if (!redirect || !/^https?:$/.test(redirect.protocol)) {
      warnings.push("DIGILOCKER_REDIRECT_URI is not an http(s) URL; DigiLocker sign-in will fail");
    }
    if (redirect && redirect.pathname !== DIGILOCKER_CALLBACK_PATH) {
      warnings.push(
        `DIGILOCKER_REDIRECT_URI must end in ${DIGILOCKER_CALLBACK_PATH}: the cookie that binds a DigiLocker sign-in to its browser is scoped to that path, so every callback would be refused`
      );
    }
    if (redirect && frontend && redirect.hostname !== frontend.hostname) {
      warnings.push(
        `DIGILOCKER_REDIRECT_URI is on ${redirect.hostname}, not the frontend (${frontend.hostname}): the bind cookie is set through the frontend's /api proxy and is not sent there, so every callback would be refused`
      );
    }
  }

  if ((env.RAZORPAY_KEY_ID && !env.RAZORPAY_KEY_SECRET) || (!env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET)) {
    errors.push("RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set together");
  }
  // Payments (src/payments/mode.ts): test money and pretend money never run in
  // production or on a production database, and a mode never runs on the other
  // kind of provider key.
  const payMode = (env.PAYMENTS_MODE ?? "").trim().toLowerCase();
  const stripeKey = env.STRIPE_SECRET_KEY ?? "";
  const razorpayKey = env.RAZORPAY_KEY_ID ?? "";
  // The provider that takes payments in test or live mode, the way activePaymentProvider() picks it: Stripe first.
  const activeProvider = stripeKey ? "stripe" : razorpayKey && env.RAZORPAY_KEY_SECRET ? "razorpay" : null;
  const providerMode = payMode === "test" || payMode === "live";
  // The active provider's webhook confirms payments the browser never comes back for, so it is required.
  if (providerMode && activeProvider === "stripe" && !env.STRIPE_WEBHOOK_SECRET) {
    errors.push(`STRIPE_WEBHOOK_SECRET: required with PAYMENTS_MODE=${payMode} and Stripe keys (Stripe webhooks cannot be verified without it)`);
  } else if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET) {
    warnings.push("STRIPE_WEBHOOK_SECRET not set: Stripe webhooks cannot be verified");
  }
  if (providerMode && activeProvider === "razorpay" && !env.RAZORPAY_WEBHOOK_SECRET) {
    errors.push(`RAZORPAY_WEBHOOK_SECRET: required with PAYMENTS_MODE=${payMode} and Razorpay keys (Razorpay webhooks cannot be verified without it)`);
  } else if (env.RAZORPAY_KEY_ID && !env.RAZORPAY_WEBHOOK_SECRET) {
    warnings.push("RAZORPAY_WEBHOOK_SECRET not set: Razorpay webhooks cannot be verified");
  }
  if (production && (payMode === "test" || payMode === "sandbox")) {
    errors.push(`PAYMENTS_MODE=${payMode} must never run in production (use live, or disabled)`);
  }
  if ((env.USE_PRODUCTION_DB === "1" || env.USE_PRODUCTION_DB === "2") && (payMode === "test" || payMode === "sandbox")) {
    errors.push(`PAYMENTS_MODE=${payMode} must never run with USE_PRODUCTION_DB=${env.USE_PRODUCTION_DB}: test payments would be written to real patient data`);
  } else if ((payMode === "test" || payMode === "sandbox") && onRealPatientDatabase(env)) {
    // The same rule when the database was chosen another way (FORCE_DATABASE_URL=1, or a DATABASE_URL used as it is).
    errors.push(
      `PAYMENTS_MODE=${payMode} must never run on a database that may hold real patient data (DATABASE_URL is the production database, or a remote database that is not DATABASE_URL_DEV)`
    );
  }
  if (on(env.FORCE_DATABASE_URL)) {
    warnings.push(
      "FORCE_DATABASE_URL=1 (read from the shell only) keeps the shell DATABASE_URL as given: sandbox and test payments stay off unless it is a local database or DATABASE_URL_DEV"
    );
  }
  if (payMode === "live" && (/^(sk|rk)_test_/.test(stripeKey) || /^rzp_test_/.test(razorpayKey))) {
    errors.push("PAYMENTS_MODE=live with a test key: live mode needs live provider keys");
  }
  if (payMode === "test" && (/^(sk|rk)_live_/.test(stripeKey) || /^rzp_live_/.test(razorpayKey))) {
    errors.push("PAYMENTS_MODE=test with a live key: test mode must never touch real money");
  }
  if ((payMode === "test" || payMode === "live") && !stripeKey && !razorpayKey) {
    warnings.push(`PAYMENTS_MODE=${payMode} but no Stripe or Razorpay keys are set: payments stay unavailable`);
  }
  if (production && !payMode && (stripeKey || razorpayKey)) {
    warnings.push("Payment keys are set but PAYMENTS_MODE is not: payments stay disabled until PAYMENTS_MODE=live");
  }
  if (production && /^(sk|rk)_test_/.test(stripeKey)) warnings.push("STRIPE_SECRET_KEY is a test key in production");

  for (const name of RETIRED) if (env[name] !== undefined) warnings.push(`${name} is no longer read; remove it from .env`);

  return { errors, warnings };
}

/**
 * How many trusted proxies append to X-Forwarded-For. "1"/"true"/"yes" mean one;
 * a number means that many; anything else means none (use the socket address).
 */
export function trustedProxyHops(v: string | undefined): number {
  const s = (v ?? "").trim().toLowerCase();
  if (s === "true" || s === "yes") return 1;
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 10) : 0;
}

/** Print the report; exit the process when anything is wrong. */
export function validateEnvOrExit(opts: { role?: ServerRole } = {}, env: Env = process.env): void {
  const { errors, warnings } = checkEnv(env, opts);
  for (const w of warnings) console.warn(`[config] warning: ${w}`);
  if (errors.length === 0) return;
  for (const e of errors) console.error(`[config] error: ${e}`);
  console.error("[config] refusing to start. See .env.example for every setting.");
  process.exit(1);
}
