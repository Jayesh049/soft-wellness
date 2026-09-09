"use client";

/**
 * Global calm loader — Still Water (Willow).
 * Soft ripples expand from a quiet center. Use for boot, routes, and panels.
 *
 * Modes:
 * - default: in-page block
 * - overlay: full-screen (portaled to document.body)
 * - compact: smaller in-panel beat
 */
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";

const BRAND = "Willow";
const DEFAULT_TAGLINE = "settle";

function StillWaterRipples() {
  return (
    <div className="calm-loader__ripples" aria-hidden>
      <span className="calm-loader__ripple" />
      <span className="calm-loader__ripple" />
      <span className="calm-loader__ripple" />
      <span className="calm-loader__ripple" />
      <div className="calm-loader__drop">
        <svg viewBox="0 0 40 40" fill="none">
          <path
            d="M20 6c2.2 6.4 9 11 9 18a9 9 0 1 1-18 0c0-7 6.8-11.6 9-18z"
            fill="#8DAA78"
            opacity="0.9"
          />
        </svg>
      </div>
    </div>
  );
}

function isGenericLabel(value: string) {
  const v = value.trim().toLowerCase();
  return (
    !v ||
    v === "loading…" ||
    v === "loading..." ||
    v === "loading" ||
    v === "working…" ||
    v === "working..." ||
    v === BRAND.toLowerCase()
  );
}

function isBrandTagline(value: string) {
  const v = value.trim().toLowerCase();
  return v === DEFAULT_TAGLINE || v === "soft wellness";
}

export type CalmLoaderProps = {
  /** Accessible status + optional quiet status line under the tagline. */
  label?: string;
  /** Kept for call-site compatibility; Still Water always shows "settle". */
  sub?: string;
  overlay?: boolean;
  compact?: boolean;
};

export function CalmLoader({
  label = "Loading…",
  sub,
  overlay = false,
  compact = false,
}: CalmLoaderProps) {
  const [portalReady, setPortalReady] = useState(false);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  const status = !isGenericLabel(label)
    ? label.trim()
    : sub && !isBrandTagline(sub)
      ? sub.trim()
      : null;

  const node = (
    <div
      className={`calm-loader${overlay ? " calm-loader--overlay" : ""}${compact ? " calm-loader--compact" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <StillWaterRipples />
      <div className="calm-loader__wordmark">
        <div className="calm-loader__name">{BRAND}</div>
        <div className="calm-loader__tagline">{DEFAULT_TAGLINE}</div>
        {status ? <div className="calm-loader__status">{status}</div> : null}
      </div>
    </div>
  );

  if (overlay && portalReady && typeof document !== "undefined") {
    return createPortal(node, document.body);
  }

  return node;
}

/** Compact inline Still Water — drop-in for button / list spinners. */
export function CalmInlineLoader({ label }: { label?: string }) {
  return (
    <span className="calm-inline" role="status" aria-live="polite" aria-label={label || "Loading"}>
      <span className="calm-inline__ripples" aria-hidden>
        <span className="calm-inline__ripple" />
        <span className="calm-inline__ripple" />
        <span className="calm-inline__drop" />
      </span>
      {label ? <span>{label}</span> : null}
    </span>
  );
}
