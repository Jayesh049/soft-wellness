"use client";

/** Small building blocks the Doctors & Patients sections share across the three themes. */
import type { ReactNode } from "react";
import { personInitials } from "../pt/format";

/** One section. Inactive sections stay mounted (they keep their state) but are hidden. */
export function PtView({
  active,
  label,
  className = "",
  children,
}: {
  active: boolean;
  /** Accessible name for the region. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`pt-view ${className}`.trim()} hidden={!active} aria-label={label}>
      {active ? children : null}
    </section>
  );
}

export function Avatar({
  name,
  initials,
  photo,
  size = "md",
  tone,
}: {
  name?: string | null;
  initials?: string | null;
  photo?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: "accent" | "info";
}) {
  const cls = `pt-av${size === "md" ? "" : ` pt-av--${size}`}${tone ? ` pt-av--${tone}` : ""}`;
  return (
    <span className={cls} aria-hidden>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- doctor photos come from the API
        <img src={photo} alt="" />
      ) : (
        personInitials(name, initials)
      )}
    </span>
  );
}

export function Tag({ tone = "neutral", children }: { tone?: "info" | "warn" | "ok" | "danger" | "neutral" | "line"; children: ReactNode }) {
  return <span className={`pt-tag${tone === "neutral" ? "" : ` pt-tag--${tone}`}`}>{children}</span>;
}

/** Sage Journal's line-drawn vine (decorative). */
export function SageVine({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 430 520"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
    >
      <path d="M300 530 C 292 452, 252 392, 266 300 S 330 150, 304 24" />
      <path d="M268 330 C 230 300, 196 300, 160 318" />
      <path d="M290 190 C 330 170, 360 172, 392 190" />
      <g className="pt-vine-leaf">
        <path transform="translate(292 470) rotate(-150)" d="M0 0 C 14 -12, 46 -14, 70 0 C 46 14, 14 12, 0 0 Z" />
        <path transform="translate(280 420) rotate(-32)" d="M0 0 C 14 -12, 46 -14, 70 0 C 46 14, 14 12, 0 0 Z" />
        <path transform="translate(266 372) rotate(-158)" d="M0 0 C 14 -12, 46 -14, 66 0 C 46 14, 14 12, 0 0 Z" />
        <path transform="translate(270 280) rotate(-24)" d="M0 0 C 14 -12, 46 -14, 66 0 C 46 14, 14 12, 0 0 Z" />
        <path transform="translate(286 236) rotate(-166)" d="M0 0 C 12 -10, 40 -12, 60 0 C 40 12, 12 10, 0 0 Z" />
        <path transform="translate(306 150) rotate(-20)" d="M0 0 C 12 -10, 40 -12, 58 0 C 40 12, 12 10, 0 0 Z" />
        <path transform="translate(312 110) rotate(-160)" d="M0 0 C 12 -10, 36 -12, 52 0 C 36 12, 12 10, 0 0 Z" />
        <path transform="translate(306 62) rotate(-60)" d="M0 0 C 10 -8, 30 -10, 44 0 C 30 10, 10 8, 0 0 Z" />
        <path transform="translate(200 304) rotate(-118)" d="M0 0 C 10 -9, 32 -10, 46 0 C 32 10, 10 9, 0 0 Z" />
        <path transform="translate(170 314) rotate(150)" d="M0 0 C 10 -9, 32 -10, 46 0 C 32 10, 10 9, 0 0 Z" />
        <path transform="translate(350 176) rotate(-80)" d="M0 0 C 10 -9, 30 -10, 42 0 C 30 10, 10 9, 0 0 Z" />
        <path transform="translate(380 186) rotate(10)" d="M0 0 C 10 -9, 30 -10, 42 0 C 30 10, 10 9, 0 0 Z" />
      </g>
      <g strokeWidth="1" strokeOpacity="0.8">
        <path transform="translate(292 470) rotate(-150)" d="M2 0 H 64" />
        <path transform="translate(280 420) rotate(-32)" d="M2 0 H 64" />
        <path transform="translate(266 372) rotate(-158)" d="M2 0 H 60" />
        <path transform="translate(270 280) rotate(-24)" d="M2 0 H 60" />
        <path transform="translate(286 236) rotate(-166)" d="M2 0 H 54" />
        <path transform="translate(306 150) rotate(-20)" d="M2 0 H 52" />
      </g>
      <circle className="pt-vine-bud" cx="160" cy="318" r="5" />
      <circle className="pt-vine-bud" cx="392" cy="190" r="5" />
      <circle className="pt-vine-bud" cx="304" cy="24" r="4" />
    </svg>
  );
}

/** A small sprig used as a corner flourish in Sage Journal. */
export function SageSprig({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 120 150" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden focusable="false">
      <path d="M100 148 C 80 110, 60 70, 22 8" />
      <path className="pt-vine-leaf" d="M86 120 C 70 112, 58 116, 50 128 C 64 132, 78 130, 86 120 Z" />
      <path className="pt-vine-leaf" d="M70 86 C 82 74, 96 74, 106 82 C 96 94, 82 96, 70 86 Z" />
      <path className="pt-vine-leaf" d="M54 60 C 40 54, 28 58, 22 70 C 36 74, 48 72, 54 60 Z" />
      <path className="pt-vine-leaf" d="M40 36 C 50 24, 62 24, 70 30 C 62 42, 50 44, 40 36 Z" />
    </svg>
  );
}
