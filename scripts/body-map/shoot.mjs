/**
 * Screenshots the live Body Map with headless Chrome, and measures whether the
 * route overflows horizontally at a given width.
 *
 * The repo has no Playwright/Puppeteer, so this drives the installed Chrome
 * directly. Both harness pages need to be served from the app's own origin
 * (sessionStorage is per-origin), so they are copied into frontend/public for
 * the duration of the run and removed again in a finally block.
 *
 *   node scripts/body-map/shoot.mjs                       # desktop, liver
 *   node scripts/body-map/shoot.mjs --organ kidney
 *   node scripts/body-map/shoot.mjs --width 390 --mobile
 *   node scripts/body-map/shoot.mjs --probe --width 390   # overflow report
 *
 * Requires the dev server on --base (default http://localhost:3001).
 */
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = process.cwd();
const HARNESS = path.join(ROOT, "scripts", "body-map", "harness");
const PUBLIC = path.join(ROOT, "frontend", "public");
const OUT = path.join(ROOT, "docs", "implementation-log", "assets");

const CHROME_CANDIDATES = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
];

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")
    ? process.argv[i + 1]
    : fallback;
}
const has = (name) => process.argv.includes(`--${name}`);

const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!chrome) {
  console.error("No Chrome/Edge found. Checked:\n  " + CHROME_CANDIDATES.join("\n  "));
  process.exit(1);
}

const base = arg("base", "http://localhost:3001");
const organ = arg("organ", "");
const width = Number(arg("width", has("mobile") ? 390 : 1500));
const height = Number(arg("height", has("mobile") ? 1250 : 1180));
const route = arg("route", "/report/results/bodymap");
/** M | F — locks the map to one figure, so the female anchors can be shot too. */
const sex = arg("sex", "");
const name = arg(
  "out",
  has("probe") ? "probe" : `live-${sex ? `${sex.toLowerCase()}-` : ""}${organ || "default"}-${width}`
);

mkdirSync(OUT, { recursive: true });
const copied = [];
try {
  for (const f of ["seed.html", "probe.html"]) {
    const dest = path.join(PUBLIC, `__${f}`);
    copyFileSync(path.join(HARNESS, f), dest);
    copied.push(dest);
  }

  const seed =
    `/__seed.html?to=${encodeURIComponent(route)}` +
    (organ ? `&first=${organ}` : "") +
    (sex ? `&sex=${sex}` : "");
  let url;
  if (has("probe")) {
    url = `${base}/__probe.html?w=${width}&to=${encodeURIComponent(seed)}`;
  } else if (has("mobile")) {
    // Render the route inside a width-locked iframe: headless Chrome has no
    // mobile emulation, so --window-size alone does not give a true 390px layout.
    url = `${base}/__probe.html?w=${width}&h=${height}&show=1&to=${encodeURIComponent(seed)}`;
  } else {
    url = base + seed;
  }

  const file = path.join(OUT, `${name}.png`);
  const r = spawnSync(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      `--window-size=${has("probe") ? 1000 : width + (has("mobile") ? 10 : 0)},${has("probe") ? 900 : height}`,
      "--virtual-time-budget=22000",
      `--screenshot=${file}`,
      url
    ],
    { encoding: "utf8" }
  );
  if (r.status !== 0 && !existsSync(file)) {
    console.error(r.stderr?.slice(-800) ?? "chrome failed");
    process.exit(1);
  }
  console.log(`${file}\n  ${url}`);
} finally {
  for (const f of copied) rmSync(f, { force: true });
}
