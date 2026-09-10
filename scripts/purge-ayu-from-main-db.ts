/**
 * Delete Ayurveda corpus (ayu_src_*) from the USERS database only
 * (USE_PRODUCTION_DB=1 / DATABASE_URL_PRODUCTION).
 * Does NOT touch Production #2 (DATABASE_URL_AYURVEDA).
 *
 * Usage:
 *   set USE_PRODUCTION_DB=1
 *   npm run db:purge-ayu-main
 *   npm run db:purge-ayu-main:confirm
 */
import "./load-env-override.mjs";
import { prisma } from "../src/lib/prisma.js";

async function main() {
  const confirm = process.argv.includes("--confirm");
  const mode = String(process.env.USE_PRODUCTION_DB ?? "0");
  if (mode === "2") {
    process.stderr.write(
      "[purge-ayu-main] Refusing: USE_PRODUCTION_DB=2 is Ayurveda DB. Use =1 (users) to purge stray ayu_* from Soft Wellness Neon.\n"
    );
    process.exit(1);
  }

  const ayuUrl = process.env.DATABASE_URL_AYURVEDA?.trim() ?? "";
  const mainUrl = process.env.DATABASE_URL?.trim() ?? "";

  const norm = (u: string) =>
    u.replace(/[?&](connect_timeout|pool_timeout)=\d+/g, "").split("?")[0];
  if (ayuUrl && mainUrl && norm(ayuUrl) === norm(mainUrl)) {
    process.stderr.write(
      "[purge-ayu-main] Refusing: users URL and AYURVEDA URL look the same.\n"
    );
    process.exit(1);
  }

  process.stdout.write(
    `[purge-ayu-main] target=USERS Neon (USE_PRODUCTION_DB=${mode}) — remove ayu_src_* only\n`
  );

  const questions = await prisma.question.findMany({
    where: { slug: { startsWith: "ayu_src_" } },
    select: { id: true, slug: true, _count: { select: { chunks: true } } },
  });
  const bookCount = questions.length;
  const chunkCount = questions.reduce((n, q) => n + q._count.chunks, 0);

  process.stdout.write(
    `[purge-ayu-main] found ayu books=${bookCount} chunks≈${chunkCount}\n`
  );
  if (bookCount === 0) {
    process.stdout.write("[purge-ayu-main] nothing to delete.\n");
    await prisma.$disconnect();
    return;
  }

  if (!confirm) {
    process.stdout.write(
      "[purge-ayu-main] dry-run only. Re-run with --confirm to delete from USERS Neon.\n"
    );
    await prisma.$disconnect();
    return;
  }

  const ids = questions.map((q) => q.id);
  const delChunks = await prisma.ragChunk.deleteMany({
    where: { questionId: { in: ids } },
  });
  const delQs = await prisma.question.deleteMany({
    where: { id: { in: ids } },
  });
  process.stdout.write(
    `[purge-ayu-main] deleted chunks=${delChunks.count} questions=${delQs.count} from USERS DB\n`
  );
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
