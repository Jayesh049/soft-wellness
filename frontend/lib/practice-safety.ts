/**
 * The plan's safety exclusions, for the care pages.
 *
 * The 7, 14 or 21-day plan leaves out a practice whose own caution names a risk
 * of a flagged organ (Kapalabhati and Viparita Karani when the heart results
 * need attention). /care/yoga takes its practices from fixed lists and the
 * Ayurveda texts and kept them, so it recommended what the plan had just left
 * out. The rule is the backend's own (src/lifestyle/buildProtocol.ts), read
 * from practice-safety.json, which scripts/export-practice-safety.ts writes.
 */
import safety from "./practice-safety.json";

export type LeftOutPractice = { id: string; name: string; english: string; caution: string };

const BY_ORGAN = (safety as { byOrgan: Record<string, LeftOutPractice[]> }).byOrgan;

/**
 * Letters only, without "a": Sanskrit names are written with and without the
 * short a ("Kapalabhati", "Kapalbhati"), so both spellings give one key.
 */
function nameKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z]/g, "").replace(/a/g, "");
}

/**
 * The practice a free-text name refers to ("Kapalbhati (gentle)", "Viparita
 * Karani"), when the plan leaves it out for one of these flagged organs.
 */
export function leftOutFor(practiceName: string, flaggedOrgans: readonly string[]): LeftOutPractice | undefined {
  const key = nameKey(practiceName);
  if (!key) return undefined;
  for (const organ of flaggedOrgans) {
    for (const p of BY_ORGAN[organ] ?? []) {
      const names = [...p.name.split("/"), p.english].map(nameKey).filter((k) => k.length >= 4);
      if (names.some((k) => key.includes(k))) return p;
    }
  }
  return undefined;
}
