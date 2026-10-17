// Screenshots of the public home page and the sign-in screen at phone and desktop widths,
// in a visible headless Chromium (the browser pane freezes animations while it is hidden).
// Run from frontend/:  node e2e/tools/welcome-shots.mjs <output folder>
//
// Optional, for checking the home page's motion in every theme:
//   WELCOME_THEMES=nordic,harbor,sage  store each theme first (aa-platform-theme) and shoot all pages per theme
//   WELCOME_FRAMES=300,900,1600        also shoot "/" this many milliseconds after it starts loading (mid-animation)
//   WELCOME_SECTIONS=1                 also scroll "/" section by section and shoot each one mid-reveal and settled,
//                                      then the whole page once everything has been revealed
import { chromium } from "@playwright/test";

const out = process.argv[2] ?? ".";
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3001";
const themes = (process.env.WELCOME_THEMES ?? "").split(",").map((t) => t.trim()).filter(Boolean);
const frames = (process.env.WELCOME_FRAMES ?? "").split(",").map(Number).filter((n) => Number.isFinite(n) && n >= 0);
const sections = process.env.WELCOME_SECTIONS === "1";
// Each section of "/" by name: an id, or a selector for the two that have none.
const SECTIONS = {
  "how-it-works": "#how-it-works",
  "for-doctors": "#for-doctors",
  "honest-ai": "#honest-ai",
  trust: "#trust",
  closing: ".sw-home-closing",
  footer: "footer",
};

const browser = await chromium.launch();
try {
  for (const theme of themes.length ? themes : [null]) {
    for (const [name, width, height] of [["phone", 375, 812], ["desktop", 1280, 800]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      await page.addInitScript((stored) => {
        try {
          sessionStorage.setItem("aa-welcome-seen", "1");
          if (stored) localStorage.setItem("aa-platform-theme", stored);
        } catch {
          /* ignore */
        }
      }, theme);
      const prefix = `${out}/${name}${theme ? `-${theme}` : ""}`;

      for (const route of ["/", "/login", "/signup"]) {
        await page.goto(base + route, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(4000);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        const file = `${prefix}${route === "/" ? "-home" : route.replace("/", "-")}.png`;
        await page.screenshot({ path: file });
        console.log(`${file} overflow=${overflow}`);
      }

      if (frames.length) {
        // One load per frame, so each is taken that long after a fresh start.
        for (const ms of frames) {
          const start = Date.now();
          await page.goto(base + "/", { waitUntil: "commit" });
          await page.waitForSelector("h1");
          await page.waitForTimeout(Math.max(0, ms - (Date.now() - start)));
          const file = `${prefix}-home-t${ms}.png`;
          await page.screenshot({ path: file });
          console.log(file);
        }
      }

      if (sections) {
        await page.goto(base + "/", { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2500);
        for (const [id, selector] of Object.entries(SECTIONS)) {
          const found = await page.evaluate((sel) => {
            const el = document.querySelector(sel);
            if (!el) return false;
            el.scrollIntoView({ block: "start", behavior: "instant" });
            return true;
          }, selector);
          if (!found) continue;
          await page.waitForTimeout(450);
          await page.screenshot({ path: `${prefix}-home-${id}-mid.png` });
          await page.waitForTimeout(2200);
          await page.screenshot({ path: `${prefix}-home-${id}-end.png` });
          console.log(`${prefix}-home-${id}-{mid,end}.png`);
        }
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${prefix}-home-full.png`, fullPage: true });
        console.log(`${prefix}-home-full.png`);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}
