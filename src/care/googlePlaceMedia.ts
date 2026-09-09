/**
 * Google Places + Maps links for Care Team hospital cards.
 * Photos need GOOGLE_MAPS_API_KEY (Places + Street View). Links work without a key.
 */

export type GooglePlaceMedia = {
  mapsUrl: string;
  googleUrl: string;
  rating: number | null;
  photoRef: string | null;
  placeId: string | null;
};

const cache = new Map<string, { at: number; value: GooglePlaceMedia }>();
const TTL_MS = 12 * 60 * 60 * 1000;

function mapsKey() {
  return (process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_PLACES_API_KEY || "").trim();
}

export function googleMapsListingUrl(opts: {
  lat?: number | null;
  lng?: number | null;
  name?: string;
  area?: string;
}) {
  if (opts.lat != null && opts.lng != null && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)) {
    const q = encodeURIComponent([opts.name, opts.area].filter(Boolean).join(" ") || `${opts.lat},${opts.lng}`);
    return `https://www.google.com/maps/search/?api=1&query=${q}&query_place_id=`;
  }
  const q = [opts.name, opts.area].filter(Boolean).join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q || "hospital India")}`;
}

export function googleWebSearchUrl(name: string, area?: string) {
  const q = [name, area, "hospital"].filter(Boolean).join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

function cacheKey(name: string, city: string, lat?: number | null, lng?: number | null) {
  return `${name.toLowerCase()}|${city.toLowerCase()}|${lat ?? ""}|${lng ?? ""}`;
}

function baseMedia(opts: { name: string; city: string; state?: string; lat?: number | null; lng?: number | null }): GooglePlaceMedia {
  const area = [opts.city, opts.state].filter(Boolean).join(", ");
  const mapsUrl =
    opts.lat != null && opts.lng != null && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)
      ? `https://www.google.com/maps/search/?api=1&query=${opts.lat},${opts.lng}`
      : googleMapsListingUrl({ name: opts.name, area });
  return {
    mapsUrl,
    googleUrl: googleWebSearchUrl(opts.name, area),
    rating: null,
    photoRef: null,
    placeId: null,
  };
}

export async function lookupGooglePlace(opts: {
  name: string;
  city: string;
  state?: string;
  lat?: number | null;
  lng?: number | null;
}): Promise<GooglePlaceMedia> {
  const key = cacheKey(opts.name, opts.city, opts.lat, opts.lng);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const fallback = baseMedia(opts);
  const apiKey = mapsKey();
  if (!apiKey) {
    cache.set(key, { at: Date.now(), value: fallback });
    return fallback;
  }

  try {
    const input = encodeURIComponent(`${opts.name} ${opts.city} hospital`);
    const loc =
      opts.lat != null && opts.lng != null
        ? `&locationbias=point:${opts.lat},${opts.lng}`
        : "";
    const url =
      `https://maps.googleapis.com/maps/api/place/findplacefromtext/json` +
      `?input=${input}&inputtype=textquery` +
      `&fields=place_id,photos,rating,url,geometry,name` +
      `${loc}&key=${apiKey}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const data = (await res.json()) as {
      status?: string;
      candidates?: Array<{
        place_id?: string;
        rating?: number;
        url?: string;
        photos?: Array<{ photo_reference?: string }>;
      }>;
    };
    const c = data.candidates?.[0];
    const value: GooglePlaceMedia = {
      mapsUrl: c?.url || fallback.mapsUrl,
      googleUrl: fallback.googleUrl,
      rating: typeof c?.rating === "number" ? c.rating : null,
      photoRef: c?.photos?.[0]?.photo_reference || null,
      placeId: c?.place_id || null,
    };
    if (c?.place_id) {
      value.mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(opts.name)}&query_place_id=${c.place_id}`;
    }
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    cache.set(key, { at: Date.now(), value: fallback });
    return fallback;
  }
}

export async function fetchGooglePlacePhoto(opts: {
  name: string;
  city: string;
  state?: string;
  lat?: number | null;
  lng?: number | null;
}): Promise<{ body: Buffer; contentType: string } | null> {
  const apiKey = mapsKey();
  if (!apiKey) return null;
  const place = await lookupGooglePlace(opts);
  if (place.photoRef) {
    const photoUrl =
      `https://maps.googleapis.com/maps/api/place/photo?maxwidth=800` +
      `&photo_reference=${encodeURIComponent(place.photoRef)}&key=${apiKey}`;
    const res = await fetch(photoUrl, { redirect: "follow", signal: AbortSignal.timeout(12000) });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      const contentType = res.headers.get("content-type") || "image/jpeg";
      if (buf.length > 80) return { body: buf, contentType };
    }
  }
  if (opts.lat != null && opts.lng != null) {
    const sv =
      `https://maps.googleapis.com/maps/api/streetview?size=800x420` +
      `&location=${opts.lat},${opts.lng}&fov=80&key=${apiKey}`;
    const res = await fetch(sv, { signal: AbortSignal.timeout(12000) });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      const contentType = res.headers.get("content-type") || "image/jpeg";
      if (buf.length > 80) return { body: buf, contentType };
    }
  }
  return null;
}

export async function attachGoogleMedia<T extends {
  hospital: string;
  city: string;
  state: string;
  lat: number | null;
  lng: number | null;
}>(rows: T[]): Promise<Array<T & GooglePlaceMedia>> {
  return Promise.all(
    rows.map(async (row) => {
      const g = await lookupGooglePlace({
        name: row.hospital,
        city: row.city,
        state: row.state,
        lat: row.lat,
        lng: row.lng,
      });
      return { ...row, ...g };
    })
  );
}
