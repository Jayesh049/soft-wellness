import { dayOfYear } from "./daily-quotes";
import floraManifest from "./care-team-flora.json";

/** Curated watercolor sprigs — shuffled by hospital + calendar day. */
export const LEAVES = [
  "/soft-wellness/care-team/leaves/leaf-01.png",
  "/soft-wellness/care-team/leaves/leaf-02.png",
  "/soft-wellness/care-team/leaves/leaf-03.png",
  "/soft-wellness/care-team/leaves/leaf-04.png",
  "/soft-wellness/care-team/leaves/leaf-05.png",
  "/soft-wellness/care-team/leaves/leaf-06.png",
  "/soft-wellness/care-team/leaves/leaf-07.png",
] as const;

/** Leaves + flowers. New PNGs in flora/ are picked up after `npm run assets:care-team-flora`. */
export const FLORA: string[] =
  Array.isArray(floraManifest.files) && floraManifest.files.length ? floraManifest.files : [...LEAVES];

export const SIGNS = [
  "/soft-wellness/care-team/signs/sign-01.png",
  "/soft-wellness/care-team/signs/sign-02.png",
  "/soft-wellness/care-team/signs/sign-03.png",
  "/soft-wellness/care-team/signs/sign-04.png",
  "/soft-wellness/care-team/signs/sign-05.png",
] as const;

export const ORGAN_ICONS: Record<string, string> = {
  liver: "/soft-wellness/care-team/organs/liver.svg",
  diabetes: "/soft-wellness/care-team/organs/diabetes.svg",
  heart: "/soft-wellness/care-team/organs/heart.svg",
  kidney: "/soft-wellness/care-team/organs/kidney.svg",
  thyroid: "/soft-wellness/care-team/organs/thyroid.svg",
  lungs: "/soft-wellness/care-team/organs/lungs.svg",
  brain: "/soft-wellness/care-team/organs/brain.svg",
  bone: "/soft-wellness/care-team/organs/bone.svg",
  pancreas: "/soft-wellness/care-team/organs/pancreas.svg",
  reproductive: "/soft-wellness/care-team/organs/reproductive.svg",
  blood: "/soft-wellness/care-team/organs/blood.svg",
  immune: "/soft-wellness/care-team/organs/immune.svg",
};

export const ORGAN_SPECIALTY: Record<string, string> = {
  liver: "Gastroenterology",
  diabetes: "Endocrinology",
  heart: "Cardiology",
  kidney: "Nephrology",
  thyroid: "Endocrinology",
  reproductive: "Urology",
  lungs: "Pulmonology",
  brain: "Neurology",
  bone: "Orthopedics",
  pancreas: "Endocrinology",
  blood: "Hematology",
  immune: "Immunology",
};

export function specialtyForOrgan(organKey: string): string {
  return ORGAN_SPECIALTY[organKey] || "Specialty care";
}

function fnv1a(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function careTeamArtSeed(hospitalId: string, now = new Date()): number {
  return fnv1a(`${dayOfYear(now)}::${hospitalId}`);
}

export function leafForHospital(hospitalId: string, now = new Date()): string {
  return floraForHospital(hospitalId, 0, now).src;
}

export type FloraArt = {
  src: string;
  className: string;
  hue: number;
};

function mulberry(seed: number) {
  return (Math.imul(seed, 1664525) + 1013904223) >>> 0;
}

const FLORA_ANCHORS = ["from-right", "from-left", "from-top"] as const;

/** Stable leaf/flower by hospital name (A–Z). Same name always gets the same sprig. */
export function floraForNamesAz(names: string[]): Record<string, FloraArt> {
  const pool = FLORA.length ? FLORA : [...LEAVES];
  const unique = [...new Set(names.filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, "en", { sensitivity: "base" })
  );
  const out: Record<string, FloraArt> = {};
  unique.forEach((name, i) => {
    const seed = fnv1a(name.toLowerCase());
    out[name] = {
      src: pool[i % pool.length]!,
      className: `${FLORA_ANCHORS[seed % 3]}${seed & 4 ? " flip" : ""}`,
      hue: (seed % 25) - 12,
    };
  });
  return out;
}

export function floraForName(name: string): FloraArt {
  return floraForNamesAz([name])[name] || {
    src: (FLORA[0] || LEAVES[0])!,
    className: "from-right",
    hue: 0,
  };
}

/** Unique sprig per visible card; the set rotates every calendar day. */
export function floraForHospital(hospitalId: string, slot = 0, now = new Date()): FloraArt {
  const assigned = floraForVisible([hospitalId], now)[hospitalId];
  if (assigned) return assigned;
  const pool = FLORA.length ? FLORA : [...LEAVES];
  const seed = careTeamArtSeed(hospitalId, now);
  const src = pool[(dayOfYear(now) + slot) % pool.length]!;
  return {
    src,
    className: `${FLORA_ANCHORS[seed % 3]}${seed & 4 ? " flip" : ""}`,
    hue: (seed % 25) - 12,
  };
}

export function floraForVisible(ids: string[], now = new Date()): Record<string, FloraArt> {
  const pool = [...(FLORA.length ? FLORA : LEAVES)];
  let s = fnv1a(`flora-day-${dayOfYear(now)}`);
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    s = mulberry(s);
    const j = s % (i + 1);
    const a = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = a;
  }
  const anchors = ["from-right", "from-left", "from-top"] as const;
  const out: Record<string, FloraArt> = {};
  const unique = [...new Set(ids.filter(Boolean))];
  const used = new Set<string>();
  unique.forEach((id, i) => {
    const seed = careTeamArtSeed(id, now);
    let src = shuffled[i % shuffled.length]!;
    if (used.has(src)) {
      src = shuffled.find((s) => !used.has(s)) || src;
    }
    used.add(src);
    out[id] = {
      src,
      className: `${anchors[seed % 3]}${seed & 4 ? " flip" : ""}`,
      hue: (seed % 25) - 12,
    };
  });
  return out;
}

export function signForHospital(hospitalId: string, now = new Date()): string {
  const seed = careTeamArtSeed(hospitalId, now);
  return SIGNS[(seed >>> 8) % SIGNS.length]!;
}
