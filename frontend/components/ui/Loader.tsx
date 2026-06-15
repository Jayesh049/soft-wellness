"use client";

import { useState } from "react";

/** Default Dr. Jungle artwork (place files in frontend/public/welcome/). */
export const WELCOME_IMAGE = "/welcome/dr-jungle-1.png";
export const LOADER_IMAGE = "/welcome/dr-jungle-2.png";

/**
 * Universal themed loader — one component for every loading state.
 * Shows the Dr. Jungle doctor inside a spinning ring; falls back to an emoji
 * if the image isn't present. Pass `overlay` for a full-screen blocking loader.
 */
export function Loader({
  label = "Working…",
  sub,
  overlay = false,
  image = LOADER_IMAGE
}: {
  label?: string;
  sub?: string;
  overlay?: boolean;
  image?: string;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <div
      className={`dr-loader${overlay ? " dr-loader-overlay" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="dr-loader-ring">
        {broken ? (
          <span className="dr-loader-mark" aria-hidden>
            🩺
          </span>
        ) : (
          <img
            className="dr-loader-mark"
            src={image}
            alt=""
            aria-hidden
            onError={() => setBroken(true)}
          />
        )}
      </div>
      <div className="dr-loader-label">{label}</div>
      {sub ? <div className="dr-loader-sub">{sub}</div> : null}
    </div>
  );
}

/**
 * Compact inline loader — drop-in replacement for the old `<span className="spin" />`.
 * Renders a small themed ring with an optional label.
 */
export function InlineLoader({ label }: { label?: string }) {
  return (
    <span className="dr-inline" role="status" aria-live="polite">
      <span className="dr-inline-ring" aria-hidden />
      {label ? <span>{label}</span> : null}
    </span>
  );
}
