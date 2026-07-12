// Upload images to MongoDB Atlas via GridFS.
//   npm run upload            → uploads everything in forher/photos/
//   npm run upload -- <dir>   → uploads every image in <dir>
// Re-runnable: an image with the same filename is replaced, not duplicated.
import { MongoClient, GridFSBucket } from "mongodb";
import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

// ── load .env (no dependency) ───────────────────────────────
async function loadEnv(file) {
  try {
    const txt = await fs.readFile(file, "utf8");
    for (const line of txt.split(/\r?\n/)) {
      const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
      if (!m || line.trim().startsWith("#")) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
        v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  } catch {
    /* no .env — rely on real env vars */
  }
}

const EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".tif", ".tiff", ".bmp", ".heic"]);
const MIME = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".avif": "image/avif", ".gif": "image/gif", ".tif": "image/tiff", ".tiff": "image/tiff",
  ".bmp": "image/bmp", ".heic": "image/heic",
};

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

async function main() {
  await loadEnv(path.join(root, ".env"));

  const uri = process.env.MONGODB_URI;
  const user = process.env.MONGODB_USER;
  const pass = process.env.MONGODB_PASS;
  const dbName = process.env.MONGODB_DB || "forher";
  const bucketName = process.env.MONGODB_BUCKET || "images";

  if (!uri) {
    console.error("✗ MONGODB_URI is not set (check forher/.env).");
    process.exit(1);
  }

  const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, "photos");
  let files = [];
  try {
    files = (await fs.readdir(dir))
      .filter((f) => EXTS.has(path.extname(f).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  } catch {
    console.error(`✗ Could not read folder: ${dir}`);
    process.exit(1);
  }

  if (files.length === 0) {
    console.log(`No images found in ${dir}. Add photos, then re-run.`);
    return;
  }

  console.log(`\n🔌  Connecting to MongoDB Atlas…  (db: ${dbName}, bucket: ${bucketName})`);
  const client = new MongoClient(uri, {
    auth: user && pass ? { username: user, password: pass } : undefined,
    serverSelectionTimeoutMS: 20000,
  });

  await client.connect();
  await client.db(dbName).command({ ping: 1 });
  console.log("✅  Connected.\n");

  const db = client.db(dbName);
  const bucket = new GridFSBucket(db, { bucketName });

  let ok = 0;
  let total = 0;
  for (const file of files) {
    const full = path.join(dir, file);
    const stat = await fs.stat(full);
    const ext = path.extname(file).toLowerCase();
    const contentType = MIME[ext] || "application/octet-stream";

    // replace any existing file with the same name (idempotent re-runs)
    for (const existing of await bucket.find({ filename: file }).toArray()) {
      await bucket.delete(existing._id);
    }

    await pipeline(
      createReadStream(full),
      bucket.openUploadStream(file, {
        contentType,
        metadata: { contentType, source: "forher", bytes: stat.size, uploadedAt: new Date() },
      })
    );
    ok++;
    total += stat.size;
    console.log(`  ✓ ${String(ok).padStart(3)}  ${file}  (${fmtBytes(stat.size)})`);
  }

  const count = await db.collection(`${bucketName}.files`).countDocuments();
  console.log(`\n💾  Uploaded ${ok} image(s), ${fmtBytes(total)} total.`);
  console.log(`    Now in ${dbName} → GridFS bucket "${bucketName}" (${count} file(s) present).`);
  console.log("    Collections: " + `${bucketName}.files, ${bucketName}.chunks\n`);

  await client.close();
}

main().catch((err) => {
  console.error("\n✗ Upload failed:", err?.message || err);
  if (String(err?.message || err).match(/whitelist|IP|ENOTFOUND|timed out|ETIMEDOUT|ServerSelection/i)) {
    console.error(
      "  → Likely Atlas Network Access. In Atlas, add this machine's IP (or 0.0.0.0/0 for testing)\n" +
      "    under Network Access, and confirm the DB user has readWrite on the 'forher' database."
    );
  }
  process.exit(1);
});
