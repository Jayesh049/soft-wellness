import "./load-env-override.mjs";
import { DISEASE_YOGA_MAP } from "../src/ayurveda/diseaseYogaKnowledge.js";
import { prisma } from "../src/lib/prisma.js";

async function main() {
  const slugs = Object.keys(DISEASE_YOGA_MAP);
  let totalInserted = 0;

  for (const slug of slugs) {
    const entry = DISEASE_YOGA_MAP[slug]!;

    // Clear existing rows for this disease so re-runs are idempotent
    await prisma.diseaseYogaPranayamInfo.deleteMany({ where: { diseaseSlug: slug } });

    const rows: Array<{
      diseaseSlug: string;
      practiceName: string;
      description: string;
      cautionNote?: string;
      sourceExcerpt?: string;
      sourceSection?: string;
    }> = [];

    for (const asana of entry.asanas) {
      rows.push({
        diseaseSlug: slug,
        practiceName: asana.name,
        description: `${asana.purpose}. How to: ${asana.howTo} Duration: ${asana.duration}. Frequency: ${asana.frequency}.`,
        cautionNote: entry.contraindications.join("; "),
        sourceExcerpt: entry.sources[0] ?? undefined,
        sourceSection: "Asana"
      });
    }

    for (const pranayama of entry.pranayama) {
      rows.push({
        diseaseSlug: slug,
        practiceName: pranayama.name,
        description: `${pranayama.purpose}. How to: ${pranayama.howTo} Duration: ${pranayama.duration}. Frequency: ${pranayama.frequency}.`,
        cautionNote: entry.contraindications.join("; "),
        sourceExcerpt: entry.sources[0] ?? undefined,
        sourceSection: "Pranayama"
      });
    }

    await prisma.diseaseYogaPranayamInfo.createMany({ data: rows });
    totalInserted += rows.length;
    process.stdout.write(`[seed-yoga] ${slug}: inserted ${rows.length} practices\n`);
  }

  process.stdout.write(`[seed-yoga] complete: ${slugs.length} diseases, ${totalInserted} total practices\n`);
}

main()
  .catch(async (e) => {
    process.stderr.write(`[seed-yoga] error: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
