/** Daily tip deck: seeded shuffle + used-tip exclusion. */
import type { CareEducationTip } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

export type CareTipCard = {
  id: string;
  slug: string;
  title: string;
  body: string;
  tag: string;
  icon: string;
  tone: string;
  topics: string[];
  source: string | null;
};

export function dayKeyLocal(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function hashSeed(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic shuffle (Fisher–Yates) from seed string. */
export function seededShuffle<T>(items: T[], seed: string): T[] {
  const out = [...items];
  let s = hashSeed(seed);
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

function toCard(t: CareEducationTip): CareTipCard {
  return {
    id: t.id,
    slug: t.slug,
    title: t.title,
    body: t.body,
    tag: t.tag,
    icon: t.icon,
    tone: t.tone,
    topics: t.topics,
    source: t.source,
  };
}

function topicOverlap(topics: string[], conditions: string[]) {
  const c = conditions.map((x) => x.toLowerCase());
  return topics.some((t) => c.some((cond) => cond.includes(t.toLowerCase()) || t.toLowerCase().includes(cond)));
}

export async function getDailyCareTips(opts: {
  userId: string;
  dayKey?: string;
  limit?: number;
  conditions?: string[];
}): Promise<CareTipCard[]> {
  const limit = opts.limit ?? 4;
  const dayKey = opts.dayKey || dayKeyLocal();
  const conditions = (opts.conditions || []).filter(Boolean);

  const all = await prisma.careEducationTip.findMany({ where: { active: true } });
  if (!all.length) return [];

  const used = await prisma.careTipUse.findMany({
    where: { userId: opts.userId, dayKey },
    select: { tipId: true },
  });
  const usedIds = new Set(used.map((u) => u.tipId));
  const unused = all.filter((t) => !usedIds.has(t.id));
  const pool = unused.length ? unused : all;

  const preferred = conditions.length
    ? [...pool].sort((a, b) => Number(topicOverlap(b.topics, conditions)) - Number(topicOverlap(a.topics, conditions)))
    : pool;

  const shuffled = seededShuffle(preferred, `${opts.userId}::${dayKey}`);
  // Keep preferred tips near the front after a light mix: take preferred-first half from sorted, rest shuffled
  const head = preferred.filter((t) => topicOverlap(t.topics, conditions)).slice(0, Math.min(2, limit));
  const headIds = new Set(head.map((t) => t.id));
  const rest = shuffled.filter((t) => !headIds.has(t.id));
  const picked = [...head, ...rest].slice(0, limit);
  return picked.map(toCard);
}

export async function markCareTipUsed(opts: {
  userId: string;
  tipId: string;
  dayKey?: string;
  visibleIds?: string[];
}): Promise<{ replacement: CareTipCard | null }> {
  const dayKey = opts.dayKey || dayKeyLocal();
  const tip = await prisma.careEducationTip.findFirst({ where: { id: opts.tipId, active: true } });
  if (!tip) return { replacement: null };

  await prisma.careTipUse.upsert({
    where: {
      userId_tipId_dayKey: { userId: opts.userId, tipId: tip.id, dayKey },
    },
    create: { userId: opts.userId, tipId: tip.id, dayKey },
    update: { usedAt: new Date() },
  });

  const used = await prisma.careTipUse.findMany({
    where: { userId: opts.userId, dayKey },
    select: { tipId: true },
  });
  const exclude = new Set([...used.map((u) => u.tipId), ...(opts.visibleIds || [])]);
  const candidates = await prisma.careEducationTip.findMany({ where: { active: true } });
  const unused = candidates.filter((t) => !exclude.has(t.id));
  if (!unused.length) return { replacement: null };
  const shuffled = seededShuffle(unused, `${opts.userId}::${dayKey}::replace::${tip.id}`);
  return { replacement: toCard(shuffled[0]!) };
}
