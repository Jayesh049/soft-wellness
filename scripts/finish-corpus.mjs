/**
 * Corpus finisher — waits out the source-site cooldown, retries the remaining
 * book downloads, trains whatever arrived, and refreshes the library index.
 * Safe to re-run any time (every step is idempotent/resumable).
 *
 *   node scripts/finish-corpus.mjs            # default 45-min cooldown first
 *   COOLDOWN_MIN=0 node scripts/finish-corpus.mjs   # immediate
 */
import { spawnSync } from "node:child_process";

const COOLDOWN_MIN = Number(process.env.COOLDOWN_MIN ?? "45");

function run(label, cmd, args) {
  console.log(`[finish] ${label}: ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: true, env: process.env });
  console.log(`[finish] ${label} exited ${r.status}`);
  return r.status === 0;
}

if (COOLDOWN_MIN > 0) {
  console.log(`[finish] cooling down ${COOLDOWN_MIN} min (source sites rate-limit)…`);
  await new Promise((r) => setTimeout(r, COOLDOWN_MIN * 60_000));
}

run("download-retry", "npx", ["tsx", "scripts/download-ayurveda-books.ts"]);
run("train", "node", ["scripts/train-ayurveda-loop.mjs"]);
run("library", "node", ["scripts/run-env-cmd.mjs", "npx", "tsx", "scripts/generate-corpus-library.ts"]);
console.log("[finish] done");
