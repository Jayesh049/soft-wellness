/**
 * Local illustrated food icons — clean, consistent flat SVGs, one correct icon
 * per food. No external images, no attribution, no broken links. Every food name
 * resolves to a specific icon; anything unmapped falls back to a tidy group icon.
 *
 * Style: 48×48 viewBox, flat shapes, a shared warm/green palette so the whole
 * Nutrition surface reads as one system.
 */
import type { CSSProperties, ReactElement } from "react";
import type { FoodGroup } from "./nutrition-kb";

/* Shared palette (kept close to health-journal.css tokens). */
const C = {
  leaf: "#5f9e57",
  leafDark: "#3f7a3a",
  stem: "#7a9c4e",
  red: "#d9584f",
  redDark: "#b23f3b",
  seedRed: "#c0322e",
  purple: "#6b4a86",
  orange: "#e59a3c",
  yellow: "#e7c33f",
  brown: "#a9743e",
  brownDark: "#7d5329",
  cream: "#f4ead2",
  milk: "#f3f5f8",
  // The milk glass: a pale blue glass and a mid-grey outline, so white milk shows on the cream tile.
  milkGlass: "#dce8f2",
  milkLine: "#7d8f8c",
  white: "#ffffff",
  blue: "#5aa9d6",
  teal: "#4a9d8e",
  pink: "#e6a6a0",
  grey: "#c9d2cf"
};

type IconFn = () => ReactElement;

/* ── individual food icons ─────────────────────────────────────────────────── */
const leafyGreens: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 40c0-14-8-22-16-24 2 12 6 20 16 24z" fill={C.leaf} />
    <path d="M24 40c0-14 8-22 16-24-2 12-6 20-16 24z" fill={C.leafDark} />
    <path d="M24 40V18" stroke={C.stem} strokeWidth="2" strokeLinecap="round" />
  </svg>
);
const beetroot: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 12c3-5 8-5 10-6-1 4-4 7-8 8" fill={C.leaf} />
    <path d="M24 42c-8 0-13-6-13-13 0-6 6-11 13-11s13 5 13 11c0 7-5 13-13 13z" fill={C.purple} />
    <path d="M24 42c-4 0-7-3-8-7 3 2 6 2 8 2s5 0 8-2c-1 4-4 7-8 7z" fill={C.redDark} opacity=".5" />
  </svg>
);
const pomegranate: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 10c1-3 4-4 6-4-1 3-3 5-6 5z" fill={C.leaf} />
    <circle cx="24" cy="26" r="15" fill={C.red} />
    <circle cx="24" cy="26" r="15" fill="none" />
    <g fill={C.seedRed}>
      <circle cx="20" cy="24" r="2" /><circle cx="28" cy="24" r="2" /><circle cx="24" cy="28" r="2" />
      <circle cx="19" cy="30" r="2" /><circle cx="29" cy="30" r="2" /><circle cx="24" cy="21" r="2" />
    </g>
  </svg>
);
const dates: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <ellipse cx="19" cy="26" rx="6" ry="10" fill={C.brown} transform="rotate(-12 19 26)" />
    <ellipse cx="29" cy="28" rx="6" ry="10" fill={C.brownDark} transform="rotate(12 29 28)" />
  </svg>
);
const citrus: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <circle cx="24" cy="25" r="15" fill={C.orange} />
    <circle cx="24" cy="25" r="10" fill={C.yellow} />
    <g stroke={C.orange} strokeWidth="1.4">
      <path d="M24 15v20M14 25h20M17 18l14 14M31 18L17 32" />
    </g>
  </svg>
);
const amla: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 10c1-2 3-3 5-3-1 3-2 4-5 4z" fill={C.leafDark} />
    <circle cx="24" cy="26" r="14" fill="#a7c957" />
    <g stroke="#7a9c3e" strokeWidth="1.3"><path d="M24 12v28M13 21l22 10M35 21L13 31" /></g>
  </svg>
);
const garlic: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 10c2 4 2 6 2 8" stroke={C.stem} strokeWidth="2" fill="none" strokeLinecap="round" />
    <path d="M24 40c-7 0-11-5-11-11 0-5 4-11 11-11s11 6 11 11c0 6-4 11-11 11z" fill={C.milk} />
    <path d="M24 18v22M18 20c-2 4-2 12 0 18M30 20c2 4 2 12 0 18" stroke={C.grey} strokeWidth="1.3" fill="none" />
  </svg>
);
const ginger: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M12 30c2-6 8-6 10-10 4 2 4 8 10 8 4 6-2 12-8 12-8 0-14-4-12-10z" fill={C.cream} />
    <path d="M18 24c-2 3-3 8-2 12M28 22c2 3 3 9 1 14" stroke={C.brown} strokeWidth="1.3" fill="none" />
  </svg>
);
const turmeric: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M12 30c2-6 8-6 10-10 4 2 4 8 10 8 4 6-2 12-8 12-8 0-14-4-12-10z" fill={C.orange} />
    <path d="M18 24c-2 3-3 8-2 12M28 22c2 3 3 9 1 14" stroke={C.brownDark} strokeWidth="1.3" fill="none" />
  </svg>
);
const bitterGourd: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M18 8c0 3 1 5 3 6" stroke={C.stem} strokeWidth="2" fill="none" strokeLinecap="round" />
    <path d="M30 14c-4-2-10 0-14 8s-4 16 0 18 12-2 15-10 3-14-1-16z" fill={C.leaf} />
    <path d="M22 18l-4 4M26 20l-5 5M28 25l-5 5M24 30l-4 4" stroke={C.leafDark} strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
