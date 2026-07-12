/**
 * Download portable ffmpeg into .tools/ffmpeg/ (Windows x64).
 * Run: node scripts/setup-ffmpeg.mjs
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const toolsDir = path.join(repoRoot, ".tools");
const ffmpegDir = path.join(toolsDir, "ffmpeg");
const ffmpegExe = path.join(ffmpegDir, "bin", "ffmpeg.exe");
const ffprobeExe = path.join(ffmpegDir, "bin", "ffprobe.exe");

function findFfmpegBin() {
  if (fs.existsSync(ffmpegExe) && fs.existsSync(ffprobeExe)) {
    return { ffmpegExe, ffprobeExe };
  }
  const entries = fs.existsSync(ffmpegDir) ? fs.readdirSync(ffmpegDir) : [];
  for (const entry of entries) {
    const candidate = path.join(ffmpegDir, entry, "bin", "ffmpeg.exe");
    const probe = path.join(ffmpegDir, entry, "bin", "ffprobe.exe");
    if (fs.existsSync(candidate) && fs.existsSync(probe)) {
      return { ffmpegExe: candidate, ffprobeExe: probe };
    }
  }
  return null;
}

const existing = findFfmpegBin();
if (existing) {
  process.stdout.write(`Bundled ffmpeg already present: ${existing.ffmpegExe}\n`);
  process.exit(0);
}

if (process.platform !== "win32") {
  process.stderr.write("setup-ffmpeg auto-download is implemented for Windows only. Install ffmpeg manually.\n");
  process.exit(1);
}

const zipName = "ffmpeg-master-latest-win64-gpl.zip";
const zipPath = path.join(toolsDir, zipName);
const url = `https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/${zipName}`;

fs.mkdirSync(toolsDir, { recursive: true });
process.stdout.write(`Downloading ${url} ...\n`);

const ps = [
  "$ProgressPreference='SilentlyContinue'",
  `Invoke-WebRequest -Uri '${url}' -OutFile '${zipPath}'`,
  `Expand-Archive -Path '${zipPath}' -DestinationPath '${ffmpegDir}' -Force`,
].join("; ");

const r = spawnSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "inherit" });
if ((r.status ?? 1) !== 0) process.exit(r.status ?? 1);

const found = findFfmpegBin();
if (!found) {
  process.stderr.write("ffmpeg extracted but binaries not found under .tools/ffmpeg/\n");
  process.exit(1);
}
process.stdout.write(`ffmpeg ready: ${found.ffmpegExe}\n`);
