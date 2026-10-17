import type { CSSProperties } from "react";

/** Inline CSS custom properties (orb size and colour, stagger index, delays) typed for React. */
export function cssVars(vars: Record<`--${string}`, string | number>): CSSProperties {
  return vars as CSSProperties;
}
