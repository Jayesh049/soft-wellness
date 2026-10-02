import { expect, test } from "./fixtures";
import { sharedPatientToken, signIn } from "./platform-session";

/**
 * Care Team is part of the doctor marketplace, which is parked by default.
 * These checks pin the parked behaviour: the URL is still auth-gated, and a
 * signed-in patient who opens it lands on the platform home instead.
 */
test.describe("care team (marketplace parked)", () => {
  test("unauthenticated care-team redirects to login", async ({ page }) => {
    await page.goto("/platform/care-team");
    await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  });

  test("signed-in patient opening care-team lands on platform home", async ({ page }) => {
    const token = sharedPatientToken();
    test.skip(!token, "Backend API not available for the shared test patient");
    await signIn(page, token!);

    await page.goto("/platform/care-team");
    await expect(page).toHaveURL(/\/platform$/, { timeout: 30_000 });
    await expect(page.getByRole("region", { name: "Today" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /^care team$/i })).toHaveCount(0);
  });
});
