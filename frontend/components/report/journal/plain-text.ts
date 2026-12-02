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
 * are joined again ("fin- gers" -> "fingers"), stray scan marks (^ ~ | * _ \)
 * go, list numbers lose their inner spaces ("( 1 )" -> "(1)"), and spacing
 * before punctuation is tidied. Page furniture caught in a passage goes too:
 * a running head in capitals with its page number ("WITH AYURVEDIC, UNANI &
 * HOME REMEDIES. 523-"), a page number with its running head or chapter mark
 * at the very start ("64 HATHA YOGA. part of", "76 PRINCIPLES OF HYGIENE
 * [Chap. V. earliest"), a line-end hyphen left before a dash ("time- " then
 * the dash), and the scanner's "8fc." for "&c." reads "etc.".
 */
export function cleanScannedText(text: string): string {
  if (!text) return text;
  const joined = text.replace(/(\p{L})- +(\p{Ll}+)/gu, (whole, before: string, after: string) =>
    KEEP_HYPHEN_BEFORE.test(after) ? whole : `${before}${after}`
  );
  let clean = joined
    .replace(/^\s*(?:\d{1,4}\s+)?(?:[A-Z][A-Z&,'.]+\s+)*\[\s*Chap\.\s+[IVXLC]+\.\s*\]?\s*/, "")
    .replace(/^\s*\d{1,4}\s+(?:[A-Z][A-Z&,'.]+\s+)+(?=\p{Ll})/u, "")
    .replace(/(?:(?<![\p{L}\d])[A-Z&][A-Z&,.']*\s+){2,}[A-Z&][A-Z&,.']*(?:\s+\d{1,4}-?(?=\s|$))?/gu, " ")
    .replace(/(^|\s)\d{1,4}-(?=\s)/g, "$1")
    .replace(/(^|\s)(?:8fc|&c)\./g, "$1etc.")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/[\^~|*_¬\\]+/g, " ")
    .replace(/-\s*([\u2013\u2014])/g, "$1")
    .replace(/\(\s*(\w{1,4})\s*\)/g, "($1)")
    .replace(/\s+([,.;:!?)\u201d])/g, "$1")
    .replace(/([(\u201c])\s+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  // A passage cut out of a page can keep half of a quotation: an unpaired
  // straight quote mark is dropped, since the card adds its own quote marks.
  if ((clean.match(/"/g) ?? []).length % 2 === 1) clean = clean.replace(/"/g, "").replace(/\s{2,}/g, " ").trim();
  // The same for curly quotes: an opening mark with no closing one (or the reverse).
  if ((clean.match(/\u201c/g) ?? []).length !== (clean.match(/\u201d/g) ?? []).length) {
    clean = clean.replace(/[\u201c\u201d]/g, "").replace(/\s{2,}/g, " ").trim();
  }
  return plainDashes(clean);
}

/**
 * Cuts long text at a word boundary and adds an ellipsis. An opening quote
 * mark or bracket left at the cut goes too, so the text never ends in "the “…".
 */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.(\u201c\u2018"]+$/, "")}…`;
}
