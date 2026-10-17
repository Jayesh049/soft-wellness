// Stage example images for the Validation Lab from each model's HELD-OUT test set
// (data/imaging-test/<slug>/{positive,negative}/), never from the training pool
// (data/imaging/). Writes frontend/public/disease-samples/<slug>/<label>-<k>.<ext>
// and manifest.json:
//
//   { "<slug>": [ { "url", "label": "positive" | "negative", "sourceFile", "sha256" } ] }
//
// Rules:
//   - up to 4 positive and 4 negative images per slug that has a hold-out;
//   - each file keeps its real type (read from its first bytes): a PNG stays .png;
//     only JPEG, PNG and WebP are staged, because the API accepts nothing else;
//   - segmentation masks are skipped: a 1-bit PNG (PIL mode "1"), a palette PNG
//     with two colours or fewer, or any PNG whose pixels hold two values or fewer;
//   - an image whose SHA-256 also appears in data/imaging/<slug> (a cross-split
//     duplicate) is skipped;
//   - an image that looks like a resized, flipped or rotated copy of a training
//     image is skipped too (see nearCopyIndex below). That check compares small
//     greyscale thumbnails, so a copy that was cropped or edited more heavily can
//     still get through; the UI says so;
//   - a slug whose held-out labels are known to be wrong (withdrawn with a
//     labelAudit in ml/scripts/imaging_disease_config.json) gets no images, so the
//     page never shows a mislabelled "negative".
// Slugs with no images are listed with the reason in skipped.json, which the UI shows.
//
// Split layout (Phase 4b): a slug configured "dataLayout": "split" in
// imaging_disease_config.json reads its hold-out from the "holdout" rows, and its
// training images from the "train" rows, of <data root>/imaging/<slug>/split.csv
// (scripts/imaging-split-reader.mjs; IMAGING_DATA_ROOT, default C:\SoftWellnessData).
// A slug whose ml/datasets/<slug>.json says neverShow gets no images, and hold-out
// rows from a source marked neverShow (or "external" rows) are never offered. A slug
// is configured "split" when Phase 4c promotes its rebuilt model
// (ml/scripts/promote_staged_model.py); every other slug stages exactly as before.
// From split.csv at most one image per group (patient, case, lesion or subject) is
// staged, so the examples show different people rather than two views of one lesion.
//
// Re-runnable; reads only local files. Run: node scripts/stage-disease-samples.mjs
//   --dry-run                   write nothing; print the manifest and skipped lists
//   --dry-run --only a,b        only these slugs
//   --dry-run --split-slugs a,b treat these slugs as split layout (a preview before Phase 4c)
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { imagingDataRoot, layoutOf, readDatasetConfig, splitImageLists } from "./imaging-split-reader.mjs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const argList = (name) => {
  const i = args.indexOf(name);
  return new Set(i >= 0 ? (args[i + 1] ?? "").split(",").filter(Boolean) : []);
};
const splitOverride = argList("--split-slugs");
const onlySlugs = argList("--only");
if ((splitOverride.size || onlySlugs.size) && !dryRun) {
  console.error("--split-slugs and --only work with --dry-run only: staged samples must come from each served model's own hold-out.");
  process.exit(1);
}

// sharp decodes the images for the near-copy check. It is already installed (Next.js
// brings it in), so no dependency is added; without it the script stops rather than
// staging images it could not check.
let sharp;
try {
  sharp = createRequire(import.meta.url)("sharp");
} catch {
  console.error("sharp is not installed, so held-out images cannot be checked for near-copies of training images. Run npm install, then retry.");
  process.exit(1);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const testRoot = join(root, "data", "imaging-test");
const trainRoot = join(root, "data", "imaging");
const outRoot = join(root, "frontend", "public", "disease-samples");
const configPath = join(root, "ml", "scripts", "imaging_disease_config.json");
const dataRoot = imagingDataRoot();

/** A path for the log: relative to the repository, or to the data root, with "/" separators. */
function display(p) {
  if (p.startsWith(root + sep)) return p.slice(root.length + 1).replace(/\\/g, "/");
  if (p.startsWith(dataRoot + sep)) return p.slice(dataRoot.length + 1).replace(/\\/g, "/");
  return p;
}

const PER_LABEL = 4;
const LABELS = ["positive", "negative"];

/** What the first bytes say a file is: [extension, MIME type], or null. */
function sniffType(head) {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return ["jpg", "image/jpeg"];
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ["png", "image/png"];
  if (head.length >= 12 && head.subarray(0, 4).toString("ascii") === "RIFF" && head.subarray(8, 12).toString("ascii") === "WEBP") return ["webp", "image/webp"];
  return null;
}

/** PNG chunks as [{ type, data }]. */
function pngChunks(buf) {
  const chunks = [];
  let at = 8;
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.subarray(at + 4, at + 8).toString("ascii");
    chunks.push({ type, data: buf.subarray(at + 8, at + 8 + len) });
    at += 12 + len;
    if (type === "IEND") break;
  }
  return chunks;
}

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * Why a PNG looks like a segmentation mask, or null when it does not.
 * Pure Node (zlib only): reads IHDR, the palette, and for 8-bit images the pixels.
 */
