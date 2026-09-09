/**
 * Care Team match: RAG doctors/hospitals for a patient's report + disease,
 * plus Nominatim geocodes for farther specialist pins.
 */
import { prisma } from "../lib/prisma.js";
import { getDiseaseBySlug, listDiseases } from "../diseases/registry.js";
import { synthesizeFreeLlm } from "../llm/freeLlm.js";
import { getTopDoctorsForReport, type DoctorRagHit } from "./queryDoctorRag.js";
import { specialtiesForSlug, organKeyFromSlug, ORGAN_RADIUS_KM } from "./organSpecialties.js";
import { coordsFor } from "./hospitalGeo.js";
import { queryCareHospitals } from "./queryCareHospitals.js";
import { attachGoogleMedia } from "./googlePlaceMedia.js";

export type CareTeamMatch = {
  doctorName: string;
  specialty: string;
  hospital: string;
  city: string;
  state: string;
  score: number;
  why: string;
  lat: number | null;
  lng: number | null;
  phone: string | null;
  reception: string | null;
  email: string | null;
  ownership?: "GOVT" | "PRIVATE";
  mapsUrl?: string;
  googleUrl?: string;
  rating?: number | null;
  placeId?: string | null;
  hasGooglePhoto?: boolean;
};

export type CareTeamMatchResult = {
  disease: { slug: string; name: string } | null;
  specialties: string[];
  matches: CareTeamMatch[];
  emptyReason?: string;
  indexEmpty?: boolean;
};

