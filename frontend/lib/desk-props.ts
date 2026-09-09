/** Client fallbacks when /desk-props/daily is unavailable. */

export type DeskSceneSlot = {
  id: string | null;
  src: string;
  name: string;
  kind: "pen" | "plant" | "leaf";
};

export type DailyDeskScenePayload = {
  dayKey: string;
  pen: DeskSceneSlot;
  plant: DeskSceneSlot;
  leaf: DeskSceneSlot;
  nameplateLeaf: DeskSceneSlot;
  leafOrder: string[];
  generated: boolean;
  source: "catalog" | "generated" | "fallback";
};

export const FALLBACK_DESK_SCENE: DailyDeskScenePayload = {
  dayKey: "",
  pen: { id: null, src: "/clinic-desk/pen.svg", name: "Ink-line fountain pen", kind: "pen" },
  plant: { id: null, src: "/clinic-desk/plant-photo.png", name: "Desk plant photo", kind: "plant" },
  leaf: { id: null, src: "/clinic-desk/leaf-sprig.svg", name: "Ink sprig", kind: "leaf" },
  nameplateLeaf: { id: null, src: "/clinic-desk/leaf-sprig.svg", name: "Ink sprig", kind: "leaf" },
  leafOrder: [
    "/clinic-desk/generated/leaf-sprig-06.png",
    "/clinic-desk/generated/leaf-sprig-03.png",
    "/clinic-desk/generated/leaf-sprig-08.png",
  ],
  generated: false,
  source: "fallback",
};

const PEN_CATALOG = [
  "/clinic-desk/generated/pen-walnut.png",
  "/clinic-desk/generated/pen-maple.png",
  "/clinic-desk/generated/pen-ebony.png",
  "/clinic-desk/generated/pen-brass.png",
  "/clinic-desk/generated/pen-sage.png",
  "/clinic-desk/generated/pen-cream.png",
];

const PLANT_CATALOG = [
  "/clinic-desk/generated/plant-cream-pot.png",
  "/clinic-desk/generated/plant-eucalyptus.png",
  "/clinic-desk/generated/plant-fern.png",
  "/clinic-desk/generated/plant-olive.png",
];

const LEAF_CATALOG = [
  "/clinic-desk/generated/leaf-sprig-01.png",
  "/clinic-desk/generated/leaf-sprig-02.png",
  "/clinic-desk/generated/leaf-sprig-03.png",
  "/clinic-desk/generated/leaf-sprig-04.png",
  "/clinic-desk/generated/leaf-sprig-05.png",
  "/clinic-desk/generated/leaf-sprig-06.png",
  "/clinic-desk/generated/leaf-sprig-07.png",
  "/clinic-desk/generated/leaf-sprig-08.png",
];

function dayKeyLocal(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function hashSeed(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function localDailyDeskScene(now = new Date()): DailyDeskScenePayload {
  const dayKey = dayKeyLocal(now);
  const n = hashSeed(dayKey);
  const penSrc = PEN_CATALOG[n % PEN_CATALOG.length]!;
  const plantSrc = PLANT_CATALOG[(n >>> 3) % PLANT_CATALOG.length]!;
  const leafA = LEAF_CATALOG[(n >>> 6) % LEAF_CATALOG.length]!;
  const leafB = LEAF_CATALOG[(n >>> 9) % LEAF_CATALOG.length]!;
  return {
    dayKey,
    pen: { id: null, src: penSrc, name: "Today's pen", kind: "pen" },
    plant: { id: null, src: plantSrc, name: "Today's plant", kind: "plant" },
    leaf: { id: null, src: leafA, name: "Today's leaf", kind: "leaf" },
    nameplateLeaf: { id: null, src: leafB, name: "Nameplate leaf", kind: "leaf" },
    leafOrder: LEAF_CATALOG.map((_, i) => LEAF_CATALOG[(n + i) % LEAF_CATALOG.length]!),
    generated: false,
    source: "fallback",
  };
}
