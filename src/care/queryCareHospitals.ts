import { HospitalOwnership, type CareHospital } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { organKeyFromSlug, specialtiesForSlug } from "./organSpecialties.js";
import { fetchOsmHospitalsAround, fetchOsmHospitalsForState } from "./osmStateHospitals.js";
import {
  fetchGoogleHospitalsAround,
  fetchGoogleHospitalsForState,
  hasGoogleMapsKey,
  organsFromHospitalName,
  type GoogleHospitalHit,
} from "./googlePlacesHospitals.js";
import { coordsFor } from "./hospitalGeo.js";
import { contactsFor } from "./hospitalContacts.js";

export type CatalogHit = {
  doctorName: string;
  specialty: string;
  hospital: string;
  city: string;
  state: string;
  score: number;
  lat: number;
  lng: number;
  phone: string | null;
  reception: string | null;
  email: string | null;
  ownership: "GOVT" | "PRIVATE";
  source: string;
};

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function organOk(organs: string[], organKey: string | null) {
  if (!organKey) return true;
  return organs.includes(organKey);
}

function namesLoose(a: string, b: string) {
  const n = (s: string) =>
    s
      .toLowerCase()
      .replace(/\b(hospital|hospitals|clinic|centre|center|super|speciality|specialty|the|and)\b/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const na = n(a);
  const nb = n(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function pushOsm(
  hits: CatalogHit[],
  osm: Array<{ name: string; city: string; state: string; lat: number; lng: number }>,
  specialties: string[],
  organKey: string | null,
  limit: number
) {
  for (const o of osm) {
    if (hits.some((h) => namesLoose(h.hospital, o.name))) continue;
    if (!organOk(organsFromHospitalName(o.name), organKey)) continue;
    const contacts = contactsFor(o.name, o.city);
    hits.push({
      doctorName: "",
      specialty: specialties[0] || "Hospital",
      hospital: o.name,
      city: o.city,
      state: o.state,
      score: 0.2,
      lat: o.lat,
      lng: o.lng,
      phone: contacts.phone,
      reception: contacts.reception,
      email: contacts.email,
      ownership: "GOVT",
      source: "OSM",
    });
    if (hits.length >= limit) break;
  }
}

function pushGoogle(
  hits: CatalogHit[],
  google: GoogleHospitalHit[],
  specialties: string[],
  organKey: string | null,
  limit: number
) {
  for (const g of google) {
    if (hits.some((h) => namesLoose(h.hospital, g.name))) continue;
    if (!organOk(g.organs, organKey)) continue;
    const contacts = contactsFor(g.name, g.city);
    hits.push({
      doctorName: "",
      specialty:
        specialties.find((s) => g.specialties.some((hs) => hs.toLowerCase().includes(s.toLowerCase().slice(0, 6)))) ||
        g.specialties[0] ||
        specialties[0] ||
        "Hospital",
      hospital: g.name,
      city: g.city,
      state: g.state,
      score: g.rating != null ? Math.min(1, g.rating / 5) : 0.35,
      lat: g.lat,
      lng: g.lng,
      phone: contacts.phone,
      reception: contacts.reception,
      email: contacts.email,
      ownership: "PRIVATE",
      source: "GOOGLE",
    });
    if (hits.length >= limit) break;
  }
}

export async function queryCareHospitals(opts: {
  diseaseSlug?: string;
  organ?: string;
  specialties?: string[];
  state?: string;
  origin?: { lat: number; lng: number };
  radiusKm?: number;
  limit?: number;
  includeOsm?: boolean;
  includeGoogle?: boolean;
}): Promise<CatalogHit[]> {
  const limit = opts.limit ?? 120;
  const organKey = opts.organ || organKeyFromSlug(opts.diseaseSlug);
  const specialties =
    opts.specialties?.length ? opts.specialties : specialtiesForSlug(opts.diseaseSlug, organKey || undefined);
  const includeGoogle = opts.includeGoogle !== false && hasGoogleMapsKey();

  const rows = await prisma.careHospital.findMany({
    where: opts.state ? { state: opts.state } : undefined,
  });

  let filtered = rows.filter((h) => organOk(h.organs, organKey));
  if (opts.origin && opts.radiusKm != null) {
    filtered = filtered.filter(
      (h) => haversineKm(opts.origin!, { lat: h.lat, lng: h.lng }) <= opts.radiusKm!
    );
  }

  filtered.sort((a, b) => {
    if (opts.origin) {
      const da = haversineKm(opts.origin, { lat: a.lat, lng: a.lng });
      const db = haversineKm(opts.origin, { lat: b.lat, lng: b.lng });
      if (da !== db) return da - db;
    }
    return Number(b.ownership === HospitalOwnership.GOVT) - Number(a.ownership === HospitalOwnership.GOVT);
  });

  const picked = filtered.slice(0, limit);
  const hits = await attachDoctors(picked, specialties);

  // Prefer curated DB rows. Live OSM/Google only fills gaps and must not block the UI.
  const wantLiveFill = hits.length < Math.min(8, limit);
  if (!wantLiveFill) return hits.slice(0, limit);

  if (includeGoogle && hits.length < limit) {
    try {
      if (opts.origin) {
        const google = await fetchGoogleHospitalsAround(
          opts.origin.lat,
          opts.origin.lng,
          opts.radiusKm ?? 45,
          40,
          opts.state || "India"
        );
        pushGoogle(hits, google, specialties, organKey, limit);
      }
      if (opts.state && hits.length < limit) {
        const google = await fetchGoogleHospitalsForState(opts.state, 40);
        pushGoogle(hits, google, specialties, organKey, limit);
      }
    } catch {
      /* Places rate limit / network — fall through to OSM */
    }
  }

  if (opts.includeOsm && hits.length < limit) {
    try {
      if (opts.origin) {
        const osm = await fetchOsmHospitalsAround(opts.origin.lat, opts.origin.lng, opts.radiusKm ?? 45, 40);
        pushOsm(hits, osm, specialties, organKey, limit);
      }
      if (opts.state && hits.length < limit) {
        const osm = await fetchOsmHospitalsForState(opts.state, 40);
        pushOsm(hits, osm, specialties, organKey, limit);
      }
    } catch {
      /* Overpass timeout / network */
    }
  }

  return hits.slice(0, limit);
}

async function attachDoctors(rows: CareHospital[], specialties: string[]): Promise<CatalogHit[]> {
  const out: CatalogHit[] = [];
  const cities = [...new Set(rows.slice(0, 20).map((h) => h.city).filter(Boolean))];
  const doctorPool =
    cities.length === 0
      ? []
      : await prisma.medicalDoctor.findMany({
          where: {
            isActive: true,
            OR: cities.map((city) => ({ city: { contains: city, mode: "insensitive" as const } })),
          },
          orderBy: { rating: "desc" },
          take: 120,
        });

  for (const [i, h] of rows.entries()) {
    let doctor: {
      name: string;
      specialty: string;
      phone: string | null;
      reception: string | null;
      email: string | null;
      rating: number;
    } | null = null;
    if (i < 20 && doctorPool.length) {
      const candidates = doctorPool.filter((d) =>
        d.city.toLowerCase().includes(h.city.toLowerCase()) || h.city.toLowerCase().includes(d.city.toLowerCase())
      );
      doctor =
        candidates.find(
          (d) =>
            namesLoose(d.hospital, h.name) &&
            (!specialties.length || specialties.some((s) => d.specialty.toLowerCase().includes(s.toLowerCase().slice(0, 6))))
        ) ||
        candidates.find((d) => namesLoose(d.hospital, h.name)) ||
        null;
    }
    const geo = { lat: h.lat, lng: h.lng };
    if (!geo.lat) Object.assign(geo, coordsFor(h.name, h.city));
    out.push({
      doctorName: doctor?.name || "",
      specialty:
        specialties.find((s) => h.specialties.some((hs) => hs.toLowerCase().includes(s.toLowerCase().slice(0, 6)))) ||
        doctor?.specialty ||
        h.specialties[0] ||
        "Hospital",
      hospital: h.name,
      city: h.city,
      state: h.state,
      score: doctor?.rating ? doctor.rating / 5 : 0.5,
      lat: h.lat,
      lng: h.lng,
      phone: h.phone || doctor?.phone || null,
      reception: h.reception || doctor?.reception || null,
      email: h.email || doctor?.email || null,
      ownership: h.ownership === HospitalOwnership.GOVT ? "GOVT" : "PRIVATE",
      source: String(h.source),
    });
  }
  return out;
}
