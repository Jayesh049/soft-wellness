/**
 * One hero per calendar day. The layout never changes. Only the words,
 * the call-to-action labels, and the visual theme do.
 * A later CMS or API can return this same shape.
 */

export type DailyHeroIntent = "reminders" | "doctors" | "consult";

export type DailyHeroTheme = "botanical" | "morning-light" | "clinical-flow" | "neural" | "wellness";

export type DailyHeroConfig = {
  id: string;
  headline: string;
  description: string;
  primaryLabel: string;
  primaryIntent: DailyHeroIntent;
  secondaryLabel: string;
  secondaryIntent: DailyHeroIntent;
  visualTheme: DailyHeroTheme;
  accent: "indigo";
  /** Dedicated art for this theme. Not shared with another theme. */
  asset: string;
};

const DAY_MS = 86_400_000;

export const DAILY_HEROES: DailyHeroConfig[] = [
  {
    id: "morning-light",
    headline: "Small steps. Stronger health.",
    description: "Progress comes from consistency, not perfection.",
    primaryLabel: "Open your list",
    primaryIntent: "reminders",
    secondaryLabel: "View appointments",
    secondaryIntent: "consult",
    visualTheme: "morning-light",
    accent: "indigo",
    asset: "/assets/heroes/morning/day-01.svg",
  },
  {
    id: "clinical-flow",
    headline: "Your health has a rhythm.",
    description: "Understand today's signals and make informed choices.",
    primaryLabel: "See today's list",
    primaryIntent: "reminders",
    secondaryLabel: "View appointments",
    secondaryIntent: "consult",
    visualTheme: "clinical-flow",
    accent: "indigo",
    asset: "/assets/heroes/clinical/day-01.svg",
  },
  {
    id: "botanical",
    headline: "A calmer today builds a healthier tomorrow.",
    description: "Your health journey is a series of small, meaningful steps.",
    primaryLabel: "See today's list",
    primaryIntent: "reminders",
    secondaryLabel: "See your care team",
    secondaryIntent: "doctors",
    visualTheme: "botanical",
    accent: "indigo",
    asset: "/assets/heroes/botanical/day-01.svg",
  },
  {
    id: "neural",
    headline: "Care works better when it is quiet.",
    description: "A short look at what is already on your list is enough.",
    primaryLabel: "Open your list",
    primaryIntent: "reminders",
    secondaryLabel: "See your care team",
    secondaryIntent: "doctors",
    visualTheme: "neural",
    accent: "indigo",
    asset: "/assets/heroes/neural/day-01.svg",
  },
  {
    id: "wellness",
    headline: "Show up softly. That is enough.",
    description: "Wellness is a practice, not a performance.",
    primaryLabel: "See what's waiting",
    primaryIntent: "reminders",
    secondaryLabel: "See your care team",
    secondaryIntent: "doctors",
    visualTheme: "wellness",
    accent: "indigo",
    asset: "/assets/heroes/wellness/day-01.svg",
  },
];

/** Local calendar day, so the switch happens at the user's midnight, not UTC midnight. */
export function localDayIndex(now = new Date()): number {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
}

export function getDailyHero(now = new Date()): DailyHeroConfig {
  const index = Math.abs(localDayIndex(now)) % DAILY_HEROES.length;
  return DAILY_HEROES[index]!;
}

export function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "049_Jayesh kumar singh" -> "Jayesh". Empty stays empty. */
export function firstName(raw: string): string {
  const cleaned = raw.replace(/^\d+_/, "").trim();
  return cleaned.split(/\s+/)[0] ?? "";
}
