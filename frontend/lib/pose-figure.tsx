/**
 * Local SVG pose figures — the fallback when a practice has no freely-licensed
 * Commons photo (see scripts/download-yoga-images.ts).
 *
 * These are schematic line figures, not anatomy: enough to recognise the shape
 * of the posture at a glance. A card never renders empty, and nothing here
 * depends on the network.
 *
 * Style matches frontend/lib/food-icon.tsx — 64×64 viewBox, flat shapes, the
 * health-journal palette, currentColor-free so the theme can tint the wrapper.
 */
import type { CSSProperties, ReactElement } from "react";

const C = {
  body: "#4a7c59",
  bodyDark: "#33604150",
  mat: "#cfe4d8",
  accent: "#e59a3c",
  breath: "#5aa9d6",
  line: "#2f5233"
};

type FigureFn = () => ReactElement;

/* Shared bits so the figures read as one family. */
const Mat = ({ y = 52 }: { y?: number }) => (
  <rect x="6" y={y} width="52" height="3" rx="1.5" fill={C.mat} />
);
const Head = ({ cx, cy, r = 4 }: { cx: number; cy: number; r?: number }) => (
  <circle cx={cx} cy={cy} r={r} fill={C.body} />
);
const Limb = ({ d }: { d: string }) => (
  <path d={d} stroke={C.body} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
);

/* ── standing ──────────────────────────────────────────────────────────── */
const standingArmsUp: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={12} />
    <Limb d="M32 16v22" />
    <Limb d="M32 20 24 10M32 20l8-10" />
    <Limb d="M32 38l-6 14M32 38l6 14" />
  </svg>
);
const treeBalance: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={12} />
    <Limb d="M32 16v20" />
    <Limb d="M32 19 26 9M32 19l6-10" />
    <Limb d="M32 36v16" />
    <Limb d="M32 36l-9 6 9 2" />
  </svg>
);
const warriorLunge: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={30} cy={13} />
    <Limb d="M30 17v18" />
    <Limb d="M30 20 22 11M30 20l8-9" />
    <Limb d="M30 35l10 8v9" />
    <Limb d="M30 35l-12 9-4 8" />
  </svg>
);
const lowLunge: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={30} cy={16} />
    <Limb d="M30 20v14" />
    <Limb d="M30 23 24 13M30 23l7-10" />
    <Limb d="M30 34l10 10v8" />
    <Limb d="M30 34l-10 12h-6" />
  </svg>
);

/* ── seated ────────────────────────────────────────────────────────────── */
const seatedForwardBend: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={34} cy={34} />
    <Limb d="M18 44c4-6 10-9 16-10" />
    <Limb d="M18 46h30" />
    <Limb d="M34 36c6 2 10 5 13 9" />
  </svg>
);
const seatedTwist: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={30} cy={16} />
    <Limb d="M30 20v20" />
    <Limb d="M30 26l12 4" />
    <Limb d="M30 30l-9 4" />
    <Limb d="M22 46h20" />
    <Limb d="M36 40v6" />
  </svg>
);
const seatedMeditation: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={17} />
    <Limb d="M32 21v18" />
    <Limb d="M32 27l-9 10M32 27l9 10" />
    <Limb d="M20 46h24" />
    <Limb d="M24 40l8 6 8-6" />
  </svg>
);
const kneelingFold: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={22} cy={36} />
    <Limb d="M26 38c8-2 14-1 18 4" />
    <Limb d="M18 40h28" />
    <Limb d="M40 42v6" />
  </svg>
);
const cowFace: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={18} />
    <Limb d="M32 22v18" />
    <Limb d="M32 25c6-6 8-2 5 4" />
    <Limb d="M32 33c-6 3-6-2-2-5" />
    <Limb d="M22 46h20" />
  </svg>
);