const jamun: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 12c1-2 3-3 5-3-1 3-3 4-5 4z" fill={C.leaf} />
    <ellipse cx="24" cy="28" rx="8" ry="11" fill={C.purple} />
    <ellipse cx="21" cy="24" rx="2" ry="3" fill={C.white} opacity=".4" />
  </svg>
);
const bottleGourd: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 8c0 3 1 4 2 5" stroke={C.stem} strokeWidth="2" fill="none" strokeLinecap="round" />
    <path d="M24 13c-3 0-5 3-5 7 0 3 1 4 1 7-2 3-4 6-4 9 0 4 4 6 8 6s8-2 8-6c0-3-2-6-4-9 0-3 1-4 1-7 0-4-2-7-5-7z" fill="#8bbf6a" />
  </svg>
);
const grainBowl: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M9 24h30c0 8-7 14-15 14S9 32 9 24z" fill={C.cream} />
    <path d="M9 24h30" stroke={C.brown} strokeWidth="2" />
    <g fill={C.brown}><circle cx="18" cy="29" r="1.4" /><circle cx="24" cy="31" r="1.4" /><circle cx="30" cy="29" r="1.4" /><circle cx="21" cy="33" r="1.4" /><circle cx="27" cy="33" r="1.4" /></g>
  </svg>
);
const oats: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <g fill={C.yellow} stroke={C.brown} strokeWidth="1">
      <ellipse cx="24" cy="12" rx="3" ry="5" /><ellipse cx="19" cy="20" rx="3" ry="5" transform="rotate(-20 19 20)" />
      <ellipse cx="29" cy="20" rx="3" ry="5" transform="rotate(20 29 20)" /><ellipse cx="24" cy="24" rx="3" ry="5" />
    </g>
    <path d="M24 30v10" stroke={C.stem} strokeWidth="2" strokeLinecap="round" />
  </svg>
);
const nuts: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M20 14c5-4 10 0 9 8s-6 12-11 10-4-14 2-18z" fill={C.brown} />
    <path d="M22 18c-2 4-2 10 1 13" stroke={C.brownDark} strokeWidth="1.4" fill="none" />
    <circle cx="31" cy="30" r="6" fill={C.cream} stroke={C.brown} />
  </svg>
);
const seeds: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <g fill={C.brown}>
      <ellipse cx="18" cy="22" rx="2.4" ry="4" transform="rotate(-25 18 22)" />
      <ellipse cx="26" cy="20" rx="2.4" ry="4" transform="rotate(20 26 20)" />
      <ellipse cx="22" cy="28" rx="2.4" ry="4" transform="rotate(-10 22 28)" />
      <ellipse cx="30" cy="28" rx="2.4" ry="4" transform="rotate(30 30 28)" />
      <ellipse cx="24" cy="34" rx="2.4" ry="4" />
    </g>
  </svg>
);
const milk: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M17 12h14l-1 6v18a4 4 0 01-4 4h-4a4 4 0 01-4-4V18z" fill={C.milkGlass} stroke={C.milkLine} strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M18.8 22h10.4v14a3.2 3.2 0 01-3.2 3.2h-4a3.2 3.2 0 01-3.2-3.2z" fill={C.white} />
  </svg>
);
const cheese: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M10 32l24-12 6 12z" fill={C.yellow} />
    <path d="M10 32h30v4H10z" fill={C.orange} />
    <g fill={C.orange}><circle cx="20" cy="29" r="1.4" /><circle cx="27" cy="27" r="1.4" /><circle cx="32" cy="31" r="1.4" /></g>
  </svg>
);
const egg: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <ellipse cx="24" cy="27" rx="12" ry="14" fill={C.white} stroke={C.grey} />
    <circle cx="24" cy="29" r="6" fill={C.yellow} />
  </svg>
);
const fish: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M8 24c6-8 20-8 26 0-6 8-20 8-26 0z" fill={C.blue} />
    <path d="M34 24l7-5v10z" fill={C.teal} />
    <circle cx="16" cy="23" r="1.6" fill={C.white} />
  </svg>
);
const mushroom: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M12 26c0-8 5-13 12-13s12 5 12 13z" fill={C.brown} />
    <path d="M20 26h8v9a4 4 0 01-8 0z" fill={C.cream} />
    <g fill={C.cream}><circle cx="19" cy="21" r="1.6" /><circle cx="28" cy="20" r="1.6" /></g>
  </svg>
);
const banana: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M14 14c2 12 10 20 22 20-2-3-2-5-2-7-8 0-16-6-18-15z" fill={C.yellow} stroke={C.brown} strokeWidth="1" />
  </svg>
);
const apple: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 14c-2-4-6-4-8-3 2 1 3 3 3 5" fill={C.leaf} />
    <path d="M24 14c4-3 12-1 12 9 0 8-5 15-8 15-2 0-2-1-4-1s-2 1-4 1c-3 0-8-7-8-15 0-10 8-12 12-9z" fill={C.red} />
  </svg>
);
const berries: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <circle cx="19" cy="26" r="7" fill={C.purple} />
    <circle cx="29" cy="24" r="7" fill="#7a4a9c" />
    <circle cx="25" cy="32" r="6" fill={C.redDark} />
  </svg>
);
const water: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M15 14h18l-2 24a3 3 0 01-3 3h-8a3 3 0 01-3-3z" fill="none" stroke={C.blue} strokeWidth="2" />
    <path d="M16 26h16l-1 12a3 3 0 01-3 3h-8a3 3 0 01-3-3z" fill={C.blue} opacity=".5" />
  </svg>
);
const tea: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M12 20h20v10a8 8 0 01-8 8h-4a8 8 0 01-8-8z" fill="#8bbf6a" />
    <path d="M32 22h4a4 4 0 010 8h-4" fill="none" stroke={C.stem} strokeWidth="2" />
    <path d="M18 14c0 2 1 3 0 4M24 13c0 2 1 3 0 4" stroke={C.grey} strokeWidth="1.5" fill="none" strokeLinecap="round" />
  </svg>
);
const honey: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M20 10h8v3l4 3v10c0 5-3 8-8 8s-8-3-8-8V16l4-3z" fill={C.orange} />
    <path d="M24 30v10" stroke={C.orange} strokeWidth="2" strokeLinecap="round" />
    <circle cx="24" cy="41" r="2" fill={C.orange} />
  </svg>
);
const sun: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <circle cx="24" cy="24" r="9" fill={C.yellow} />
    <g stroke={C.orange} strokeWidth="2.4" strokeLinecap="round">
      <path d="M24 6v6M24 36v6M6 24h6M36 24h6M11 11l4 4M33 33l4 4M37 11l-4 4M15 33l-4 4" />
    </g>
  </svg>
);
const plate: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <circle cx="24" cy="24" r="16" fill={C.milk} stroke={C.grey} />
    <path d="M24 24a12 12 0 0112-12 12 12 0 01-12 12z" fill={C.leaf} opacity=".85" />
    <path d="M24 24a12 12 0 00-12 12A12 12 0 0024 24z" fill={C.orange} opacity=".85" />
    <path d="M24 24a12 12 0 0112 12 12 12 0 01-12-12z" fill={C.red} opacity=".8" />
  </svg>
);
const drink: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M15 14h18l-2 22a4 4 0 01-4 4h-6a4 4 0 01-4-4z" fill={C.teal} opacity=".6" stroke={C.teal} strokeWidth="1.5" />
    <path d="M24 8v6" stroke={C.stem} strokeWidth="2" strokeLinecap="round" />
  </svg>
);
const herb: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 40V16" stroke={C.stem} strokeWidth="2" strokeLinecap="round" />
    <path d="M24 22c-4-2-8-1-10-4 4-1 8 0 10 4zM24 28c4-2 8-1 10-4-4-1-8 0-10 4zM24 16c-3-2-5-5-4-8 3 1 5 4 4 8z" fill={C.leaf} />
  </svg>
);
const fruit: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 12c1-2 3-3 5-3-1 3-3 4-5 4z" fill={C.leaf} />
    <circle cx="24" cy="27" r="13" fill={C.red} />
    <ellipse cx="20" cy="22" rx="3" ry="4" fill={C.white} opacity=".35" />
  </svg>
);
const veg: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M20 12c2 3 2 5 1 7" stroke={C.stem} strokeWidth="2" fill="none" strokeLinecap="round" />
    <path d="M14 26c0-6 4-9 10-9s10 3 10 9-4 13-10 13-10-7-10-13z" fill="#e0645a" />
    <path d="M24 20c-2 4-2 12 0 17" stroke={C.redDark} strokeWidth="1.2" fill="none" />
  </svg>
);
const protein: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <ellipse cx="24" cy="26" rx="15" ry="11" fill={C.pink} />
    <ellipse cx="24" cy="26" rx="15" ry="11" fill="none" stroke={C.redDark} strokeWidth="1.5" opacity=".5" />
    <path d="M13 24c6-3 16-3 22 0" stroke={C.white} strokeWidth="1.4" fill="none" opacity=".6" />
  </svg>
);

