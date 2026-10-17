// Reader for the rebuilt imaging datasets (Phase 4b split layout), for the Node scripts.
// Mirrors ml/scripts/imaging_common.py:
//
//   <data root>/imaging/<slug>/split.csv     path, group, label, split, cluster
//   <data root>/imaging/<slug>/manifest.csv  path, ..., extra (JSON with "source")
//   ml/datasets/<slug>.json                  neverShow (whole slug) and sources[].neverShow
//
// The data root is IMAGING_DATA_ROOT, else C:\SoftWellnessData on Windows and
// ~/SoftWellnessData elsewhere. Which layout a slug uses comes from the served-model
// config (imaging_disease_config.json, "dataLayout": "split"), never from the mere
// presence of a split.csv. Reads only; writes nothing.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const SPLIT_COLUMNS = ["path", "group", "label", "split", "cluster"];
const PARTS = new Set(["train", "holdout", "external"]);

export function imagingDataRoot() {
  const raw = process.env.IMAGING_DATA_ROOT || (process.platform === "win32" ? "C:\\SoftWellnessData" : join(homedir(), "SoftWellnessData"));
  return resolve(raw);
}

/** "split" when the served-model config entry says so, otherwise "folders". */
export function layoutOf(configEntry) {
  return configEntry?.dataLayout === "split" ? "split" : "folders";
}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function slugDir(dataRoot, slug) {
  if (!/^[a-z0-9_][a-z0-9_-]*$/.test(slug)) throw new Error(`invalid slug ${JSON.stringify(slug)}`);
  return join(dataRoot, "imaging", slug);
}

function checkRelPath(p, where) {
  if (!p || p.startsWith("/") || p.includes("\\") || /^[A-Za-z]:/.test(p) || p.split("/").some((s) => s === "" || s === "." || s === "..")) {
    throw new Error(`${where}: bad path ${JSON.stringify(p)}`);
  }
}

/** Rows of split.csv, validated like imaging_common.read_split (no group or cluster on two sides). */
export function readSplit(dataRoot, slug) {
  const file = join(slugDir(dataRoot, slug), "split.csv");
  if (!existsSync(file)) throw new Error(`${slug}: no split.csv at ${file}`);
  const [header, ...records] = parseCsv(readFileSync(file, "utf8"));
  const cols = header.join(",");
  if (cols !== SPLIT_COLUMNS.join(",") && cols !== SPLIT_COLUMNS.slice(0, 4).join(",")) throw new Error(`${file}: unexpected header ${cols}`);
  const seen = new Set();
  const sideOf = new Map();
  return records.map((rec, i) => {
    const [path, group, label, split, cluster = group] = rec;
    const where = `${file}:${i + 2}`;
    checkRelPath(path, where);
    if (label !== "0" && label !== "1") throw new Error(`${where}: label must be 0 or 1`);
    if (!PARTS.has(split)) throw new Error(`${where}: unknown split ${split}`);
    if (seen.has(path)) throw new Error(`${where}: ${path} listed twice`);
    seen.add(path);
    for (const key of [`group:${group}`, `cluster:${cluster}`]) {
      const other = sideOf.get(key);
      if (other && other !== split) throw new Error(`${file}: ${key} is in both ${other} and ${split}`);
      sideOf.set(key, split);
    }
    return { path, group, label: Number(label), split, cluster };
  });
}

/** path -> dataset source id, from manifest.csv's extra JSON. */
export function readManifestSources(dataRoot, slug) {
  const file = join(slugDir(dataRoot, slug), "manifest.csv");
  const out = new Map();
  if (!existsSync(file)) return out;
  const [header, ...records] = parseCsv(readFileSync(file, "utf8"));
  const pathAt = header.indexOf("path");
  const extraAt = header.indexOf("extra");
  for (const rec of records) {
    let source = "";
    try {
      source = JSON.parse(rec[extraAt] || "{}").source || "";
    } catch {
      source = "";
    }
    out.set(rec[pathAt], source);
  }
  return out;
}

export function readDatasetConfig(repoRoot, slug) {
  const file = join(repoRoot, "ml", "datasets", `${slug}.json`);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8"));
}

/**
 * The images of a split-layout slug that may be shown, per part and label:
 *   { neverShow, holdout: { positive: [...], negative: [...] }, train: {...}, hidden }
 * Each image is { src (absolute), name, sourceFile ("imaging/<slug>/images/..."), source, group }.
 * A slug whose dataset config says neverShow lists nothing; rows from a source with
 * neverShow (and every "external" row) are never offered for display, and their count
 * is "hidden". Training rows are all returned (they are only compared against, never shown).
 */
export function splitImageLists(dataRoot, slug, datasetConfig) {
  const empty = () => ({ positive: [], negative: [] });
  const lists = { neverShow: Boolean(datasetConfig?.neverShow), holdout: empty(), train: empty(), hidden: 0 };
  if (lists.neverShow) return lists;
  const banned = new Set((datasetConfig?.sources ?? []).filter((s) => s.neverShow).map((s) => s.id));
  const sources = readManifestSources(dataRoot, slug);
  const base = slugDir(dataRoot, slug);
  for (const r of readSplit(dataRoot, slug)) {
    const label = r.label === 1 ? "positive" : "negative";
    const source = sources.get(r.path) ?? "";
    const item = { src: join(base, ...r.path.split("/")), name: r.path.split("/").pop(), sourceFile: `imaging/${slug}/${r.path}`, source, group: r.group };
    // Fail closed: when any source of the slug may never be shown, a row whose source the
    // manifest does not name (manifest missing or row absent) is not offered either.
    const showable = !banned.has(source) && !(banned.size && source === "");
    if (r.split === "train") {
      lists.train[label].push(item);
    } else if (r.split === "holdout" && showable) {
      lists.holdout[label].push(item);
    } else {
      lists.hidden++;
    }
  }
  for (const part of [lists.holdout, lists.train]) {
    for (const label of ["positive", "negative"]) part[label].sort((a, b) => (a.sourceFile < b.sourceFile ? -1 : a.sourceFile > b.sourceFile ? 1 : 0));
  }
  return lists;
}
