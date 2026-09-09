/**
 * Compare public columns DEV vs Neon for promote drift.
 * Usage: node scripts/run-env-cmd.mjs npx tsx scripts/compare-dev-neon-columns.ts
 */
import dotenv from "dotenv";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });
dotenv.config({ path: resolve(process.cwd(), ".env.local"), override: true });

function withNeonTimeouts(url: string): string {
  let u = url;
  if (!u.includes("neon.tech")) return u;
  if (!u.includes("connect_timeout=")) u += (u.includes("?") ? "&" : "?") + "connect_timeout=30";
  if (!u.includes("pool_timeout=")) u += "&pool_timeout=30";
  return u;
}

async function cols(client: PrismaClient, table: string): Promise<string[]> {
  const rows = (await client.$queryRaw`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table}
    ORDER BY column_name
  `) as { column_name: string }[];
  return rows.map((r) => r.column_name);
}

async function tables(client: PrismaClient): Promise<string[]> {
  const rows = (await client.$queryRaw`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `) as { table_name: string }[];
  return rows.map((r) => r.table_name);
}

async function main() {
  const dev = process.env.DATABASE_URL_DEV?.trim();
  const prod = process.env.DATABASE_URL_PRODUCTION?.trim();
  if (!dev || !prod) throw new Error("Need DATABASE_URL_DEV and DATABASE_URL_PRODUCTION");

  const src = new PrismaClient({ datasources: { db: { url: withNeonTimeouts(dev) } } });
  const tgt = new PrismaClient({ datasources: { db: { url: withNeonTimeouts(prod) } } });

  try {
    const srcTables = await tables(src);
    const tgtTables = await tables(tgt);
    const onlySrcT = srcTables.filter((t) => !tgtTables.includes(t) && t !== "_prisma_migrations");
    const onlyTgtT = tgtTables.filter((t) => !srcTables.includes(t) && t !== "_prisma_migrations");
    if (onlySrcT.length) console.log("Tables only on DEV:", onlySrcT.join(", "));
    if (onlyTgtT.length) console.log("Tables only on Neon:", onlyTgtT.join(", "));

    const shared = srcTables.filter((t) => tgtTables.includes(t) && t !== "_prisma_migrations");
    for (const t of shared) {
      const a = new Set(await cols(src, t));
      const b = new Set(await cols(tgt, t));
      const onlySrc = [...a].filter((c) => !b.has(c));
      const onlyTgt = [...b].filter((c) => !a.has(c));
      if (onlySrc.length || onlyTgt.length) {
        console.log(`${t}:`);
        if (onlySrc.length) console.log(`  DEV-only cols: ${onlySrc.join(", ")}`);
        if (onlyTgt.length) console.log(`  Neon-only cols: ${onlyTgt.join(", ")}`);
      }
    }
    console.log("Done.");
  } finally {
    await src.$disconnect();
    await tgt.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
