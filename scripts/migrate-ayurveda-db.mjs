/**
 * Run `prisma migrate deploy` against Ayurveda Neon (USE_PRODUCTION_DB=2).
 * Usage: npm run db:migrate:ayurveda
 */
import "./load-env-override.mjs";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveNodeExe } from "./resolve-node.mjs";

const ayu = process.env.DATABASE_URL_AYURVEDA?.trim();
if (!ayu) {
  process.stderr.write(
    "[migrate-ayurveda] Set DATABASE_URL_AYURVEDA in .env (Production #2 — books).\n"
  );
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const prismaEntry = path.join(repoRoot, "node_modules", "prisma", "build", "index.js");
if (!fs.existsSync(prismaEntry)) {
  process.stderr.write(`Prisma CLI missing at ${prismaEntry}. Run npm ci.\n`);
  process.exit(1);
}

process.stderr.write("[migrate-ayurveda] USE_PRODUCTION_DB=2 → Ayurveda Neon migrations…\n");
const r = spawnSync(resolveNodeExe(), [prismaEntry, "migrate", "deploy"], {
  cwd: repoRoot,
  env: {
    ...process.env,
    USE_PRODUCTION_DB: "2",
    DATABASE_URL: ayu,
    FORCE_DATABASE_URL: "1",
  },
  stdio: "inherit",
});
process.exit(r.status ?? 1);
