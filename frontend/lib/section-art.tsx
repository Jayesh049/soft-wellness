"use client";

/**
 * Bespoke, theme-aware inline-SVG illustration for every app section — used in
 * the sidebar nav, section headers, and the guided-tour bubble. Same crisp
 * inline-SVG approach as the tour Mascots (no deps). Each tile frame uses theme
 * tokens (--acc / --acc-soft) so it re-themes across all 5 themes incl. dark;
 * the motif uses a friendly fixed tint so sections stay distinguishable.
 */
import type { ReactNode } from "react";
import { SECTION_KEYS, type SectionKey } from "./section-keys";

export { SECTION_KEYS };
export type { SectionKey };

/** motif colours [primary, deeper] — mid-tone so they read in light + dark. */
const TINT: Record<SectionKey, [string, string]> = {
  "disease-hub": ["#6ab7ff", "#2b7fd4"],
  chat: ["#ff8a8a", "#e85d5d"],
  report: ["#7cc36a", "#4f9e3f"],
  history: ["#f4b73e", "#d4922a"],
  about: ["#a98be0", "#7c5fc0"],
  doctors: ["#4fb3a6", "#2f8f82"],
  dashboard: ["#6ab7ff", "#2b7fd4"],
  board: ["#f4b73e", "#d4922a"],
  consult: ["#ff8a8a", "#e85d5d"],
  earnings: ["#f4c430", "#d4a017"],
  settings: ["#9aa6b2", "#6b7785"],
  profile: ["#a98be0", "#7c5fc0"],
  imaging: ["#6ab7ff", "#2b7fd4"],
  clinical: ["#7cc36a", "#4f9e3f"],
  signal: ["#ff7aa2", "#e85d8a"],
  ml: ["#8e7bff", "#6a5ae0"]
};

const PAPER = "#fbfdfb";

