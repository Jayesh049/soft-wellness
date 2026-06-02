/** Layout for reference-style body diagram (viewBox 0 0 600 520). */

export type OrganCalloutLayout = {
  slug: string;
  label: string;
  /** Callout circle center */
  cx: number;
  cy: number;
  /** Anchor point on body silhouette */
  ax: number;
  ay: number;
  /** If false, shown greyed — no lab panel yet */
  supported: boolean;
};

export const BODY_VIEWBOX = { w: 600, h: 520 };

/** Body center for silhouette */
export const BODY_CENTER = { x: 300, y: 268 };

/**
 * Organ callouts arranged around the body (clockwise from top).
 * `supported` organs map to backend organReport slugs.
 */
export const ORGAN_CALLOUTS: OrganCalloutLayout[] = [
  { slug: "brain", label: "Brain", cx: 300, cy: 42, ax: 300, ay: 72, supported: false },
  { slug: "thyroid", label: "Thyroid", cx: 480, cy: 88, ax: 318, ay: 98, supported: true },
  { slug: "lungs", label: "Lungs", cx: 88, cy: 130, ax: 268, ay: 155, supported: true },
  { slug: "heart", label: "Heart", cx: 512, cy: 155, ax: 308, ay: 168, supported: true },
  { slug: "liver", label: "Liver", cx: 72, cy: 210, ax: 278, ay: 200, supported: true },
  { slug: "pancreas", label: "Pancreas", cx: 528, cy: 228, ax: 305, ay: 218, supported: true },
  { slug: "stomach", label: "Stomach", cx: 300, cy: 248, ax: 300, ay: 210, supported: false },
  { slug: "kidney", label: "Kidneys", cx: 88, cy: 280, ax: 292, ay: 248, supported: true },
  { slug: "intestines", label: "Intestines", cx: 512, cy: 295, ax: 300, ay: 265, supported: false },
  { slug: "blood", label: "Blood", cx: 300, cy: 318, ax: 300, ay: 280, supported: true },
  { slug: "bladder", label: "Bladder", cx: 72, cy: 360, ax: 300, ay: 310, supported: false },
  { slug: "bone", label: "Bones", cx: 528, cy: 380, ax: 300, ay: 340, supported: true }
];

/** Returns organ slug for navigation, or null if unsupported / decorative only */
export function resolveOrganSlug(slug: string): string | null {
  const callout = ORGAN_CALLOUTS.find((c) => c.slug === slug);
  if (!callout?.supported) return null;
  return slug;
}
