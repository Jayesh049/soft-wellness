/**
 * Seed CareEducationTip from data/care/education-tips.ts
 * Run: npm run db:seed-care-tips
 */
import "./load-env-override.mjs";
import { prisma } from "../src/lib/prisma.js";
import { CARE_EDUCATION_TIPS } from "../data/care/education-tips.js";

async function main() {
  process.stdout.write(`[seed-care-tips] ${CARE_EDUCATION_TIPS.length} tips…\n`);
  let upserted = 0;
  for (const t of CARE_EDUCATION_TIPS) {
    await prisma.careEducationTip.upsert({
      where: { slug: t.slug },
      create: {
        slug: t.slug,
        title: t.title,
        body: t.body,
        tag: t.tag,
        icon: t.icon,
        tone: t.tone,
        topics: t.topics,
        source: t.source ?? null,
        active: true,
      },
      update: {
        title: t.title,
        body: t.body,
        tag: t.tag,
        icon: t.icon,
        tone: t.tone,
        topics: t.topics,
        source: t.source ?? null,
        active: true,
      },
    });
    upserted += 1;
  }
  process.stdout.write(`[seed-care-tips] ✓ ${upserted} upserted\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`[seed-care-tips] ${e?.message ?? e}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
