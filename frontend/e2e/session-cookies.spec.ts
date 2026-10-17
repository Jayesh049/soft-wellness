import { expect, test } from "./fixtures";
import { API, assertLocalApi } from "./platform-session";

/**
 * The browser session end to end: sign up through the form, hold the session
 * only in httpOnly cookies, renew it silently when the access cookie is gone,
 * and sign out for real (the old refresh token stops working).
 */
test.describe("cookie session", () => {
  test.beforeAll(async () => {
    assertLocalApi();
    const up = await fetch(`${API}/api/ready`).then((r) => r.ok).catch(() => false);
    test.skip(!up && process.env.E2E_REQUIRE_BACKEND !== "1", "API not running");
  });

  test("sign up, silent refresh, sign out", async ({ page, context }) => {
    const email = `pw_cookie_${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`;

    await page.goto("/signup");
    // Exact labels: the password field's show/hide toggle is labelled "Show password".
    await page.getByLabel("Full name", { exact: true }).fill("PW Cookie Patient");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill("StrongPass!123");
    await page.locator("form").getByRole("button", { name: /^create your account$/i }).click();
    await page.waitForURL(/\/platform/, { timeout: 30_000 });
    // Let the platform finish its own session check before touching the cookies.
    await expect(page.getByRole("region", { name: "Today" })).toBeVisible({ timeout: 30_000 });

    // The session is two httpOnly cookies; script on the page can read neither, and no token sits in storage.
    const cookies = await context.cookies();
    const access = cookies.find((c) => c.name === "sw_session");
    const refresh = cookies.find((c) => c.name === "sw_refresh");
    expect(access?.httpOnly).toBe(true);
    expect(refresh?.httpOnly).toBe(true);
    expect(refresh?.path).toBe("/api/platform/auth");
    // The only readable session cookie holds nothing but the access cookie's expiry time.
    const expiry = cookies.find((c) => c.name === "sw_exp");
    expect(expiry?.httpOnly).toBe(false);
    expect(Number(expiry?.value)).toBeGreaterThan(Date.now() / 1000);
    const visible = await page.evaluate(() => ({
      cookie: document.cookie,
      token: localStorage.getItem("platform_token"),
      hint: localStorage.getItem("platform_signed_in"),
    }));
    expect(visible.cookie).not.toContain("sw_session");
    expect(visible.cookie).not.toContain("sw_refresh");
    expect(visible.token).toBeNull();
    expect(visible.hint).toBe("1");

    // The access cookie expires after 15 minutes; drop it now and the page's first API call renews it.
    await context.clearCookies({ name: "sw_session" });
    const renewal = page.waitForResponse((r) => r.url().includes("/api/platform/auth/refresh"), { timeout: 30_000 });
    await page.goto("/history");
    expect((await renewal).status()).toBe(200);
    expect((await context.cookies()).some((c) => c.name === "sw_session")).toBe(true);
    const renewed = (await context.cookies()).find((c) => c.name === "sw_refresh");
    expect(renewed?.value).toBeTruthy();
    expect(renewed?.value).not.toBe(refresh?.value);

    // Sign out from the account menu: both cookies go, and the old refresh token is dead on the server.
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: /sign out/i }).click();
    await page.waitForURL(/\/login/, { timeout: 20_000 });
    const after = await context.cookies();
    expect(after.some((c) => c.name === "sw_session" || c.name === "sw_refresh")).toBe(false);
    const replay = await fetch(`${API}/api/platform/auth/refresh`, {
      method: "POST",
      headers: { Cookie: `sw_refresh=${encodeURIComponent(renewed!.value)}` },
    });
    expect(replay.status).toBe(401);

    // Signed-out pages that need a session send the person to sign in.
    await page.goto("/platform");
    await page.waitForURL(/\/login/, { timeout: 20_000 });
  });
});
