/**
 * Download curated hospital façade photos into
 * frontend/public/soft-wellness/care-team/hospitals/
 * Uses Wikipedia REST page summaries (thumbnail) — reliable vs FilePath guesses.
 *
 * Usage: node scripts/download-hospital-images.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "frontend", "public", "soft-wellness", "care-team", "hospitals");

const PHOTOS = [
  { file: "photo-aiims-delhi.jpg", wiki: "All_India_Institute_of_Medical_Sciences,_New_Delhi" },
  { file: "photo-apollo-delhi.jpg", wiki: "Indraprastha_Apollo_Hospital" },
  { file: "photo-fortis-escorts.jpg", wiki: "Fortis_Healthcare" },
  { file: "photo-max-saket.jpg", wiki: "Max_Healthcare" },
  { file: "photo-max-noida.jpg", wiki: "Max_Healthcare" },
  { file: "photo-fortis-noida.jpg", wiki: "Fortis_Healthcare" },
  { file: "photo-fortis-gurgaon.jpg", wiki: "Fortis_Memorial_Research_Institute" },
  { file: "photo-medanta.jpg", wiki: "Medanta" },
];

async function thumbFor(wikiTitle) {
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle)}`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": "MCPServer-hospital-images/1.0 (care-team atlas; educational)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`summary HTTP ${res.status}`);
  const data = await res.json();
  const src = data?.thumbnail?.source || data?.originalimage?.source;
  if (!src) throw new Error("no thumbnail");
  return src;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  let ok = 0;
  for (const p of PHOTOS) {
    const dest = path.join(OUT, p.file);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 400) {
      ok += 1;
      process.stdout.write(`[hospital-images] skip ${p.file} (exists)\n`);
      continue;
    }
    try {
      const thumb = await thumbFor(p.wiki);
      await new Promise((r) => setTimeout(r, 900));
      const res = await fetch(thumb, {
        headers: { "User-Agent": "MCPServer-hospital-images/1.0 (care-team atlas)" },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) throw new Error(`image HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 400) throw new Error(`too small (${buf.length})`);
      fs.writeFileSync(dest, buf);
      ok += 1;
      process.stdout.write(`[hospital-images] ✓ ${p.file} ← ${p.wiki} (${buf.length} bytes)\n`);
    } catch (err) {
      process.stderr.write(`[hospital-images] ${p.file}: ${err.message}\n`);
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  process.stdout.write(`[hospital-images] done — ${ok}/${PHOTOS.length} photos\n`);
  if (ok === 0) process.exitCode = 1;
}

main().catch((e) => {
  process.stderr.write(`[hospital-images] ERROR: ${e?.message ?? e}\n`);
  process.exitCode = 1;
});