/* ── vajikarana herbs + the apathya (avoid) items ──────────────────────────
   These all fell back to the one generic `herb` icon, so six different cards
   rendered the same picture — including two that are not foods at all. */
const ashwagandha: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 12v14" stroke={C.stem} strokeWidth="2" strokeLinecap="round" />
    <path d="M24 18c-4-1-7-4-7-7 4 0 7 3 7 7zM24 16c4-1 7-4 7-7-4 0-7 3-7 7z" fill={C.leaf} />
    <path d="M24 26c-4 0-6 3-6 7s3 8 6 8 6-4 6-8-2-7-6-7z" fill={C.brown} />
    <path d="M22 41l-2 4M26 41l2 4M24 41v5" stroke={C.brownDark} strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
const shatavari: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 10v12" stroke={C.stem} strokeWidth="2" strokeLinecap="round" />
    <path d="M18 16c2-3 4-5 6-6 2 1 4 3 6 6" stroke={C.leaf} strokeWidth="2" fill="none" strokeLinecap="round" />
    <g fill={C.cream} stroke={C.brownDark} strokeWidth="1.1">
      <ellipse cx="18" cy="31" rx="3.4" ry="8" />
      <ellipse cx="24" cy="33" rx="3.4" ry="9" />
      <ellipse cx="30" cy="31" rx="3.4" ry="8" />
    </g>
  </svg>
);
const kaunchBeej: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M12 18c8-4 18-2 24 6" stroke={C.stem} strokeWidth="2" fill="none" strokeLinecap="round" />
    <path d="M13 24c7 8 16 10 22 6-3-8-13-12-22-6z" fill={C.brown} />
    <g fill={C.brownDark}>
      <circle cx="20" cy="28" r="2" /><circle cx="26" cy="30" r="2" /><circle cx="31" cy="29" r="2" />
    </g>
  </svg>
);
const safedMusli: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M20 14c2 4 3 6 4 8M28 14c-2 4-3 6-4 8" stroke={C.leaf} strokeWidth="2" fill="none" strokeLinecap="round" />
    <g fill={C.white} stroke={C.grey} strokeWidth="1.2">
      <path d="M17 24c0 8 2 14 3 16 1-2 2-8 2-16z" />
      <path d="M23 24c0 9 1 15 2 17 1-2 2-8 2-17z" />
      <path d="M29 24c0 8 1 13 2 15 1-2 2-7 2-15z" />
    </g>
  </svg>
);
const noHeat: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M24 8c5 7 9 11 9 17a9 9 0 11-18 0c0-6 4-10 9-17z" fill={C.orange} />
    <path d="M24 24c2 3 4 5 4 7a4 4 0 11-8 0c0-2 2-4 4-7z" fill={C.yellow} />
    <path d="M11 37L37 11" stroke={C.redDark} strokeWidth="3.2" strokeLinecap="round" />
  </svg>
);
const chilli: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M20 12c2-2 5-2 6 0" stroke={C.leaf} strokeWidth="2.4" fill="none" strokeLinecap="round" />
    <path d="M23 14c8 1 13 8 12 16-1 6-6 8-10 5-5-4-6-13-2-21z" fill={C.red} />
    <path d="M26 20c4 3 6 8 5 13" stroke={C.redDark} strokeWidth="1.3" fill="none" opacity=".6" />
  </svg>
);
const noSmoke: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <rect x="10" y="26" width="24" height="7" rx="2" fill={C.cream} stroke={C.grey} strokeWidth="1.2" />
    <rect x="30" y="26" width="6" height="7" rx="2" fill={C.orange} />
    <path d="M16 22c0-3 3-3 3-6M22 22c0-3 3-3 3-6" stroke={C.grey} strokeWidth="1.8" fill="none" strokeLinecap="round" />
    <path d="M10 38L38 20" stroke={C.redDark} strokeWidth="3.2" strokeLinecap="round" />
  </svg>
);
const sodaCan: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <rect x="16" y="12" width="16" height="26" rx="3" fill={C.blue} opacity=".75" stroke={C.teal} strokeWidth="1.4" />
    <rect x="16" y="20" width="16" height="5" fill={C.white} opacity=".55" />
    <circle cx="24" cy="15" r="1.6" fill={C.grey} />
  </svg>
);
const friedFood: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M14 22h20l-2 16a3 3 0 01-3 3H19a3 3 0 01-3-3z" fill={C.red} opacity=".8" />
    <g fill={C.yellow} stroke={C.brown} strokeWidth="1">
      <rect x="18" y="12" width="4" height="14" rx="1.6" />
      <rect x="23" y="10" width="4" height="16" rx="1.6" />
      <rect x="28" y="14" width="4" height="12" rx="1.6" />
    </g>
  </svg>
);

