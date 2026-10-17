/**
 * Display-only clean-up for text that comes from data (test names, ranges,
 * book titles, guideline names), so the journal shows no em or en dashes.
 * The value it is given is never changed, only how it reads on screen:
 *   "13 \u2013 17 g/dL"         -> "13 to 17 g/dL"
 *   "Cholesterol \u2013 Total"  -> "Cholesterol, Total"
 *   "1895\u201396", "ICMR\u2013NIN"  -> "1895-96", "ICMR-NIN"
 * A lone "\u2014" is the journal's empty-value placeholder and is returned as it is.
 */
export function noDashes(text: string): string {
  if (!text || text.trim() === "\u2014") return text;
  return text
    .replace(/(\S)[\u2013\u2014](?=\S)/g, "$1-")
    .replace(/(\d)\s*[\u2013\u2014]\s*(?=\d)/g, "$1 to ")
    .replace(/\s*[\u2013\u2014]\s*/g, ", ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
}

/**
 * A one-sided range in words: "≤ 200 mg/dL" -> "200 mg/dL or below",
 * "≥ 40 mg/dL" -> "40 mg/dL or above", "< 5" -> "below 5", "> 5" -> "above 5".
 * Anything else only loses its dashes.
 */
export function plainRange(text: string): string {
  const t = noDashes(text);
  const m = t.match(/^\s*(≤|<=|≥|>=|<|>)\s*(-?\d[\d,]*(?:\.\d+)?)\s*(.*)$/);
  if (!m) return t;
  const [, op, num, rest] = m;
  const amount = `${num}${rest ? ` ${rest.trim()}` : ""}`;
  if (op === "≤" || op === "<=") return `${amount} or below`;
  if (op === "≥" || op === ">=") return `${amount} or above`;
  if (op === "<") return `below ${amount}`;
  return `above ${amount}`;
}
