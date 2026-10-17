/**
 * Display-only wording for data text on the care pages and the Body Health Lab
 * (food notes, ranges, durations, book titles): no em or en dashes on screen.
 *
 * - "7 – 56", "1–2 weeks", "10–15 rounds" read as "7 to 56", "1 to 2 weeks".
 * - A spaced dash between phrases ("tonic — check first") becomes a comma.
 * - A dash joining two words with no spaces ("ICMR–NIN") becomes a hyphen.
 * - The empty-value placeholder "—" on its own is data and stays as it is.
 */
export function plainDashes(text: string): string;
export function plainDashes(text: string | undefined): string | undefined;
export function plainDashes(text: string | undefined): string | undefined {
  if (!text || text === "—" || !/[–—]/.test(text)) return text;
  return text
    .replace(/(\d)\s*[–—]\s*(?=[\d.<>≤≥])/g, "$1 to ")
    .replace(/\s+[–—]\s+/g, ", ")
    .replace(/(\S)[–—](\S)/g, "$1-$2")
    .replace(/\s*[–—]\s*/g, " ");
}