function Motif({ section }: { section: SectionKey }): ReactNode {
  const [a, b] = TINT[section];
  switch (section) {
    case "disease-hub":
      return (
        <>
          <path d="M32 13 l17 6 v10 c0 13 -9 19 -17 23 c-8 -4 -17 -10 -17 -23 V19 Z" fill={a} stroke={b} strokeWidth={2} />
          <path d="M32 24 v15 M24.5 31.5 h15" stroke={PAPER} strokeWidth={3.4} strokeLinecap="round" />
        </>
      );
    case "chat":
    case "consult":
      return (
        <>
          <path d="M14 20 h30 a6 6 0 0 1 6 6 v11 a6 6 0 0 1 -6 6 H28 l-8 7 v-7 h-6 a6 6 0 0 1 -6 -6 V26 a6 6 0 0 1 6 -6 Z" fill={a} stroke={b} strokeWidth={2} />
          <path d="M19 31 h5 l3 -6 l4 13 l3 -7 h9" fill="none" stroke={PAPER} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "report":
      return (
        <>
          <rect x={18} y={13} width={28} height={37} rx={4} fill={PAPER} stroke={b} strokeWidth={2} />
          <path d="M23 23 h13 M23 29 h18 M23 35 h9" stroke={a} strokeWidth={2.6} strokeLinecap="round" />
          <path d="M34 38 l4 5 l9 -11" fill="none" stroke={b} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "history":
      return (
        <>
          <circle cx={33} cy={33} r={16} fill={a} stroke={b} strokeWidth={2} />
          <path d="M33 23 v11 l8 5" fill="none" stroke={PAPER} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16 19 v7 h7" fill="none" stroke={b} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "about":
      return (
        <>
          <path d="M32 22 c-5 -4 -12 -4 -16 -2 v22 c4 -2 11 -2 16 2 c5 -4 12 -4 16 -2 V20 c-4 -2 -11 -2 -16 2 Z" fill={a} stroke={b} strokeWidth={2} />
          <path d="M32 22 v22" stroke={b} strokeWidth={2} />
          <path d="M20 28 h7 M20 33 h7 M37 28 h7 M37 33 h7" stroke={PAPER} strokeWidth={1.9} strokeLinecap="round" />
        </>
      );
    case "doctors":
      return (
        <>
          <circle cx={32} cy={31} r={16} fill={a} stroke={b} strokeWidth={2} />
          <path d="M25 22 v7 a7 7 0 0 0 14 0 v-7" fill="none" stroke={PAPER} strokeWidth={2.8} strokeLinecap="round" />
          <path d="M25 22 v-3 M39 22 v-3" stroke={PAPER} strokeWidth={2.8} strokeLinecap="round" />
          <path d="M32 36 v3 a7 7 0 0 0 7 7" fill="none" stroke={PAPER} strokeWidth={2.8} strokeLinecap="round" />
          <circle cx={40} cy={45} r={3.2} fill={PAPER} />
        </>
      );
    case "dashboard":
      return (
        <>
          <rect x={15} y={34} width={9} height={14} rx={2.5} fill={a} />
          <rect x={28} y={25} width={9} height={23} rx={2.5} fill={b} />
          <rect x={41} y={18} width={9} height={30} rx={2.5} fill={a} />
          <path d="M13 49 h38" stroke={b} strokeWidth={2.4} strokeLinecap="round" />
        </>
      );
    case "board":
      return (
        <>
          <rect x={17} y={16} width={30} height={35} rx={4} fill={PAPER} stroke={b} strokeWidth={2} />
          <rect x={25} y={12} width={14} height={8} rx={4} fill={a} />
          <path d="M23 29 h18 M23 35 h18 M23 41 h11" stroke={a} strokeWidth={2.6} strokeLinecap="round" />
        </>
      );
    case "earnings":
      return (
        <>
          <circle cx={32} cy={32} r={16} fill={a} stroke={b} strokeWidth={2} />
          <circle cx={32} cy={32} r={12} fill="none" stroke={PAPER} strokeWidth={1.4} opacity={0.55} />
          <path d="M27 25 h11 M27 31 h11 M38 25 c0 6 -6 6 -9 6 l9 8" fill="none" stroke={PAPER} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "settings":
      return (
        <>
          <circle cx={32} cy={32} r={13} fill="none" stroke={a} strokeWidth={7} strokeDasharray="3.1 4.3" />
          <circle cx={32} cy={32} r={13} fill="none" stroke={b} strokeWidth={2} />
          <circle cx={32} cy={32} r={5.5} fill={PAPER} stroke={b} strokeWidth={2} />
        </>
      );
    case "profile":
      return (
        <>
          <circle cx={32} cy={24} r={9} fill={a} stroke={b} strokeWidth={2} />
          <path d="M15 49 c0 -11 9 -16 17 -16 c8 0 17 5 17 16 Z" fill={a} stroke={b} strokeWidth={2} />
        </>
      );
    case "imaging":
      return (
        <>
          <rect x={13} y={15} width={38} height={27} rx={4} fill={a} stroke={b} strokeWidth={2} />
          <path d="M27 21 c-4 2 -4 9 0 15 M37 21 c4 2 4 9 0 15" fill="none" stroke={PAPER} strokeWidth={2.4} strokeLinecap="round" />
          <path d="M32 21 v15" stroke={PAPER} strokeWidth={2.2} strokeLinecap="round" />
          <rect x={25} y={45} width={14} height={4} rx={2} fill={b} />
        </>
      );
    case "clinical":
      return (
        <>
          <rect x={26} y={14} width={11} height={35} rx={5.5} fill={PAPER} stroke={b} strokeWidth={2} />
          <path d="M26 35 v9 a5.5 5.5 0 0 0 11 0 v-9 Z" fill={a} />
          <path d="M24 14 h15" stroke={b} strokeWidth={3} strokeLinecap="round" />
          <circle cx={43} cy={24} r={3.4} fill={a} />
          <circle cx={31} cy={42} r={1.8} fill={PAPER} opacity={0.8} />
        </>
      );
    case "signal":
      return (
        <>
          <rect x={12} y={17} width={40} height={29} rx={7} fill={a} stroke={b} strokeWidth={2} />
          <path d="M18 32 h7 l3 -9 l5 18 l4 -11 l3 2 h6" fill="none" stroke={PAPER} strokeWidth={2.9} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "ml":
      return (
        <>
          <path d="M32 18 v-5 M32 51 v-5 M18 32 h-5 M51 32 h5 M24 24 v-6 M40 24 v-6 M24 46 v6 M40 46 v6" stroke={b} strokeWidth={2.2} strokeLinecap="round" />
          <rect x={20} y={20} width={24} height={24} rx={6} fill={a} stroke={b} strokeWidth={2} />
          <circle cx={32} cy={32} r={4.4} fill={PAPER} />
          <circle cx={25} cy={25} r={2} fill={PAPER} opacity={0.85} />
          <circle cx={39} cy={25} r={2} fill={PAPER} opacity={0.85} />
          <circle cx={25} cy={39} r={2} fill={PAPER} opacity={0.85} />
          <circle cx={39} cy={39} r={2} fill={PAPER} opacity={0.85} />
        </>
      );
  }
}

export function SectionArt({
  section,
  size = 22,
  bob = false,
  tile = true
}: {
  section: SectionKey;
  size?: number;
  bob?: boolean;
  tile?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={`section-art${bob ? " section-art-bob" : ""}`}
      role="img"
      aria-hidden
    >
      {tile && (
        <rect
          x={2}
          y={2}
          width={60}
          height={60}
          rx={16}
          fill="var(--acc-soft, rgba(61,140,97,0.12))"
          stroke="var(--acc, #3d8c61)"
          strokeOpacity={0.35}
          strokeWidth={1.5}
        />
      )}
      <Motif section={section} />
    </svg>
  );
}
