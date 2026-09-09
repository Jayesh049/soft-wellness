/**
 * Resolve hospital card art: curated brand marks → local photos → Google Places.
 * Brand marks match Atlas Focus mock (Apollo / AIIMS / Fortis style tiles).
 */

export type HospitalImageHit = {
  /** Local curated photo or logo path under /public */
  src: string | null;
  /** Short brand key for CSS / fallback tile */
  brand: string;
  /** Initials or short mark when no image */
  mark: string;
};

const BRAND_RULES: Array<{ re: RegExp; brand: string; mark: string; logo: string }> = [
  { re: /\baiims\b/i, brand: "aiims", mark: "AI", logo: "/soft-wellness/care-team/hospitals/logo-aiims.svg" },
  { re: /\bapollo\b/i, brand: "apollo", mark: "AP", logo: "/soft-wellness/care-team/hospitals/logo-apollo.svg" },
  { re: /\bfortis\b/i, brand: "fortis", mark: "FO", logo: "/soft-wellness/care-team/hospitals/logo-fortis.svg" },
  { re: /\bmax\b/i, brand: "max", mark: "MX", logo: "/soft-wellness/care-team/hospitals/logo-max.svg" },
  { re: /\bmedanta\b/i, brand: "medanta", mark: "ME", logo: "/soft-wellness/care-team/hospitals/logo-medanta.svg" },
  { re: /\bmanipal\b/i, brand: "manipal", mark: "MA", logo: "/soft-wellness/care-team/hospitals/logo-manipal.svg" },
  { re: /\bnarayana\b/i, brand: "narayana", mark: "NH", logo: "/soft-wellness/care-team/hospitals/logo-narayana.svg" },
  { re: /\bcmc\b|\bchristian medical\b/i, brand: "cmc", mark: "CM", logo: "/soft-wellness/care-team/hospitals/logo-cmc.svg" },
  { re: /\bsafdarjung\b/i, brand: "safdarjung", mark: "SJ", logo: "/soft-wellness/care-team/hospitals/logo-govt.svg" },
  { re: /\bram manohar\b|\brml\b/i, brand: "rml", mark: "RM", logo: "/soft-wellness/care-team/hospitals/logo-govt.svg" },
];

/** Optional per-hospital photo overrides (downloaded / curated under public). */
const PHOTO_BY_KEY: Record<string, string> = {
  "aiims new delhi|new delhi": "/soft-wellness/care-team/hospitals/photo-aiims-delhi.jpg",
  "indraprastha apollo hospital|new delhi": "/soft-wellness/care-team/hospitals/photo-apollo-delhi.jpg",
  "fortis escorts heart institute|new delhi": "/soft-wellness/care-team/hospitals/photo-fortis-escorts.jpg",
  "max super speciality hospital saket|new delhi": "/soft-wellness/care-team/hospitals/photo-max-saket.jpg",
  "max super speciality hospital noida|noida": "/soft-wellness/care-team/hospitals/photo-max-noida.jpg",
  "fortis hospital noida|noida": "/soft-wellness/care-team/hospitals/photo-fortis-noida.jpg",
  "fortis memorial research institute|gurugram": "/soft-wellness/care-team/hospitals/photo-fortis-gurgaon.jpg",
  "medanta - the medicity|gurugram": "/soft-wellness/care-team/hospitals/photo-medanta.jpg",
};

function keyOf(name: string, city: string) {
  return `${name.trim().toLowerCase()}|${city.trim().toLowerCase()}`;
}

export function resolveHospitalImage(name: string, city = ""): HospitalImageHit {
  const photo = PHOTO_BY_KEY[keyOf(name, city)];
  for (const rule of BRAND_RULES) {
    if (rule.re.test(name)) {
      return {
        src: photo || rule.logo,
        brand: rule.brand,
        mark: rule.mark,
      };
    }
  }
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return {
    src: photo || null,
    brand: "generic",
    mark: initials || "H",
  };
}
