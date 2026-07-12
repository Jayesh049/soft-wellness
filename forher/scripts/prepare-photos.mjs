// The "program": ingest her photos → web-optimized tiles + full images + a
// colour manifest the love-site uses to build the heart, the mosaic, and the reel.
import sharp from "sharp";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const photosDir = path.join(root, "photos");
const tilesDir = path.join(root, "public", "tiles");
const fullDir = path.join(root, "public", "full");
const manifestPath = path.join(root, "src", "photo-manifest.json");

const EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".tif", ".tiff", ".bmp"]);
const TILE = 460; // square tile for heart + mosaic
const FULL = 1600; // long edge for reel + lightbox

async function emptyDir(dir) {
  await fs.mkdir(dir, { recursive: true });
  for (const f of await fs.readdir(dir)) {
    await fs.rm(path.join(dir, f), { force: true, recursive: true });
  }
}

async function writeManifest(photos) {
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  await fs.writeFile(
    manifestPath,
    JSON.stringify({ photos, generatedAt: new Date().toISOString() }, null, 2)
  );
}

async function main() {
  await fs.mkdir(photosDir, { recursive: true });

  let files = [];
  try {
    files = (await fs.readdir(photosDir))
      .filter((f) => EXTS.has(path.extname(f).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  } catch {
    /* ignore */
  }

  if (files.length === 0) {
    await writeManifest([]);
    console.log("\n💌  photos/ is empty — the site will show a gentle 'add photos' note.");
    console.log("    • Add ~100 photos of her into:  forher/photos/");
    console.log("    • Or preview with placeholders:  npm run demo-photos\n");
    return;
  }

  await emptyDir(tilesDir);
  await emptyDir(fullDir);

  const photos = [];
  let i = 0;
  for (const file of files) {
    i++;
    const src = path.join(photosDir, file);
    try {
      const meta = await sharp(src, { failOn: "none" }).metadata();

      // square tile (cover) — "attention" keeps faces in frame
      await sharp(src, { failOn: "none" })
        .rotate()
        .resize(TILE, TILE, { fit: "cover", position: "attention" })
        .webp({ quality: 80 })
        .toFile(path.join(tilesDir, `${i}.webp`));

      // full image (long edge, never enlarged)
      await sharp(src, { failOn: "none" })
        .rotate()
        .resize(FULL, FULL, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toFile(path.join(fullDir, `${i}.webp`));

      // average colour via a 1x1 downscale (used for mosaic matching)
      const { data } = await sharp(src, { failOn: "none" })
        .rotate()
        .resize(1, 1, { fit: "cover" })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      photos.push({
        id: i,
        tile: `tiles/${i}.webp`,
        full: `full/${i}.webp`,
        color: [data[0], data[1], data[2]],
        w: meta.width || TILE,
        h: meta.height || TILE,
      });
      process.stdout.write(`  ✓ ${i}/${files.length}  ${file}                    \r`);
    } catch (err) {
      console.warn(`\n  ⚠ skipped ${file}: ${err.message}`);
    }
  }

  await writeManifest(photos);
  console.log(`\n\n💖  Ready! ${photos.length} photo(s) → public/tiles + public/full`);
  console.log("    Manifest written to src/photo-manifest.json\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
