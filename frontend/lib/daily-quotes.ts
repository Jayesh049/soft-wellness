/** One quote per calendar day — index by day-of-year. */
export type DailyQuote = { line: string; note: string };

const QUOTES: DailyQuote[] = [
  { line: "Small steps today, better tomorrow.", note: "Wellness is a journey, not a race. We're here to support you every step of the way." },
  { line: "Breathe in calm. Breathe out hurry.", note: "A slower morning still counts as care." },
  { line: "Your body is listening to how you rest.", note: "Sleep, water, and a kind pause are medicine too." },
  { line: "Gentle is still progress.", note: "You do not have to do everything today." },
  { line: "Care is a practice, not a performance.", note: "Show up softly. That is enough." },
  { line: "Nourish first. Then decide.", note: "A warm meal and a glass of water reset the day." },
  { line: "The next visit is a conversation, not a test.", note: "Write one question for your care team." },
  { line: "Sunlight and stillness belong together.", note: "Step outside for three unhurried minutes." },
  { line: "Healing prefers consistency over intensity.", note: "Tiny habits compound into lasting change." },
  { line: "You are allowed to take up space.", note: "Ask for help. That is part of wellness." },
  { line: "Listen for what feels lighter.", note: "Choose the kinder option when you can." },
  { line: "Water, walk, and a kind word.", note: "Three small acts that always help." },
  { line: "Today's care can be quiet.", note: "A stretch, a meal, a message to someone who cares." },
  { line: "Roots grow in the dark, too.", note: "Rest is not the opposite of progress." },
  { line: "Let one thing be enough.", note: "Finish it gently, then stop." },
];

/** Calendar day-of-year, used so quote and botanical stay in lockstep. */
export function dayOfYear(now = new Date()): number {
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.abs(Math.floor((now.getTime() - start.getTime()) / 86400000));
}

export function quoteForToday(now = new Date()): DailyQuote {
  return QUOTES[dayOfYear(now) % QUOTES.length]!;
}

/** Curated botanicals — one per day, same index as the quote. No live image-model call. */
const BOTANICALS = [
  "/soft-wellness/garden/daily-01.png",
  "/soft-wellness/garden/daily-02.png",
  "/soft-wellness/garden/daily-03.png",
  "/soft-wellness/garden/daily-04.png",
  "/soft-wellness/garden/daily-05.png",
  "/soft-wellness/garden/daily-06.png",
  "/soft-wellness/garden/daily-07.png",
] as const;

export function botanicalForToday(now = new Date()): string {
  return BOTANICALS[dayOfYear(now) % BOTANICALS.length]!;
}
