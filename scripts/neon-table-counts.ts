import dotenv from "dotenv";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: resolve(process.cwd(), ".env"), override: true });
dotenv.config({ path: resolve(process.cwd(), ".env.local"), override: true });

function withT(url: string) {
  let u = url;
  if (!u.includes("neon.tech")) return u;
  if (!u.includes("connect_timeout=")) u += (u.includes("?") ? "&" : "?") + "connect_timeout=30";
  return u;
}

const MODELS = [
  "labReferenceRange",
  "ragTrainingRun",
  "diseaseWebInfo",
  "diseaseSpecialistInfo",
  "diseaseYogaPranayamInfo",
  "diseaseCriticalityProfile",
  "diseaseTrainingAsset",
  "diseaseFunctionalityConfig",
  "diseaseTrainedModel",
  "errorFixPattern",
  "medicalDoctor",
  "careHospital",
  "careEducationTip",
  "deskPropPlan",
  "reportCorpusBatch",
  "dailyBoardLeaf",
  "question",
  "platformUser",
  "platformDoctor",
  "platformPatient",
  "journalEntry",
  "journalNote",
  "journalReminder",
  "notification",
  "diseasePost",
  "platformReminder",
  "healthRecord",
  "ragChunk",
  "answer",
  "careTipUse",
  "doctorVerification",
  "doctorAvailability",
  "postComment",
  "postLike",
  "doctorReply",
  "platformTip",
  "consultation",
  "platformInvoice",
  "consultMessage",
  "consultationCallRecording",
  "doctorRating",
  "patientRating",
  "ratingValidationRun",
  "reportCorpusDocument",
  "reportCorpusRow",
  "deskPropAsset",
  "dailyDeskScene",
] as const;

async function main() {
  const url = process.env.DATABASE_URL_PRODUCTION?.trim();
  if (!url) throw new Error("No DATABASE_URL_PRODUCTION");
  const p = new PrismaClient({ datasources: { db: { url: withT(url) } } });
  try {
    const empty: string[] = [];
    const filled: string[] = [];
    for (const m of MODELS) {
      const n = await (p as unknown as Record<string, { count: () => Promise<number> }>)[m].count();
      if (n === 0) empty.push(m);
      else filled.push(`${m}:${n}`);
    }
    console.log(`FILLED (${filled.length})`);
    for (const x of filled) console.log(" ", x);
    console.log(`EMPTY (${empty.length})`);
    for (const x of empty) console.log(" ", x);
  } finally {
    await p.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
