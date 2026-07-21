/**
 * Load `.env` with override so project vars win over global/shell.
 * Supports split DB URLs: DATABASE_URL_DEV (local) vs DATABASE_URL_PRODUCTION (Neon/Render).
 */
import dotenv from "dotenv";
import { resolve } from "node:path";

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });
dotenv.config({ path: resolve(process.cwd(), ".env.local"), override: true });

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

if (dev || prod) {
  const chosen = useProduction ? prod || dev : dev || prod;
  if (chosen) process.env.DATABASE_URL = withNeonTimeouts(chosen);
} else if (explicit) {
  process.env.DATABASE_URL = withNeonTimeouts(explicit);
}
