/**
 * Resolve ffmpeg/ffprobe executables: bundled .tools/ffmpeg first, then PATH.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const ffmpegRoot = path.join(repoRoot, ".tools", "ffmpeg");

function findBundled() {
  const direct = {
    ffmpeg: path.join(ffmpegRoot, "bin", "ffmpeg.exe"),
    ffprobe: path.join(ffmpegRoot, "bin", "ffprobe.exe"),
  };
  if (fs.existsSync(direct.ffmpeg) && fs.existsSync(direct.ffprobe)) return direct;

  if (!fs.existsSync(ffmpegRoot)) return null;
  for (const entry of fs.readdirSync(ffmpegRoot)) {
    const ffmpeg = path.join(ffmpegRoot, entry, "bin", "ffmpeg.exe");
    const ffprobe = path.join(ffmpegRoot, entry, "bin", "ffprobe.exe");
    if (fs.existsSync(ffmpeg) && fs.existsSync(ffprobe)) {
      return { ffmpeg, ffprobe };
    }
  }
  return null;
}

function onPath(cmd) {
  const which = spawnSync(process.platform === "win32" ? "where" : "which", [cmd], {
    encoding: "utf8",
    shell: true,
  });
  if (which.status !== 0) return null;
  const line = which.stdout.trim().split(/\r?\n/)[0];
  return line || null;
}

export function resolveFfmpeg() {
  const bundled = findBundled();
  if (bundled) return bundled;
  const ffmpeg = onPath(process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
  const ffprobe = onPath(process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
  if (ffmpeg && ffprobe) return { ffmpeg, ffprobe };
  return null;
}
