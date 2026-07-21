/**
 * Sync the file-based corpus (data/corpus-index/** + downloaded book texts)
 * to the user's Amazon S3 free-tier bucket — the durable store for everything
 * trained after the Postgres freeze.
 *
 * Setup (one time, in .env — NEVER paste keys in chat):
 *   AWS_ACCESS_KEY_ID=...        # from AWS console → IAM
 *   AWS_SECRET_ACCESS_KEY=...
 *   AWS_REGION=ap-south-1        # or your region
 *   CORPUS_S3_BUCKET=my-health-corpus
 *
 * Run:  node scripts/run-env-cmd.mjs node scripts/sync-corpus-s3.mjs
 * Flags: --dry (list only)   --no-books (skip data/ayurveda-books/*.txt)
 */
import fs from "node:fs";
import path from "node:path";

const DRY = process.argv.includes("--dry");
const SKIP_BOOKS = process.argv.includes("--no-books");
const ROOT = process.cwd();

const bucket = process.env.CORPUS_S3_BUCKET;
const region = process.env.AWS_REGION || "ap-south-1";

if (!process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY || !bucket) {
  console.log("[s3-sync] AWS credentials not configured — skipping (local corpus still works).");
  console.log("[s3-sync] To enable: add AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION,");
  console.log("[s3-sync] CORPUS_S3_BUCKET to .env, then run: node scripts/run-env-cmd.mjs node scripts/sync-corpus-s3.mjs");
  process.exit(0);
}

const { S3Client, PutObjectCommand, HeadObjectCommand, CreateBucketCommand } = await import("@aws-sdk/client-s3");
const s3 = new S3Client({ region });

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = [
  ...walk(path.join(ROOT, "data", "corpus-index")),
  ...(SKIP_BOOKS ? [] : walk(path.join(ROOT, "data", "ayurveda-books")))
];

console.log(`[s3-sync] bucket=s3://${bucket} region=${region} files=${files.length}${DRY ? " (dry run)" : ""}`);

try {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  console.log(`[s3-sync] created bucket ${bucket}`);
} catch (e) {
  const code = e?.name ?? "";
  if (code !== "BucketAlreadyOwnedByYou" && code !== "BucketAlreadyExists") {
    if (!/AlreadyOwned|AlreadyExists/i.test(String(e?.message ?? ""))) {
      console.log(`[s3-sync] bucket check: ${e?.name ?? e?.message ?? "unknown"} (continuing)`);
    }
  }
}

let uploaded = 0;
let skipped = 0;
let failed = 0;

for (const file of files) {
  const key = path.relative(ROOT, file).replace(/\\/g, "/");
  const size = fs.statSync(file).size;

  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    if (Number(head.ContentLength) === size) {
      skipped++;
      continue;
    }
  } catch {
    /* not present — upload */
  }

  if (DRY) {
    console.log(`[s3-sync] would upload ${key} (${(size / 1024).toFixed(0)} KB)`);
    uploaded++;
    continue;
  }

  try {
    await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: fs.createReadStream(file), ContentLength: size })
    );
    uploaded++;
    if (uploaded % 10 === 0) console.log(`[s3-sync] uploaded ${uploaded}...`);
  } catch (e) {
    failed++;
    console.log(`[s3-sync] FAIL ${key}: ${e?.message ?? e}`);
  }
}

console.log(`[s3-sync] done uploaded=${uploaded} unchanged=${skipped} failed=${failed}`);
