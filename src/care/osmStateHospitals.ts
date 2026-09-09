import { stateByName } from "./indiaStates.js";

export type OsmHospital = {
  name: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
};

const OVERPASS = "https://overpass-api.de/api/interpreter";

type OverpassEl = {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

async function overpass(q: string): Promise<OverpassEl[]> {
  try {
    const res = await fetch(OVERPASS, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: q,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { elements?: OverpassEl[] };
    return data.elements || [];
  } catch {
    return [];
  }
}

function collect(elements: OverpassEl[], fallbackCity: string, stateName: string, limit: number): OsmHospital[] {
  const seen = new Set<string>();
  const out: OsmHospital[] = [];
  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    const name = el.tags?.name || el.tags?.["name:en"];
    if (!lat || !lng || !name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      name,
      city: el.tags?.["addr:city"] || el.tags?.["addr:district"] || fallbackCity,
      state: stateName,
      lat,
      lng,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchOsmHospitalsForState(stateName: string, limit = 80): Promise<OsmHospital[]> {
  const st = stateByName(stateName);
  if (!st) return [];
  const [w, s, e, n] = st.bbox;
  const q = `[out:json][timeout:25];
(
  node["amenity"="hospital"](${s},${w},${n},${e});
  way["amenity"="hospital"](${s},${w},${n},${e});
);
out center tags ${Math.max(limit, 80)};`;
  const elements = await overpass(q);
  return collect(elements, stateName, stateName, limit);
}

export async function fetchOsmHospitalsAround(
  lat: number,
  lng: number,
  radiusKm: number,
  limit = 50
): Promise<OsmHospital[]> {
  const meters = Math.round(Math.min(Math.max(radiusKm, 5), 80) * 1000);
  const q = `[out:json][timeout:25];
(
  node["amenity"="hospital"](around:${meters},${lat},${lng});
  way["amenity"="hospital"](around:${meters},${lat},${lng});
);
out center tags ${Math.max(limit, 80)};`;
  const elements = await overpass(q);
  return collect(elements, "Nearby", "India", limit);
}
