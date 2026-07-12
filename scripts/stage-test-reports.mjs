// Stage curated lab-report test files from data/test-reports/ into
// frontend/public/test-reports/ and build a manifest.json so the Test Lab
// page can display + one-click-load them. Reproducible: re-run anytime.
import { mkdirSync, readdirSync, copyFileSync, writeFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcRoot = join(root, "data", "test-reports");
const outRoot = join(root, "frontend", "public", "test-reports");

// folder name -> severity bucket shown in the UI
const SEVERITY = { minor: "minor", average: "average", severe: "severe", samples: "combined" };

function targetsFor(id) {
  const t = [];
  if (/diabet|prediabetes/.test(id)) t.push("diabetes");
  if (/heart|ldl|cholesterol|lipid/.test(id)) t.push("heart-disease");
  if (/kidney|ckd|renal/.test(id)) t.push("kidney-disease");
  if (/liver|nafld|cirrhosis|lft/.test(id)) t.push("liver-disease");
  if (/stroke/.test(id)) t.push("stroke");
  if (/hypertension/.test(id)) t.push("hypertension");
  if (/(^|[-_])tb([-_]|$)|tubercul/.test(id)) t.push("tuberculosis");
  return [...new Set(t)];
}

function humanize(id) {
  return id
    .replace(/^(minor|average|severe)-/, "")
    .replace(/-/g, " ")
    .replace(/\bckd\b/i, "CKD")
    .replace(/\bnafld\b/i, "NAFLD")
    .replace(/\bldl\b/i, "LDL")
    .replace(/\blft\b/i, "LFT")
    .replace(/\bcbc\b/i, "CBC")
    .replace(/\btb\b/i, "TB")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const manifest = [];
for (const folder of Object.keys(SEVERITY)) {
  const dir = join(srcRoot, folder);
  let files = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".txt"));
  } catch {
    continue;
  }
  const outDir = join(outRoot, folder);
  mkdirSync(outDir, { recursive: true });
  for (const f of files) {
    copyFileSync(join(dir, f), join(outDir, f));
    const id = f.replace(/\.txt$/, "");
    manifest.push({
      id,
      file: `/test-reports/${folder}/${f}`,
      title: humanize(id),
      severity: SEVERITY[folder],
      targetSlugs: targetsFor(id),
      bytes: statSync(join(dir, f)).size
    });
  }
}

// stable order: severity rank, then title
const rank = { minor: 0, average: 1, combined: 2, severe: 3 };
manifest.sort((a, b) => (rank[a.severity] - rank[b.severity]) || a.title.localeCompare(b.title));

mkdirSync(outRoot, { recursive: true });
writeFileSync(join(outRoot, "manifest.json"), JSON.stringify(manifest, null, 0));
console.log(`Staged ${manifest.length} test reports -> frontend/public/test-reports/`);
for (const m of manifest) console.log(`  [${m.severity}] ${m.id} -> ${m.targetSlugs.join(",") || "general"}`);
