/** DB size breakdown — which tables eat the Neon 512MB limit. Read-only. */
import "./load-env-override.mjs";
import { prisma } from "../src/lib/prisma.js";

async function main() {
  const rows = await prisma.$queryRawUnsafe<Array<{ table: string; total: string; bytes: bigint }>>(`
    SELECT relname AS "table",
           pg_size_pretty(pg_total_relation_size(relid)) AS total,
           pg_total_relation_size(relid) AS bytes
    FROM pg_catalog.pg_statio_user_tables
    ORDER BY pg_total_relation_size(relid) DESC
    LIMIT 12`);
  let sum = 0n;
  for (const r of rows) {
    console.log(`${r.table.padEnd(28)} ${r.total}`);
    sum += r.bytes;
  }
  console.log(`TOTAL (top12): ${(Number(sum) / 1024 / 1024).toFixed(0)} MB`);
  const counts = await prisma.$queryRawUnsafe<Array<{ docs: bigint; rows: bigint }>>(
    `SELECT (SELECT count(*) FROM "ReportCorpusDocument") AS docs, (SELECT count(*) FROM "ReportCorpusRow") AS rows`
  );
  console.log(`ReportCorpus: ${counts[0]!.docs} docs / ${counts[0]!.rows} rows ingested before limit`);
}

main()
  .catch((e) => {
    console.error("size check failed:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect().catch(() => {}));
