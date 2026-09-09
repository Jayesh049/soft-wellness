/**
 * RAG-index all MedicalDoctor records so queries like
 * "top hepatologist for liver cirrhosis" can retrieve relevant doctors.
 * Run: npm run db:train-doctors
 */

import "./load-env-override.mjs";
import { QuestionKind } from "@prisma/client";
import { prisma } from "../src/lib/prisma.js";
import { embedText } from "../src/rag/embed.js";

const SLUG = "doctor-rag-index";

function buildProfile(doc: {
  name: string;
  specialty: string;
  subspecialty: string | null;
  hospital: string;
  city: string;
  state: string;
  yearsOfExperience: number;
  rating: number;
  reviewCount: number;
  bio: string;
  diseases: unknown;
  organs?: unknown;
  phone?: string | null;
  reception?: string | null;
  email?: string | null;
  ownershipLabel?: string;
}): string {
  const diseaseList = Array.isArray(doc.diseases) ? (doc.diseases as string[]).join(", ") : "";
  const organList = Array.isArray(doc.organs) ? (doc.organs as string[]).join(", ") : "";
  return [
    `${doc.name} — ${doc.specialty}${doc.subspecialty ? ` (${doc.subspecialty})` : ""}`,
    `Hospital: ${doc.hospital}, ${doc.city}, ${doc.state}, India`,
    doc.ownershipLabel ? `Ownership: ${doc.ownershipLabel}` : "",
    `Organs: ${organList || "general"}`,
    `Reception: ${doc.reception || "—"} | Clinic: ${doc.phone || "—"} | Email: ${doc.email || "—"}`,
    `Experience: ${doc.yearsOfExperience} years | Rating: ${doc.rating.toFixed(1)}/5 (${doc.reviewCount} reviews) | Verified specialist`,
    `Treats: ${diseaseList}`,
    `Bio: ${doc.bio}`
  ]
    .filter(Boolean)
    .join("\n");
}

async function main() {
  const doctors = await prisma.medicalDoctor.findMany({ where: { isActive: true } });
  process.stdout.write(`[train-doctors] ${doctors.length} active doctors found\n`);

  if (doctors.length === 0) {
    process.stderr.write("[train-doctors] No doctors — run: npm run db:seed-doctors\n");
    process.exitCode = 1;
    return;
  }

  // Ensure the BANK Question exists (kind=BANK so it participates in the trained corpus scan)
  let question = await prisma.question.findUnique({ where: { slug: SLUG } });
  if (!question) {
    question = await prisma.question.create({
      data: {
        slug: SLUG,
        title: "Doctor RAG index — top verified specialists by disease",
        promptText: "Top verified specialist doctors for Indian medical care",
        kind: QuestionKind.BANK
      }
    });
    process.stdout.write(`[train-doctors] Created Question ${question.id}\n`);
  } else {
    const deleted = await prisma.ragChunk.deleteMany({ where: { questionId: question.id } });
    process.stdout.write(`[train-doctors] Cleared ${deleted.count} old chunks for re-indexing\n`);
  }

  let hospitals: Array<{ name: string; city: string; ownership: "GOVT" | "PRIVATE"; organs: string[] }> = [];
  try {
    hospitals = await prisma.careHospital.findMany({
      select: { name: true, city: true, ownership: true, organs: true },
    });
  } catch {
    process.stderr.write("[train-doctors] CareHospital table missing — run db:seed-hospitals after db push.\n");
  }
  const hospitalMeta = (hospital: string, city: string) => {
    const n = (s: string) =>
      s
        .toLowerCase()
        .replace(/\b(hospital|hospitals|clinic|centre|center|super|speciality|specialty|the|and)\b/g, " ")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    const nh = n(hospital);
    const hit = hospitals.find(
      (h) =>
        h.city.toLowerCase() === city.toLowerCase() &&
        (n(h.name) === nh || n(h.name).includes(nh) || nh.includes(n(h.name)))
    );
    return {
      ownershipLabel:
        hit?.ownership === "GOVT" ? "Government" : hit?.ownership === "PRIVATE" ? "Private" : "",
      hospitalOrgans: Array.isArray(hit?.organs) ? hit!.organs : [],
    };
  };

  let indexed = 0;
  let errors = 0;
  for (const doc of doctors) {
    try {
      const { ownershipLabel, hospitalOrgans } = hospitalMeta(doc.hospital, doc.city);
      const mergedOrgans = [
        ...new Set([
          ...(Array.isArray(doc.organs) ? (doc.organs as string[]) : []),
          ...hospitalOrgans,
        ]),
      ];
      const profile = buildProfile({ ...doc, organs: mergedOrgans, ownershipLabel });
      const embedding = await embedText(profile, { purpose: "corpus" });
      await prisma.ragChunk.create({
        data: {
          questionId: question.id,
          content: profile,
          embedding,
          meta: {
            kind: "doctor-profile",
            doctorId: doc.id,
            specialty: doc.specialty,
            rating: doc.rating,
            organs: mergedOrgans,
            lat: doc.lat,
            lng: doc.lng,
            phone: doc.phone,
            reception: doc.reception,
            email: doc.email,
            state: doc.state,
            ownership: ownershipLabel || undefined,
          }
        }
      });
      indexed++;
      if (indexed % 25 === 0) {
        process.stdout.write(`[train-doctors] ${indexed}/${doctors.length} indexed...\n`);
      }
    } catch (e) {
      errors++;
      process.stderr.write(
        `[train-doctors] Error on ${doc.name}: ${e instanceof Error ? e.message : String(e)}\n`
      );
    }
  }

  process.stdout.write(`[train-doctors] ✓ Done — ${indexed} indexed, ${errors} errors\n`);
}

main()
  .catch((e) => {
    process.stderr.write(`[train-doctors] FATAL: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
