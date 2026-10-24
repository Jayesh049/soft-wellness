/**
 * Extract lab measurements from report text and map them to organ-panel elements.
 * Uses table-row parsing (Tata 1mg / NRL PDFs) + optional PDF-trained lexicon.
 */

import { indexElementsByAlias } from "./organPanels.js";
import { LAB_UNITS, parseLabTableRows } from "./parseLabTableRows.js";
import { belongsToAnotherTest, normalizeToken, repairOcrTestNames, scoreRowAgainstIndex } from "./matchLabRowToElement.js";
import { getReportLexiconNameMap } from "./reportLexicon.js";
import { reportKindOf } from "./buildLabCatalog.js";

export type ExtractedMeasurement = {
  elementKey: string;
  organSlug: string;
  matchedAlias: string;
  value: number;
  unit?: string;
  raw: string;
};

// A value is graded only with a unit (or a printed range), so the free-text scan
// reads every unit the row parser knows, not just a short list: a value whose
// unit it cannot read is shown but not marked high or low (interpretLab.ts).
const UNITS =
  "g/dl|mg/dl|g/dL|mg/dL|u/l|U/L|mEq/L|meq/l|mmol/l|%|mg/L|ng/ml|ng/mL|pg/ml|μg/dL|ug/dL|10\\^3|/μL|/µL|mm/hr|ratio|iu/l|mIU/L|" + LAB_UNITS;

function normalize(s: string): string {
  return repairOcrTestNames(s.toLowerCase().replace(/\s+/g, " ").trim());
}

function aliasPattern(alias: string): string {
  const escaped = alias
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\s+/g, "\\s+");
  if (alias.length <= 4) {
    return `(?<![a-z0-9])${escaped}(?![a-z0-9])`;
  }
  return escaped;
}

function aliasValueRegex(alias: string): RegExp {
  const pat = aliasPattern(alias);
  return new RegExp(
    `${pat}(?:\\s*\\))?\\s*[:=\\-]?\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(${UNITS})?(?:\\s|$)`,
    "i"
  );
}

export function extractMeasurements(text: string): ExtractedMeasurement[] {
  const index = indexElementsByAlias();
  const lexicon = getReportLexiconNameMap();
  // The same report kind the lab table uses, so the Body Map never reads a semen
  // or stool report's "Pus cells 2-4 /hpf" as a urine result the table left out.
  const { semen, context } = reportKindOf(text);
  const notUrineReport = semen || (Boolean(context.stool) && !context.urine);
  const found = new Map<string, ExtractedMeasurement & { score: number }>();

  function consider(
    elementKey: string,
    organSlug: string,
    matchedAlias: string,
    value: number,
    unit: string | undefined,
    raw: string,
    score: number
  ) {
    const prev = found.get(elementKey);
    if (prev && prev.score >= score) return;
    found.set(elementKey, {
      elementKey,
      organSlug,
      matchedAlias,
      value,
      unit,
      raw,
      score
    });
  }

  // Lines of rows the matcher refused as another test (a urine albumin in mg/L,
  // an HbA1c named "Glycated Haemoglobin"): the free-text scan below must not
  // bind the same text that the row match refused.
  const refusedLines: string[] = [];
  for (const row of parseLabTableRows(text)) {
    const namePart = normalizeToken(row.testName);
    for (const [alias, el] of index) {
      if (namePart.includes(alias) && belongsToAnotherTest(namePart, el.key, row.unit, row.refLow)) {
        refusedLines.push(normalize(row.rawLine));
        break;
      }
    }
    // A urine finding with no number ("Nitrite: Positive") is read by the lab
    // catalog only; this scan gives the organ report numbers.
    if (!Number.isFinite(row.value)) continue;
    const match = scoreRowAgainstIndex(row.testName, index, row.unit, lexicon, semen, row.refLow, context);
    if (!match) continue;
    consider(
      match.element.key,
      match.element.organSlug,
      match.matchedAlias,
      row.value,
      row.unit?.toLowerCase(),
      row.rawLine,
      match.score
    );
  }

  const haystack = normalize(text);
  const aliases = [...index.keys()].sort((a, b) => b.length - a.length);

  for (const alias of aliases) {
    const element = index.get(alias)!;
    if (found.has(element.key)) continue;
    if (notUrineReport && element.key.startsWith("urine-") && !alias.includes("urin")) continue;

    if (alias === "hdl" && /non\s+hdl/.test(haystack)) {
      const hdlOnly = /(?:^|\s)hdl\s+([0-9]+(?:\.[0-9]+)?)\s*(?:mg\/dl|mg\/dL)/i.exec(text);
      if (hdlOnly) {
        const value = Number(hdlOnly[1]);
        if (Number.isFinite(value)) {
          consider(element.key, element.organSlug, "hdl", value, "mg/dl", hdlOnly[0].trim(), 50);
          continue;
        }
      }
    }

    const re = new RegExp(aliasValueRegex(alias).source, "gi");
    let m: RegExpExecArray | null = null;
    for (const found of haystack.matchAll(re)) {
      if (refusedLines.some((line) => line.includes(found[0].trim()))) continue;
      m = found as RegExpExecArray;
      break;
    }
    if (!m) continue;

    const value = Number(m[1]);
    if (!Number.isFinite(value)) continue;
    if (alias === "hdl" && haystack.slice(Math.max(0, m.index! - 8), m.index).includes("non ")) {
      continue;
    }

    const unit = m[2]?.trim().toLowerCase();
    consider(
      element.key,
      element.organSlug,
      alias,
      value,
      unit && unit.length <= 16 ? unit : undefined,
      haystack.slice(Math.max(0, m.index! - 4), m.index! + m[0].length + 4).trim(),
      alias.length * 10
    );
  }

  const hdlLine = /(?:^|\s)hdl\s+([0-9]+(?:\.[0-9]+)?)\s*mg\/dl/i.exec(text);
  if (hdlLine) {
    const v = Number(hdlLine[1]);
    const el = [...index.values()].find((e) => e.key === "hdl");
    if (el && Number.isFinite(v)) {
      consider("hdl", el.organSlug, "hdl", v, "mg/dl", hdlLine[0].trim(), 55);
    }
  }

  return [...found.values()].map(({ score: _s, ...rest }) => rest);
}
