import type { IndexedElement } from "./organPanels.js";

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

function findElementByKey(
  elementKey: string,
  index: Map<string, IndexedElement>
): IndexedElement | undefined {
  for (const el of index.values()) {
    if (el.key === elementKey) return el;
  }
  return undefined;
}

function aliasMatchesName(namePart: string, alias: string): boolean {
  if (!namePart.includes(alias)) return false;
  if (alias.length <= 4) {
    const idx = namePart.indexOf(alias);
    const before = namePart[idx - 1];
    const after = namePart[idx + alias.length];
    if (before && /[a-z0-9]/.test(before)) return false;
    if (after && /[a-z0-9]/.test(after)) return false;
  }
  return true;
}

/** Reject false-positive row ↔ biomarker pairings common in Tata 1mg PDFs. */
export function rowMatchesElementGuards(
  namePart: string,
  alias: string,
  elementKey: string,
  unit?: string
): boolean {
  if (namePart.includes("non hdl") && (alias.includes("hdl") || elementKey === "ldl")) return false;
  if (elementKey === "wbc" && !/leucocyte|leukocyte|wbc|tlc/.test(namePart)) return false;
  if (elementKey === "rbc" && !/rbc|erythrocyte/.test(namePart)) return false;
  if (elementKey === "tsh" && !/^tsh\b|thyroid stimulating/.test(namePart)) return false;
  if (elementKey === "tsh" && namePart.length > 40) return false;
  if (elementKey === "calcium") {
    if (/oxalate|crystal|phosphate|bone health/.test(namePart)) return false;
    if (!/^calcium\b|serum calcium/.test(namePart)) return false;
    if (unit && !/mg\/dl/i.test(unit)) return false;
  }
  if (elementKey === "phosphorus") {
    if (/phosphatase|phosphate crystal|calcium phosphate|triple phosphate/.test(namePart)) {
      return false;
    }
    if (!/^phosphorus\b|serum phosphorus|inorganic phosphorus/.test(namePart)) return false;
  }
  if (elementKey === "hdl" && namePart.includes("non hdl")) return false;
  if (elementKey === "urea" && namePart === "urea" && /urease|calculated/.test(namePart)) {
    return false;
  }
  if (elementKey === "urea" && /^urea\b/.test(namePart) && !/nitrogen|bun|blood urea/.test(namePart)) {
    return false;
  }
  if ((elementKey === "t4" || elementKey === "t3") && namePart.length > 35) return false;

  return aliasMatchesName(namePart, alias);
}

export type RowMatchScore = {
  element: IndexedElement;
  matchedAlias: string;
  score: number;
};

/**
 * Generic names that only mean a reproductive element inside a semen-analysis
 * report (otherwise "volume"/"ph"/"concentration" are far too generic).
 */
const SEMEN_GENERIC: Record<string, string> = {
  volume: "semen-volume",
  concentration: "sperm-concentration",
  motility: "total-motility",
  "total motility": "total-motility",
  morphology: "sperm-morphology",
  ph: "semen-ph"
};

/**
 * Best organ-panel element for a parsed lab row (longest alias + guards).
 * `semenContext` enables generic semen-row names when the report is a semen analysis.
 */
export function scoreRowAgainstIndex(
  testName: string,
  index: Map<string, IndexedElement>,
  unit?: string,
  lexiconExact?: Map<string, string>,
  semenContext?: boolean
): RowMatchScore | null {
  const namePart = normalizeName(testName);

  const lexKey = lexiconExact?.get(namePart);
  if (lexKey) {
    const el = findElementByKey(lexKey, index);
    if (el) return { element: el, matchedAlias: namePart, score: 1000 };
  }

  if (semenContext) {
    // Match a bare generic name, or one carrying a parenthetical suffix
    // (e.g. "volume : ", "morphology (% normal)").
    const bare = namePart.replace(/\s*[(:].*$/, "").trim();
    const key = SEMEN_GENERIC[namePart] ?? SEMEN_GENERIC[bare];
    if (key) {
      const el = findElementByKey(key, index);
      if (el) return { element: el, matchedAlias: bare, score: 900 };
    }
  }

  let best: RowMatchScore | null = null;

  for (const [alias, element] of index) {
    if (!rowMatchesElementGuards(namePart, alias, element.key, unit)) continue;

    let score = alias.length * 10;
    if (unit && element.unit && unit.toLowerCase().includes(element.unit.toLowerCase().slice(0, 2))) {
      score += 15;
    }
    if (element.key === "calcium" && unit && /mg\/dl/i.test(unit)) score += 40;

    if (!best || score > best.score) {
      best = { element, matchedAlias: alias, score };
    }
  }

  return best;
}

export function matchRowToElement(
  testName: string,
  index: Map<string, IndexedElement>,
  unit?: string,
  lexiconExact?: Map<string, string>,
  semenContext?: boolean
): IndexedElement | null {
  return scoreRowAgainstIndex(testName, index, unit, lexiconExact, semenContext)?.element ?? null;
}
