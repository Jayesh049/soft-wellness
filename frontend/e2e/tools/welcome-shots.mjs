// Screenshots of the public home page and the sign-in screen at phone and desktop widths,
// in a visible headless Chromium (the browser pane freezes animations while it is hidden).
// Run from frontend/:  node e2e/tools/welcome-shots.mjs <output folder>
import { chromium } from "@playwright/test";

const out = process.argv[2] ?? ".";
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3001";
const browser = await chromium.launch();
try {
  for (const [name, width, height] of [["phone", 375, 812], ["desktop", 1280, 800]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.addInitScript(() => {
      try {
        sessionStorage.setItem("aa-welcome-seen", "1");
      } catch {
        /* ignore */
      }
    });
    for (const route of ["/", "/login", "/signup"]) {
      await page.goto(base + route, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(4000);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      const file = `${out}/${name}${route === "/" ? "-home" : route.replace("/", "-")}.png`;
      await page.screenshot({ path: file });
      console.log(`${file} overflow=${overflow}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
