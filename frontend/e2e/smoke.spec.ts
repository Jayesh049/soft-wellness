import { expect, test } from "./fixtures";

test.describe("public smoke", () => {
  test("home stays on / and links to sign in and sign up", async ({ page }) => {
    await page.goto("/");
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveCount(1);
    await expect(title).toHaveText("One calm place for patients and their doctors.");
    // The hero, the closing panel and the footer repeat these links, so check the header's own pair.
    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/login");
    await expect(header.getByRole("link", { name: "Create account", exact: true })).toHaveAttribute("href", "/signup");
    // The old start page replaced itself with /login after about 2s. Nothing may do that now.
    await page.waitForTimeout(3_000);
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(title).toBeVisible();
  });

  test("login page renders sign-in form", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
    await expect(page.getByLabel(/^email$/i)).toBeVisible();
    await expect(page.getByLabel(/^password$/i)).toBeVisible();
    await expect(page.locator("form").getByRole("button", { name: /^sign in to your dashboard$/i })).toBeVisible();
    await expect(page.locator(".auth-tab", { hasText: /^Sign up$/i })).toBeVisible();
  });

  test("signup page renders create-account form", async ({ page }) => {
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
    await expect(page.getByLabel(/full name/i)).toBeVisible();
    await expect(page.getByLabel(/^email$/i)).toBeVisible();
    await expect(page.getByLabel(/^password$/i)).toBeVisible();
    await expect(page.locator("form").getByRole("button", { name: /^create your account$/i })).toBeVisible();
  });

  test("login ↔ signup tabs switch between the two forms", async ({ page }) => {
    await page.goto("/login");
    await page.locator(".auth-tab", { hasText: /^Sign up$/i }).click();
    await expect(page.getByRole("heading", { name: /create account/i })).toBeVisible();
    await page.locator(".auth-tab", { hasText: /^Sign in$/i }).click();
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });
});
