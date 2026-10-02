/** Calendar day-of-year, so everything keyed to the day stays in lockstep. */
export function dayOfYear(now = new Date()): number {
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.abs(Math.floor((now.getTime() - start.getTime()) / 86400000));
}

/** Curated botanicals — one per day. No live image-model call. */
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
