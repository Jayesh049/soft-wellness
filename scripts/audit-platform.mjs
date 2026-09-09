/**
 * Platform-wide bug sweep. Drives Chrome over the DevTools Protocol and visits
 * every route in frontend/app, collecting the things a human would never catch
 * by clicking around: console errors, unhandled rejections, failed network
 * requests, hydration mismatches, 404 images, horizontal overflow and clipped
 * or overlapping text.
 *
 * The repo has no Playwright/Puppeteer (see scripts/body-map/shoot.mjs), but it
 * does have `ws`, so we speak CDP directly. That is what makes console and
 * network capture possible at all — the older iframe harness could only measure
 * layout.
 *
 *   node scripts/audit-platform.mjs                     # every route, 1440px
 *   node scripts/audit-platform.mjs --width 390
 *   node scripts/audit-platform.mjs --route /hub        # one route
 *   node scripts/audit-platform.mjs --json out.json
 *
 * Requires the dev server on --base (default http://localhost:3001).
 */
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const WebSocket = require("ws");

const ROOT = process.cwd();
const APP_DIR = path.join(ROOT, "frontend", "app");
const OUT_DIR = path.join(ROOT, "docs", "implementation-log");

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

const base = arg("base", "http://localhost:3001");
const width = Number(arg("width", 1440));
const height = Number(arg("height", 1000));
const only = arg("route", "");
const port = Number(arg("port", 9222));
const settleMs = Number(arg("settle", 3500));

/* ─────────────────────────── route discovery ─────────────────────────── */

/**
 * Turn frontend/app/**\/page.tsx into URL paths. Route groups like (main) are
 * stripped; dynamic segments get a representative value so the page actually
 * renders instead of 404ing.
 */
const DYNAMIC_SAMPLES = {
  "[slug]": "diabetes",
  "[section]": "bodymap",
  "[id]": "demo"
};

function discoverRoutes(dir = APP_DIR, prefix = "") {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (!statSync(full).isDirectory()) continue;
    if (entry.startsWith("_") || entry === "api") continue;

    let seg = entry;
    if (/^\(.*\)$/.test(entry)) seg = ""; // route group — no URL segment
    else if (DYNAMIC_SAMPLES[entry]) seg = DYNAMIC_SAMPLES[entry];
    else if (/^\[.*\]$/.test(entry)) seg = "sample";

    const nextPrefix = seg ? `${prefix}/${seg}` : prefix;
    if (existsSync(path.join(full, "page.tsx"))) out.push(nextPrefix || "/");
    out.push(...discoverRoutes(full, nextPrefix));
  }
  return out;
}

/* ─────────────────────────────── CDP glue ─────────────────────────────── */

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners) fn(msg.method, msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`${method} timed out`));
        }
      }, 30000);
    });
  }
  on(fn) {
    this.listeners.push(fn);
  }
  off(fn) {
    this.listeners = this.listeners.filter((f) => f !== fn);
  }
}

