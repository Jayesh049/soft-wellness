/**
 * Fill Neon knowledge tables; skip steps that already have data.
 *
 * Usage (cmd):
 *   set USE_PRODUCTION_DB=1
 *   npm run db:fill-neon
 */
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import "./load-env-override.mjs";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");

function run(script: string, env: Record<string, string> = {}): number {
  process.stdout.write(`\n>>> npm run ${script}\n`);
  const r = spawnSync("npm", ["run", script], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: true,
    env: { ...process.env, ...env },
  });
  return r.status ?? 1;
}

async function main() {
  const url = process.env.DATABASE_URL || "";
  if (!url.includes("neon.tech")) {
    throw new Error(
      "Refusing to run: DATABASE_URL is not Neon. In cmd: set USE_PRODUCTION_DB=1 then retry."
    );
  }
  process.stdout.write(`[fill-neon] target OK (Neon)\n`);

  const prisma = new PrismaClient();
  try {
    const ranges = await prisma.labReferenceRange.count();
    const yoga = await prisma.diseaseYogaPranayamInfo.count();
    const tips = await prisma.careEducationTip.count();
    const careTipChunks = await prisma.ragChunk.count({
      where: { question: { slug: "care-tips-rag" } },
    });
    const medQuestions = await prisma.question.count({
      where: { slug: { startsWith: "med_src_" } },
    });
    const ayuQuestions = await prisma.question.count({
      where: { slug: { startsWith: "ayu_src_" } },
    });
    const bankQuestions = await prisma.question.count({
      where: { slug: { startsWith: "qb_" } },
    });

    process.stdout.write(
      `[fill-neon] present: ranges=${ranges} yoga=${yoga} tips=${tips} careTipChunks=${careTipChunks} medBooks=${medQuestions} ayuBooks=${ayuQuestions} bank=${bankQuestions}\n`
    );

    if (ranges >= 100) {
      process.stdout.write(`[fill-neon] skip db:train-ranges (already ${ranges})\n`);
    } else if (run("db:train-ranges") !== 0) {
      throw new Error("db:train-ranges failed");
    }

    if (yoga >= 50) {
      process.stdout.write(`[fill-neon] skip db:seed-yoga (already ${yoga})\n`);
    } else if (run("db:seed-yoga") !== 0) {
      throw new Error("db:seed-yoga failed");
    }

    if (tips >= 20) {
      process.stdout.write(`[fill-neon] skip db:seed-care-tips (already ${tips})\n`);
    } else if (run("db:seed-care-tips") !== 0) {
      throw new Error("db:seed-care-tips failed");
    }

    if (careTipChunks >= 20) {
      process.stdout.write(`[fill-neon] skip db:train-care-tips (already ${careTipChunks} chunks)\n`);
    } else if (run("db:train-care-tips") !== 0) {
      throw new Error("db:train-care-tips failed");
    }

    // Books: scripts themselves skip per-source if chunks exist
    if (run("db:train-medical") !== 0) {
      throw new Error("db:train-medical failed");
    }
    if (run("db:train-ayurveda") !== 0) {
      throw new Error("db:train-ayurveda failed");
    }

    if (bankQuestions >= 50) {
      process.stdout.write(`[fill-neon] skip db:train-bank (already ${bankQuestions} qb_* questions)\n`);
    } else if (run("db:train-bank") !== 0) {
      throw new Error("db:train-bank failed");
    }

    process.stdout.write(`\n[fill-neon] DONE\n`);
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

main().catch((e) => {
  process.stderr.write(`[fill-neon] ERROR: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exitCode = 1;
});