/* ── limits and habits that are not foods (tablets, salt, timing, oil, exercise) ── */
const pill: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <g transform="rotate(-35 24 24)">
      <rect x="10" y="18" width="28" height="12" rx="6" fill={C.white} stroke={C.grey} strokeWidth="1.4" />
      <path d="M24 18h-8a6 6 0 000 12h8z" fill={C.orange} opacity=".85" />
    </g>
  </svg>
);
const saltShaker: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M17 18c0-5 3-8 7-8s7 3 7 8l2 20a3 3 0 01-3 3H18a3 3 0 01-3-3z" fill={C.milk} stroke={C.grey} strokeWidth="1.4" />
    <path d="M17 18h14" stroke={C.grey} strokeWidth="1.4" />
    <g fill={C.grey}><circle cx="21" cy="14" r="1" /><circle cx="24" cy="12.5" r="1" /><circle cx="27" cy="14" r="1" /></g>
  </svg>
);
const clock: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <circle cx="24" cy="25" r="14" fill={C.cream} stroke={C.brown} strokeWidth="1.6" />
    <path d="M24 17v8l6 4" stroke={C.brownDark} strokeWidth="2" fill="none" strokeLinecap="round" />
  </svg>
);
const oilBottle: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M21 8h6v6l4 5v19a3 3 0 01-3 3h-8a3 3 0 01-3-3V19l4-5z" fill={C.yellow} opacity=".85" stroke={C.brown} strokeWidth="1.2" />
    <path d="M17 26h14" stroke={C.white} strokeWidth="1.4" opacity=".7" />
  </svg>
);
const sugarCubes: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <rect x="11" y="24" width="12" height="12" rx="2" fill={C.white} stroke={C.grey} strokeWidth="1.4" />
    <rect x="25" y="24" width="12" height="12" rx="2" fill={C.white} stroke={C.grey} strokeWidth="1.4" />
    <rect x="18" y="11" width="12" height="12" rx="2" fill={C.white} stroke={C.grey} strokeWidth="1.4" />
  </svg>
);
const dumbbell: IconFn = () => (
  <svg viewBox="0 0 48 48" aria-hidden focusable="false">
    <path d="M14 24h20" stroke={C.grey} strokeWidth="3" strokeLinecap="round" />
    <rect x="8" y="16" width="6" height="16" rx="2" fill={C.teal} />
    <rect x="34" y="16" width="6" height="16" rx="2" fill={C.teal} />
  </svg>
);

