/**
 * Promote every application row from DATABASE_URL_DEV → DATABASE_URL_PRODUCTION (Neon).
 *
 * Phases: preflight → migrate deploy on Neon → wipe Neon app tables → copy → verify.
 *
 * Usage:
 *   npx tsx scripts/promote-data-to-neon.ts --dry-run
 *   npx tsx scripts/promote-data-to-neon.ts --confirm-promote
 *
 * Prefer npm scripts:
 *   npm run db:promote:neon:dry
 *   npm run db:promote:neon -- --confirm-promote
 */
import dotenv from "dotenv";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PrismaClient, type Prisma } from "@prisma/client";

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });
dotenv.config({ path: resolve(process.cwd(), ".env.local"), override: true });

const BATCH = 500;
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const CONFIRM = args.has("--confirm-promote");

type DelegateName =
  | "labReferenceRange"
  | "ragTrainingRun"
  | "diseaseWebInfo"
  | "diseaseSpecialistInfo"
  | "diseaseYogaPranayamInfo"
  | "diseaseCriticalityProfile"
  | "diseaseTrainingAsset"
  | "diseaseFunctionalityConfig"
  | "diseaseTrainedModel"
  | "errorFixPattern"
  | "medicalDoctor"
  | "careHospital"
  | "careEducationTip"
  | "deskPropPlan"
  | "reportCorpusBatch"
  | "dailyBoardLeaf"
  | "question"
  | "platformUser"
  | "platformDoctor"
  | "platformPatient"
  | "journalEntry"
  | "journalNote"
  | "journalReminder"
  | "notification"
  | "diseasePost"
  | "platformReminder"
  | "healthRecord"
  | "ragChunk"
  | "answer"
  | "careTipUse"
  | "doctorVerification"
  | "doctorAvailability"
  | "postComment"
  | "postLike"
  | "doctorReply"
  | "platformTip"
  | "consultation"
  | "platformInvoice"
  | "consultMessage"
  | "consultationCallRecording"
  | "doctorRating"
  | "patientRating"
  | "ratingValidationRun"
  | "reportCorpusDocument"
  | "reportCorpusRow"
  | "deskPropAsset"
  | "dailyDeskScene";

/** Parents → children (FK-safe insert order). Wipe uses the reverse. */
const MODEL_ORDER: DelegateName[] = [
  "labReferenceRange",
  "ragTrainingRun",
  "diseaseWebInfo",
  "diseaseSpecialistInfo",
  "diseaseYogaPranayamInfo",
  "diseaseCriticalityProfile",
  "diseaseTrainingAsset",
  "diseaseFunctionalityConfig",
  "diseaseTrainedModel",
  "errorFixPattern",
  "medicalDoctor",
  "careHospital",
  "careEducationTip",
  "deskPropPlan",
  "reportCorpusBatch",
  "dailyBoardLeaf",
  "question",
  "platformUser",
  "platformDoctor",
  "platformPatient",
  "journalEntry",
  "journalNote",
  "journalReminder",
  "notification",
  "diseasePost",
  "platformReminder",
  "healthRecord",
  "ragChunk",
  "answer",
  "careTipUse",
  "doctorVerification",
  "doctorAvailability",
  "postComment",
  "postLike",
  "doctorReply",
  "platformTip",
  "consultation",
  "platformInvoice",
  "consultMessage",
  "consultationCallRecording",
  "doctorRating",
  "patientRating",
  "ratingValidationRun",
  "reportCorpusDocument",
  "reportCorpusRow",
  "deskPropAsset",
  "dailyDeskScene",
];

function withNeonTimeouts(url: string): string {
  let u = url;
  if (!u.includes("neon.tech")) return u;
  if (!u.includes("connect_timeout=")) {
    u += u.includes("?") ? "&connect_timeout=30" : "?connect_timeout=30";
  }
  if (!u.includes("pool_timeout=")) u += "&pool_timeout=30";
  return u;
}

