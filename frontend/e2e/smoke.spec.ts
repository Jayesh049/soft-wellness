import { expect, test } from "./fixtures";

test.describe("public smoke", () => {
  test("home redirects unauthenticated users to login", async ({ page }) => {
    await page.goto("/");
    // Root splash holds ~2s (MIN_LOADER_MS) before client replace → /login
    await expect(page).toHaveURL(/\/login$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });

  test("login page renders sign-in form", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
    await expect(page.getByLabel(/^email$/i)).toBeVisible();
    await expect(page.getByLabel(/^password$/i)).toBeVisible();
    await expect(page.locator("form").getByRole("button", { name: /^sign in$/i })).toBeVisible();
    await expect(page.locator(".auth-tab", { hasText: /^Sign up$/i })).toBeVisible();
  });

  test("signup page renders create-account form", async ({ page }) => {
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
    await expect(page.getByLabel(/full name/i)).toBeVisible();
    await expect(page.getByLabel(/^email$/i)).toBeVisible();
    await expect(page.getByLabel(/^password$/i)).toBeVisible();
    await expect(page.locator("form").getByRole("button", { name: /^sign up$/i })).toBeVisible();
  });

  test("login ↔ signup tabs switch between the two forms", async ({ page }) => {
    await page.goto("/login");
    await page.locator(".auth-tab", { hasText: /^Sign up$/i }).click();
    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
    await page.locator(".auth-tab", { hasText: /^Sign in$/i }).click();
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });
});
