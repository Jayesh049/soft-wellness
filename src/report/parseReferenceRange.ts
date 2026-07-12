/**
 * Parse a printed "reference range" / "biological reference interval" token as
 * found on lab reports into numeric bounds.
 *
 * Real lab reports print the interval next to each result; using the lab's own
 * printed range (method-specific) is the most accurate way to flag a value.
 * We fall back to built-in standard ranges (organPanels.ts) when none is printed.
 *
 * Handles the common shapes:
 *   "13.0 - 17.0"      → { low: 13, high: 17 }
 *   "4,000 - 11,000"   → { low: 4000, high: 11000 }
 *   "70 – 99"          → { low: 70, high: 99 }  (en/em dash)
 *   "0.4 to 4.0"       → { low: 0.4, high: 4.0 }
 *   "< 200" / "<200"   → { high: 200 }
 *   "<= 5.7" / "≤ 5.7" → { high: 5.7 }
 *   "> 40" / "≥ 40"    → { low: 40 }
 *   "Up to 5.7"        → { high: 5.7 }
 *   "150000-450000 /µL"→ { low: 150000, high: 450000 }  (trailing unit ignored)
 */

export type ParsedRange = {
  low?: number;
  high?: number;
  /** Original (trimmed) text for display. */
  text: string;
};

/** Parse a single number that may carry thousands separators ("4,000" → 4000). */
function num(s: string): number | undefined {
  const n = Number(s.replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : undefined;
}

const NUM = "[0-9][0-9,]*(?:\\.[0-9]+)?";

export function parseReferenceRange(raw: string | undefined | null): ParsedRange | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;

  // Normalise dashes and comparison glyphs so the regexes below are simple.
  const s = text
    .replace(/[‒–—−]/g, "-") // figure/en/em dash, minus → hyphen
    .replace(/≤/g, "<=")
    .replace(/≥/g, ">=")
    .trim();

  // Two-sided: "a - b" or "a to b" (take the FIRST such pair; trailing units ignored).
  // First try with no unit between the numbers, then allow a unit inline
  // ("1.4ml to 5.5ml", "12.5 pg/mL - 166 pg/mL").
  const between =
    new RegExp(`(${NUM})\\s*(?:-|to)\\s*(${NUM})`, "i").exec(s) ??
    new RegExp(`(${NUM})\\s*[a-zµμ/%]+\\s*(?:-|to)\\s*(${NUM})`, "i").exec(s);
  if (between) {
    const low = num(between[1]!);
    const high = num(between[2]!);
    if (low !== undefined && high !== undefined && high >= low) {
      return { low, high, text };
    }
  }

  // Upper-bounded: "< x", "<= x", "up to x", "less than x", "below x".
  const upper = new RegExp(`(?:<=?|up\\s*to|less\\s*than|below|max\\.?)\\s*(${NUM})`, "i").exec(s);
  if (upper) {
    const high = num(upper[1]!);
    if (high !== undefined) return { high, text };
  }

  // Lower-bounded: "> x", ">= x", "greater than x", "above x", "min x".
  const lower = new RegExp(`(?:>=?|greater\\s*than|above|min\\.?)\\s*(${NUM})`, "i").exec(s);
  if (lower) {
    const low = num(lower[1]!);
    if (low !== undefined) return { low, text };
  }

  return null;
}

/** Parse a printed flag token ("H", "High", "L", "Low") → "H" | "L" | "". */
export function parsePrintedFlag(raw: string | undefined | null): "H" | "L" | "" {
  if (!raw) return "";
  const t = raw.trim().toLowerCase();
  if (/^(h|hi|high|↑)\b/.test(t) || t === "h") return "H";
  if (/^(l|lo|low|↓)\b/.test(t) || t === "l") return "L";
  return "";
}