function dbIdentity(url: string): string {
  try {
    const u = new URL(url.replace(/^postgres(ql)?:/i, "http:"));
    const db = u.pathname.replace(/^\//, "").split("?")[0] || "(default)";
    return `${u.hostname}:${u.port || "5432"}/${db}`;
  } catch {
    return url.slice(0, 48);
  }
}

function redactUrl(url: string): string {
  try {
    const u = new URL(url.replace(/^postgres(ql)?:/i, "http:"));
    return `${u.protocol.replace("http", "postgresql")}//***@${u.host}${u.pathname}`;
  } catch {
    return "(unparseable)";
  }
}

type Delegate = {
  count: (args?: { where?: Prisma.JsonObject }) => Promise<number>;
  findMany: (args: { skip: number; take: number; orderBy: { id: "asc" } | Record<string, "asc"> }) => Promise<Record<string, unknown>[]>;
  deleteMany: (args?: object) => Promise<{ count: number }>;
  createMany: (args: { data: Record<string, unknown>[]; skipDuplicates?: boolean }) => Promise<{ count: number }>;
};

function getDelegate(client: PrismaClient, name: DelegateName): Delegate {
  const d = (client as unknown as Record<string, Delegate>)[name];
  if (!d?.count || !d?.findMany || !d?.deleteMany || !d?.createMany) {
    throw new Error(`Prisma delegate missing for ${name}`);
  }
  return d;
}

/** ReportCorpusDocument uses documentId as @id — order by that instead of id. */
function orderByFor(name: DelegateName): Record<string, "asc"> {
  if (name === "reportCorpusDocument") return { documentId: "asc" };
  return { id: "asc" };
}

async function withRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  const delays = [2000, 5000, 10_000, 20_000, 40_000, 60_000];
  let last: unknown;
  for (let i = 0; i < delays.length; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const wait = delays[i];
      process.stderr.write(
        `[promote] ${label} failed (attempt ${i + 1}/${delays.length}): ${
          e instanceof Error ? e.message : String(e)
        } — retry in ${wait}ms\n`
      );
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw last;
}

function isMissingTableError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  const code =
    e && typeof e === "object" && "code" in e ? String((e as { code?: string }).code) : "";
  return (
    code === "P2021" ||
    /does not exist in the current database/i.test(msg) ||
    /relation .+ does not exist/i.test(msg)
  );
}

/** Count rows per model. Missing tables → `null` (schema not deployed yet). */
async function countAll(
  client: PrismaClient
): Promise<{ counts: Map<DelegateName, number | null>; missing: DelegateName[] }> {
  const counts = new Map<DelegateName, number | null>();
  const missing: DelegateName[] = [];
  for (const name of MODEL_ORDER) {
    try {
      const n = await getDelegate(client, name).count();
      counts.set(name, n);
    } catch (e) {
      if (isMissingTableError(e)) {
        counts.set(name, null);
        missing.push(name);
      } else {
        throw e;
      }
    }
  }
  return { counts, missing };
}

async function wipeTarget(target: PrismaClient): Promise<void> {
  const reverse = [...MODEL_ORDER].reverse();
  for (const name of reverse) {
    const res = await getDelegate(target, name).deleteMany({});
    process.stdout.write(`[promote] wipe ${name}: ${res.count}\n`);
  }
}

async function copyModel(
  source: PrismaClient,
  target: PrismaClient,
  name: DelegateName
): Promise<number> {
  const src = getDelegate(source, name);
  const dst = getDelegate(target, name);
  const total = await src.count();
  if (total === 0) {
    process.stdout.write(`[promote] copy ${name}: 0\n`);
    return 0;
  }
  let copied = 0;
  let skip = 0;
  const orderBy = orderByFor(name);
  while (skip < total) {
    const rows = await src.findMany({ skip, take: BATCH, orderBy });
    if (!rows.length) break;
    // Strip undefined; keep scalar JSON as-is for Prisma.
    const data = rows.map((row) => {
      const clean: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        if (v !== undefined) clean[k] = v;
      }
      return clean;
    });
    const res = await dst.createMany({ data, skipDuplicates: true });
    copied += res.count;
    skip += rows.length;
    process.stdout.write(
      `[promote] copy ${name}: ${Math.min(skip, total)}/${total} (inserted ${res.count})\n`
    );
  }
  return copied;
}

function migrateDeployOnProd(prodUrl: string): void {
  process.stdout.write("[promote] B — prisma migrate deploy on PRODUCTION…\n");
  const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
  const prismaEntry = resolve(repoRoot, "node_modules", "prisma", "build", "index.js");
  const env = { ...process.env, DATABASE_URL: prodUrl, NODE_ENV: "production" };
  const r = spawnSync(process.execPath, [prismaEntry, "migrate", "deploy"], {
    stdio: "inherit",
    env,
    cwd: repoRoot,
  });
  if (r.status !== 0) {
    throw new Error(`prisma migrate deploy failed with exit ${r.status ?? "unknown"}`);
  }
}

