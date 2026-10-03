/**
 * Load `.env` with override so project vars win over global/shell.
 *
 * USE_PRODUCTION_DB:
 *   0 → DEV (local / Prisma Postgres) — app users in development.
 *       Needs DATABASE_URL_DEV (or a DATABASE_URL that is not production).
 *       Never falls back to DATABASE_URL_PRODUCTION.
 *   1 → PRODUCTION users Neon (DATABASE_URL_PRODUCTION) — Soft Wellness + medical
 *   2 → AYURVEDA Neon (DATABASE_URL_AYURVEDA) — classical books RAG only
 *
 * On Render: set DATABASE_URL = users Neon, DATABASE_URL_AYURVEDA = books Neon.
 * NODE_ENV=production always selects users DB for the main Prisma client.
 *
 * FORCE_DATABASE_URL=1 + DATABASE_URL=… keeps that exact URL (legacy migrate helper).
 */
import dotenv from "dotenv";
import { resolve } from "node:path";
import { reconcileLocalPrismaDevUrl } from "./prisma-dev-state.mjs";

// Trimmed: on cmd.exe `set USE_PRODUCTION_DB=0 && npm run …` passes "0 " with a trailing space.
const shellUseProductionDb = process.env.USE_PRODUCTION_DB?.trim();
const shellForceDatabaseUrl = process.env.FORCE_DATABASE_URL;
const shellDatabaseUrl = process.env.DATABASE_URL;

/**
 * Switches and secrets where a value given on the command line (or by the
 * host) beats the .env files: a key set deliberately in the shell must never
 * be replaced silently by a stale one from a file.
 */
const SHELL_WINS = [
  "FEATURE_MARKETPLACE",
  "PAYMENTS_MODE",
  "PORT",
  "MCP_HTTP_PORT",
  "MCP_TRANSPORT",
  "JWT_SECRET",
  "PLATFORM_JWT_SECRET",
  "TOTP_ENCRYPTION_KEY",
  "MCP_API_KEYS",
  "MCP_ADMIN_KEYS",
  "CORS_ORIGINS",
  "IMAGING_ML_URL",
  "SESSION_COOKIE_SAMESITE",
  "SESSION_COOKIE_SECURE",
];
// A launcher (run-env-cmd, tsx watch) loads the files itself and hands its
// whole environment to the child, so in the child those keys look like shell
// values. The first load records what really came from the shell, and every
// child reuses that record: an edited .env still reaches the next hot reload.
const SHELL_SNAPSHOT_KEY = "__SW_SHELL_ENV";
const inherited = (() => {
  try {
    return process.env[SHELL_SNAPSHOT_KEY] ? JSON.parse(process.env[SHELL_SNAPSHOT_KEY]) : null;
  } catch {
    return null;
  }
})();
const shellValues = SHELL_WINS.map((key) => [key, inherited ? inherited[key] : process.env[key]]);
if (!inherited) process.env[SHELL_SNAPSHOT_KEY] = JSON.stringify(Object.fromEntries(shellValues));

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });
dotenv.config({ path: resolve(process.cwd(), ".env.local"), override: true });

for (const [key, value] of shellValues) {
  if (value !== undefined) process.env[key] = value;
}

if (
  shellUseProductionDb === "0" ||
  shellUseProductionDb === "1" ||
  shellUseProductionDb === "2"
) {
  process.env.USE_PRODUCTION_DB = shellUseProductionDb;
}

// A development process (anything not NODE_ENV=production) only reaches the
// production database when the person starting it asks for that in the shell:
// `USE_PRODUCTION_DB=1 npm run dev`. A value that comes only from .env would
// silently point every tool, test and agent that runs `npm run dev` at real
// patient data, so it falls back to the dev database instead.
if (
  process.env.NODE_ENV !== "production" &&
  process.env.USE_PRODUCTION_DB?.trim() === "1" &&
  shellUseProductionDb !== "1"
) {
  process.stderr.write(
    "[env] USE_PRODUCTION_DB=1 is set in .env but not in the shell: using the dev database.\n" +
      "[env] To work against production on purpose, start the command with USE_PRODUCTION_DB=1 in the shell.\n"
  );
  process.env.USE_PRODUCTION_DB = "0";
}

function withNeonTimeouts(url) {
  if (!url || !url.includes("neon.tech")) return url;
  let u = url;
  if (!u.includes("connect_timeout=")) {
    u += u.includes("?") ? "&connect_timeout=30" : "?connect_timeout=30";
  }
  if (!u.includes("pool_timeout=")) {
    u += "&pool_timeout=30";
  }
  return u;
}

