/**
 * Take a screenshot of one page as the shared test patient (see global-setup.ts).
 *
 *   node e2e/tools/screenshot.mjs /platform out.png [width] [height]
 *
 * Handy for looking at a signed-in page without logging in by hand.
 */
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [path = "/platform", out = "screenshot.png", width = "1440", height = "900"] = process.argv.slice(2);
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3001";

let token = null;
try {
  token = JSON.parse(readFileSync(join(tmpdir(), "soft-wellness-e2e-session.json"), "utf8")).token;
} catch {
  /* no shared session: the page is captured signed out */
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
await page.addInitScript((t) => {
  if (t) localStorage.setItem("platform_token", t);
  sessionStorage.setItem("aa-welcome-seen", "1");
}, token);
await page.goto(base + path);
await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
// Entrance animations finish within about two seconds.
await page.waitForTimeout(2500);
await page.screenshot({ path: out });
console.log(`saved ${out} (${page.url()})`);
await browser.close();