/* ── prone / supine ────────────────────────────────────────────────────── */
const cobraLift: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={20} cy={30} />
    <Limb d="M23 33c6 4 10 8 12 13" />
    <Limb d="M14 50h36" />
    <Limb d="M22 36v12" />
  </svg>
);
const bowPose: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={19} cy={28} />
    <Limb d="M22 31c8 4 14 9 16 15" />
    <Limb d="M46 30c4 6 3 13-3 16" />
    <Limb d="M22 33c8 0 18 -2 24 -3" />
    <Limb d="M16 48h32" />
  </svg>
);
const proneRest: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={20} cy={42} />
    <Limb d="M24 44h26" />
    <Limb d="M24 40c4-3 8-3 11 0" />
  </svg>
);
const supineRest: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={16} cy={42} />
    <Limb d="M20 44h30" />
    <Limb d="M22 48l8 2M40 44l8 4" />
  </svg>
);
const bridgeLift: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={15} cy={44} />
    <Limb d="M19 46c8 0 12-10 18-10s10 6 10 10" />
    <Limb d="M47 46v6" />
    <Limb d="M19 48h6" />
  </svg>
);
const kneesToChest: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={18} cy={42} />
    <Limb d="M22 44h14" />
    <Limb d="M36 44c8-2 10-8 6-11" />
    <Limb d="M28 42c4-4 9-5 12-2" />
  </svg>
);
const boundAngle: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={16} cy={44} />
    <Limb d="M20 46h16" />
    <Limb d="M36 46l8-8 8 8" />
    <Limb d="M44 38v8" />
  </svg>
);
const fishArch: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={14} cy={46} />
    <Limb d="M18 46c6 0 8-8 14-8s10 4 16 8" />
    <Limb d="M22 48h28" />
  </svg>
);

/* ── inversions ────────────────────────────────────────────────────────── */
const legsUpWall: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <rect x="50" y="8" width="3" height="46" rx="1.5" fill={C.mat} />
    <Mat />
    <Head cx={16} cy={46} />
    <Limb d="M20 48h24" />
    <Limb d="M44 48V16" />
    <Limb d="M48 48V18" />
  </svg>
);
const shoulderStand: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={22} cy={50} />
    <Limb d="M26 50c6-2 8-8 8-14" />
    <Limb d="M34 36V12" />
    <Limb d="M30 38l-6 6" />
  </svg>
);

/* ── breath / practice ─────────────────────────────────────────────────── */
const nostrilBreath: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={30} cy={18} r={5} />
    <Limb d="M30 23v16" />
    <Limb d="M30 27c8-3 10 -6 6 -9" />
    <Limb d="M30 33l-8 5" />
    <Limb d="M20 46h22" />
    <circle cx="41" cy="16" r="2" fill={C.breath} />
  </svg>
);
const bellowsBreath: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={17} r={5} />
    <Limb d="M32 22v16" />
    <Limb d="M32 27l-8 8M32 27l8 8" />
    <Limb d="M22 46h20" />
    <path d="M44 14h8M44 18h6M44 22h8" stroke={C.breath} strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);
const hummingBreath: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={18} r={5} />
    <Limb d="M32 23v16" />
    <Limb d="M32 26l-7 -5M32 26l7 -5" />
    <Limb d="M22 46h20" />
    <path d="M42 20a5 5 0 0 1 0 -7M46 22a9 9 0 0 0 0 -11" stroke={C.breath} strokeWidth="2" fill="none" strokeLinecap="round" />
  </svg>
);
const coolingBreath: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={18} r={5} />
    <Limb d="M32 23v16" />
    <Limb d="M32 28l-8 7M32 28l8 7" />
    <Limb d="M22 46h20" />
    <path d="M37 19h6M40 16v6" stroke={C.breath} strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
const neckRotation: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={32} cy={20} r={5} />
    <Limb d="M32 25v14" />
    <Limb d="M32 29l-8 6M32 29l8 6" />
    <Limb d="M22 46h20" />
    <path d="M24 16a10 10 0 0 1 16 0" stroke={C.accent} strokeWidth="2" fill="none" strokeLinecap="round" />
  </svg>
);
const gazing: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={24} cy={20} r={5} />
    <Limb d="M24 25v14" />
    <Limb d="M16 46h18" />
    <path d="M30 20h8" stroke={C.accent} strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round" />
    <path d="M44 24v-6" stroke={C.body} strokeWidth="3" strokeLinecap="round" />
    <path d="M44 14c2 2 0 4 0 4s-2-2 0-4z" fill={C.accent} />
  </svg>
);

