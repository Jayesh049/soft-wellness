import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { marketplaceOn, sharedPatientToken, signIn } from "./platform-session";

/**
 * Every page should load without throwing, without logging errors, and without
 * a failing call to our own API. This is the widest net in the suite: a broken
 * import, a removed endpoint or a crashing effect on any page fails here.
 */

const PUBLIC_PAGES = [
  // The public home page. Signed out it must not ask /auth/me (that would log a 401).
  "/",
  "/login",
  "/signup",
  "/dashboard",
  "/hub",
  "/test-lab",
  "/chat",
  "/report",
  "/report/organs",
  "/history",
  "/about",
  "/ml/training-status",
  "/ml/api-tokens",
  "/ml/setup",
  "/care/foods",
  "/care/elements",
  "/care/yoga",
  "/diseases/diabetes",
  "/diseases/pneumonia",
];

const SIGNED_IN_PAGES = ["/platform", "/platform/profile", "/platform/reminders", "/platform/settings"];

/** The patient's Doctors & Patients sections: on by default, parked with FEATURE_MARKETPLACE=0. */
const MARKETPLACE_PAGES = ["/platform/appointments", "/platform/care-team", "/platform/messages", "/platform/billing"];

/** Noise that is not a defect in this app. */
const IGNORED_CONSOLE = [
  /accounts\.google\.com/i, // Google sign-in script, blocked or offline in test runs
  /\[GSI_LOGGER\]/i,
  /Download the React DevTools/i,
  /favicon/i,
  // The browser logs this without a URL. Failed requests are checked by status below instead.
  /Failed to load resource/i,
];

type Problems = { errors: string[] };

function watch(page: Page): Problems {
  const problems: Problems = { errors: [] };
  page.on("pageerror", (error) => problems.errors.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (IGNORED_CONSOLE.some((pattern) => pattern.test(text))) return;
    problems.errors.push(`console: ${text.slice(0, 300)}`);
  });
  page.on("response", (response) => {
    // Only our own origin counts: third-party scripts (Google sign-in) fail offline.
    const url = new URL(response.url());
    const ours = url.origin === new URL(page.url()).origin;
    if (ours && response.status() >= 400) {
      problems.errors.push(`http ${response.status()}: ${response.request().method()} ${url.pathname}`);
    }
  });
  return problems;
}

async function settle(page: Page) {
  // Let first-load effects and their API calls finish.
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
}

test.describe("page health", () => {
  for (const path of PUBLIC_PAGES) {
    test(`${path} loads clean`, async ({ page }) => {
      const problems = watch(page);
      const response = await page.goto(path);
      expect(response?.status(), "page status").toBeLessThan(400);
      await settle(page);
      await expect(page.locator("body")).not.toContainText("Something went wrong");
      expect(problems.errors, problems.errors.join("\n")).toEqual([]);
    });
  }
});

test.describe("page health (signed in)", () => {
  for (const path of [...SIGNED_IN_PAGES, ...MARKETPLACE_PAGES]) {
    test(`${path} loads clean`, async ({ page }) => {
      const token = sharedPatientToken();
      test.skip(!token, "Backend API not available for the shared test patient");
      if (MARKETPLACE_PAGES.includes(path)) test.skip(!(await marketplaceOn()), "the marketplace is parked on this API");
      await signIn(page, token!);
      const problems = watch(page);
      const response = await page.goto(path);
      expect(response?.status(), "page status").toBeLessThan(400);
      await settle(page);
      await expect(page.locator("body")).not.toContainText("Something went wrong");
      expect(problems.errors, problems.errors.join("\n")).toEqual([]);
    });
  }
});
