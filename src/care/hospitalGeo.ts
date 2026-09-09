/** Stable hospital / city coordinates so organ cards can pin on the map. */

const CITY_GEO: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  "new delhi": { lat: 28.6139, lng: 77.209 },
  delhi: { lat: 28.6139, lng: 77.209 },
  gurugram: { lat: 28.4595, lng: 77.0266 },
  gurgaon: { lat: 28.4595, lng: 77.0266 },
  noida: { lat: 28.5355, lng: 77.391 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  pune: { lat: 18.5204, lng: 73.8567 },
  kolkata: { lat: 22.5726, lng: 88.3639 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  lucknow: { lat: 26.8467, lng: 80.9462 },
  jaipur: { lat: 26.9124, lng: 75.7873 },
  ahmedabad: { lat: 23.0225, lng: 72.5714 },
  kochi: { lat: 9.9312, lng: 76.2673 },
  vellore: { lat: 12.9165, lng: 79.1325 },
};

const HOSPITAL_GEO: Record<string, { lat: number; lng: number }> = {
  "narayana health city|bengaluru": { lat: 12.8012, lng: 77.6958 },
  "manipal hospitals|bengaluru": { lat: 12.958, lng: 77.649 },
  "fortis hospital bannerghatta road|bengaluru": { lat: 12.8894, lng: 77.5972 },
  "apollo hospitals bannerghatta|bengaluru": { lat: 12.8906, lng: 77.6001 },
  "sakra world hospital|bengaluru": { lat: 12.9324, lng: 77.6851 },
  "st johns medical college hospital|bengaluru": { lat: 12.9294, lng: 77.6204 },
  "manipal hospitals whitefield|bengaluru": { lat: 12.9698, lng: 77.7499 },
  "jayadeva institute of cardiovascular sciences|bengaluru": { lat: 12.926, lng: 77.599 },
  "ms ramaiah medical college|bengaluru": { lat: 13.0306, lng: 77.564 },
  "indraprastha apollo hospital|new delhi": { lat: 28.541, lng: 77.283 },
  "max super speciality hospital|new delhi": { lat: 28.567, lng: 77.237 },
  "aiims|new delhi": { lat: 28.5672, lng: 77.21 },
  "fortis memorial research institute|gurugram": { lat: 28.457, lng: 77.072 },
  "medanta the medicity|gurugram": { lat: 28.439, lng: 77.041 },
  "max super speciality hospital noida|noida": { lat: 28.574, lng: 77.322 },
  "fortis hospital noida|noida": { lat: 28.57, lng: 77.325 },
  "kailash hospital heart institute|noida": { lat: 28.568, lng: 77.327 },
  "gb pant hospital|new delhi": { lat: 28.6426, lng: 77.2339 },
  "g b pant hospital|new delhi": { lat: 28.6426, lng: 77.2339 },
  "fortis escorts heart institute|new delhi": { lat: 28.561, lng: 77.272 },
};

function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/\b(hospital|hospitals|clinic|centre|center|super|speciality|specialty|pvt|ltd|the|and|&|road)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function coordsFor(hospital: string, city: string): { lat: number; lng: number } {
  const key = `${norm(hospital)}|${norm(city)}`;
  if (HOSPITAL_GEO[key]) return HOSPITAL_GEO[key]!;
  const cityGeo = CITY_GEO[norm(city)];
  if (cityGeo) {
    const h = hash(hospital);
    return {
      lat: cityGeo.lat + (((h % 70) - 35) * 0.0012),
      lng: cityGeo.lng + ((((h >> 8) % 70) - 35) * 0.0012),
    };
  }
  return { lat: 20.5937, lng: 78.9629 };
}