function maskReason(buf) {
  const chunks = pngChunks(buf);
  const ihdr = chunks.find((c) => c.type === "IHDR")?.data;
  if (!ihdr || ihdr.length < 13) return "unreadable PNG header";
  const width = ihdr.readUInt32BE(0);
  const height = ihdr.readUInt32BE(4);
  const bitDepth = ihdr[8];
  const colorType = ihdr[9];
  const interlace = ihdr[12];
  if (bitDepth === 1 && colorType === 0) return "1-bit PNG (a mask)";
  if (colorType === 3) {
    const plte = chunks.find((c) => c.type === "PLTE")?.data;
    if (plte && plte.length / 3 <= 2) return "two-colour palette (a mask)";
  }
  if (bitDepth !== 8 || interlace !== 0 || colorType === 3) {
    // Not decoded here; a natural scan in these formats is rare in the hold-outs.
    return bitDepth < 8 ? `${bitDepth}-bit PNG (not checked, skipped)` : interlace !== 0 ? "interlaced PNG (not checked, skipped)" : null;
  }
  const bpp = CHANNELS[colorType];
  if (!bpp) return "unknown PNG colour type";
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const stride = width * bpp;
  const prev = Buffer.alloc(stride);
  const cur = Buffer.alloc(stride);
  const seen = new Set();
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let x = 0; x < stride; x++) {
      const v = raw[rowStart + 1 + x];
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let out;
      if (filter === 0) out = v;
      else if (filter === 1) out = v + a;
      else if (filter === 2) out = v + b;
      else if (filter === 3) out = v + ((a + b) >> 1);
      else {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        out = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[x] = out & 0xff;
    }
    for (let x = 0; x < stride; x += bpp) {
      seen.add(cur.subarray(x, x + bpp).toString("hex"));
      if (seen.size > 2) return null;
    }
    cur.copy(prev);
  }
  return "two pixel values or fewer (a mask)";
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function listDir(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => {
      try {
        return statSync(join(dir, f)).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

/**
 * The images of one slug: { holdout: { positive: [item], negative: [item] }, trainFiles: { positive: [path], negative: [path] } }
 * where an item is { src, name, sourceFile }. Folder layout: data/imaging-test and data/imaging.
 */
function folderLists(slug) {
  const holdout = {};
  const trainFiles = {};
  for (const label of LABELS) {
    const testDir = join(testRoot, slug, label);
    holdout[label] = listDir(testDir).map((f) => ({ src: join(testDir, f), name: f, sourceFile: `data/imaging-test/${slug}/${label}/${f}` }));
    const trainDir = join(trainRoot, slug, label);
    trainFiles[label] = listDir(trainDir).map((f) => join(trainDir, f));
  }
  return { holdout, trainFiles };
}

/** The same shape from split.csv (scripts/imaging-split-reader.mjs). */
function splitLists(slug, dataset) {
  const lists = splitImageLists(dataRoot, slug, dataset);
  const trainFiles = {};
  for (const label of LABELS) trainFiles[label] = lists.train[label].map((item) => item.src);
  return { holdout: lists.holdout, trainFiles, hidden: lists.hidden };
}

/** SHA-256 lookup over the training images of a slug, hashing only files whose size matches. */
function trainingIndex(trainFiles) {
  const bySize = new Map();
  for (const label of LABELS) {
    for (const p of trainFiles[label]) {
      const size = statSync(p).size;
      if (!bySize.has(size)) bySize.set(size, []);
      bySize.get(size).push(p);
    }
  }
  const hashed = new Map();
  return {
    has(size, hash) {
      for (const p of bySize.get(size) ?? []) {
        if (!hashed.has(p)) hashed.set(p, sha256(readFileSync(p)));
        if (hashed.get(p) === hash) return p;
      }
      return null;
    }
  };
}

// ---------------------------------------------------------------------------
// Near-copy check. Each image becomes a greyscale thumbnail, normalised to zero
// mean and unit spread (so a brighter or darker copy still matches). A held-out
// image is compared in all 8 orientations (4 rotations, each mirrored or not)
// with every training image at 32x32; the 3 closest are measured again at
// 128x128, and the distance is the mean absolute difference per pixel there.
//
// Threshold, from a read-only run over these hold-outs (2026-10-07): flipped and
// resized copies of training images scored 0.017 to 0.071, and chest X-rays that
// are not copies scored 0.156 and above. Fundus photos and breast ultrasound
// scans share so much structure that their scores run from 0.025 to 0.155 with
// no clean gap, so the cut-off sits at the top of that range: it leaves out
// some images that are not copies rather than keep one that is.
// ---------------------------------------------------------------------------
const NEAR_COPY_MAX = 0.16;
const SMALL = 32;
const LARGE = 128;

async function thumbnail(input, size) {
  const { data, info } = await sharp(input, { failOn: "none" })
    .flatten({ background: "#000000" })
    .greyscale()
    .resize(size, size, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const v = new Float64Array(size * size);
  for (let i = 0; i < v.length; i++) v[i] = data[i * info.channels];
  let mean = 0;
  for (const x of v) mean += x;
  mean /= v.length;
  let spread = 0;
  for (const x of v) spread += (x - mean) ** 2;
  spread = Math.max(1, Math.sqrt(spread / v.length));
  for (let i = 0; i < v.length; i++) v[i] = (v[i] - mean) / spread;
  return v;
}

/** Orientation k of a square thumbnail: mirrored when k >= 4, then turned 90 degrees (k % 4) times. */
function orient(v, size, k) {
  const out = new Float64Array(v.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let tx = k >= 4 ? size - 1 - x : x;
      let ty = y;
      for (let i = 0; i < k % 4; i++) {
        const nx = size - 1 - ty;
        ty = tx;
        tx = nx;
      }
      out[ty * size + tx] = v[y * size + x];
    }
  }
  return out;
}

function meanAbsDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/** Thumbnails of every training image of a slug, and a lookup for the closest one. */
async function nearCopyIndex(trainFiles) {
  const train = [];
  let unreadable = 0;
  for (const label of LABELS) {
    for (const p of trainFiles[label]) {
      try {
        train.push({ p, small: await thumbnail(p, SMALL) });
      } catch {
        unreadable++;
      }
    }
  }
  const large = new Map();
  return {
    size: train.length,
    unreadable,
    /** The closest training image as { distance, file }, or null when the image cannot be read. */
    async closest(buf) {
      let small;
      let big;
      try {
        small = await thumbnail(buf, SMALL);
        big = await thumbnail(buf, LARGE);
      } catch {
        return null;
      }
      const turns = Array.from({ length: 8 }, (_, k) => orient(small, SMALL, k));
      const best = [];
      for (const t of train) {
        let d = Infinity;
        let k = 0;
        for (let o = 0; o < 8; o++) {
          const dist = meanAbsDiff(turns[o], t.small);
          if (dist < d) {
            d = dist;
            k = o;
          }
        }
        best.push({ d, k, t });
      }
      best.sort((a, b) => a.d - b.d);
      let found = { distance: Infinity, file: null };
      for (const { k, t } of best.slice(0, 3)) {
        if (!large.has(t.p)) large.set(t.p, await thumbnail(t.p, LARGE));
        const distance = meanAbsDiff(orient(big, LARGE, k), large.get(t.p));
        if (distance < found.distance) found = { distance, file: t.p };
      }
      return found;
    }
  };
}

function readConfig() {
  try {
    const cfg = JSON.parse(readFileSync(configPath, "utf8"));
    return new Map((cfg.diseases ?? []).map((d) => [d.slug, d]));
  } catch {
    return new Map();
  }
}

function dirsIn(base) {
  if (!existsSync(base)) return [];
  return readdirSync(base).filter((s) => {
    try {
      // Slug folders only: skips caches such as _zip_cache and .hf_cache.
      return /^[a-z0-9][a-z0-9-]*$/.test(s) && statSync(join(base, s)).isDirectory();
    } catch {
      return false;
    }
  });
}

const config = readConfig();
const slugs = [...new Set([...dirsIn(testRoot), ...dirsIn(trainRoot), ...config.keys(), ...splitOverride])]
  .sort()
  .filter((s) => !onlySlugs.size || onlySlugs.has(s));

// Replace the old content: every slug folder and both JSON files are rewritten.
if (!dryRun) {
  for (const s of dirsIn(outRoot)) rmSync(join(outRoot, s), { recursive: true, force: true });
  mkdirSync(outRoot, { recursive: true });
}

const manifest = {};
const skipped = {};
for (const slug of slugs) {
  const cfg = config.get(slug);
  const layout = splitOverride.has(slug) ? "split" : layoutOf(cfg);
  let lists;
  if (layout === "split") {
    const dataset = readDatasetConfig(root, slug);
    if (dataset?.neverShow) {
      skipped[slug] = "This dataset's terms do not allow its images to be shown, so there are no example images.";
      console.log(`  ${slug.padEnd(22)} none (the dataset may never be shown)`);
      continue;
    }
    try {
      lists = splitLists(slug, dataset);
    } catch (err) {
      skipped[slug] = "No held-out test set exists for this model yet, so there are no example images.";
      console.log(`  ${slug.padEnd(22)} none (split layout: ${err.message})`);
      continue;
    }
    if (lists.hidden) console.log(`    ${slug}: ${lists.hidden} hold-out or external row(s) are from a source that may never be shown; not offered`);
  } else {
    lists = folderLists(slug);
  }
  const hasHoldOut = LABELS.some((l) => lists.holdout[l].length > 0);
  if (!hasHoldOut) {
    skipped[slug] = "No held-out test set exists for this model yet, so there are no example images.";
    console.log(`  ${slug.padEnd(22)} none (no hold-out)`);
    continue;
  }
  if (cfg?.withdrawn && cfg?.labelAudit) {
    skipped[slug] = "The labels in this model's held-out set are known to be wrong, so no example images are shown until the data is rebuilt.";
    console.log(`  ${slug.padEnd(22)} none (held-out labels known wrong)`);
    continue;
  }

  const train = trainingIndex(lists.trainFiles);
  const near = await nearCopyIndex(lists.trainFiles);
  const outDir = join(outRoot, slug);
  if (!dryRun) mkdirSync(outDir, { recursive: true });
  const entries = [];
  const used = new Set();
  const usedGroups = new Set();
  const notes = { mask: 0, duplicate: 0, nearCopy: 0, unreadable: 0, type: 0, sameGroup: 0 };
  const closestKept = [];
  for (const label of LABELS) {
    let k = 0;
    for (const item of lists.holdout[label]) {
      if (k >= PER_LABEL) break;
      if (item.group && usedGroups.has(item.group)) {
        notes.sameGroup++;
        continue;
      }
      const src = item.src;
      const f = item.name;
      const buf = readFileSync(src);
      const type = sniffType(buf.subarray(0, 16));
      if (!type) {
        notes.type++;
        continue;
      }
      if (type[0] === "png" && maskReason(buf)) {
        notes.mask++;
        continue;
      }
      const hash = sha256(buf);
      if (used.has(hash) || train.has(buf.length, hash)) {
        notes.duplicate++;
        continue;
      }
      const closest = await near.closest(buf);
      if (!closest) {
        notes.unreadable++;
        continue;
      }
      if (closest.distance < NEAR_COPY_MAX) {
        notes.nearCopy++;
        console.log(`    near-copy left out: ${label}/${f} ~ ${display(closest.file)} (${closest.distance.toFixed(3)})`);
        continue;
      }
      used.add(hash);
      if (item.group) usedGroups.add(item.group);
      k++;
      const name = `${label}-${k}.${type[0]}`;
      if (!dryRun) copyFileSync(src, join(outDir, name));
      entries.push({ url: `/disease-samples/${slug}/${name}`, label, sourceFile: item.sourceFile, sha256: hash });
      closestKept.push({ name, distance: closest.distance, file: closest.file });
    }
  }
  if (!entries.length) {
    if (!dryRun) rmSync(outDir, { recursive: true, force: true });
    skipped[slug] = "No held-out image passed the checks (type, mask, copy of a training image), so there are no example images.";
    console.log(`  ${slug.padEnd(22)} none (no image passed the checks)`);
    continue;
  }
  manifest[slug] = entries;
  const pos = entries.filter((e) => e.label === "positive").length;
  console.log(
    `  ${slug.padEnd(22)} ${entries.length} images (${pos} positive + ${entries.length - pos} negative)` +
      ` skipped: ${notes.mask} mask, ${notes.duplicate} byte-identical, ${notes.nearCopy} near-copy, ${notes.unreadable} unreadable,` +
      ` ${notes.type} unsupported type, ${notes.sameGroup} from a group already shown; compared with ${near.size} training images (${near.unreadable} unreadable)`
  );
  for (const c of closestKept) {
    const where = c.file ? `${display(c.file)} at ${c.distance.toFixed(3)}` : "none (no training images)";
    console.log(`    kept ${c.name}: closest training image ${where}`);
  }
}

if (dryRun) {
  console.log("DRY RUN: nothing was written. manifest.json would be:");
  console.log(JSON.stringify(manifest, null, 2));
  console.log("skipped.json would be:");
  console.log(JSON.stringify(skipped, null, 2));
} else {
  writeFileSync(join(outRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(outRoot, "skipped.json"), `${JSON.stringify(skipped, null, 2)}\n`);
  console.log(`Staged ${Object.keys(manifest).length} imaging models from data/imaging-test -> frontend/public/disease-samples/ (${Object.keys(skipped).length} without images, see skipped.json)`);
}
