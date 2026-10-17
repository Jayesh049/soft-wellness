import { expect, test } from "./fixtures";
import { marketplaceExpected } from "./platform-session";

/**
 * UI-only auth checks (no live API required for empty-submit / validation).
 * Full register/login against the API belongs in scripts/test-platform-flows.mjs.
 */
test.describe("auth form", () => {
  test("empty sign-in keeps user on login (HTML required fields)", async ({ page }) => {
    await page.goto("/login");
    await page.locator("form").getByRole("button", { name: /^sign in to your dashboard$/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });

  // Doctor accounts belong to the marketplace, which is on by default.
  test("signup offers the patient and doctor roles", async ({ page }) => {
    test.skip(!marketplaceExpected(), "this run tests the parked marketplace");
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Patient", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Doctor", exact: true }).click();
    await expect(page.getByLabel(/specialty/i)).toBeVisible();
  });

  test("signup offers no doctor role while the marketplace is parked", { tag: "@parked" }, async ({ page }) => {
    test.skip(marketplaceExpected(), "the marketplace is on; parked checks run with FEATURE_MARKETPLACE=0");
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
    await expect(page.locator("button.auth-role-btn")).toHaveCount(0);
    await expect(page.getByLabel(/specialty/i)).toHaveCount(0);
    await expect(page.getByLabel(/registration no/i)).toHaveCount(0);
  });
});
