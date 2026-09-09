"use client";

import { useMemo } from "react";

const EUCALYPTUS_SRC = "/soft-wellness/billing-scene/fallback/leaf-eucalyptus.png";

export type BillingLeafTransform = {
  seed: string;
  rotation: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  flip: boolean;
};

function hashSeed(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number) {
  return function next() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded placement for the photorealistic eucalyptus cutout — unique every visit. */
export function generateBillingLeafTransform(seed: string): BillingLeafTransform {
  const rng = mulberry32(hashSeed(seed || "leaf"));
  return {
    seed,
    rotation: -18 + rng() * 12, // ~-18° … -6°
    scale: 0.94 + rng() * 0.1, // ~0.94 … 1.04
    offsetX: -4 + rng() * 10, // keep within desk padding — avoids page scrollbar
    offsetY: -4 + rng() * 8,
    flip: rng() > 0.88,
  };
}

export function newBillingLeafSeed() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function GeneratedBillingLeaf({ seed }: { seed: string }) {
  const xform = useMemo(() => generateBillingLeafTransform(seed), [seed]);
  const flipScale = xform.flip ? -xform.scale : xform.scale;

  return (
    <img
      className="sw-bill-prop leaf"
      src={EUCALYPTUS_SRC}
      alt=""
      aria-hidden
      draggable={false}
      style={{
        transform: `translate(${xform.offsetX}px, ${xform.offsetY}px) rotate(${xform.rotation}deg) scale(${flipScale}, ${xform.scale})`,
      }}
    />
  );
}
