import { expect, test } from "./fixtures";
import { API, marketplaceExpected, marketplaceOn, sharedPatientToken, signIn } from "./platform-session";

/**
 * Phase 1 of the hardening roadmap removed several surfaces; these tests keep
 * them gone. The doctor marketplace is on by default; FEATURE_MARKETPLACE=0
 * parks it, and the tests tagged @parked pin that mode (CI runs them in a
 * separate parked job; they skip against an API with the marketplace on).
 */

const REMOVED_PAGES = ["/agents", "/mcp-tester", "/medical-hub", "/flashcards"];

/** Marketplace routes: 404 when parked, 401 (sign-in needed) when on. */
const MARKETPLACE_API_ROUTES = [
  "/doctors",
  "/care-team/organs",
  "/posts",
  "/consultations",
  "/billing/config",
  "/earnings",
  "/tips/received",
  "/doctors/verification-status",
];

const PARKED_PLATFORM_URLS = [
  "/platform/appointments",
  "/platform/appointments/book",
  "/platform/messages",
  "/platform/billing",
  "/platform/care-team",
];

test.describe("removed pages", () => {
  for (const path of REMOVED_PAGES) {
    test(`${path} is gone (404)`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
    });
  }
});

test.describe("removed and parked API routes", () => {
  test.beforeEach(async ({ request }) => {
    const health = await request.get(`${API}/api/health`).catch(() => null);
    test.skip(!health || !health.ok(), "Backend API not available");
  });

  test("health reports the chat model and the marketplace mode this run expects", { tag: "@mode" }, async ({ request }) => {
    const body = await (await request.get(`${API}/api/health`)).json();
    expect(body.ok).toBe(true);
    expect(typeof body.llmProvider).toBe("string");
    expect(body.features).toEqual({ marketplace: marketplaceExpected() });
  });

  test("healer API is gone", async ({ request }) => {
    expect((await request.get(`${API}/api/healer/status`)).status()).toBe(404);
    expect((await request.post(`${API}/api/healer/fix`, { data: { logText: "x" } })).status()).toBe(404);
    expect((await request.post(`${API}/api/healer/plan`, { data: { logText: "x" } })).status()).toBe(404);
  });

  test("backend tester page is gone", async ({ request }) => {
    expect((await request.get(`${API}/tester`)).status()).toBe(404);
  });

  // The wipe-all DELETE /api/answers route is checked from the source in
  // tests/test-removed-routes.ts: probing it live would wipe every saved answer
  // on an API that still had it.

  test("verification simulator is gone", async ({ request }) => {
    const res = await request.post(`${API}/api/platform/doctors/verification/simulate`, { data: {} });
    expect(res.status()).toBe(404);
  });

  for (const route of MARKETPLACE_API_ROUTES) {
    // 404 and never 401: a 401 from the platform API signs the user out.
    test(`parked marketplace route ${route} answers 404`, { tag: "@parked" }, async ({ request }) => {
      test.skip(await marketplaceOn(), "the marketplace is on; parked checks run with FEATURE_MARKETPLACE=0");
      expect((await request.get(`${API}/api/platform${route}`)).status()).toBe(404);
    });

    test(`marketplace route ${route} asks for a session`, async ({ request }) => {
      test.skip(!(await marketplaceOn()), "the marketplace is parked on this API");
      expect((await request.get(`${API}/api/platform${route}`)).status()).toBe(401);
    });
  }

  test("core platform routes still ask for a session", async ({ request }) => {
    for (const route of ["/auth/me", "/reminders", "/profile", "/settings", "/care-tips/daily"]) {
      expect((await request.get(`${API}/api/platform${route}`)).status(), route).toBe(401);
    }
  });
});

test.describe("platform shell with the marketplace parked", { tag: "@parked" }, () => {
  test.beforeEach(async ({ page }) => {
    test.skip(await marketplaceOn(), "the marketplace is on; parked checks run with FEATURE_MARKETPLACE=0");
    const token = sharedPatientToken();
    test.skip(!token, "Backend API not available for the shared test patient");
    await signIn(page, token!);
  });

  test("home shows the day and reminders, and nothing from the marketplace", async ({ page }) => {
    const failedCalls: string[] = [];
    page.on("response", (response) => {
      if (response.url().includes("/api/") && response.status() >= 400) {
        failedCalls.push(`${response.status()} ${new URL(response.url()).pathname}`);
      }
    });

    await page.goto("/platform");
    // The day's hero is a region named "Today" in all three themes (Nordic Morning is the default).
    const hero = page.getByRole("region", { name: "Today" });
    await expect(hero).toBeVisible({ timeout: 30_000 });
    await expect(hero.getByRole("heading", { level: 1 })).toContainText(/good (morning|afternoon|evening), PW/i);
    await expect(hero.locator('[data-hero-action="primary"]')).toBeVisible();
    // Parked: nothing on the hero leads into the marketplace.
    await expect(hero.getByRole("button", { name: /appointment|care team|doctor|book/i })).toHaveCount(0);

    await expect(page.getByText("Next visit")).toHaveCount(0);
    await expect(page.getByText("No reminders right now.")).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("button", { name: "Home", exact: true })).toBeVisible();
    await expect(nav.getByRole("button", { name: "Reminders", exact: true })).toBeVisible();
    for (const label of ["Appointments", "Care team", "My patients", "Billing", "Earnings", "Messages"]) {
      await expect(nav.getByRole("button", { name: label, exact: true })).toHaveCount(0);
    }
    // Settings lives in the account menu; the patient/doctor view switch is a marketplace control.
    await page.getByRole("button", { name: /^Account menu/ }).click();
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible();
    await expect(page.locator(".pt-roleswitch")).toHaveCount(0);

    // The parked shell must not even ask the API for marketplace data.
    expect(failedCalls, `failed API calls: ${failedCalls.join(", ")}`).toEqual([]);
  });

  test("hero button opens reminders", async ({ page }) => {
    await page.goto("/platform");
    const hero = page.getByRole("region", { name: "Today" });
    await expect(hero).toBeVisible({ timeout: 30_000 });
    await hero.locator('[data-hero-action="primary"]').click();
    await expect(page).toHaveURL(/\/platform\/reminders$/, { timeout: 30_000 });
  });

  for (const url of PARKED_PLATFORM_URLS) {
    test(`direct URL ${url} falls back to platform home`, async ({ page }) => {
      await page.goto(url);
      await expect(page).toHaveURL(/\/platform$/, { timeout: 30_000 });
      await expect(page.getByRole("region", { name: "Today" })).toBeVisible({ timeout: 30_000 });
    });
  }
});

test.describe("pages that referenced removed features", () => {
  test("history no longer offers to clear all saved answers", async ({ page }) => {
    await page.goto("/history");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /clear chat history/i })).toHaveCount(0);
  });

  test("trust center has no tester link and no auto-healer card", async ({ page }) => {
    await page.goto("/about");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('a[href*="/tester"]')).toHaveCount(0);
    await expect(page.getByText(/auto-healer/i)).toHaveCount(0);
  });
});