/* ── name → icon resolution ─────────────────────────────────────────────────── */
const NAME_ICONS: Array<{ re: RegExp; icon: IconFn }> = [
  // Vajikarana herbs + apathya items first — they must beat the broader
  // /seed/, /nut/ and /grain/ patterns further down.
  { re: /ashwagandha|winter cherry/i, icon: ashwagandha },
  { re: /shatavari/i, icon: shatavari },
  { re: /kaunch|mucuna|kapikacchu/i, icon: kaunchBeej },
  { re: /musli|musali/i, icon: safedMusli },
  // The low-sugar first-aid step (sugar or glucose powder in water) is not a tablet.
  { re: /fast sugar|glucose/i, icon: sugarCubes },
  // Tablets, supplements and remedies are limits, not foods: before /garlic/, /fish/ and /seed/.
  {
    re: /\b(tablets?|pills?|capsules?|supplements?|antacids?|tonics?|powders?|steroids?|painkillers?|injections?|remed(?:y|ies)|laxatives?|extracts?|creatine|products)\b/i,
    icon: pill
  },
  { re: /skipping|delaying|holding urine/i, icon: clock },
  { re: /\bexercise\b/i, icon: dumbbell },
  { re: /excess heat|hot tub|tight wear|sauna|heat to the/i, icon: noHeat },
  { re: /ati-ushna|tikshna|pungent|chilli|chili|mirch/i, icon: chilli },
  { re: /water.*beyond thirst/i, icon: water },
  { re: /tobacco|smok|alcohol|cigarette|\bbeer\b|spirits|\bwine\b/i, icon: noSmoke },
  { re: /sugary drink|sweet drink|soft drink|cola|soda/i, icon: sodaCan },
  // "Fish, not fried" is a food to eat: only fried food itself gets the fried icon.
  { re: /(?<!not )fried|ultra-processed|processed food/i, icon: friedFood },
  { re: /balanced plate|colourful|colorful|vegetables & fruit|vegetables and fruit|fruit and vegetables|whole foods/i, icon: plate },
  { re: /spinach|leafy|greens|palak|drumstick|methi green|cabbage|cauliflower|broccoli/i, icon: leafyGreens },
  { re: /beet/i, icon: beetroot },
  { re: /pomegranate|anaar/i, icon: pomegranate },
  { re: /\bdates?\b|jaggery|khajoor/i, icon: dates },
  { re: /amla|gooseberry/i, icon: amla },
  // A tomato is red, not a citrus fruit ("red or orange vegetables" names a colour).
  { re: /tomato/i, icon: veg },
  { re: /citrus|orange|lemon|lime|nimbu|mosambi/i, icon: citrus },
  { re: /garlic|lehsun/i, icon: garlic },
  { re: /turmeric|haldi/i, icon: turmeric },
  { re: /ginger|adrak|tulsi/i, icon: ginger },
  { re: /bitter gourd|karela/i, icon: bitterGourd },
  { re: /jamun|black plum/i, icon: jamun },
  { re: /bottle gourd|lauki/i, icon: bottleGourd },
  { re: /(?<!little )\boils?\b|vanaspati/i, icon: oilBottle },
  { re: /coconut water/i, icon: water },
  { re: /oats|porridge/i, icon: oats },
  { re: /grain|barley|millet|ragi|\brice\b|dalia|\broti\b|poha|sooji|idli/i, icon: grainBowl },
  { re: /moong|dal|pulse|bean|legume|lentil/i, icon: grainBowl },
  { re: /\bnuts?\b|almond|walnut|cashew|peanut|groundnut/i, icon: nuts },
  { re: /flax|chia|sesame|\btil\b|seed/i, icon: seeds },
  { re: /paneer|cheese|tofu/i, icon: cheese },
  { re: /milk|curd|dairy|buttermilk|yogurt/i, icon: milk },
  { re: /egg/i, icon: egg },
  { re: /fish|salmon|sardine|meat|liver|chicken/i, icon: fish },
  { re: /mushroom/i, icon: mushroom },
  { re: /banana|kela/i, icon: banana },
  { re: /apple/i, icon: apple },
  { re: /berr|blueberr/i, icon: berries },
  { re: /water|fluid/i, icon: water },
  { re: /\btea\b|coffee/i, icon: tea },
  { re: /honey/i, icon: honey },
  { re: /sunlight|sun /i, icon: sun },
  { re: /\bsalt(y|ed)?\b|pickles?|papad/i, icon: saltShaker },
  { re: /pumpkin|papaya|fortified cereal|nutritional yeast/i, icon: grainBowl }
];

