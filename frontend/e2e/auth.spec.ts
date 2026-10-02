import { expect, test } from "./fixtures";

/**
 * UI-only auth checks (no live API required for empty-submit / validation).
 * Full register/login against the API belongs in scripts/test-platform-flows.mjs.
 */
test.describe("auth form", () => {
  test("empty sign-in keeps user on login (HTML required fields)", async ({ page }) => {
    await page.goto("/login");
    await page.locator("form").getByRole("button", { name: /^sign in$/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });

  // Doctor accounts belong to the marketplace, which is parked by default.
  test("signup offers no doctor role while the marketplace is parked", async ({ page }) => {
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
    await expect(page.locator("button.auth-role-btn")).toHaveCount(0);
    await expect(page.getByLabel(/specialty/i)).toHaveCount(0);
    await expect(page.getByLabel(/registration no/i)).toHaveCount(0);
  });
});
