import type { IndexedElement } from "./organPanels.js";

function normalizeName(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Alias-matching normalization: also turn `/` and `-` into spaces so
 * "Bilirubin-Direct" → "bilirubin direct" (matches the specific alias, not the
 * bare "bilirubin"), and "SGOT/SGPT" → "sgot sgpt". The SAME function normalizes
 * the alias index (organPanels.ts) so both sides agree.
 */
export function normalizeToken(s: string): string {
  return repairOcrTestNames(s.toLowerCase().replace(/[/-]+/g, " ").replace(/\s+/g, " ").trim());
}

/**
 * Test names that OCR reliably misreads, put back to the printed spelling.
 * Scans read the "1" of HbA1c as a lower-case "l", sometimes split off:
 * "HbAlc", "HbA lc". Takes lower-case text.
 */
export function repairOcrTestNames(s: string): string {
  return s.replace(/\bhba\s?l\s?c\b/g, "hba1c");
}

/**
 * Unit tokens that legitimately contain a slash. These must NOT be read as a
 * ratio: "Sperm Concentration( Million/mi)" is a concentration row whose name
 * merely carries its unit, not an A/B ratio.
 */
const UNIT_WITH_SLASH =
  /\b(?:million|mill|mil|mg|µg|ug|mcg|ng|pg|g|iu|miu|µiu|uiu|mmol|µmol|umol|meq|cells|10\^\d+)\s*\/\s*(?:ml|mi|dl|l|ul|µl|cumm|cu\.?mm|ejaculate|hpf|min|day|hr|kg)\b/gi;

/**
 * A derived-ratio row (unit "Ratio", or a name like "SGOT/SGPT", "A/G Ratio",
 * "Cholesterol : HDL", "BUN/Creatinine") must never bind to a concentration
 * marker. Detected from the RAW name + unit, before slashes are stripped.
 *
 * The name is cleaned first, because a slash inside a *unit* is not a ratio:
 *  - parenthesised segments usually hold the unit — "( Million/mi)", "(mg/dL)"
 *  - a bare unit token can also trail the name — "Sperm Concentration Million/ml"
 * Skipping this cleanup silently dropped every semen concentration row.
 */
export function looksLikeRatioRow(rawName: string, unit?: string): boolean {
  // \b is required: an unanchored /ratio/ matches inside "conce-ratio-n"
  // ("Concentration"), which silently rejected every concentration row.
  if (unit && /\bratio\b/i.test(unit)) return true;
  const nameOnly = rawName
    .replace(/\([^)]*\)?/g, " ") // drop "( Million/mi)" — closed or OCR-truncated
    .replace(UNIT_WITH_SLASH, " ");
  if (/\bratio\b/i.test(nameOnly)) return true;
  return /[a-z]\s*[/:]\s*[a-z]/i.test(nameOnly);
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

/**
 * A row that names or measures another test than the element. Checked on the
 * alias path and on the trained-lexicon path alike.
 * - Haemoglobin is the blood count value only. The longest-alias rule used to
 *   hand it HbA1c ("Glycosylated Haemoglobin (HbA1c)"), plasma free or urine
 *   haemoglobin and the MCH/MCHC indices, which an anaemia rule would misread.
 *   A "%" row is a haemoglobin fraction (A2, F, an OCR-misread A1c) unless it
 *   is named plain haemoglobin, where "%" is the parser's reading of gm% (g/dL).
 * - Albumin is serum albumin (g/dL). Urine albumin and microalbumin rows (mg per
 *   24 h, mg/L, mg/g) are a kidney test: binding them here put a urine value in
 *   the liver panel and the NAFLD fibrosis score.
 * - Fasting glucose: no glucose interval starts at 150 mg/dL or above (ADA
 *   normal is 70 to 99), so such a row is another test, such as "FBG" for
 *   fibrinogen in a coagulation panel (200 to 400 mg/dL).
 */
export function belongsToAnotherTest(namePart: string, elementKey: string, unit?: string, refLow?: number): boolean {
  const u = (unit ?? "").replace(/\s+/g, "");
  if (elementKey === "hemoglobin") {
    if (/a1c|glyc|free|plasma|urine|corpuscular|\bmchc?\b/.test(namePart)) return true;
    if (/mmol\/mol|^(mg|pg|ng|µg|μg|ug)\b/i.test(u)) return true;
    const plainName = namePart.replace(/\([^)]*\)?/g, " ").trim();
    if (u === "%" && !/^(haemoglobin|hemoglobin|hb|hgb)\s*%?$/.test(plainName)) return true;
  }
  if (elementKey === "albumin") {
    if (/micro|urine|urinary|\bacr\b|uacr/.test(namePart)) return true;
    if (/^(mg|µg|μg|ug|mcg)\b/i.test(u)) return true;
  }
  if (elementKey === "fasting-glucose" && refLow !== undefined && refLow >= 150) return true;
  return false;
}

