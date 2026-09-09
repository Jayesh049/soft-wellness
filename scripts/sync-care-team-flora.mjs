/**
 * Scan watercolor leaf/flower PNGs and write frontend/lib/care-team-flora.json.
 * Drop new files in frontend/public/soft-wellness/care-team/flora then run:
 *   node scripts/sync-care-team-flora.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "frontend", "public", "soft-wellness", "care-team");
const out = path.join(root, "frontend", "lib", "care-team-flora.json");

function pngs(rel) {
  const dir = path.join(publicDir, rel);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.png$/i.test(f))
    .sort()
    .map((f) => `/soft-wellness/care-team/${rel}/${f}`);
}

const files = [...pngs("leaves"), ...pngs("flora")];
fs.writeFileSync(
  out,
  `${JSON.stringify(
    {
      updated: new Date().toISOString().slice(0, 10),
      note: "Daily rotation is by calendar day. Add PNGs under flora/ and re-run this script.",
      files,
    },
    null,
    2
  )}\n`
);
process.stdout.write(`[flora] ${files.length} botanicals → ${path.relative(root, out)}\n`);