const GROUP_ICONS: Record<FoodGroup, IconFn> = {
  fruit,
  vegetable: veg,
  grain: grainBowl,
  protein,
  drink,
  herb
};

export function resolveFoodIcon(name: string, group: FoodGroup): IconFn {
  return NAME_ICONS.find((entry) => entry.re.test(name))?.icon ?? GROUP_ICONS[group] ?? veg;
}

export function FoodIcon({
  name,
  group,
  size = 44,
  className,
  decorative = false
}: {
  name: string;
  group: FoodGroup;
  size?: number;
  className?: string;
  /** True when the food's name is written next to the icon: the picture is then hidden from screen readers. */
  decorative?: boolean;
}) {
  const Icon = resolveFoodIcon(name, group);
  const style: CSSProperties = { width: size, height: size };
  if (decorative) {
    return (
      <span className={`hj-food-icon${className ? " " + className : ""}`} style={style} aria-hidden>
        {/* eslint-disable-next-line react-hooks/static-components -- resolveFoodIcon returns one of the module-level icon components above; nothing is created during render */}
        <Icon />
      </span>
    );
  }
  return (
    <span className={`hj-food-icon${className ? " " + className : ""}`} style={style} role="img" aria-label={name}>
      {/* eslint-disable-next-line react-hooks/static-components -- resolveFoodIcon returns one of the module-level icon components above; nothing is created during render */}
      <Icon />
    </span>
  );
}
