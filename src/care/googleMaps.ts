export function googleMapsSearchUrl(opts: {
  lat?: number | null;
  lng?: number | null;
  name?: string;
  area?: string;
}) {
  if (opts.lat != null && opts.lng != null && Number.isFinite(opts.lat) && Number.isFinite(opts.lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${opts.lat},${opts.lng}`;
  }
  const q = [opts.name, opts.area].filter(Boolean).join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q || "hospital India")}`;
}