async function httpJson(url) {
  const r = await fetch(url);
  return r.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ───────────────────────── in-page layout probe ───────────────────────── */

/**
 * Runs inside the page. Deliberately conservative: every rule here has to
 * survive on a real, content-heavy app without drowning the report in noise,
 * so each one only fires on damage a user would actually notice.
 */
const PROBE = `(() => {
  const out = { overflow: [], clipped: [], overlap: [], badImg: [], a11y: [], meta: {} };
  const vw = document.documentElement.clientWidth;
  out.meta.scrollWidth = document.documentElement.scrollWidth;
  out.meta.viewport = vw;
  out.meta.title = document.title;
  out.meta.url = location.pathname + location.search;
  out.meta.bodyText = (document.body.innerText || "").trim().length;

  const desc = (el) => {
    const cls = (el.className && el.className.toString ? el.className.toString() : "")
      .split(/\\s+/).filter(Boolean).slice(0, 3).join(".");
    const id = el.id ? "#" + el.id : "";
    return el.tagName.toLowerCase() + id + (cls ? "." + cls : "");
  };
  const vis = (el) => {
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const all = Array.from(document.querySelectorAll("body *"));

  // 1. Horizontal overflow past the viewport.
  for (const el of all) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 2 && r.width > 40 && getComputedStyle(el).position !== "fixed") {
      out.overflow.push({ el: desc(el), right: Math.round(r.right), width: Math.round(r.width) });
    }
  }

  // 2. Text clipped by its own box — the "Digestive System" class of bug.
  //    Only counts when overflow is actually hidden, so scroll containers and
  //    deliberate ellipsis with a title attribute are not reported.
  for (const el of all) {
    if (!vis(el) || el.childElementCount > 0) continue;
    const t = (el.textContent || "").trim();
    if (t.length < 3) continue;
    const s = getComputedStyle(el);
    const hiddenX = s.overflowX === "hidden" || s.overflow === "hidden";
    const hiddenY = s.overflowY === "hidden" || s.overflow === "hidden";
    const clipX = hiddenX && el.scrollWidth > el.clientWidth + 2;
    const clipY = hiddenY && el.scrollHeight > el.clientHeight + 2;
    if ((clipX || clipY) && !el.title && s.textOverflow !== "ellipsis") {
      out.clipped.push({
        el: desc(el),
        text: t.slice(0, 60),
        dir: clipX ? "x" : "y",
        scroll: clipX ? el.scrollWidth : el.scrollHeight,
        client: clipX ? el.clientWidth : el.clientHeight
      });
    }
  }

  // 3. Opaque element sitting on top of text. Catches the overlapping-callout
  //    class of bug. Restricted to leaf text vs positioned siblings so normal
  //    parent/child nesting is not flagged.
  const leaves = all.filter(
    (el) => vis(el) && el.childElementCount === 0 && (el.textContent || "").trim().length > 2
  );
  const floats = all.filter((el) => {
    if (!vis(el)) return false;
    const s = getComputedStyle(el);
    if (s.position !== "absolute" && s.position !== "fixed") return false;
    const bg = s.backgroundColor;
    const opaque = bg && bg !== "transparent" && !/rgba\\(.*,\\s*0(\\.\\d+)?\\)$/.test(bg);
    return opaque || s.backgroundImage !== "none";
  });
  const seen = new Set();
  for (const f of floats) {
    const fr = f.getBoundingClientRect();
    if (fr.width < 8 || fr.height < 8) continue;
    for (const t of leaves) {
      if (f === t || f.contains(t) || t.contains(f)) continue;
      const tr = t.getBoundingClientRect();
      const ox = Math.min(fr.right, tr.right) - Math.max(fr.left, tr.left);
      const oy = Math.min(fr.bottom, tr.bottom) - Math.max(fr.top, tr.top);
      if (ox <= 2 || oy <= 2) continue;
      // Only report when the cover genuinely obscures most of the text box.
      const covered = (ox * oy) / (tr.width * tr.height);
      if (covered < 0.55) continue;
      const fz = Number(getComputedStyle(f).zIndex) || 0;
      const tz = Number(getComputedStyle(t).zIndex) || 0;
      if (fz < tz) continue;
      const key = desc(f) + "|" + desc(t);
      if (seen.has(key)) continue;
      seen.add(key);
      out.overlap.push({
        cover: desc(f),
        text: (t.textContent || "").trim().slice(0, 50),
        covered: Math.round(covered * 100)
      });
    }
  }

  // 4. Broken or unlabelled images.
  for (const img of document.images) {
    if (img.complete && img.naturalWidth === 0) {
      out.badImg.push({ src: img.currentSrc || img.src, reason: "failed to load" });
    } else if (!img.alt && !img.getAttribute("aria-hidden") && vis(img)) {
      out.a11y.push({ el: desc(img), issue: "image has no alt text" });
    }
  }

  // 5. Controls with no accessible name.
  for (const el of document.querySelectorAll("button, a[href], input, select, textarea")) {
    if (!vis(el)) continue;
    const name = (
      (el.getAttribute("aria-label") || "") +
      (el.getAttribute("title") || "") +
      (el.textContent || "") +
      (el.getAttribute("placeholder") || "")
    ).trim();
    const labelled = el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    if (!name && !labelled) {
      out.a11y.push({ el: desc(el), issue: "control has no accessible name" });
    }
  }

  return out;
})()`;

/* ───────────────────────────── the sweep ─────────────────────────────── */

async function auditRoute(cdp, route, seedToken) {
  const findings = {
    route,
    consoleErrors: [],
    exceptions: [],
    netFailures: [],
    hydration: [],
    probe: null,
    finalUrl: null
  };

  const onEvent = (method, params) => {
    if (method === "Runtime.consoleAPICalled") {
      if (params.type !== "error" && params.type !== "assert") return;
      const text = (params.args || [])
        .map((a) => a.value ?? a.description ?? a.unserializableValue ?? "")
        .join(" ")
        .trim();
      if (!text) return;
      if (/hydrat/i.test(text)) findings.hydration.push(text.slice(0, 400));
      else findings.consoleErrors.push(text.slice(0, 400));
    } else if (method === "Runtime.exceptionThrown") {
      const d = params.exceptionDetails || {};
      const text = d.exception?.description || d.text || "unknown exception";
      findings.exceptions.push(String(text).slice(0, 500));
    } else if (method === "Network.responseReceived") {
      const { response, type } = params;
      if (response.status >= 400) {
        findings.netFailures.push({ status: response.status, url: response.url, type });
      }
    } else if (method === "Network.loadingFailed") {
      if (params.canceled) return;
      findings.netFailures.push({ status: "failed", url: params.requestId, type: params.type, error: params.errorText });
    }
  };

  cdp.on(onEvent);
  try {
    await cdp.send("Page.navigate", { url: base + route });
    await sleep(settleMs);
    const res = await cdp.send("Runtime.evaluate", {
      expression: PROBE,
      returnByValue: true,
      awaitPromise: false
    });
    findings.probe = res.result?.value ?? null;
    findings.finalUrl = findings.probe?.meta?.url ?? null;
  } catch (e) {
    findings.exceptions.push(`AUDIT ERROR: ${e.message}`);
  } finally {
    cdp.off(onEvent);
  }
  return findings;
}

function severityOf(f) {
  if (f.exceptions.length) return "critical";
  if (f.netFailures.some((n) => String(n.status).startsWith("5"))) return "critical";
  if (f.probe && f.probe.meta.bodyText < 40) return "critical"; // blank page
  if (f.consoleErrors.length || f.hydration.length) return "high";
  if (f.netFailures.length || (f.probe?.badImg?.length ?? 0)) return "high";
  if ((f.probe?.overflow?.length ?? 0) || (f.probe?.overlap?.length ?? 0)) return "medium";
  if ((f.probe?.clipped?.length ?? 0)) return "medium";
  if ((f.probe?.a11y?.length ?? 0)) return "low";
  return "clean";
}

async function main() {
  const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
  if (!chrome) {
    console.error("No Chrome/Edge found.");
    process.exit(1);
  }

  let routes = only ? [only] : [...new Set(discoverRoutes())].sort();
  // /login and /verify-2fa deliberately redirect; keep them, they still render.
  console.log(`Auditing ${routes.length} route(s) at ${width}x${height} against ${base}\n`);

  const userDir = path.join(
    process.env.TEMP || "/tmp",
    `aa-audit-${Date.now()}`
  );
  const proc = spawn(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDir}`,
      `--window-size=${width},${height}`,
      "about:blank"
    ],
    { stdio: "ignore" }
  );

  let target = null;
  for (let i = 0; i < 50 && !target; i += 1) {
    await sleep(200);
    try {
      const tabs = await httpJson(`http://127.0.0.1:${port}/json/list`);
      target = tabs.find((t) => t.type === "page");
    } catch {
      /* not up yet */
    }
  }
  if (!target) {
    proc.kill();
    console.error(`Chrome did not expose a debugging target on :${port}`);
    process.exit(1);
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  await new Promise((r, j) => {
    ws.once("open", r);
    ws.once("error", j);
  });
  const cdp = new Cdp(ws);

  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 700
  });
  // Seed the same session state the app expects, before any script runs, so
  // report pages render populated instead of bouncing to the upload screen.
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      try {
        sessionStorage.setItem("aa-welcome-seen", "1");
        localStorage.setItem("aa-welcome-seen", "1");
      } catch (e) {}
    `
  });

  const results = [];
  for (const route of routes) {
    process.stdout.write(`  ${route.padEnd(38)}`);
    const f = await auditRoute(cdp, route, null);
    f.severity = severityOf(f);
    results.push(f);
    const p = f.probe;
    const bits = [
      f.exceptions.length && `${f.exceptions.length} exception`,
      f.consoleErrors.length && `${f.consoleErrors.length} console`,
      f.hydration.length && `${f.hydration.length} hydration`,
      f.netFailures.length && `${f.netFailures.length} net`,
      p?.overflow?.length && `${p.overflow.length} overflow`,
      p?.overlap?.length && `${p.overlap.length} overlap`,
      p?.clipped?.length && `${p.clipped.length} clipped`,
      p?.badImg?.length && `${p.badImg.length} img404`,
      p?.a11y?.length && `${p.a11y.length} a11y`
    ].filter(Boolean);
    console.log(`${f.severity.padEnd(9)} ${bits.join(", ") || "clean"}`);
  }

  ws.close();
  proc.kill();

  mkdirSync(OUT_DIR, { recursive: true });
  const jsonPath = arg("json", path.join(OUT_DIR, `platform-audit-${width}.json`));
  writeFileSync(jsonPath, JSON.stringify({ base, width, at: new Date().toISOString(), results }, null, 2));
  console.log(`\nwrote ${jsonPath}`);

  const rank = { critical: 0, high: 1, medium: 2, low: 3, clean: 4 };
  const bad = results.filter((r) => r.severity !== "clean").sort((a, b) => rank[a.severity] - rank[b.severity]);
  console.log(`\n${bad.length}/${results.length} routes have findings.`);
  for (const s of ["critical", "high", "medium", "low"]) {
    const n = results.filter((r) => r.severity === s).length;
    if (n) console.log(`  ${s.padEnd(9)} ${n}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
