/**
 * Print which Neon is users (#1) vs Ayurveda (#2) and ayu_src_* counts on each.
 * Usage: npm run db:which
 */
import "./load-env-override.mjs";
import { PrismaClient } from "@prisma/client";
import { ayurvedaUsesSeparateDatabase } from "../src/lib/prisma.js";

function hostOf(url: string | undefined): string {
  if (!url?.trim()) return "(not set)";
  try {
    const u = new URL(url);
    return `${u.hostname}${u.pathname}`;
  } catch {
    return "(bad url)";
  }
}

async function ayuCount(url: string): Promise<{ books: number; chunks: number; ok: boolean }> {
  const client = new PrismaClient({ datasources: { db: { url } } });
  try {
    const qs = await client.question.findMany({
      where: { slug: { startsWith: "ayu_src_" } },
      select: { _count: { select: { chunks: true } } },
    });
    return {
      books: qs.length,
      chunks: qs.reduce((n, q) => n + q._count.chunks, 0),
      ok: true,
    };
  } catch (e) {
    process.stderr.write(`[db:which] query failed @ ${hostOf(url)}: ${(e as Error).message}\n`);
    return { books: -1, chunks: -1, ok: false };
  } finally {
    await client.$disconnect().catch(() => undefined);
  }
}

async function main() {
  const mode = String(process.env.USE_PRODUCTION_DB ?? "0");
  const usersUrl = process.env.DATABASE_URL_PRODUCTION?.trim();
  const ayuUrl = process.env.DATABASE_URL_AYURVEDA?.trim();
  const mainUrl = process.env.DATABASE_URL?.trim();

  console.log("── DB identity ──");
  console.log(`USE_PRODUCTION_DB = ${mode}   (0=dev  1=users  2=ayurveda)`);
  console.log(`Production #1 USERS     → ${hostOf(usersUrl)}`);
  console.log(`Production #2 AYURVEDA  → ${hostOf(ayuUrl)}`);
  console.log(`Active DATABASE_URL     → ${hostOf(mainUrl)}`);
  console.log(
    `prismaAyu separate      → ${ayurvedaUsesSeparateDatabase() ? "yes" : "no"}`
  );
  console.log("");

  if (usersUrl) {
    const u = await ayuCount(usersUrl);
    console.log(
      `ayu_src_* on #1 USERS:     books=${u.books} chunks≈${u.chunks}${u.ok ? "" : " (error)"}`
    );
    if (u.ok && u.books > 0) {
      console.log(
        "  → leftovers on Soft Wellness Neon — purge with USE_PRODUCTION_DB=1 && npm run db:purge-ayu-main:confirm"
      );
    } else if (u.ok) {
      console.log("  → clean (no Ayurveda corpus on users DB)");
    }
  } else {
    console.log("ayu_src_* on #1 USERS:     (DATABASE_URL_PRODUCTION not set)");
  }

  if (ayuUrl) {
    const a = await ayuCount(ayuUrl);
    console.log(
      `ayu_src_* on #2 AYURVEDA:  books=${a.books} chunks≈${a.chunks}${a.ok ? "" : " (error)"}`
    );
  } else {
    console.log("ayu_src_* on #2 AYURVEDA:  (DATABASE_URL_AYURVEDA not set)");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
