"use client";

import { useMemo, type CSSProperties } from "react";

const BOTANY = "/soft-wellness/botany";
/** Cache-bust after recoloring sprig PNG backgrounds to Soft Wellness pill #EDEBE3 */
const BOTANY_ASSET_VER = "palette-edebe3";

function botanyUrl(file: string): string {
  return `${BOTANY}/${file}?v=${BOTANY_ASSET_VER}`;
}

/** Daily-rotating corner clusters (generic flow). */
export const CORNER_SPRIGS = [
  botanyUrl("sprig-corner.png"),
  botanyUrl("sprig-corner-b.png"),
  botanyUrl("sprig-corner-c.png"),
  botanyUrl("sprig-corner-d.png"),
] as const;

/**
 * Compact sprigs for the active sidebar nav pill (right edge).
 * One is picked per calendar day so the leaf changes daily.
 * Backgrounds match Soft Wellness active pill #EDEBE3.
 */
export const NAV_SPRIGS = [
  botanyUrl("nav-sprig-01.png"),
  botanyUrl("nav-sprig-02.png"),
  botanyUrl("nav-sprig-03.png"),
  botanyUrl("nav-sprig-04.png"),
  botanyUrl("nav-sprig-05.png"),
  botanyUrl("nav-sprig-06.png"),
  botanyUrl("nav-sprig-07.png"),
  botanyUrl("sprig-corner.png"),
  botanyUrl("sprig-corner-b.png"),
  botanyUrl("sprig-corner-c.png"),
  botanyUrl("sprig-corner-d.png"),
] as const;

/** Oriented props — use these for correct leaf direction. */
export const SPRIG_CORNER_BL = `${BOTANY}/sprig-corner-bl.png`;
export const SPRIG_WASH_TR = `${BOTANY}/sprig-wash-tr.png`;
export const VINE_HEADER_TR = `${BOTANY}/vine-header-tr.png`;

export const HEADER_VINES = [
  `${BOTANY}/vine-header-tr.png`,
  `${BOTANY}/vine-header.png`,
  `${BOTANY}/vine-header-b.png`,
] as const;

export const LOGO_TWO_LEAVES = `${BOTANY}/logo-two-leaves.png`;
export const BRAND_CIRCLED_LEAVES = `${BOTANY}/brand-circled-leaves.png`;
export const BRAND_CIRCLED_LEAVES_DARK = `${BOTANY}/brand-circled-leaves-dark.png`;
export const SPRIG_THREE = `${BOTANY}/sprig-three.png`;
export const SPRIG_TINY = `${BOTANY}/sprig-tiny.svg`;
export const LEAF_HEART = `${BOTANY}/leaf-heart.svg`;
export const AVATAR_LEAF = `${BOTANY}/avatar-leaf.png`;
export const CIRCLE_LEAF_BADGE = `${BOTANY}/circle-leaf-badge.png`;
export const BOWL_STONES = `${BOTANY}/bowl-stones.png`;
export const OPEN_JOURNAL_BOOK = `${BOTANY}/open-journal-book.png`;

/** Sidebar breath quotes — one per calendar day. */
export const DAILY_BREATH_QUOTES = [
  "Take a deep breath, you're in the right place.",
  "Small steps still move you forward.",
  "Your care journey is allowed to be gentle.",
  "Rest is part of healing, not a pause from it.",
  "Listen to your body — it already knows a lot.",
  "Today is a good day to be kind to yourself.",
  "Progress can be quiet and still count.",
  "You don't have to rush your wellness.",
  "Breathe in calm. Breathe out what you don't need.",
  "Showing up for yourself is enough for today.",
  "Soft progress is still real progress.",
  "Let this moment be simple and steady.",
  "Your health story is written one day at a time.",
  "Gentle habits build lasting strength.",
  "You are allowed to start again, quietly.",
  "Care looks different every day — that's okay.",
  "A calm mind helps the body listen.",
  "You're doing better than you think.",
  "Presence is a form of medicine too.",
  "Trust the pace that feels sustainable.",
  "Nourish yourself the way you'd nourish a friend.",
  "Healing prefers consistency over intensity.",
  "Make space for what restores you.",
  "Your next good choice can be a small one.",
  "Stillness can be productive.",
  "You belong in rooms that feel safe.",
  "Let wellness feel like home, not homework.",
  "One mindful breath is a reset.",
  "Keep the promises that care for you.",
  "Today's calm is tomorrow's strength.",
  "Be patient with the seasons of your health.",
] as const;

export function useDailyBreathQuote(): string {
  const key = dayKey();
  return useMemo(() => {
    const i = dayIndex(DAILY_BREATH_QUOTES.length);
    return DAILY_BREATH_QUOTES[i] ?? DAILY_BREATH_QUOTES[0];
  }, [key]);
}