function withLocalDevPort(url) {
  const fixed = reconcileLocalPrismaDevUrl(url);
  if (fixed.changed) {
    process.stderr.write(
      `[env] local prisma dev "${fixed.server}" moved to port ${fixed.to} — DATABASE_URL repointed (was ${fixed.from}).\n`
    );
  }
  return fixed.url;
}

/** Same database, ignoring Neon's "-pooler" host variant and query string. */
function sameDatabase(a, b) {
  try {
    const key = (raw) => {
      const u = new URL(raw);
      return `${u.hostname.replace("-pooler", "")}${u.pathname}`;
    };
    return key(a) === key(b);
  } catch {
    return false;
  }
}

function maskDbHost(url) {
  if (!url) return "(none)";
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname}`;
  } catch {
    return "(url)";
  }
}

const ayuRaw = process.env.DATABASE_URL_AYURVEDA?.trim();
if (ayuRaw) {
  process.env.DATABASE_URL_AYURVEDA = withNeonTimeouts(ayuRaw);
}

if (shellForceDatabaseUrl === "1" && shellDatabaseUrl?.trim()) {
  process.env.FORCE_DATABASE_URL = "1";
  process.env.DATABASE_URL = withNeonTimeouts(shellDatabaseUrl.trim());
  process.stderr.write(`[env] FORCE_DATABASE_URL=1 → ${maskDbHost(process.env.DATABASE_URL)}\n`);
} else {
  const mode = String(process.env.USE_PRODUCTION_DB ?? "0").trim();
  const isNodeProduction = process.env.NODE_ENV === "production";
  const dev = process.env.DATABASE_URL_DEV?.trim();
  const users = process.env.DATABASE_URL_PRODUCTION?.trim();
  const ayu = process.env.DATABASE_URL_AYURVEDA?.trim();
  const explicit = process.env.DATABASE_URL?.trim();

  // Render / production runtime: main client = users DB always.
  if (isNodeProduction && mode !== "2") {
    const chosen = users || explicit || dev;
    if (chosen) process.env.DATABASE_URL = withNeonTimeouts(chosen);
    process.stderr.write(
      `[env] USE_PRODUCTION_DB=1 (users) → Soft Wellness / medical Neon ${maskDbHost(process.env.DATABASE_URL)}\n`
    );
  } else if (mode === "2") {
    if (!ayu) {
      process.stderr.write(
        "[env] USE_PRODUCTION_DB=2 needs DATABASE_URL_AYURVEDA in .env\n"
      );
    } else {
      process.env.DATABASE_URL = ayu;
      process.stderr.write(
        `[env] USE_PRODUCTION_DB=2 (ayurveda) → books Neon ${maskDbHost(ayu)}\n`
      );
    }
  } else if (mode === "1") {
    const chosen = users || explicit || dev;
    if (chosen) process.env.DATABASE_URL = withLocalDevPort(withNeonTimeouts(chosen));
    process.stderr.write(
      `[env] USE_PRODUCTION_DB=1 (users) → Soft Wellness / medical Neon ${maskDbHost(process.env.DATABASE_URL)}\n`
    );
  } else {
    const chosen = dev || explicit;
    if (chosen && users && sameDatabase(chosen, users)) {
      process.stderr.write(
        "[env] USE_PRODUCTION_DB=0 (dev) but the only database URL available is the production database.\n" +
          "[env] Add DATABASE_URL_DEV=<your local database URL> to .env.local (npm run db:dev:status prints it),\n" +
          "[env] start the local database with `npm run db:dev`, or set USE_PRODUCTION_DB=1 on purpose.\n"
      );
      // The local database lifecycle commands must still run, or there would be
      // no way to start the dev database that this message asks for.
      const startingDevDb = /prisma-dev\.mjs$/.test(process.argv[1] ?? "");
      // Exiting is the only safe answer for everything else: leaving DATABASE_URL
      // unset would let Prisma re-read the production URL from .env by itself.
      if (!startingDevDb) process.exit(1);
    }
    if (chosen) {
      process.env.DATABASE_URL = withLocalDevPort(withNeonTimeouts(chosen));
      process.stderr.write(`[env] USE_PRODUCTION_DB=0 (dev) → ${maskDbHost(process.env.DATABASE_URL)}\n`);
    } else {
      // Nothing configured (for example `prisma generate` during an image build): warn only.
      process.stderr.write("[env] USE_PRODUCTION_DB=0 (dev): no DATABASE_URL_DEV or DATABASE_URL set.\n");
    }
  }
}

if (process.env.DATABASE_URL_AYURVEDA) {
  process.stderr.write(
    `[env] DATABASE_URL_AYURVEDA ready (prismaAyu) → ${maskDbHost(process.env.DATABASE_URL_AYURVEDA)}\n`
  );
}
