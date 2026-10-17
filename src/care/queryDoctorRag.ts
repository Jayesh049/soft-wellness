/**
 * RAG-based doctor lookup: embed a disease/report query, cosine-sort the
 * doctor-profile chunks, fetch the top MedicalDoctor DB records.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { embedText } from "../rag/embed.js";
import { cosineSimilarity } from "../rag/similarity.js";

const DOCTOR_RAG_SLUG = "doctor-rag-index";

export type RawDbDoctor = {
  id: string;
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
  diseases: Prisma.JsonValue;
  organs: Prisma.JsonValue;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  reception: string | null;
  email: string | null;
};

export type DoctorRagHit = RawDbDoctor & {
  score: number;
  profileText: string;
};

export type DoctorSearchOpts = {
  diseaseSlug?: string;
  diseaseName?: string;
  labSummary?: string;
  limit?: number;
  specialties?: string[];
  origin?: { lat: number; lng: number };
  radiusKm?: number;
};

function embeddingFromJson(value: Prisma.JsonValue | null): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.every((x) => typeof x === "number") ? (value as number[]) : undefined;
}

function asDoctor(row: {
  id: string;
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
  diseases: Prisma.JsonValue;
  organs?: Prisma.JsonValue;
  lat?: number | null;
  lng?: number | null;
  phone?: string | null;
  reception?: string | null;
  email?: string | null;
}): RawDbDoctor {
  return {
    id: row.id,
    name: row.name,
    specialty: row.specialty,
    subspecialty: row.subspecialty,
    hospital: row.hospital,
    city: row.city,
    state: row.state,
    yearsOfExperience: row.yearsOfExperience,
    rating: row.rating,
    reviewCount: row.reviewCount,
    bio: row.bio,
    diseases: row.diseases,
    organs: row.organs ?? [],
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    phone: row.phone ?? null,
    reception: row.reception ?? null,
    email: row.email ?? null,
  };
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** True when the doctor's specialty is one of the allowed ones (either name containing the other), or when none is required. */
export function specialtyOk(specialty: string, allow?: string[]) {
  if (!allow?.length) return true;
  const s = specialty.toLowerCase();
  return allow.some((a) => s.includes(a.toLowerCase()) || a.toLowerCase().includes(s));
}

function nearbyOk(row: { lat?: number | null; lng?: number | null }, opts: DoctorSearchOpts) {
  if (!opts.origin || opts.radiusKm == null) return true;
  if (row.lat == null || row.lng == null) return false;
  return haversineKm(opts.origin, { lat: row.lat, lng: row.lng }) <= opts.radiusKm;
}

/**
 * Returns the top `limit` directory doctors most relevant to the given disease,
 * ranked first by semantic similarity then by rating. With `specialties`, only
 * doctors of those specialties are returned, so a liver plan never opens with a
 * cardiologist.
 */
export async function getTopDoctorsForDisease(
  diseaseSlug: string,
  diseaseName: string,
  limit = 5,
  specialties?: string[]
): Promise<RawDbDoctor[]> {
  const hits = await getTopDoctorsForReport({
    diseaseSlug,
    diseaseName,
    limit,
    specialties,
  });
  return hits.map(({ score: _s, profileText: _p, ...doc }) => doc);
}

/** Richer query: disease + abnormal lab summary from a report. */
export async function getTopDoctorsForReport(opts: DoctorSearchOpts): Promise<DoctorRagHit[]> {
  const limit = opts.limit ?? 8;
  try {
    const question = await prisma.question.findUnique({
      where: { slug: DOCTOR_RAG_SLUG },
      include: { chunks: { select: { id: true, content: true, embedding: true, meta: true } } },
    });

    if (!question || question.chunks.length === 0) {
      return await fallbackTopRated(opts, limit);
    }

    const query = [
      "top specialist hospital for",
      opts.diseaseName || opts.diseaseSlug || "general medical care",
      opts.specialties?.join(" ") || "",
      opts.diseaseSlug || "",
      opts.labSummary || "",
      "treatment India",
    ]
      .filter(Boolean)
      .join(" ");
    const queryVec = await embedText(query, { purpose: "query" });

    const scored: Array<{ score: number; doctorId: string; profileText: string }> = [];
    for (const chunk of question.chunks) {
      const emb = embeddingFromJson(chunk.embedding);
      if (!emb?.length || emb.length !== queryVec.length) continue;
      const meta = chunk.meta as Record<string, unknown> | null;
      const doctorId = meta?.doctorId as string | undefined;
      if (!doctorId) continue;
      const specialty = String(meta?.specialty || "");
      if (!specialtyOk(specialty, opts.specialties)) continue;
      const lat = typeof meta?.lat === "number" ? meta.lat : null;
      const lng = typeof meta?.lng === "number" ? meta.lng : null;
      if (!nearbyOk({ lat, lng }, opts)) continue;
      scored.push({
        score: cosineSimilarity(queryVec, emb),
        doctorId,
        profileText: chunk.content || "",
      });
    }

    scored.sort((a, b) => b.score - a.score);

    const seen = new Set<string>();
    const candidates: Array<{ doctorId: string; score: number; profileText: string }> = [];
    for (const s of scored) {
      if (seen.has(s.doctorId)) continue;
      seen.add(s.doctorId);
      candidates.push(s);
      if (candidates.length >= 24) break;
    }

    if (candidates.length === 0) {
      return await fallbackTopRated(opts, limit);
    }

    const doctors = await prisma.medicalDoctor.findMany({
      where: { id: { in: candidates.map((c) => c.doctorId) }, isActive: true },
    });
    const byId = new Map(doctors.map((d) => [d.id, d]));
    const hits: DoctorRagHit[] = [];
    for (const c of candidates) {
      const row = byId.get(c.doctorId);
      if (!row) continue;
      if (!specialtyOk(row.specialty, opts.specialties)) continue;
      if (!nearbyOk(row, opts)) continue;
      hits.push({
        ...asDoctor(row),
        score: c.score,
        profileText: c.profileText,
      });
    }
    hits.sort((a, b) => b.score - a.score || b.rating - a.rating);
    let unique = uniqueHospitals(hits);
    if (unique.length < limit) {
      const extra = await fallbackTopRated(opts, limit);
      unique = uniqueHospitals([...unique, ...extra]);
    }
    return unique.slice(0, limit);
  } catch {
    return await fallbackTopRated(opts, limit);
  }
}

function uniqueHospitals(hits: DoctorRagHit[]): DoctorRagHit[] {
  const seen = new Set<string>();
  const out: DoctorRagHit[] = [];
  for (const h of hits) {
    const k = `${h.hospital}|${h.city}`.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
  }
  return out;
}

async function fallbackTopRated(opts: DoctorSearchOpts, limit: number): Promise<DoctorRagHit[]> {
  try {
    const rows = await prisma.medicalDoctor.findMany({
      where: { isActive: true },
      orderBy: { rating: "desc" },
      take: 250,
    });
    const filtered = rows.filter(
      (row) => specialtyOk(row.specialty, opts.specialties) && nearbyOk(row, opts)
    );
    return uniqueHospitals(
      filtered.map((row) => ({
        ...asDoctor(row),
        score: 0,
        profileText: `${row.name} — ${row.specialty}. Hospital: ${row.hospital}, ${row.city}. ${row.bio}`,
      }))
    ).slice(0, limit);
  } catch {
    return [];
  }
}