async function main(): Promise<void> {
  const rawDev = process.env.DATABASE_URL_DEV?.trim();
  const rawProd = process.env.DATABASE_URL_PRODUCTION?.trim();

  if (!rawDev) {
    throw new Error("DATABASE_URL_DEV is missing in .env");
  }
  if (!rawProd) {
    throw new Error("DATABASE_URL_PRODUCTION is missing in .env");
  }

  const sourceUrl = withNeonTimeouts(rawDev);
  const targetUrl = withNeonTimeouts(rawProd);
  const srcId = dbIdentity(sourceUrl);
  const tgtId = dbIdentity(targetUrl);

  process.stdout.write("[promote] A — preflight\n");
  process.stdout.write(`  source (DEV):  ${redactUrl(sourceUrl)}  → ${srcId}\n`);
  process.stdout.write(`  target (PROD): ${redactUrl(targetUrl)} → ${tgtId}\n`);
  process.stdout.write(`  mode: ${DRY_RUN ? "DRY-RUN" : CONFIRM ? "PROMOTE" : "BLOCKED"}\n`);

  if (srcId === tgtId) {
    throw new Error("Source and target resolve to the same host/database — refusing.");
  }

  if (!DRY_RUN && !CONFIRM) {
    throw new Error(
      "Refusing to write. Pass --confirm-promote for a real promote, or --dry-run to inspect counts."
    );
  }

  const source = new PrismaClient({ datasources: { db: { url: sourceUrl } } });
  const target = new PrismaClient({ datasources: { db: { url: targetUrl } } });

  try {
    process.stdout.write("[promote] waking / connecting source…\n");
    await withRetry(() => source.$queryRaw`SELECT 1`, "source SELECT 1");
    process.stdout.write("[promote] waking / connecting target (Neon)…\n");
    await withRetry(() => target.$queryRaw`SELECT 1`, "target SELECT 1");

    const { counts: srcCounts, missing: srcMissing } = await countAll(source);
    if (srcMissing.length) {
      throw new Error(
        `Source DEV is missing ${srcMissing.length} table(s): ${srcMissing.slice(0, 8).join(", ")}${
          srcMissing.length > 8 ? "…" : ""
        }. Run migrations on DEV first.`
      );
    }
    let srcTotal = 0;
    process.stdout.write("[promote] source row counts:\n");
    for (const name of MODEL_ORDER) {
      const n = srcCounts.get(name) ?? 0;
      if (typeof n !== "number") continue;
      srcTotal += n;
      if (n > 0) process.stdout.write(`  ${name}: ${n}\n`);
    }
    process.stdout.write(`  TOTAL rows: ${srcTotal}\n`);
    process.stdout.write(`  models in copy order: ${MODEL_ORDER.length}\n`);

    if (DRY_RUN) {
      const { counts: tgtCounts, missing: tgtMissing } = await countAll(target);
      process.stdout.write("[promote] target (current) row counts:\n");
      let tgtTotal = 0;
      for (const name of MODEL_ORDER) {
        const n = tgtCounts.get(name);
        if (n === null || n === undefined) continue;
        tgtTotal += n;
        if (n > 0) process.stdout.write(`  ${name}: ${n}\n`);
      }
      if (tgtMissing.length) {
        process.stdout.write(
          `  MISSING tables on Neon (${tgtMissing.length}): schema not fully deployed yet.\n`
        );
        process.stdout.write(
          `  e.g. ${tgtMissing.slice(0, 6).join(", ")}${tgtMissing.length > 6 ? "…" : ""}\n`
        );
        process.stdout.write(
          "  Real promote runs `prisma migrate deploy` on Neon first (phase B), then wipe+copy.\n"
        );
      } else {
        process.stdout.write(`  TOTAL rows currently on Neon: ${tgtTotal}\n`);
      }
      process.stdout.write("[promote] dry-run complete — no writes performed.\n");
      return;
    }

    migrateDeployOnProd(targetUrl);

    // Reconnect / re-check after migrate so Prisma sees new tables.
    process.stdout.write("[promote] re-checking target after migrate deploy…\n");
    await withRetry(() => target.$queryRaw`SELECT 1`, "target post-migrate SELECT 1");
    const { missing: stillMissing } = await countAll(target);
    if (stillMissing.length) {
      throw new Error(
        `After migrate deploy, Neon still missing: ${stillMissing.join(", ")}. Check migration history.`
      );
    }

    process.stdout.write("[promote] C — wiping target app tables (reverse FK order)…\n");
    await wipeTarget(target);

    process.stdout.write("[promote] D — copying rows (forward FK order)…\n");
    for (const name of MODEL_ORDER) {
      await copyModel(source, target, name);
    }

    process.stdout.write("[promote] E — verifying counts…\n");
    const { counts: tgtCounts } = await countAll(target);
    let mismatches = 0;
    for (const name of MODEL_ORDER) {
      const a = srcCounts.get(name) ?? 0;
      const b = tgtCounts.get(name);
      if (typeof a !== "number" || typeof b !== "number" || a !== b) {
        mismatches += 1;
        process.stderr.write(`[promote] MISMATCH ${name}: source=${a} target=${b}\n`);
      } else if (a > 0) {
        process.stdout.write(`[promote] ok ${name}: ${a}\n`);
      }
    }
    if (mismatches) {
      throw new Error(`Verification failed for ${mismatches} model(s).`);
    }

    process.stdout.write("[promote] SUCCESS — Neon mirrors DEV for all listed models.\n");
    process.stdout.write(
      "[promote] F — cutover: set Render DATABASE_URL to Neon, then smoke:health. See docs/db-promote-neon.md\n"
    );
  } finally {
    await Promise.all([source.$disconnect().catch(() => {}), target.$disconnect().catch(() => {})]);
  }
}

function isDirectRun(): boolean {
  const self = fileURLToPath(import.meta.url);
  return process.argv.some((a) => {
    try {
      return resolve(a) === resolve(self);
    } catch {
      return a.replace(/\\/g, "/").endsWith("promote-data-to-neon.ts");
    }
  });
}

if (isDirectRun()) {
  main().catch((e) => {
    process.stderr.write(`[promote] ERROR: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  });
}
