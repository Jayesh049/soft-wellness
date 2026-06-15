import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

/** Portable Node 20 — used when system Node is too old or misconfigured. */
export const BUNDLED_NODE = path.join(repoRoot, ".tools", "node-v20.18.0-win-x64", "node.exe");

export function nodeMajor(version) {
  const m = /^v(\d+)/.exec(String(version ?? ""));
  return m ? Number(m[1]) : 0;
}

/** Node ≥ 18.18 required (see package.json engines). */
export function resolveNodeExe(preferred = process.execPath) {
  const major = nodeMajor(process.version);
  if (major >= 18 && fs.existsSync(preferred)) return preferred;
  if (fs.existsSync(BUNDLED_NODE)) return BUNDLED_NODE;
  return preferred;
}

export function bundledNodeReady() {
  return fs.existsSync(BUNDLED_NODE);
}
