"use client";

import type { MascotKind } from "./types";

/** A friendly face shared by the fruit mascots. */
function Face({ cx, cy, smile = "M -9 4 Q 0 13 9 4" }: { cx: number; cy: number; smile?: string }) {
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <circle cx={-8} cy={-3} r={3.4} fill="#2b2b2b" />
      <circle cx={8} cy={-3} r={3.4} fill="#2b2b2b" />
      <circle cx={-6.8} cy={-4.2} r={1.1} fill="#fff" />
      <circle cx={9.2} cy={-4.2} r={1.1} fill="#fff" />
      <circle cx={-13} cy={4} r={3} fill="#ff8a8a" opacity="0.55" />
      <circle cx={13} cy={4} r={3} fill="#ff8a8a" opacity="0.55" />
      <path d={smile} fill="none" stroke="#2b2b2b" strokeWidth={2.2} strokeLinecap="round" />
    </g>
  );
}

function Apple({ green = false }: { green?: boolean }) {
  const body = green ? "#7cc36a" : "#e8523f";
  const dark = green ? "#5fa84f" : "#c33c2c";
  return (
    <>
      <path d="M32 16 q4 -6 11 -5" fill="none" stroke="#7a4a2a" strokeWidth="3" strokeLinecap="round" />
      <path d="M40 11 q7 -4 11 1 q-6 4 -11 -1Z" fill="#67b76a" />
      <path d="M32 18 C 16 18 10 30 12 42 C 14 54 24 60 32 60 C 40 60 50 54 52 42 C 54 30 48 18 32 18 Z" fill={body} />
      <path d="M24 24 C 18 28 16 36 18 42" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
      <path d="M32 18 C 26 18 22 20 20 23" fill="none" stroke={dark} strokeWidth="2" opacity="0.5" />
      <Face cx={32} cy={40} />
    </>
  );
}

function Banana() {
  return (
    <>
      <path d="M14 22 C 16 44 30 56 52 52 C 46 54 30 52 24 40 C 19 31 17 25 18 21 Z" fill="#f4c430" />
      <path d="M16 20 C 18 42 34 56 54 50 C 56 49 56 46 53 46 C 36 51 24 41 21 22 C 20 18 16 17 16 20 Z" fill="#ffd95a" />
      <path d="M52 49 l4 -2" stroke="#7a5a12" strokeWidth="3" strokeLinecap="round" />
      <path d="M17 20 l-2 -3" stroke="#7a5a12" strokeWidth="3" strokeLinecap="round" />
      <Face cx={34} cy={38} smile="M -8 3 Q 0 11 8 3" />
    </>
  );
}

function Grape() {
  const c = "#8e6bd1";
  const cells = [
    [32, 22], [24, 28], [40, 28], [20, 38], [32, 36], [44, 38], [26, 47], [38, 47], [32, 55]
  ];
  return (
    <>
      <path d="M32 12 q3 -5 9 -6" fill="none" stroke="#7a4a2a" strokeWidth="3" strokeLinecap="round" />
      <path d="M38 7 q7 -3 10 2 q-6 3 -10 -2Z" fill="#67b76a" />
      {cells.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={7.5} fill={c} stroke="#7656b8" strokeWidth="1" />
      ))}
      {cells.map(([x, y], i) => (
        <circle key={`h${i}`} cx={x - 2.4} cy={y - 2.6} r={2} fill="#fff" opacity="0.5" />
      ))}
      <Face cx={32} cy={37} smile="M -7 3 Q 0 10 7 3" />
    </>
  );
}

function Doctor() {
  return (
    <>
      {/* head */}
      <circle cx="32" cy="26" r="13" fill="#f7c9a3" />
      <path d="M19 22 q13 -16 26 0 q-3 -10 -13 -10 q-10 0 -13 10Z" fill="#3a2a1d" />
      {/* coat collar */}
      <path d="M14 60 C 14 46 23 40 32 40 C 41 40 50 46 50 60 Z" fill="#ffffff" />
      <path d="M32 40 l-5 8 l5 5 l5 -5 Z" fill="var(--acc, #3d8c61)" />
      {/* stethoscope */}
      <path d="M26 40 C 24 52 22 56 28 58" fill="none" stroke="#2f6f8f" strokeWidth="2.4" />
      <circle cx="29" cy="59" r="3" fill="#2f6f8f" />
      {/* face */}
      <g transform="translate(32 27)">
        <circle cx={-6} cy={-1} r={2.5} fill="#2b2b2b" />
        <circle cx={6} cy={-1} r={2.5} fill="#2b2b2b" />
        <circle cx={-9.5} cy={3.5} r={2.4} fill="#ff8a8a" opacity="0.5" />
        <circle cx={9.5} cy={3.5} r={2.4} fill="#ff8a8a" opacity="0.5" />
        <path d="M -6 4 Q 0 9 6 4" fill="none" stroke="#2b2b2b" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    </>
  );
}

export function Mascot({ kind, size = 64, bob = true }: { kind: MascotKind; size?: number; bob?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={bob ? "tour-mascot tour-mascot-bob" : "tour-mascot"}
      role="img"
      aria-hidden
    >
      {kind === "apple" && <Apple />}
      {kind === "green" && <Apple green />}
      {kind === "banana" && <Banana />}
      {kind === "grape" && <Grape />}
      {kind === "doctor" && <Doctor />}
    </svg>
  );
}
