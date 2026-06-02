/**
 * Extract lab measurements from report text and map them to organ-panel elements.
 * Uses table-row parsing (Tata 1mg / NRL PDFs) + optional PDF-trained lexicon.
 */

import { indexElementsByAlias } from "./organPanels.js";
import { parseLabTableRows } from "./parseLabTableRows.js";
import { scoreRowAgainstIndex } from "./matchLabRowToElement.js";
import { getReportLexiconNameMap } from "./reportLexicon.js";

export type ExtractedMeasurement = {
  elementKey: string;
  organSlug: string;
  matchedAlias: string;
  value: number;
  unit?: string;
  raw: string;
};

const UNITS =
  "g/dl|mg/dl|g/dL|mg/dL|u/l|U/L|mEq/L|meq/l|mmol/l|%|mg/L|ng/ml|ng/mL|pg/ml|μg/dL|ug/dL|10\\^3|/μL|/µL|mm/hr|ratio|iu/l|mIU/L";

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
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

  for (const row of parseLabTableRows(text)) {
    const match = scoreRowAgainstIndex(row.testName, index, row.unit, lexicon);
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

    const re = aliasValueRegex(alias);
    const m = re.exec(haystack);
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
