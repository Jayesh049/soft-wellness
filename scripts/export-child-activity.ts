/**
 * Write the WHO child activity guidance (src/care/childActivity.ts) as the JSON
 * the frontend reads (frontend/lib/child-activity.json), so the journal, the
 * care pages and the backend's care plan show a child the same guidance.
 * The frontend cannot import backend source, so this file is the bridge, as
 * scripts/export-reference-bands.ts is for the reference ranges.
 * tests/test-child-safety.ts fails when the JSON and the source differ.
 *
 * Run: npx tsx scripts/export-child-activity.ts
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { childActivityExport } from "../src/care/childActivity.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "frontend", "lib", "child-activity.json");

writeFileSync(OUT, JSON.stringify(childActivityExport(), null, 2) + "\n", "utf8");
console.log(`Wrote the WHO child activity guidance -> ${OUT}`);
