/**
 * Download portable Node 20 into .tools/ (Windows x64).
 * Run: npm run setup:node
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "20.18.0";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const toolsDir = path.join(repoRoot, ".tools");
const extractDir = path.join(toolsDir, `node-v${VERSION}-win-x64`);
const nodeExe = path.join(extractDir, "node.exe");

if (fs.existsSync(nodeExe)) {
  const v = spawnSync(nodeExe, ["--version"], { encoding: "utf8" });
  process.stdout.write(`Bundled Node already present: ${v.stdout?.trim() ?? "unknown"}\n`);
  process.exit(0);
}

const zipName = `node-v${VERSION}-win-x64.zip`;
const zipPath = path.join(toolsDir, zipName);
const url = `https://nodejs.org/dist/v${VERSION}/${zipName}`;

fs.mkdirSync(toolsDir, { recursive: true });
process.stdout.write(`Downloading ${url} ...\n`);

if (process.platform === "win32") {
  const ps = [
    "$ProgressPreference='SilentlyContinue'",
    `Invoke-WebRequest -Uri '${url}' -OutFile '${zipPath}'`,
    `Expand-Archive -Path '${zipPath}' -DestinationPath '${toolsDir}' -Force`,
  ].join("; ");
  const r = spawnSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}

process.stderr.write("setup:node auto-download is implemented for Windows only. Install Node 20+ manually.\n");
process.exit(1);
