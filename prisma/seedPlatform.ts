/**
 * Soft Wellness platform seed — upserts test PlatformDoctor accounts.
 * Prefer: npm run db:seed-platform-doctors
 * Legacy demo emails: npm run db:purge-demo-users
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(here, "../scripts/seed-platform-doctors.ts");

process.stdout.write("[seedPlatform] Running scripts/seed-platform-doctors.ts\n");

const result = spawnSync("npx", ["tsx", script], {
  stdio: "inherit",
  shell: true,
  env: process.env,
  cwd: path.resolve(here, ".."),
});

process.exit(result.status ?? 1);
