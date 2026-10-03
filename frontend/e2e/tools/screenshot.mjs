/**
 * Take a screenshot of one page as the shared test patient (see global-setup.ts).
 *
 *   node e2e/tools/screenshot.mjs /platform out.png [width] [height]
 *
 * Handy for looking at a signed-in page without logging in by hand.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [path = "/platform", out = "screenshot.png", width = "1440", height = "900"] = process.argv.slice(2);
const base = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3001";

const API = process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333";
const SESSION_FILE = join(tmpdir(), "soft-wellness-e2e-session.json");

/**
 * The shared session's access token, renewed through the API when it is more
 * than a few minutes old. The rotated pair is written back, because the next
 * e2e run presents the stored refresh token and a stale one would look stolen.
 */
async function sharedToken() {
  let stored;
  try {
    stored = JSON.parse(readFileSync(SESSION_FILE, "utf8"));
  } catch {
    return null; // no shared session: the page is captured signed out
  }
  if (!stored?.token) return null;
  if (!stored.refreshToken || Date.now() - (stored.issuedAt ?? 0) < 5 * 60 * 1000) return stored.token;
  const res = await fetch(`${API}/api/platform/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Auth-Mode": "bearer" },
    body: JSON.stringify({ refreshToken: stored.refreshToken })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.token || !body.refreshToken) {
    console.warn(`could not renew the shared session (${res.status}); capturing signed out`);
    return null;
  }
  writeFileSync(SESSION_FILE, JSON.stringify({ token: body.token, refreshToken: body.refreshToken, issuedAt: Date.now() }), "utf8");
  return body.token;
}

const token = await sharedToken();

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: Number(width), height: Number(height) } });
// The session is an httpOnly cookie on the app origin.
if (token) await context.addCookies([{ name: "sw_session", value: token, url: base, httpOnly: true, sameSite: "Lax" }]);
const page = await context.newPage();
await page.addInitScript((signedIn) => {
  if (signedIn) localStorage.setItem("platform_signed_in", "1");
  sessionStorage.setItem("aa-welcome-seen", "1");
}, Boolean(token));
await page.goto(base + path);
await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
// Entrance animations finish within about two seconds.
await page.waitForTimeout(2500);
await page.screenshot({ path: out });
console.log(`saved ${out} (${page.url()})`);
await browser.close();
