// Shared helpers for the nutrition port scripts in scripts/nutrition (DESIGN 4, 2026-10-23).
"use strict";

/** British to US spelling for text ported from the evidence files (the app's copy rule). */
const US = [
  [/\bfibre\b/g, "fiber"], [/\bFibre\b/g, "Fiber"],
  [/\bhaemoglobin\b/g, "hemoglobin"], [/\bHaemoglobin\b/g, "Hemoglobin"],
  [/\bhaematocrit\b/g, "hematocrit"], [/\bHaematocrit\b/g, "Hematocrit"],
  [/\banaemia\b/g, "anemia"], [/\bAnaemia\b/g, "Anemia"], [/\banaemic\b/g, "anemic"],
  [/\bthalassaemia\b/g, "thalassemia"], [/\bhaemolysis\b/g, "hemolysis"],
  [/\bhaemochromatosis\b/g, "hemochromatosis"], [/\bhaem\b/g, "heme"],
  [/\bdiarrhoea\b/g, "diarrhea"], [/\bDiarrhoea\b/g, "Diarrhea"],
  [/\bpaediatrician\b/g, "pediatrician"], [/\bpaediatric\b/g, "pediatric"],
  [/\biodised\b/g, "iodized"], [/\bIodised\b/g, "Iodized"],
  [/\bcolours\b/g, "colors"], [/\bcolour\b/g, "color"], [/\bcoloured\b/g, "colored"],
  [/\blabelled\b/g, "labeled"], [/\bcoeliac\b/g, "celiac"],
  [/\bhypoglycaemia\b/g, "hypoglycemia"], [/\bapnoea\b/g, "apnea"],
  [/\btumour\b/g, "tumor"], [/\bTumour\b/g, "Tumor"],
  [/\bminimise\b/g, "minimize"], [/\bunpasteurised\b/g, "unpasteurized"],
  [/\bageing\b/g, "aging"], [/\bAluminium\b/g, "Aluminum"], [/\baluminium\b/g, "aluminum"],
  [/\bmillilitre\b/g, "milliliter"], [/\blitre\b/g, "liter"],
  [/\bcounselling\b/g, "counseling"], [/\bgrey\b/g, "gray"], [/\bmillilitre\b/g, "milliliter"]
];
function us(s) {
  if (typeof s !== "string") return s;
  let t = s;
  for (const [re, to] of US) t = t.replace(re, to);
  return t;
}

/** A source-id tag at the end of a note ("... (FDA_FISH).") is shown as a source, not as text. */
function stripIdTag(s) {
  return s.replace(/\s*\((?:[A-Z][A-Z0-9_]+(?:\s+[A-Za-z]+\s+[0-9.]+)?(?:,\s*[A-Za-z0-9 .]+)*)\)\.?$/, ".").replace(/\.\.$/, ".");
}

function slugId(name) {
  return name
    .split("(")[0]
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^(.{1,48})-.*$/, (m, head) => (m.length > 48 ? head : m));
}

function q(s) {
  return JSON.stringify(s);
}

/**
 * Replaces the text between the file's BEGIN GENERATED and END GENERATED lines. With check, writes
 * nothing. Returns true when the region differs from the new text.
 */
function writeRegion(file, text, check) {
  const fs = require("fs");
  const src = fs.readFileSync(file, "utf8");
  const begin = src.indexOf("// BEGIN GENERATED");
  const end = src.indexOf("// END GENERATED");
  if (begin < 0 || end < begin) throw new Error("no BEGIN/END GENERATED markers in " + file);
  const head = src.slice(0, src.indexOf("\n", begin) + 1);
  const body = text.endsWith("\n") ? text : text + "\n";
  const next = head + body + src.slice(end);
  const changed = next !== src;
  if (changed && !check) fs.writeFileSync(file, next);
  return changed;
}

module.exports = { us, stripIdTag, slugId, q, writeRegion };
