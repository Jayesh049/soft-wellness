/**
 * Daily board leaves — create + shuffle a leaf arrangement once per calendar day.
 * Uses the Soft Wellness leaf PNG catalog (no AI generation).
 */
import { prisma } from "../lib/prisma.js";
import { dayKeyLocal, seededShuffle } from "./careTipsDaily.js";

export const BOARD_LEAF_CATALOG = [
  "/soft-wellness/care-team/leaves/leaf-01.png",
  "/soft-wellness/care-team/leaves/leaf-02.png",
  "/soft-wellness/care-team/leaves/leaf-03.png",
  "/soft-wellness/care-team/leaves/leaf-04.png",
  "/soft-wellness/care-team/leaves/leaf-05.png",
  "/soft-wellness/care-team/leaves/leaf-06.png",
  "/soft-wellness/care-team/leaves/leaf-07.png",
  "/clinic-desk/leaf-sprig.svg",
] as const;

export type DailyBoardLeafPayload = {
  dayKey: string;
  primarySrc: string;
  leafOrder: string[];
  hue: number;
  rotation: number;
  createdAt: string;
};

function hashSeed(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Ensure today's DailyBoardLeaf row exists (create + shuffle if missing). */
export async function ensureDailyBoardLeaf(dayKey = dayKeyLocal()): Promise<DailyBoardLeafPayload> {
  const existing = await prisma.dailyBoardLeaf.findUnique({ where: { dayKey } });
  if (existing) {
    return {
      dayKey: existing.dayKey,
      primarySrc: existing.primarySrc,
      leafOrder: existing.leafOrder,
      hue: existing.hue,
      rotation: existing.rotation,
      createdAt: existing.createdAt.toISOString(),
    };
  }

  const shuffled = seededShuffle([...BOARD_LEAF_CATALOG], `board-leaf:${dayKey}`);
  const hue = (hashSeed(`${dayKey}:hue`) % 49) - 24;
  const rotation = ((hashSeed(`${dayKey}:rot`) % 25) - 8) + (hashSeed(dayKey) % 10) / 10;

  try {
    const created = await prisma.dailyBoardLeaf.create({
      data: {
        dayKey,
        primarySrc: shuffled[0]!,
        leafOrder: shuffled,
        hue,
        rotation,
      },
    });
    return {
      dayKey: created.dayKey,
      primarySrc: created.primarySrc,
      leafOrder: created.leafOrder,
      hue: created.hue,
      rotation: created.rotation,
      createdAt: created.createdAt.toISOString(),
    };
  } catch {
    // Race: another request created today's row.
    const again = await prisma.dailyBoardLeaf.findUnique({ where: { dayKey } });
    if (again) {
      return {
        dayKey: again.dayKey,
        primarySrc: again.primarySrc,
        leafOrder: again.leafOrder,
        hue: again.hue,
        rotation: again.rotation,
        createdAt: again.createdAt.toISOString(),
      };
    }
    // DB unavailable — still return a deterministic daily shuffle.
    return {
      dayKey,
      primarySrc: shuffled[0]!,
      leafOrder: shuffled,
      hue,
      rotation,
      createdAt: new Date().toISOString(),
    };
  }
}
