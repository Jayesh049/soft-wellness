import { expect, test } from "./fixtures";

/**
 * Care Team Atlas Focus — public gate + authenticated shell checks.
 * Authenticated tests register via the platform API (backend on 3333).
 */
const API = process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333";

async function registerPatient(): Promise<string | null> {
  try {
    const email = `pw_ct_${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`;
    const password = "StrongPass!123";
    const reg = await fetch(`${API}/api/platform/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        name: "PW Care Patient",
        role: "PATIENT",
      }),
    });
    if (!reg.ok && reg.status !== 201) return null;
    const login = await fetch(`${API}/api/platform/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!login.ok) return null;
    const data = (await login.json()) as { token?: string };
    return data.token || null;
  } catch {
    return null;
  }
}

test.describe("care team chips", () => {
  test("unauthenticated care-team redirects to login", async ({ page }) => {
    await page.goto("/platform/care-team");
    await expect(page).toHaveURL(/\/login/, { timeout: 30_000 });
  });

  test("authenticated Care Team shows organ chips, map, coverage", async ({ page }) => {
    const token = await registerPatient();
    test.skip(!token, "Backend API not available for register/login");

    await page.addInitScript((t) => {
      try {
        localStorage.setItem("platform_token", t as string);
        sessionStorage.setItem("aa-welcome-seen", "1");
      } catch {
        /* ignore */
      }
    }, token);

    await page.goto("/platform/care-team");
    await expect(page.getByRole("heading", { name: /^care team$/i })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("tablist", { name: /organs/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /liver/i }).first()).toBeVisible();
    await expect(page.getByRole("tab", { name: /diabetes/i }).first()).toBeVisible();
    await expect(page.getByLabel(/live map of nearby hospitals/i)).toBeVisible();
    await expect(page.getByRole("group", { name: /hospital coverage/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^nearby$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^all india$/i })).toBeVisible();
    await expect(page.getByRole("region", { name: /hospital matches/i })).toBeVisible();

    await page.getByRole("tab", { name: /liver/i }).first().click();
    await expect(page.getByRole("tab", { name: /liver/i }).first()).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });
});
