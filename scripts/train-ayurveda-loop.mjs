/**
 * Runs db:train-ayurveda repeatedly until it prints "complete" — survives the
 * intermittent Neon outages. Resume support in train-ayurveda.ts means each
 * pass only processes the books that are still missing.
 *
 *   node scripts/train-ayurveda-loop.mjs        # up to 8 passes, 2 min apart
 */
import { spawnSync } from "node:child_process";

const MAX_PASSES = Number(process.env.AYURVEDA_LOOP_PASSES ?? "8");
const WAIT_MS = Number(process.env.AYURVEDA_LOOP_WAIT_MS ?? "120000");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let pass = 1; pass <= MAX_PASSES; pass++) {
  console.log(`[train-loop] pass ${pass}/${MAX_PASSES}`);
  const r = spawnSync("npm", ["run", "db:train-ayurveda"], {
    stdio: "inherit",
    shell: true,
    env: { ...process.env, AYURVEDA_MAX_CHUNKS_PER_SOURCE: process.env.AYURVEDA_MAX_CHUNKS_PER_SOURCE ?? "20000" }
  });
  if (r.status === 0) {
    console.log(`[train-loop] finished on pass ${pass}`);
    process.exit(0);
  }
  console.log(`[train-loop] pass ${pass} exited ${r.status} — waiting ${WAIT_MS / 1000}s before retry`);
  await sleep(WAIT_MS);
}
console.log("[train-loop] gave up after max passes — re-run later; resume will continue where it stopped");
process.exit(1);
