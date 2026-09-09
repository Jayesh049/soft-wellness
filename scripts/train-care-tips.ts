/**
 * Embed CareEducationTip rows into RagChunk under Question slug care-tips-rag.
 * Run: npm run db:train-care-tips  (after db:seed-care-tips)
 */
import "./load-env-override.mjs";
import { QuestionKind } from "@prisma/client";
import { prisma } from "../src/lib/prisma.js";
import { embedText } from "../src/rag/embed.js";

const SLUG = "care-tips-rag";

function tipDocument(t: {
  slug: string;
  title: string;
  body: string;
  tag: string;
  topics: string[];
  source: string | null;
}) {
  return [
    `Tip: ${t.title}`,
    `Category: ${t.tag}`,
    `Topics: ${t.topics.join(", ")}`,
    t.source ? `Source: ${t.source}` : "",
    t.body,
  ]
    .filter(Boolean)
    .join("\n");
}

async function main() {
  const tips = await prisma.careEducationTip.findMany({ where: { active: true } });
  process.stdout.write(`[train-care-tips] ${tips.length} active tips\n`);
  if (!tips.length) {
    process.stderr.write("[train-care-tips] No tips — run: npm run db:seed-care-tips\n");
    process.exitCode = 1;
    return;
  }

  const run = await prisma.ragTrainingRun.create({
    data: { label: "care-tips-rag", status: "running", metrics: { tipCount: tips.length } },
  });

  let question = await prisma.question.findUnique({ where: { slug: SLUG } });
  if (!question) {
    question = await prisma.question.create({
      data: {
        slug: SLUG,
        title: "Care education tips — Willow Tips for you",
        promptText: "Educational wellness tips for patient chat follow-ups",
        kind: QuestionKind.BANK,
      },
    });
    process.stdout.write(`[train-care-tips] Created Question ${question.id}\n`);
  } else {
    const deleted = await prisma.ragChunk.deleteMany({ where: { questionId: question.id } });
    process.stdout.write(`[train-care-tips] Cleared ${deleted.count} old chunks\n`);
  }

  let done = 0;
  for (const t of tips) {
    const content = tipDocument(t);
    const embedding = await embedText(content);
    await prisma.ragChunk.create({
      data: {
        questionId: question.id,
        content,
        meta: { tipSlug: t.slug, tag: t.tag, source: t.source, title: t.title },
        embedding,
      },
    });
    done += 1;
    if (done % 10 === 0) process.stdout.write(`[train-care-tips] ${done}/${tips.length}\n`);
  }

  await prisma.ragTrainingRun.update({
    where: { id: run.id },
    data: {
      status: "complete",
      finishedAt: new Date(),
      metrics: { tipCount: tips.length, chunks: done },
    },
  });
  process.stdout.write(`[train-care-tips] ✓ ${done} chunks indexed under ${SLUG}\n`);
}

main()
  .catch(async (e) => {
    process.stderr.write(`[train-care-tips] ${e?.message ?? e}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
