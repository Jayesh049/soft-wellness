/**
 * Wake Neon (production) and upsert LabReferenceRange there.
 * Bypasses .env.local USE_PRODUCTION_DB=0 so we can revive the suspended project.
 */
import dotenv from "dotenv";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { REFERENCE_RANGES } from "../src/report/referenceRanges.js";

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });

const prod = process.env.DATABASE_URL_PRODUCTION?.trim();
if (!prod) {
  console.error("No DATABASE_URL_PRODUCTION in .env");
  process.exit(1);
}

let url = prod;
if (!url.includes("connect_timeout=")) url += (url.includes("?") ? "&" : "?") + "connect_timeout=30";
if (!url.includes("pool_timeout=")) url += "&pool_timeout=30";

const host = url.split("@")[1]?.split("/")[0] ?? "(neon)";
console.log("[neon-wake] connecting to", host);

const prisma = new PrismaClient({ datasources: { db: { url } } });

async function withRetry(fn, label) {
  const delays = [2000, 5000, 10_000, 20_000, 40_000, 60_000];
  let last;
  for (let i = 0; i < delays.length; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      console.log(`[neon-wake] ${label} attempt ${i + 1} failed: ${e?.message?.split("\n")[0] ?? e}`);
      await new Promise((r) => setTimeout(r, delays[i]));
    }
  }
  throw last;
}

async function main() {
  await withRetry(() => prisma.$queryRaw`SELECT 1`, "ping");
  console.log("[neon-wake] Neon is awake");

  // Ensure table exists (idempotent for already-migrated prod)
  try {
    await prisma.labReferenceRange.count();
  } catch {
    console.log("[neon-wake] LabReferenceRange missing — run db push against production separately if needed");
    throw new Error("LabReferenceRange table not found on Neon");
  }

  let done = 0;
  for (const r of REFERENCE_RANGES) {
    await withRetry(
      () =>
        prisma.labReferenceRange.upsert({
          where: { elementKey: r.key },
          create: {
            elementKey: r.key,
            name: r.name,
            unit: r.unit,
            panel: r.panel,
            bands: r.bands,
            variants: r.variants ?? null,
            sourceOrg: r.source.org,
            sourceGuideline: r.source.guideline ?? null,
            sourceYear: r.source.year ?? null,
            sourceUrl: r.source.url ?? null,
            note: r.note ?? null
          },
          update: {
            name: r.name,
            unit: r.unit,
            panel: r.panel,
            bands: r.bands,
            variants: r.variants ?? null,
            sourceOrg: r.source.org,
            sourceGuideline: r.source.guideline ?? null,
            sourceYear: r.source.year ?? null,
            sourceUrl: r.source.url ?? null,
            note: r.note ?? null
          }
        }),
      r.key
    );
    done++;
    if (done % 25 === 0) console.log(`[neon-wake] ${done}/${REFERENCE_RANGES.length}`);
  }
  const n = await prisma.labReferenceRange.count();
  console.log(`[neon-wake] complete — upserted ${done}, table count ${n}`);
}

main()
  .catch((e) => {
    console.error("[neon-wake] FAILED:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
