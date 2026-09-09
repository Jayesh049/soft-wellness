"use client";

import { CalmLoader, CalmInlineLoader } from "./CalmLoader";

export { CalmLoader, CalmInlineLoader, type CalmLoaderProps } from "./CalmLoader";
export { CalmLoader as LeafLoader } from "./CalmLoader";

/** @deprecated Artwork paths kept for WelcomeSplash; loader UI is Still Water. */
export const WELCOME_IMAGE = "/welcome/dr-jungle-1.png";
export const LOADER_IMAGE = "/welcome/dr-jungle-2.png";

/**
 * Universal themed loader — Still Water for every loading state.
 * `image` is accepted for backward compatibility and ignored.
 */
export function Loader({
  label = "Working…",
  sub,
  overlay = false,
  image: _image,
}: {
  label?: string;
  sub?: string;
  overlay?: boolean;
  image?: string;
}) {
  return <CalmLoader label={label} sub={sub} overlay={overlay} />;
}

/**
 * Compact inline loader — Still Water ripples (replaces old spin ring).
 */
export function InlineLoader({ label }: { label?: string }) {
  return <CalmInlineLoader label={label} />;
}