export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayIndex(mod: number, d = new Date()): number {
  const start = Date.UTC(d.getFullYear(), 0, 0);
  const now = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const day = Math.floor((now - start) / 86_400_000);
  return ((day % mod) + mod) % mod;
}

/** Picks oriented corner + header vine + active-nav sprig each calendar day. */
export function useDailyBotany() {
  const key = dayKey();
  return useMemo(() => {
    const d = new Date();
    const i = dayIndex(CORNER_SPRIGS.length, d);
    const j = dayIndex(HEADER_VINES.length, d);
    const n = dayIndex(NAV_SPRIGS.length, d);
    return {
      day: key,
      /** Generic / nav — CSS may flip for placement */
      cornerSrc: CORNER_SPRIGS[i],
      /** Compact leaf on the active Soft / Journal sidebar item */
      navSrc: NAV_SPRIGS[n] ?? NAV_SPRIGS[0],
      /** Account card bottom-left — stem BL, leaves up/in */
      cornerBlSrc: SPRIG_CORNER_BL,
      /** Password card top-right — soft wash */
      cornerTrSrc: SPRIG_WASH_TR,
      vineSrc: HEADER_VINES[j] || VINE_HEADER_TR,
      tinySrc: SPRIG_TINY,
      avatarSrc: AVATAR_LEAF,
    };
  }, [key]);
}

type ImgProps = {
  src: string;
  alt?: string;
  className?: string;
  width?: number;
  height?: number;
  style?: CSSProperties;
};

function BotanyImg({ src, alt = "", className, width, height, style }: ImgProps) {
  return (
    // Decorative botanical assets — empty alt is intentional.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} width={width} height={height} style={style} draggable={false} />
  );
}

export function LeafLogo({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <BotanyImg
      src={LOGO_TWO_LEAVES}
      className={`sw-botany-logo ${className}`.trim()}
      width={size}
      height={Math.round(size * 0.9)}
    />
  );
}

/** Soft Wellness wordmark circled by a leaf wreath (sidebar brand). */
export function SoftWellnessCircledBrand({
  size = 156,
  className = "",
  dark = false,
}: {
  size?: number;
  className?: string;
  dark?: boolean;
}) {
  return (
    <BotanyImg
      src={dark ? BRAND_CIRCLED_LEAVES_DARK : BRAND_CIRCLED_LEAVES}
      className={`sw-brand-wreath ${className}`.trim()}
      width={size}
      height={size}
    />
  );
}

export function SprigThree({ size = 22, className = "" }: { size?: number; className?: string }) {
  return <BotanyImg src={SPRIG_THREE} className={className} width={size} height={Math.round(size * 1.05)} />;
}

export function SprigTiny({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <BotanyImg src={SPRIG_TINY} className={className} width={size} height={size} />;
}

export function AvatarLeaf({ size = 22, className = "" }: { size?: number; className?: string }) {
  return <BotanyImg src={AVATAR_LEAF} className={className} width={size} height={size} />;
}

export function CircleLeafBadge({ size = 88, className = "" }: { size?: number; className?: string }) {
  return (
    <BotanyImg
      src={CIRCLE_LEAF_BADGE}
      className={`sw-circle-leaf-badge ${className}`.trim()}
      width={size}
      height={size}
    />
  );
}

export function LeafHeartMark({ size = 20, className = "" }: { size?: number; className?: string }) {
  return <BotanyImg src={LEAF_HEART} className={className} width={size} height={size} />;
}

export function SprigCorner({
  src,
  corner = "bl",
  className = "",
}: {
  src?: string;
  corner?: "bl" | "br" | "tl" | "tr";
  className?: string;
}) {
  const fallback =
    corner === "bl" ? SPRIG_CORNER_BL : corner === "tr" ? SPRIG_WASH_TR : CORNER_SPRIGS[0];
  return (
    <BotanyImg
      src={src || fallback}
      className={`sw-botany-corner sw-botany-corner-${corner} ${className}`.trim()}
    />
  );
}

export function VineHeader({ src, className = "" }: { src?: string; className?: string }) {
  return <BotanyImg src={src || VINE_HEADER_TR} className={`sw-botany-vine ${className}`.trim()} />;
}

export function BowlStones({ className = "" }: { className?: string }) {
  return <BotanyImg src={BOWL_STONES} className={`sw-bowl-stones ${className}`.trim()} />;
}

export function OpenJournalBook({ className = "" }: { className?: string }) {
  return <BotanyImg src={OPEN_JOURNAL_BOOK} className={`sw-open-journal ${className}`.trim()} />;
}
