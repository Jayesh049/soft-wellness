export function googleMapsSearchUrl(opts: {
  lat?: number | null;
  lng?: number | null;
  name?: string;
  area?: string;
  placeId?: string | null;
}) {
  if (opts.placeId) {
    const q = encodeURIComponent([opts.name, opts.area].filter(Boolean).join(" ") || "hospital");
    return `https://www.google.com/maps/search/?api=1&query=${q}&query_place_id=${encodeURIComponent(opts.placeId)}`;
  }
  if (opts.lat != null && opts.lng != null && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${opts.lat},${opts.lng}`;
  }
  const q = [opts.name, opts.area].filter(Boolean).join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q || "hospital India")}`;
}

export function googleWebSearchUrl(name: string, area?: string) {
  return `https://www.google.com/search?q=${encodeURIComponent([name, area].filter(Boolean).join(" "))}`;
}

export function googleMapsEmbedUrl(opts: { lat: number; lng: number; name?: string }) {
  const q = encodeURIComponent(opts.name ? `${opts.name} @${opts.lat},${opts.lng}` : `${opts.lat},${opts.lng}`);
  return `https://maps.google.com/maps?q=${q}&z=16&output=embed`;
}
