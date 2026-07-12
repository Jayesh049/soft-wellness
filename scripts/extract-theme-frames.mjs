/**
 * Extract frames from theme reference videos for pixel-level theme analysis.
 *
 * Run: npm run theme:extract-frames
 * Requires: .tools/ffmpeg (npm run setup:ffmpeg) or ffmpeg on PATH
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveFfmpeg } from "./resolve-ffmpeg.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const outRoot = path.join(repoRoot, "docs", "theme-frames");

const VIDEOS = [
  { slug: "theme2", file: "theme2.mp4" },
  { slug: "interactive-video", file: "Interactive Video.mp4" },
];

const PERCENT_MARKS = [0, 25, 50, 75, 100];

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed: ${r.stderr || r.stdout}`);
  }
  return r.stdout?.trim() ?? "";
}

function probe(ffprobe, videoPath) {
  const json = run(ffprobe, [
    "-v", "quiet",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    videoPath,
  ]);
  const data = JSON.parse(json);
  const stream = data.streams?.find((s) => s.codec_type === "video") ?? {};
  const duration = Number(data.format?.duration ?? stream.duration ?? 0);
  return {
    duration,
    width: stream.width ?? null,
    height: stream.height ?? null,
    fps: stream.r_frame_rate ?? null,
    codec: stream.codec_name ?? null,
    fileSize: Number(data.format?.size ?? 0),
  };
}

function extractAtTime(ffmpeg, videoPath, outPath, seconds) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  run(ffmpeg, [
    "-y",
    "-ss", String(Math.max(0, seconds)),
    "-i", videoPath,
    "-frames:v", "1",
    "-q:v", "2",
    outPath,
  ], { stdio: ["ignore", "pipe", "pipe"] });
}

function extractKeyframes(ffmpeg, videoPath, keyDir, duration) {
  fs.mkdirSync(keyDir, { recursive: true });
  const fps = duration > 0 ? Math.min(2, 1 / 0.5) : 2;
  run(ffmpeg, [
    "-y",
    "-i", videoPath,
    "-vf", `fps=${fps}`,
    path.join(keyDir, "kf_%04d.png"),
  ], { stdio: ["ignore", "pipe", "pipe"] });
}

function processVideo(ffmpeg, ffprobe, spec) {
  const videoPath = path.join(repoRoot, spec.file);
  if (!fs.existsSync(videoPath)) {
    throw new Error(`Missing video: ${videoPath}`);
  }

  const outDir = path.join(outRoot, spec.slug);
  const keyDir = path.join(outDir, "keyframes");
  fs.mkdirSync(outDir, { recursive: true });

  const meta = probe(ffprobe, videoPath);
  const duration = meta.duration || 1;

  for (const pct of PERCENT_MARKS) {
    const sec = (pct / 100) * Math.max(0, duration - 0.05);
    const label = `t${String(pct).padStart(3, "0")}`;
    extractAtTime(ffmpeg, videoPath, path.join(outDir, `${label}.png`), sec);
  }

  extractKeyframes(ffmpeg, videoPath, keyDir, duration);

  const paletteScript = path.join(repoRoot, "scripts", "analyze-theme-palette.py");
  let palette = null;
  if (fs.existsSync(paletteScript)) {
    const pr = spawnSync("python", [paletteScript, outDir], { encoding: "utf8" });
    if (pr.status === 0) {
      try {
        palette = JSON.parse(pr.stdout.trim());
      } catch {
        palette = { error: "palette parse failed" };
      }
    }
  }

  const payload = {
    slug: spec.slug,
    source: spec.file,
    ...meta,
    extractedAt: new Date().toISOString(),
    percentFrames: PERCENT_MARKS.map((p) => `t${String(p).padStart(3, "0")}.png`),
    keyframeCount: fs.existsSync(keyDir) ? fs.readdirSync(keyDir).filter((f) => f.endsWith(".png")).length : 0,
    palette,
  };

  fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify(payload, null, 2));
  process.stdout.write(`Extracted ${spec.slug}: ${meta.width}x${meta.height}, ${duration.toFixed(2)}s, ${payload.keyframeCount} keyframes\n`);
  return payload;
}

function main() {
  let bins = resolveFfmpeg();
  if (!bins) {
    process.stdout.write("ffmpeg not found — running setup-ffmpeg.mjs ...\n");
    const setup = spawnSync(process.execPath, [path.join(repoRoot, "scripts", "setup-ffmpeg.mjs")], {
      stdio: "inherit",
    });
    if ((setup.status ?? 1) !== 0) process.exit(setup.status ?? 1);
    bins = resolveFfmpeg();
  }
  if (!bins) {
    process.stderr.write("ffmpeg/ffprobe still unavailable after setup.\n");
    process.exit(1);
  }

  fs.mkdirSync(outRoot, { recursive: true });
  const results = VIDEOS.map((v) => processVideo(bins.ffmpeg, bins.ffprobe, v));
  fs.writeFileSync(path.join(outRoot, "summary.json"), JSON.stringify(results, null, 2));
  process.stdout.write(`Done. Frames in ${outRoot}\n`);
}

main();