/** Reject false-positive row ↔ biomarker pairings common in Tata 1mg PDFs. */
export function rowMatchesElementGuards(
  namePart: string,
  alias: string,
  elementKey: string,
  unit?: string,
  refLow?: number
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
  // "unsaturated" contains the substring "urate" — never map UIBC → uric acid.
  if (elementKey === "uric-acid" && /unsaturated|uibc|iron\s*binding|tibc/.test(namePart)) {
    return false;
  }
  if (alias === "urate" && !/\burate\b|uric\s*acid/.test(namePart)) return false;
  // Absolute counts must not bind to differential % markers.
  if (/\babsolute\b/.test(namePart)) {
    if (
      elementKey === "neutrophils" ||
      elementKey === "lymphocytes" ||
      elementKey === "monocytes" ||
      elementKey === "eosinophils" ||
      elementKey === "basophils"
    ) {
      return false;
    }
  } else if (elementKey.startsWith("absolute-")) {
    return false;
  }
  // BUN vs urea: keep them distinct (different printed intervals on Tata reports).
  if (elementKey === "urea" && /\bbun\b|blood urea nitrogen|urea nitrogen/.test(namePart)) {
    return false;
  }
  if (elementKey === "bun" && /^urea\b/.test(namePart) && !/nitrogen|bun|blood urea/.test(namePart)) {
    return false;
  }
  // Comment / education lines about testosterone must never become the lab value.
  if (elementKey === "testosterone") {
    if (/diurnal|circadian|variation|elevation in levels|in men, there/.test(namePart)) return false;
    if (unit && /%/.test(unit)) return false;
    if (namePart.length > 40 && !/^(total\s+)?testosterone/.test(namePart)) return false;
  }
  if (elementKey === "urea" && namePart === "urea" && /urease|calculated/.test(namePart)) {
    return false;
  }
  if ((elementKey === "t4" || elementKey === "t3") && namePart.length > 35) return false;
  if (belongsToAnotherTest(namePart, elementKey, unit, refLow)) return false;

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
 * `refLow` is the row's printed lower limit, when the caller has it.
 */
export function scoreRowAgainstIndex(
  testName: string,
  index: Map<string, IndexedElement>,
  unit?: string,
  lexiconExact?: Map<string, string>,
  semenContext?: boolean,
  refLow?: number
): RowMatchScore | null {
  const lexName = normalizeName(testName);
  const namePart = normalizeToken(testName);
  const isRatio = looksLikeRatioRow(testName, unit);

  const lexKey = lexiconExact?.get(lexName) ?? lexiconExact?.get(namePart);
  if (lexKey) {
    const el = findElementByKey(lexKey, index);
    // Even the trained lexicon can carry mislabels (e.g. an old build mapped
    // "sgot/sgpt" → alt). Never let a derived-ratio row win via the lexicon,
    // nor a row that is another test (a urine albumin in mg/L, an Hb fraction).
    if (el && !(isRatio && !/ratio/i.test(el.unit)) && !belongsToAnotherTest(namePart, el.key, unit, refLow)) {
      return { element: el, matchedAlias: namePart, score: 1000 };
    }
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
    // A ratio/derived value must not bind to a non-ratio (concentration) marker.
    if (isRatio && !/ratio/i.test(element.unit)) continue;
    if (!rowMatchesElementGuards(namePart, alias, element.key, unit, refLow)) continue;

    let score = alias.length * 10;
    if (unit && element.unit && unit.toLowerCase().includes(element.unit.toLowerCase().slice(0, 2))) {
      score += 15;
    }
    if (element.key === "calcium" && unit && /mg\/dl/i.test(unit)) score += 40;
    // Prefer absolute-* when the row says Absolute … Count.
    if (/\babsolute\b/.test(namePart) && element.key.startsWith("absolute-")) score += 80;
    if (/\bbun\b|blood urea nitrogen/.test(namePart) && element.key === "bun") score += 80;
    if (/unsaturated|uibc/.test(namePart) && element.key === "uibc") score += 80;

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
