/**
 * chunkTextWithOffsets must (1) produce the exact same chunk texts as
 * chunkText, and (2) report offsets that actually locate each chunk in the
 * input. Run:  npx tsx tests/test-chunk-offsets.ts
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chunkText, chunkTextWithOffsets } from "../src/rag/textChunks.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const BOOKS_DIR = join(process.cwd(), "data", "ayurveda-books");
const samples: Array<{ name: string; text: string }> = [
  { name: "synthetic", text: "Para one.\n\n" + "Long ".repeat(600) + "\n\n\nPara three\r\nwith crlf.\n\n  spaced para  \n\n" }
];
if (existsSync(BOOKS_DIR)) {
  for (const f of readdirSync(BOOKS_DIR).slice(0, 3)) {
    samples.push({ name: f, text: readFileSync(join(BOOKS_DIR, f), "utf-8") });
  }
}

for (const s of samples) {
  const plain = chunkText(s.text, 1400);
  const rich = chunkTextWithOffsets(s.text, 1400);
  check(plain.length === rich.length, `${s.name}: same chunk count (${plain.length} vs ${rich.length})`);
  let textMismatch = 0;
  let offsetMismatch = 0;
  const norm = s.text.replace(/\r\n/g, "\n");
  const n = Math.min(plain.length, rich.length);
  for (let i = 0; i < n; i++) {
    if (plain[i] !== rich[i]!.text) textMismatch++;
    const r = rich[i]!;
    // Merged chunks join paragraphs with exactly "\n\n" while the source may
    // have had more whitespace — so probe only within single lines, which are
    // contiguous in the source: first line at charStart, last line at charEnd.
    const firstLine = r.text.split("\n", 1)[0]!.slice(0, 40);
    if (norm.slice(r.charStart, r.charStart + firstLine.length) !== firstLine) offsetMismatch++;
    const lines = r.text.split("\n");
    const lastLine = lines[lines.length - 1]!.slice(-40);
    if (norm.slice(r.charEnd - lastLine.length, r.charEnd) !== lastLine) offsetMismatch++;
    if (!(r.lineStart >= 1 && r.lineEnd >= r.lineStart)) offsetMismatch++;
  }
  check(textMismatch === 0, `${s.name}: chunk texts identical (${textMismatch} mismatches)`);
  check(offsetMismatch === 0, `${s.name}: offsets locate chunks (${offsetMismatch} bad)`);
}

console.log(failed === 0 ? "\n✓ chunk-offset checks passed" : `\n✗ ${failed} chunk-offset check(s) failed`);
process.exit(failed ? 1 : 0);
