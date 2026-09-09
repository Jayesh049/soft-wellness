/**
 * Google Places Nearby / Text Search for Care Team hospitals.
 * Requires GOOGLE_MAPS_API_KEY (or GOOGLE_PLACES_API_KEY).
 */
import { LABEL_FOR_ORGAN, SPECIALTIES_FOR_ORGAN } from "./organSpecialties.js";
import { INDIA_STATES } from "./indiaStates.js";

export type GoogleHospitalHit = {
  name: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  placeId: string | null;
  rating: number | null;
  organs: string[];
  specialties: string[];
};

const ALL_ORGANS = Object.keys(SPECIALTIES_FOR_ORGAN);

function mapsKey() {
  return (process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_PLACES_API_KEY || "").trim();
}

export function hasGoogleMapsKey() {
  return Boolean(mapsKey());
}

const ORGAN_KEYWORDS: Array<{ organ: string; words: string[] }> = [
  { organ: "heart", words: ["heart", "cardio", "cardiac", "escorts"] },
  { organ: "liver", words: ["liver", "hepat", "gastro", "digestive"] },
  { organ: "kidney", words: ["kidney", "renal", "nephro", "dialysis"] },
  { organ: "diabetes", words: ["diabetes", "diabetic", "endocrine", "endocrin"] },
  { organ: "thyroid", words: ["thyroid"] },
  { organ: "lungs", words: ["lung", "pulmo", "chest", "respiratory", "tb "] },
  { organ: "brain", words: ["neuro", "brain", "spine", "stroke"] },
  { organ: "bone", words: ["ortho", "bone", "joint", "fracture", "spine"] },
  { organ: "pancreas", words: ["pancrea"] },
  { organ: "reproductive", words: ["fertility", "ivf", "gynae", "gyne", "maternity", "urolog", "androlog"] },
  { organ: "blood", words: ["hema", "blood", "oncolog", "cancer"] },
  { organ: "immune", words: ["immuno", "rheuma", "arthritis"] },
];

export function organsFromHospitalName(name: string): string[] {
  const n = ` ${name.toLowerCase()} `;
  const hit = new Set<string>();
  for (const row of ORGAN_KEYWORDS) {
    if (row.words.some((w) => n.includes(w.toLowerCase()))) hit.add(row.organ);
  }
  if (hit.size === 0) return [...ALL_ORGANS];
  // Multi-super speciality names keep broad coverage plus specialty hits
  if (/super\s*special|multi|medicity|apollo|fortis|max |medanta|manipal|narayana|aiims|pgimer|cmc /.test(n)) {
    return [...ALL_ORGANS];
  }
  return [...hit];
}

export function specialtiesFromOrgans(organs: string[]): string[] {
  const out = new Set<string>();
  for (const o of organs) {
    for (const s of SPECIALTIES_FOR_ORGAN[o] || []) out.add(s);
    const label = LABEL_FOR_ORGAN[o];
    if (label) out.add(label);
  }
  if (!out.size) out.add("General hospital");
  return [...out];
}

type PlacesResult = {
  place_id?: string;
  name?: string;
  rating?: number;
  geometry?: { location?: { lat?: number; lng?: number } };
  vicinity?: string;
  formatted_address?: string;
};

function parseCityState(address: string | undefined, fallbackState: string): { city: string; state: string } {
  const parts = (address || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const city = parts[parts.length - 3] || parts[0] || fallbackState;
    const stateGuess = parts[parts.length - 2] || fallbackState;
    const known = INDIA_STATES.find((s) => stateGuess.toLowerCase().includes(s.name.toLowerCase()));
    return { city: city.replace(/\d{6}/g, "").trim() || fallbackState, state: known?.name || fallbackState };
  }
  return { city: fallbackState, state: fallbackState };
}

function toHit(r: PlacesResult, fallbackState: string): GoogleHospitalHit | null {
  const name = (r.name || "").trim();
  const lat = r.geometry?.location?.lat;
  const lng = r.geometry?.location?.lng;
  if (!name || lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const { city, state } = parseCityState(r.vicinity || r.formatted_address, fallbackState);
  const organs = organsFromHospitalName(name);
  return {
    name,
    city,
    state,
    lat,
    lng,
    placeId: r.place_id || null,
    rating: typeof r.rating === "number" ? r.rating : null,
    organs,
    specialties: specialtiesFromOrgans(organs),
  };
}

async function placesGet(url: string): Promise<{ results?: PlacesResult[]; status?: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) return { results: [], status: `HTTP_${res.status}` };
  return (await res.json()) as { results?: PlacesResult[]; status?: string };
}

