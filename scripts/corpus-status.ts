/** Quick corpus status — chunks per ayu_src_* source. Run: npx tsx scripts/corpus-status.ts */
import "./load-env-override.mjs";
import { prisma } from "../src/lib/prisma.js";

async function main() {
  const qs = await prisma.question.findMany({
    where: { slug: { startsWith: "ayu_src_" } },
    select: { slug: true, _count: { select: { chunks: true } } }
  });
  const withChunks = qs.filter((q) => q._count.chunks > 0);
  const total = qs.reduce((n, q) => n + q._count.chunks, 0);
  console.log(`DB reachable ✓ | sources with chunks: ${withChunks.length}/${qs.length} | total chunks: ${total}`);
  for (const q of withChunks.sort((a, b) => b._count.chunks - a._count.chunks)) {
    console.log(`  ${q.slug.replace("ayu_src_", "")}  ${q._count.chunks}`);
  }
}

main()
  .catch((e) => {
    console.error("status failed:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect().catch(() => {}));
