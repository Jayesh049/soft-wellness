import { expect, test } from "./fixtures";
import { marketplaceOn, sharedPatientToken, signIn } from "./platform-session";

/**
 * Care Team is part of the doctor marketplace, which is on by default. The URL
 * is auth-gated in both modes; a signed-in patient sees the doctor list when
 * the marketplace is on, and lands on the platform home when it is parked.
 */
test.describe("care team", () => {
  test("unauthenticated care-team redirects to login", async ({ page }) => {
    await page.goto("/platform/care-team");
    await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  });

  test("signed-in patient sees the care team and its doctors", async ({ page }) => {
    test.skip(!(await marketplaceOn()), "the marketplace is parked on this API");
    const token = sharedPatientToken();
    test.skip(!token, "Backend API not available for the shared test patient");
    await signIn(page, token!);

    await page.goto("/platform/care-team");
    await expect(page).toHaveURL(/\/platform\/care-team$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1, name: /care team/i })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("searchbox").or(page.getByPlaceholder(/search by name/i)).first()).toBeVisible();
  });

  test("signed-in patient opening care-team lands on platform home when parked", { tag: "@parked" }, async ({ page }) => {
    test.skip(await marketplaceOn(), "the marketplace is on; parked checks run with FEATURE_MARKETPLACE=0");
    const token = sharedPatientToken();
    test.skip(!token, "Backend API not available for the shared test patient");
    await signIn(page, token!);

    await page.goto("/platform/care-team");
    await expect(page).toHaveURL(/\/platform$/, { timeout: 30_000 });
    await expect(page.getByRole("region", { name: "Today" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /^care team$/i })).toHaveCount(0);
  });
});
