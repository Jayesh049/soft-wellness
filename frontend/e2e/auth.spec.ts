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

  test("patient role is default on signup", async ({ page }) => {
    await page.goto("/signup");
    const patient = page.locator("button.auth-role-btn", { hasText: /^Patient$/i });
    const doctor = page.locator("button.auth-role-btn", { hasText: /^Doctor$/i });
    await expect(patient).toBeVisible();
    await expect(doctor).toBeVisible();
    await expect(patient).toHaveClass(/on/);
  });

  test("doctor role reveals specialty fields", async ({ page }) => {
    await page.goto("/signup");
    await page.locator("button.auth-role-btn", { hasText: /^Doctor$/i }).click();
    await expect(page.locator("button.auth-role-btn", { hasText: /^Doctor$/i })).toHaveClass(/on/);
    await expect(page.getByLabel(/specialty/i)).toBeVisible();
    await expect(page.getByLabel(/registration no/i)).toBeVisible();
  });
});