function normPlace(s: string) {
  return s
    .toLowerCase()
    .replace(/\b(hospital|hospitals|clinic|centre|center|super|speciality|specialty|pvt|ltd|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function hospitalNamesMatch(a: string, b: string) {
  const na = normPlace(a);
  const nb = normPlace(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function slugFromText(text: string): { slug: string; name: string } | null {
  const t = text.toLowerCase();
  const diseases = listDiseases();
  const hit = diseases.find(
    (d) => t.includes(d.slug.replace(/-/g, " ")) || t.includes(d.name.toLowerCase().split("(")[0]!.trim())
  );
  if (!hit) return null;
  return { slug: hit.slug, name: hit.name };
}

function templateWhy(hit: DoctorRagHit, diseaseName: string) {
  const diseaseBit = diseaseName ? ` · ${diseaseName}` : "";
  return `${hit.specialty}${diseaseBit} — ${hit.hospital}, ${hit.city}. Navigation help only, not a referral.`;
}

async function writeWhys(hits: DoctorRagHit[], diseaseName: string): Promise<string[]> {
  const fallback = hits.map((h) => templateWhy(h, diseaseName));
  if (hits.length === 0) return [];
  const profiles = hits
    .map((h, i) => `(${i + 1}) ${h.name} @ ${h.hospital}, ${h.city}. ${h.specialty}. ${h.profileText.slice(0, 400)}`)
    .join("\n");
  const { text } = await synthesizeFreeLlm(
    "You help a wellness app suggest hospitals from retrieved specialist profiles. One short sentence per numbered item. No diagnosis, no urgency, no invented hospitals. Plain text numbered list only.",
    `Condition context: ${diseaseName || "report flags"}\n${profiles}\nWrite one sentence each: why this hospital/specialty fits the report.`
  );
  if (!text.trim()) return fallback;
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean);
  if (lines.length < hits.length) return fallback;
  return hits.map((h, i) => lines[i] || fallback[i]!);
}

export async function buildCareTeamMatch(opts: {
  userId: string;
  diseaseSlug?: string;
  diseaseName?: string;
  labSummary?: string;
  organ?: string;
  specialties?: string[];
  lat?: number;
  lng?: number;
  radiusKm?: number;
  state?: string;
  coverage?: "nearby" | "india";
}): Promise<CareTeamMatchResult> {
  let slug = (opts.diseaseSlug || "").trim();
  let name = (opts.diseaseName || "").trim();
  let labs = (opts.labSummary || "").trim();

  if (slug) {
    const d = getDiseaseBySlug(slug);
    if (d) name = name || d.name;
  }

  if ((!slug || !labs) && !(slug && name)) {
    const entry = await prisma.journalEntry.findFirst({
      where: { userId: opts.userId },
      orderBy: { analyzedAt: "desc" },
    });
    const markers = Array.isArray(entry?.markers) ? (entry!.markers as Array<Record<string, unknown>>) : [];
    const abnormal = markers.filter((m) => {
      const s = String(m.status || "").toLowerCase();
      return s === "high" || s === "low" || s === "abnormal";
    });
    if (!labs && abnormal.length) {
      labs = abnormal
        .slice(0, 8)
        .map((m) => `${m.elementName || m.elementKey} ${m.status}`)
        .join("; ");
    }
    if (!slug) {
      const fromFile = entry?.filename ? slugFromText(String(entry.filename)) : null;
      if (fromFile) {
        slug = fromFile.slug;
        name = name || fromFile.name;
      }
    }
  }

  if (!slug) {
    const patient = await prisma.platformPatient.findUnique({
      where: { userId: opts.userId },
      select: { conditions: true },
    });
    for (const c of patient?.conditions || []) {
      const hit = slugFromText(c);
      if (hit) {
        slug = hit.slug;
        name = name || hit.name;
        break;
      }
    }
    if (!slug && (patient?.conditions?.length || 0) > 0) {
      name = name || patient!.conditions[0]!;
    }
  }

  if (!slug && !labs && !name) {
    return {
      disease: null,
      specialties: [],
      matches: [],
      emptyReason: "Analyze a lab report to rank hospitals for your condition. Nearby map still works.",
    };
  }

  const origin =
    opts.lat != null && opts.lng != null && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)
      ? { lat: opts.lat, lng: opts.lng }
      : undefined;
  const coverage = opts.coverage === "india" ? "india" : opts.coverage === "nearby" ? "nearby" : "any";
  const radiusKm =
    coverage === "nearby" && opts.radiusKm != null && Number.isFinite(opts.radiusKm)
      ? opts.radiusKm
      : coverage === "nearby" && origin
        ? ORGAN_RADIUS_KM
        : undefined;
  const specialties = opts.specialties?.length
    ? opts.specialties
    : specialtiesForSlug(slug, opts.organ);

  if (coverage === "nearby" && !origin) {
    return {
      disease: slug || name ? { slug: slug || "", name: name || slug } : null,
      specialties,
      matches: [],
      emptyReason: "Allow location to see hospitals near you.",
    };
  }

  const catalog = await queryCareHospitals({
    diseaseSlug: slug || undefined,
    organ: opts.organ || organKeyFromSlug(slug) || undefined,
    specialties: specialties.length ? specialties : undefined,
    state: coverage === "india" ? opts.state : undefined,
    origin: coverage === "nearby" ? origin : undefined,
    radiusKm: coverage === "nearby" ? radiusKm : undefined,
    limit: coverage === "india" ? 120 : 40,
    // Curated CareHospital rows are primary; live OSM only fills empty catalogs (with timeout).
    includeOsm: true,
    includeGoogle: true,
  });

  if (catalog.length > 0) {
    const mapped = catalog.map((h) => ({
      doctorName: h.doctorName,
      specialty: h.specialty,
      hospital: h.hospital,
      city: h.city,
      state: h.state,
      score: h.score,
      why: `${h.ownership === "GOVT" ? "Government" : "Private"} · ${h.specialty} — ${h.hospital}, ${h.city}. Navigation help only, not a referral.`,
      lat: h.lat,
      lng: h.lng,
      phone: h.phone,
      reception: h.reception,
      email: h.email,
      ownership: h.ownership,
    }));
    // Skip slow Google Places enrichment when no API key — links are enough for cards.
    const hasKey = Boolean(
      (process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_PLACES_API_KEY || "").trim()
    );
    const enriched = hasKey ? await attachGoogleMedia(mapped.slice(0, 12)) : mapped.slice(0, 12).map((m) => ({
      ...m,
      mapsUrl: m.lat != null && m.lng != null
        ? `https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lng}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${m.hospital} ${m.city}`)}`,
      googleUrl: `https://www.google.com/search?q=${encodeURIComponent(`${m.hospital} ${m.city} hospital`)}`,
      rating: null as number | null,
      photoRef: null as string | null,
      placeId: null as string | null,
    }));
    const tail = mapped.slice(12);
    const matches: CareTeamMatch[] = [...enriched, ...tail].map((m) => ({
      ...m,
      hasGooglePhoto: Boolean(("photoRef" in m && m.photoRef) || (m.lat != null && m.lng != null)),
    }));
    return {
      disease: slug || name ? { slug: slug || "", name: name || slug } : null,
      specialties: specialties.length ? specialties : [...new Set(matches.map((m) => m.specialty))],
      matches,
    };
  }

  const hits = await getTopDoctorsForReport({
    diseaseSlug: slug || undefined,
    diseaseName: name || slug || undefined,
    labSummary: labs || undefined,
    limit: coverage === "india" ? 40 : 20,
    specialties: specialties.length ? specialties : undefined,
    origin: coverage === "nearby" ? origin : undefined,
    radiusKm: coverage === "nearby" ? radiusKm : undefined,
  });

  if (hits.length === 0) {
    return {
      disease: slug ? { slug, name: name || slug } : name ? { slug: "", name } : null,
      specialties,
      matches: [],
      emptyReason: "No hospitals in the organ specialist index yet. Run db:seed-doctors then db:train-doctors.",
      indexEmpty: true,
    };
  }

  const whys = await writeWhys(hits, name || slug);
  const matches: CareTeamMatch[] = await attachGoogleMedia(
    hits.map((h, i) => {
      const geo = h.lat != null && h.lng != null ? { lat: h.lat, lng: h.lng } : coordsFor(h.hospital, h.city);
      return {
        doctorName: h.name,
        specialty: h.specialty,
        hospital: h.hospital,
        city: h.city,
        state: h.state,
        score: h.score,
        why: whys[i] || templateWhy(h, name || slug),
        lat: geo.lat,
        lng: geo.lng,
        phone: h.phone,
        reception: h.reception,
        email: h.email,
      };
    })
  ).then((rows) =>
    rows.map((m) => ({
      ...m,
      hasGooglePhoto: Boolean(m.photoRef || (m.lat != null && m.lng != null)),
    }))
  );

  return {
    disease: slug || name ? { slug: slug || "", name: name || slug } : null,
    specialties: specialties.length ? specialties : [...new Set(hits.map((h) => h.specialty).filter(Boolean))],
    matches,
  };
}
