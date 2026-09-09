/**
 * Load `.env` with override so project vars win over global/shell.
 * Supports split DB URLs: DATABASE_URL_DEV (local) vs DATABASE_URL_PRODUCTION (Neon/Render).
 *
 * Exception: if the shell already set USE_PRODUCTION_DB=1 (or 0), keep it — do not let
 * .env / .env.local silently force DEV when an operator asked for Neon.
 */
import dotenv from "dotenv";
import { resolve } from "node:path";
import { reconcileLocalPrismaDevUrl } from "./prisma-dev-state.mjs";

const shellUseProductionDb = process.env.USE_PRODUCTION_DB;

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });
dotenv.config({ path: resolve(process.cwd(), ".env.local"), override: true });

if (shellUseProductionDb === "1" || shellUseProductionDb === "0") {
  process.env.USE_PRODUCTION_DB = shellUseProductionDb;
}

const dev = process.env.DATABASE_URL_DEV?.trim();
const prod = process.env.DATABASE_URL_PRODUCTION?.trim();
const explicit = process.env.DATABASE_URL?.trim();

const useProduction =
  process.env.NODE_ENV === "production" || process.env.USE_PRODUCTION_DB === "1";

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

/**
 * The local `prisma dev` server picks its own ports; a restart on a new port
 * would otherwise break every query with P1001. Remote URLs are untouched.
 */
function withLocalDevPort(url) {
  const fixed = reconcileLocalPrismaDevUrl(url);
  if (fixed.changed) {
    process.stderr.write(
      `[env] local prisma dev "${fixed.server}" moved to port ${fixed.to} — DATABASE_URL repointed (was ${fixed.from}).\n`
    );
  }
  return fixed.url;
}

if (dev || prod) {
  const chosen = useProduction ? prod || dev : dev || prod;
  if (chosen) process.env.DATABASE_URL = withLocalDevPort(withNeonTimeouts(chosen));
} else if (explicit) {
  process.env.DATABASE_URL = withLocalDevPort(withNeonTimeouts(explicit));
}

if (useProduction) {
  process.stderr.write(`[env] USE_PRODUCTION_DB=1 → using PRODUCTION (Neon)\n`);
} else if (dev) {
  process.stderr.write(`[env] using DEV database\n`);
}
