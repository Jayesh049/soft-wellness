import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

/**
 * Browser steps that more than one spec takes. Moved here unchanged from
 * report-jobs.spec.ts (upload) and chat-safety.spec.ts (ask) so journeys.spec.ts
 * can reuse them: Playwright does not let one spec file import another.
 */

/**
 * The file input is in the server HTML, so a file can be set before the page
 * has hydrated, and that change is never seen. Retried until the page shows
 * the file it took (its name stays on the file card, error or not).
 */
export async function upload(page: Page, name: string, buffer: Buffer) {
  await expect(async () => {
    await page.locator('input[type="file"]').first().setInputFiles({ name, mimeType: "application/pdf", buffer });
    await expect(page.locator(".ds-file__name").filter({ hasText: name })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

/** Open Patient Chat and send one message. */
export async function ask(page: Page, text: string) {
  await page.goto("/chat");
  const box = page.locator("#ds-chat-input");
  await expect(box).toBeVisible({ timeout: 30_000 });
  await box.fill(text);
  await page.getByRole("button", { name: "Send message" }).click();
}
