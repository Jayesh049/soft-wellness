/**
 * Display helpers for text that comes from data (the practice registry, the
 * protocol builder, the food tables and scanned books). The journal shows no
 * em or en dashes and no scanning debris; the data itself is never changed.
 */

/** The journal's empty-value placeholder: it is data, so it is left alone. */
const EMPTY_VALUE = "\u2014";

/**
 * Number ranges read "30 to 60", and a dash between two phrases becomes a
 * colon (the first one) or a comma (any later one).
 * A number range such as 30 (en dash) 60 seconds reads "30 to 60 seconds"; a dash between two
 * phrases ("stress (em dash) fatty liver") reads "stress: fatty liver".
 */
export function plainDashes(text: string): string {
  if (!text || text.trim() === EMPTY_VALUE) return text;
  let joins = 0;
  return text
    .replace(/(\d)\s*[\u2013\u2014]\s*(?=\d)/g, "$1 to ")
    .replace(/^\s*[\u2013\u2014]\s*/, "")
    .replace(/\s*[\u2013\u2014]\s*/g, () => (joins++ === 0 ? ": " : ", "))
    .replace(/:\s*:/g, ":");
}

/** Short words that may follow a real hyphen ("two- and three-day"): never joined. */
const KEEP_HYPHEN_BEFORE = /^(and|or|nor|to)$/i;

/**
 * Text from a scanned book, made readable: words split across a line break
 * are joined again ("fin- gers" -> "fingers"), stray scan marks (^ ~ | * _)
 * go, list numbers lose their inner spaces ("( 1 )" -> "(1)"), and spacing
 * before punctuation is tidied.
 */
export function cleanScannedText(text: string): string {
  if (!text) return text;
  const joined = text.replace(/(\p{L})- +(\p{Ll}+)/gu, (whole, before: string, after: string) =>
    KEEP_HYPHEN_BEFORE.test(after) ? whole : `${before}${after}`
  );
  let clean = joined
    .replace(/[\^~|*_¬]+/g, " ")
    .replace(/\(\s*(\w{1,4})\s*\)/g, "($1)")
    .replace(/\s+([,.;:!?)])/g, "$1")
    .replace(/([(])\s+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  // A passage cut out of a page can keep half of a quotation: an unpaired
  // straight quote mark is dropped, since the card adds its own quote marks.
  if ((clean.match(/"/g) ?? []).length % 2 === 1) clean = clean.replace(/"/g, "").replace(/\s{2,}/g, " ").trim();
  return plainDashes(clean);
}

/** Cuts long text at a word boundary and adds an ellipsis. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}
