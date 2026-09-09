/**
 * Ensure the local Prisma Postgres (`prisma dev`) answers queries before
 * starting the backend. Skips remote/Neon URLs.
 *
 * Wired into `npm run dev` so a wedged local DB is fixed at the root instead
 * of surfacing as platform "Database unreachable / Neon" errors.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./load-env-override.mjs";
import { resolveNodeExe } from "./resolve-node.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NODE = resolveNodeExe();
const PRISMA_DEV = path.join(ROOT, "scripts", "prisma-dev.mjs");

function isLocalPrismaUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    const host = u.hostname;
    return (
      (host === "127.0.0.1" || host === "localhost" || host === "::1") &&
      (u.pathname === "/template1" || u.username === "postgres")
    );
  } catch {
    return false;
  }
}

function probe() {
  const r = spawnSync(NODE, [PRISMA_DEV, "probe"], {
    cwd: ROOT,
    stdio: "ignore",
    shell: false,
    timeout: 45000,
  });
  return r.status === 0;
}

function restartDb() {
  console.log("[ensure-dev-db] Local Prisma DB not answering — restarting (npm run db:dev:restart)…");
  const r = spawnSync(NODE, [PRISMA_DEV, "restart"], {
    cwd: ROOT,
    stdio: "inherit",
    shell: false,
    timeout: 240000,
    env: { ...process.env, OPS_FORCE_STREAM_ROTATE: "1" },
  });
  return r.status === 0;
}

const url = process.env.DATABASE_URL || "";
if (!isLocalPrismaUrl(url)) {
  process.exit(0);
}

if (probe()) {
  process.exit(0);
}

if (!restartDb()) {
  console.error("[ensure-dev-db] Failed to restart local DB. Run: npm run db:dev:status");
  process.exit(1);
}

if (!probe()) {
  console.error("[ensure-dev-db] DB still unhealthy after restart. Run: npm run db:dev:restart");
  process.exit(1);
}

console.log("[ensure-dev-db] Local Prisma DB is healthy.");
process.exit(0);
