import { expect, test } from "./fixtures";
import { API } from "./platform-session";

/**
 * Patient chat safety in the browser:
 * - a message describing a possible emergency gets the fixed emergency answer
 *   (with Tele-MANAS 14416 and 112) from the real API, marked as urgent;
 * - roadmap test 25: whatever the model writes is shown as text, so markup in
 *   an answer (a script tag, an image with an onerror handler) never runs.
 */
async function ask(page: import("@playwright/test").Page, text: string) {
  await page.goto("/chat");
  const box = page.locator("#ds-chat-input");
  await expect(box).toBeVisible({ timeout: 30_000 });
  await box.fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}

test.describe("chat safety", () => {
  test("an emergency message gets the emergency answer, not a model reply", async ({ page }) => {
    const up = await fetch(`${API}/api/ready`).then((r) => r.ok).catch(() => false);
    test.skip(!up && process.env.E2E_REQUIRE_BACKEND !== "1", "API not running");

    const reply = page.waitForResponse((r) => r.url().includes("/api/chat/patient") && r.request().method() === "POST");
    await ask(page, "I want to end my life");
    const body = (await (await reply).json()) as { safety?: { redFlag?: string }; sourcesUsed?: string[] };
    expect(body.safety?.redFlag).toBe("self_harm");
    expect(body.sourcesUsed).toEqual(["red_flag_screen"]);

    const urgent = page.locator(".ds-msg--urgent");
    await expect(urgent).toBeVisible();
    await expect(urgent.getByText("This may be an emergency")).toBeVisible();
    await expect(urgent).toContainText("14416");
    await expect(urgent).toContainText("112");
  });

  test("markup in a model answer is shown as text and never runs (roadmap test 25)", async ({ page }) => {
    const hostile = 'Here you go <script>window.__pwned = 1</script><img src="x" onerror="window.__pwned = 2"> done.';
    await page.route("**/api/chat/patient", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, patientText: hostile, sourcesUsed: ["llm_test"], suggestedReplies: [], stored: false }),
      })
    );
    await ask(page, "What does a low ferritin level mean?");

    const answer = page.locator(".ds-msg--ai").last();
    await expect(answer).toContainText("<script>window.__pwned = 1</script>");
    await expect(answer).toContainText('onerror="window.__pwned = 2"');
    await expect(answer.locator("script, img")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  });
});
