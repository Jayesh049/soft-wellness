// Stage demo sample images for every imaging disease from data/imaging/<slug>/
// (4 from positive/ + 1 from negative/) into frontend/public/disease-samples/<slug>/
// and (re)write manifest.json. Re-runnable: pick up any newly-downloaded disease
// (e.g. tuberculosis). Filenames with spaces/parens are handled safely.
import { readdirSync, statSync, mkdirSync, copyFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const imgRoot = join(root, "data", "imaging");
const outRoot = join(root, "frontend", "public", "disease-samples");

const IMG = /\.(jpe?g|png|webp|bmp)$/i;
function listImages(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => IMG.test(f))
    .sort();
}

const slugs = readdirSync(imgRoot).filter((s) => {
  try {
    return statSync(join(imgRoot, s)).isDirectory() && s !== "_zip_cache";
  } catch {
    return false;
  }
});

const manifest = {};
for (const slug of slugs.sort()) {
  const pos = listImages(join(imgRoot, slug, "positive")).slice(0, 4);
  const neg = listImages(join(imgRoot, slug, "negative")).slice(0, 1);
  const picked = [...pos.map((f) => ["positive", f]), ...neg.map((f) => ["negative", f])];
  if (picked.length === 0) {
    console.log(`  skip ${slug} (no images)`);
    continue;
  }
  const outDir = join(outRoot, slug);
  mkdirSync(outDir, { recursive: true });
  const urls = [];
  picked.forEach(([sub, f], i) => {
    copyFileSync(join(imgRoot, slug, sub, f), join(outDir, `${i + 1}.jpg`));
    urls.push(`/disease-samples/${slug}/${i + 1}.jpg`);
  });
  manifest[slug] = urls;
  console.log(`  ${slug.padEnd(22)} ${urls.length} samples (${pos.length} pos + ${neg.length} neg)`);
}

mkdirSync(outRoot, { recursive: true });
writeFileSync(join(outRoot, "manifest.json"), JSON.stringify(manifest, null, 0));
console.log(`Staged ${Object.keys(manifest).length} imaging diseases -> frontend/public/disease-samples/`);