export async function fetchGoogleHospitalsAround(
  lat: number,
  lng: number,
  radiusKm: number,
  limit = 40,
  stateHint = "India"
): Promise<GoogleHospitalHit[]> {
  const key = mapsKey();
  if (!key) return [];
  const meters = Math.round(Math.min(Math.max(radiusKm, 5), 50) * 1000);
  const url =
    `https://maps.googleapis.com/maps/api/place/nearbysearch/json` +
    `?location=${lat},${lng}&radius=${meters}&type=hospital&key=${encodeURIComponent(key)}`;
  const data = await placesGet(url);
  const out: GoogleHospitalHit[] = [];
  const seen = new Set<string>();
  for (const r of data.results || []) {
    const hit = toHit(r, stateHint);
    if (!hit) continue;
    const k = hit.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(hit);
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchGoogleHospitalsForState(stateName: string, limit = 40): Promise<GoogleHospitalHit[]> {
  const key = mapsKey();
  if (!key) return [];
  const st = INDIA_STATES.find((s) => s.name.toLowerCase() === stateName.trim().toLowerCase());
  if (!st) return [];
  const [w, s, e, n] = st.bbox;
  const lat = (s + n) / 2;
  const lng = (w + e) / 2;
  const query = encodeURIComponent(`hospital in ${st.name} India`);
  const url =
    `https://maps.googleapis.com/maps/api/place/textsearch/json` +
    `?query=${query}&location=${lat},${lng}&radius=50000&type=hospital&key=${encodeURIComponent(key)}`;
  const data = await placesGet(url);
  const out: GoogleHospitalHit[] = [];
  const seen = new Set<string>();
  for (const r of data.results || []) {
    const hit = toHit(r, st.name);
    if (!hit) continue;
    hit.state = st.name;
    const k = hit.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(hit);
    if (out.length >= limit) break;
  }
  return out;
}

/** Major city hubs for offline feed (lat, lng, city, state). */
export const INDIA_FEED_HUBS: Array<{ city: string; state: string; lat: number; lng: number }> = [
  { city: "New Delhi", state: "Delhi", lat: 28.6139, lng: 77.209 },
  { city: "Gurugram", state: "Haryana", lat: 28.4595, lng: 77.0266 },
  { city: "Noida", state: "Uttar Pradesh", lat: 28.5355, lng: 77.391 },
  { city: "Mumbai", state: "Maharashtra", lat: 19.076, lng: 72.8777 },
  { city: "Pune", state: "Maharashtra", lat: 18.5204, lng: 73.8567 },
  { city: "Bengaluru", state: "Karnataka", lat: 12.9716, lng: 77.5946 },
  { city: "Chennai", state: "Tamil Nadu", lat: 13.0827, lng: 80.2707 },
  { city: "Hyderabad", state: "Telangana", lat: 17.385, lng: 78.4867 },
  { city: "Kolkata", state: "West Bengal", lat: 22.5726, lng: 88.3639 },
  { city: "Ahmedabad", state: "Gujarat", lat: 23.0225, lng: 72.5714 },
  { city: "Jaipur", state: "Rajasthan", lat: 26.9124, lng: 75.7873 },
  { city: "Chandigarh", state: "Chandigarh", lat: 30.7333, lng: 76.7794 },
  { city: "Lucknow", state: "Uttar Pradesh", lat: 26.8467, lng: 80.9462 },
  { city: "Kochi", state: "Kerala", lat: 9.9312, lng: 76.2673 },
  { city: "Bhopal", state: "Madhya Pradesh", lat: 23.2599, lng: 77.4126 },
  { city: "Patna", state: "Bihar", lat: 25.5941, lng: 85.1376 },
  { city: "Guwahati", state: "Assam", lat: 26.1445, lng: 91.7362 },
  { city: "Bhubaneswar", state: "Odisha", lat: 20.2961, lng: 85.8245 },
  { city: "Ranchi", state: "Jharkhand", lat: 23.3441, lng: 85.3096 },
  { city: "Raipur", state: "Chhattisgarh", lat: 21.2514, lng: 81.6296 },
  { city: "Thiruvananthapuram", state: "Kerala", lat: 8.5241, lng: 76.9366 },
  { city: "Visakhapatnam", state: "Andhra Pradesh", lat: 17.6868, lng: 83.2185 },
  { city: "Nagpur", state: "Maharashtra", lat: 21.1458, lng: 79.0882 },
  { city: "Indore", state: "Madhya Pradesh", lat: 22.7196, lng: 75.8577 },
];

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
