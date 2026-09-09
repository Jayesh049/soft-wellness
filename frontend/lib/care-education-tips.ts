/** Guest daily tip deck (mirrors data/care/education-tips when API unavailable). */

export type GuestTipCard = {
  id: string;
  slug: string;
  title: string;
  body: string;
  tag: string;
  icon: "droplet" | "sun" | "heart" | "leaf" | "walk";
  tone: string;
};

const GUEST_CATALOG: GuestTipCard[] = [
  { id: "vitamin-d-low", slug: "vitamin-d-low", title: "Vitamin D (Low)", body: "Morning sunlight and vitamin-D rich foods can support bone and immune health.", tag: "Lab tip", icon: "sun", tone: "sun" },
  { id: "cholesterol-awareness", slug: "cholesterol-awareness", title: "Cholesterol awareness", body: "Fiber-rich meals and steady walks help keep lipid markers in a healthier range.", tag: "Nutrition tip", icon: "heart", tone: "heart" },
  { id: "plate-color", slug: "plate-color", title: "Plate color", body: "Aim for leafy greens and colorful vegetables across the week.", tag: "Nutrition tip", icon: "leaf", tone: "leaf" },
  { id: "type-2-diabetes", slug: "type-2-diabetes", title: "Type 2 Diabetes", body: "Your care card lists this condition — ask the assistant for lifestyle-friendly education.", tag: "Profile tip", icon: "droplet", tone: "drop" },
  { id: "hydration-basics", slug: "hydration-basics", title: "Stay hydrated", body: "Sip water through the day. Pale urine is a simple check that you are drinking enough.", tag: "Lifestyle tip", icon: "droplet", tone: "drop" },
  { id: "sleep-reset", slug: "sleep-reset", title: "Sleep window", body: "A steady bedtime and less screen light in the last hour support recovery and mood.", tag: "Lifestyle tip", icon: "sun", tone: "sun" },
  { id: "bp-walks", slug: "bp-walks", title: "Blood pressure walks", body: "Short daily walks and less salty snacks can support healthier blood pressure trends.", tag: "Lifestyle tip", icon: "walk", tone: "leaf" },
  { id: "fiber-first", slug: "fiber-first", title: "Fiber first", body: "Start meals with salad, dal, or veggies so fiber slows sugar spikes and supports lipids.", tag: "Nutrition tip", icon: "leaf", tone: "leaf" },
  { id: "sugar-swaps", slug: "sugar-swaps", title: "Sugar swaps", body: "Swap sweet drinks for water, buttermilk, or unsweetened tea to ease glucose load.", tag: "Nutrition tip", icon: "droplet", tone: "drop" },
  { id: "post-meal-stroll", slug: "post-meal-stroll", title: "Post-meal stroll", body: "A 10-minute walk after meals can blunt glucose rises — especially helpful with diabetes risk.", tag: "Lifestyle tip", icon: "walk", tone: "leaf" },
  { id: "iron-foods", slug: "iron-foods", title: "Iron-rich bites", body: "Pair leafy greens or lentils with vitamin C foods (citrus, amla) to support iron absorption.", tag: "Nutrition tip", icon: "leaf", tone: "leaf" },
  { id: "stress-breath", slug: "stress-breath", title: "Two-minute breath", body: "Slow nasal breathing for two minutes can ease stress spikes that nudge blood pressure up.", tag: "Lifestyle tip", icon: "walk", tone: "leaf" },
];

function dayKeyLocal(d = new Date()) {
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

function seededShuffle<T>(items: T[], seed: string): T[] {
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

const USED_KEY = "willow_care_tips_used";

function readUsed(dayKey: string): string[] {
  try {
    const raw = localStorage.getItem(USED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { dayKey?: string; ids?: string[] };
    if (parsed.dayKey !== dayKey || !Array.isArray(parsed.ids)) return [];
    return parsed.ids;
  } catch {
    return [];
  }
}

function writeUsed(dayKey: string, ids: string[]) {
  try {
    localStorage.setItem(USED_KEY, JSON.stringify({ dayKey, ids }));
  } catch {
    /* ignore */
  }
}

export function guestDailyTips(limit = 4): GuestTipCard[] {
  const dayKey = dayKeyLocal();
  const used = new Set(readUsed(dayKey));
  const unused = GUEST_CATALOG.filter((t) => !used.has(t.id));
  const pool = unused.length ? unused : GUEST_CATALOG;
  return seededShuffle(pool, `guest::${dayKey}`).slice(0, limit);
}

export function guestUseTip(tipId: string, visibleIds: string[]): GuestTipCard | null {
  const dayKey = dayKeyLocal();
  const used = readUsed(dayKey);
  if (!used.includes(tipId)) {
    used.push(tipId);
    writeUsed(dayKey, used);
  }
  const exclude = new Set([...used, ...visibleIds]);
  const unused = GUEST_CATALOG.filter((t) => !exclude.has(t.id));
  if (!unused.length) return null;
  return seededShuffle(unused, `guest::${dayKey}::${tipId}`)[0] ?? null;
}