/* ── exercise / regimen ────────────────────────────────────────────────── */
const walking: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={30} cy={13} />
    <Limb d="M30 17v18" />
    <Limb d="M30 22l8 6M30 22l-8 4" />
    <Limb d="M30 35l-8 17M30 35l9 17" />
  </svg>
);
const sunSalutation: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <circle cx="48" cy="14" r="6" fill={C.accent} opacity=".85" />
    <Mat />
    <Head cx={24} cy={14} />
    <Limb d="M24 18v18" />
    <Limb d="M24 21 17 11M24 21l7-10" />
    <Limb d="M24 36l-6 16M24 36l6 16" />
  </svg>
);
const squatStrength: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={30} cy={16} />
    <Limb d="M30 20v12" />
    <Limb d="M30 23h12" />
    <Limb d="M30 32l-8 8v12" />
    <Limb d="M30 32l8 8v12" />
  </svg>
);
const oilMassage: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <Mat />
    <Head cx={30} cy={16} />
    <Limb d="M30 20v16" />
    <Limb d="M30 26c-7 2-8 6-5 9" />
    <Limb d="M30 36l-6 16M30 36l6 16" />
    <path d="M44 22c0 3-2 4-2 4s-2-1-2-4 2-6 2-6 2 3 2 6z" fill={C.accent} />
  </svg>
);
const dailyRoutine: FigureFn = () => (
  <svg viewBox="0 0 64 64" aria-hidden focusable="false">
    <circle cx="32" cy="32" r="18" fill="none" stroke={C.mat} strokeWidth="3" />
    <circle cx="32" cy="32" r="18" fill="none" stroke={C.body} strokeWidth="3" strokeDasharray="28 85" strokeLinecap="round" transform="rotate(-90 32 32)" />
    <path d="M32 22v11l7 4" stroke={C.line} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

/** practiceId → figure. Keys match src/lifestyle/practiceRegistry.ts. */
const BY_PRACTICE: Record<string, FigureFn> = {
  tadasana: standingArmsUp,
  vrikshasana: treeBalance,
  virabhadrasana: warriorLunge,
  anjaneyasana: lowLunge,
  paschimottanasana: seatedForwardBend,
  "ardha-matsyendrasana": seatedTwist,
  mandukasana: kneelingFold,
  gomukhasana: cowFace,
  bhujangasana: cobraLift,
  dhanurasana: bowPose,
  makarasana: proneRest,
  shavasana: supineRest,
  "yoga-nidra": supineRest,
  "setu-bandhasana": bridgeLift,
  pawanmuktasana: kneesToChest,
  "supta-baddha-konasana": boundAngle,
  matsyasana: fishArch,
  "viparita-karani": legsUpWall,
  sarvangasana: shoulderStand,
  balasana: kneelingFold,
  tratak: gazing,
  "nadi-shodhana": nostrilBreath,
  "anulom-vilom": nostrilBreath,
  kapalabhati: bellowsBreath,
  bhastrika: bellowsBreath,
  bhramari: hummingBreath,
  ujjayi: hummingBreath,
  sitali: coolingBreath,
  "brahma-mudra": neckRotation,
  "surya-namaskar": sunSalutation,
  "brisk-walk": walking,
  "vyayama-strength": squatStrength,
  abhyanga: oilMassage,
  dinacharya: dailyRoutine
};

const BY_KIND: Record<string, FigureFn> = {
  asana: seatedMeditation,
  pranayama: nostrilBreath,
  exercise: walking
};

export function resolvePoseFigure(practiceId: string, kind: string): FigureFn {
  return BY_PRACTICE[practiceId] ?? BY_KIND[kind] ?? seatedMeditation;
}

export function PoseFigure({
  practiceId,
  kind,
  size = 64,
  className,
  style
}: {
  practiceId: string;
  kind: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const Figure = resolvePoseFigure(practiceId, kind);
  return (
    <span
      className={`hj-pose-figure${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size, ...style }}
      role="img"
      aria-label={`${practiceId} figure`}
    >
      {/* eslint-disable-next-line react-hooks/static-components -- resolvePoseFigure returns one of the module-level figure components above; nothing is created during render */}
      <Figure />
    </span>
  );
}
