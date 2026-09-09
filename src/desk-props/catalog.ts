/** Seed recipes + public files for clinic-desk pens, plants, and leaves. */

export type DeskPropKind = "pen" | "plant" | "leaf";

export type DeskPropSeed = {
  kind: DeskPropKind;
  slug: string;
  name: string;
  prompt: string;
  styleNotes: string;
  src: string;
};

const STYLE =
  "Soft Wellness clinic desk: cream, sage, walnut, antique brass. Isolated cutout, fully transparent background, no white box, no text.";

export const DESK_PROP_SEEDS: DeskPropSeed[] = [
  {
    kind: "pen",
    slug: "pen-walnut",
    name: "Walnut fountain pen",
    prompt: `Isolated walnut fountain pen lying horizontally, gold brass nib and rings. ${STYLE}`,
    styleNotes: "Walnut barrel, brass hardware",
    src: "/clinic-desk/generated/pen-walnut.png",
  },
  {
    kind: "pen",
    slug: "pen-maple",
    name: "Maple fountain pen",
    prompt: `Isolated honey-maple fountain pen lying horizontally, antique brass clip and nib. ${STYLE}`,
    styleNotes: "Light maple, antique brass",
    src: "/clinic-desk/generated/pen-maple.png",
  },
  {
    kind: "pen",
    slug: "pen-ebony",
    name: "Ebony fountain pen",
    prompt: `Isolated dark ebony fountain pen lying horizontally, muted gold rings and nib. ${STYLE}`,
    styleNotes: "Near-black wood, muted gold",
    src: "/clinic-desk/generated/pen-ebony.png",
  },
  {
    kind: "pen",
    slug: "pen-brass",
    name: "Brass fountain pen",
    prompt: `Isolated brass-heavy fountain pen with a small walnut grip, gold nib, lying horizontally. ${STYLE}`,
    styleNotes: "Brass body, walnut grip",
    src: "/clinic-desk/generated/pen-brass.png",
  },
  {
    kind: "pen",
    slug: "pen-sage",
    name: "Sage wood pen",
    prompt: `Isolated sage-olive wood fountain pen lying horizontally, small brass bands. ${STYLE}`,
    styleNotes: "Sage-olive barrel",
    src: "/clinic-desk/generated/pen-sage.png",
  },
  {
    kind: "pen",
    slug: "pen-cream",
    name: "Cream fountain pen",
    prompt: `Isolated cream-and-walnut fountain pen lying horizontally, antique brass nib. ${STYLE}`,
    styleNotes: "Ivory cream barrel, walnut ends",
    src: "/clinic-desk/generated/pen-cream.png",
  },
  {
    kind: "pen",
    slug: "pen-fallback",
    name: "Ink-line fountain pen",
    prompt: `Minimal wood-and-brass fountain pen SVG cutout. ${STYLE}`,
    styleNotes: "Vector fallback",
    src: "/clinic-desk/pen.svg",
  },
  {
    kind: "plant",
    slug: "plant-cream-pot",
    name: "Cream pot plant",
    prompt: `Isolated small leafy houseplant in a cream ceramic pot. ${STYLE}`,
    styleNotes: "Cream pot, lush green",
    src: "/clinic-desk/generated/plant-cream-pot.png",
  },
  {
    kind: "plant",
    slug: "plant-eucalyptus",
    name: "Eucalyptus pot",
    prompt: `Isolated small eucalyptus plant in a cream ceramic pot, silvery sage leaves. ${STYLE}`,
    styleNotes: "Eucalyptus, cream pot",
    src: "/clinic-desk/generated/plant-eucalyptus.png",
  },
  {
    kind: "plant",
    slug: "plant-fern",
    name: "Fern pot",
    prompt: `Isolated small fern in a warm beige ceramic pot. ${STYLE}`,
    styleNotes: "Fern fronds, beige pot",
    src: "/clinic-desk/generated/plant-fern.png",
  },
  {
    kind: "plant",
    slug: "plant-olive",
    name: "Olive pot",
    prompt: `Isolated tiny olive or bay plant in an off-white ceramic pot. ${STYLE}`,
    styleNotes: "Olive leaves, off-white pot",
    src: "/clinic-desk/generated/plant-olive.png",
  },
  {
    kind: "plant",
    slug: "plant-fallback",
    name: "Desk plant photo",
    prompt: `Small potted plant cutout for a clinic desk. ${STYLE}`,
    styleNotes: "Photo fallback",
    src: "/clinic-desk/plant-photo.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-01",
    name: "Nameplate sprig",
    prompt: `Isolated delicate botanical sprig, thin stem, oval sage leaves, line-art plus watercolor. ${STYLE}`,
    styleNotes: "Nameplate accent",
    src: "/clinic-desk/generated/leaf-sprig-01.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-02",
    name: "Eucalyptus sprig",
    prompt: `Isolated eucalyptus sprig, rounded sage leaves, line-art plus watercolor. ${STYLE}`,
    styleNotes: "Eucalyptus sprig",
    src: "/clinic-desk/generated/leaf-sprig-02.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-03",
    name: "Olive sprig",
    prompt: `Isolated tiny olive-branch sprig, charcoal line-art with sage wash. ${STYLE}`,
    styleNotes: "Olive branch",
    src: "/clinic-desk/generated/leaf-sprig-03.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-04",
    name: "Fern frond",
    prompt: `Isolated single fern frond, sage leaflets, botanical line drawing. ${STYLE}`,
    styleNotes: "Fern frond",
    src: "/clinic-desk/generated/leaf-sprig-04.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-05",
    name: "Herb sprig",
    prompt: `Isolated rosemary or thyme sprig, needle-like sage leaves. ${STYLE}`,
    styleNotes: "Herb sprig",
    src: "/clinic-desk/generated/leaf-sprig-05.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-06",
    name: "Paired leaf mark",
    prompt: `Isolated two-leaf botanical mark, paired oval leaves on a short stem. ${STYLE}`,
    styleNotes: "Conversation-card mark",
    src: "/clinic-desk/generated/leaf-sprig-06.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-07",
    name: "Willow sprig",
    prompt: `Isolated willow or bamboo leaf sprig, long slender leaves. ${STYLE}`,
    styleNotes: "Willow sprig",
    src: "/clinic-desk/generated/leaf-sprig-07.png",
  },
  {
    kind: "leaf",
    slug: "leaf-sprig-08",
    name: "Round eucalyptus pair",
    prompt: `Isolated pair of round eucalyptus leaves on a short stem. ${STYLE}`,
    styleNotes: "Round pair",
    src: "/clinic-desk/generated/leaf-sprig-08.png",
  },
  {
    kind: "leaf",
    slug: "leaf-fallback-sprig",
    name: "Ink sprig",
    prompt: `Minimal botanical sprig SVG. ${STYLE}`,
    styleNotes: "Vector fallback",
    src: "/clinic-desk/leaf-sprig.svg",
  },
  {
    kind: "leaf",
    slug: "leaf-fallback-mark",
    name: "Ink leaf mark",
    prompt: `Minimal leaf-mark SVG for a conversation card. ${STYLE}`,
    styleNotes: "Vector card mark",
    src: "/clinic-desk/leaf-mark.svg",
  },
];

export const FALLBACK_DESK_SCENE = {
  penSrc: "/clinic-desk/pen.svg",
  plantSrc: "/clinic-desk/plant-photo.png",
  leafSrc: "/clinic-desk/leaf-sprig.svg",
  nameplateLeafSrc: "/clinic-desk/leaf-sprig.svg",
  leafOrder: [
    "/clinic-desk/leaf-mark.svg",
    "/clinic-desk/generated/leaf-sprig-06.png",
    "/clinic-desk/generated/leaf-sprig-03.png",
  ],
};
