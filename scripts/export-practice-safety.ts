/**
 * Write the plan's safety exclusions (src/lifestyle/buildProtocol.ts) as the
 * JSON the frontend reads (frontend/lib/practice-safety.json), so /care/yoga
 * leaves out the same practices as the 7, 14 or 21-day plan for the same
 * flagged organs. The frontend cannot import backend source, so this file is
 * the bridge, as scripts/export-child-activity.ts is for the child guidance.
 * tests/test-yoga-safety.ts fails when the JSON and the source differ.
 *
 * Run: npx tsx scripts/export-practice-safety.ts
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { practiceSafetyExport } from "../src/lifestyle/buildProtocol.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "frontend", "lib", "practice-safety.json");

writeFileSync(OUT, JSON.stringify(practiceSafetyExport(), null, 2) + "\n", "utf8");
console.log(`Wrote the plan's safety exclusions -> ${OUT}`);
