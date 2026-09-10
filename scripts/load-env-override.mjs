/**
 * Load `.env` with override so project vars win over global/shell.
 *
 * USE_PRODUCTION_DB:
 *   0 → DEV (local / Prisma Postgres) — app users in development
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

const shellUseProductionDb = process.env.USE_PRODUCTION_DB;
const shellForceDatabaseUrl = process.env.FORCE_DATABASE_URL;
const shellDatabaseUrl = process.env.DATABASE_URL;

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });
dotenv.config({ path: resolve(process.cwd(), ".env.local"), override: true });

if (
  shellUseProductionDb === "0" ||
  shellUseProductionDb === "1" ||
  shellUseProductionDb === "2"
) {
  process.env.USE_PRODUCTION_DB = shellUseProductionDb;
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
    const chosen = dev || users;
    if (chosen) process.env.DATABASE_URL = withLocalDevPort(withNeonTimeouts(chosen));
    else if (explicit) process.env.DATABASE_URL = withLocalDevPort(withNeonTimeouts(explicit));
    process.stderr.write(`[env] USE_PRODUCTION_DB=0 (dev) → ${maskDbHost(process.env.DATABASE_URL)}\n`);
  }
}

if (process.env.DATABASE_URL_AYURVEDA) {
  process.stderr.write(
    `[env] DATABASE_URL_AYURVEDA ready (prismaAyu) → ${maskDbHost(process.env.DATABASE_URL_AYURVEDA)}\n`
  );
}
