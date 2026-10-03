import { expect, test } from "./fixtures";
import { API, freshSharedToken, marketplaceOn, sharedPatientToken, signIn } from "./platform-session";

/**
 * The Doctors & Patients sections a patient relies on (Appointments, Care team,
 * Messages, Billing) are on by default. Every theme must show them in the menu
 * and open each one without a failed API call: a change that hides a section
 * again fails here.
 */

const THEMES = [
  { id: "nordic", label: "Nordic Morning" },
  { id: "harbor", label: "Deep Harbor" },
  { id: "sage", label: "Sage Journal" },
] as const;

const SECTIONS = [
  { label: "Appointments", path: "/platform/appointments" },
  { label: "Care team", path: "/platform/care-team" },
  { label: "Messages", path: "/platform/messages" },
  { label: "Billing", path: "/platform/billing" },
  { label: "Reminders", path: "/platform/reminders" },
  { label: "Home", path: "/platform" },
];

test.describe("Doctors & Patients sections", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await marketplaceOn()), "the marketplace is parked on this API");
    const token = sharedPatientToken();
    test.skip(!token, "Backend API not available for the shared test patient");
    await signIn(page, token!);
  });

  for (const theme of THEMES) {
    test(`${theme.label}: the menu shows every section and each one opens`, async ({ page }) => {
      await page.addInitScript((id) => {
        try {
          localStorage.setItem("aa-platform-theme", id);
        } catch {
          /* ignore */
        }
      }, theme.id);
      const failedCalls: string[] = [];
      page.on("response", (response) => {
        const url = new URL(response.url());
        if (url.pathname.startsWith("/api/platform/") && (response.status() === 404 || response.status() >= 500)) {
          failedCalls.push(`${response.status()} ${url.pathname}`);
        }
      });

      await page.goto("/platform");
      await expect(page.getByRole("region", { name: "Today", exact: true })).toBeVisible({ timeout: 30_000 });
      const nav = page.getByRole("navigation", { name: "Main" }).first();
      for (const section of SECTIONS) {
        await expect(nav.getByRole("button", { name: section.label, exact: true }), section.label).toBeVisible();
      }
      // The patient/doctor switch is a marketplace control (in the account menu in Nordic Morning).
      expect(await page.locator(".pt-roleswitch").count(), "patient/doctor switch").toBeGreaterThan(0);

      for (const section of SECTIONS) {
        await nav.getByRole("button", { name: section.label, exact: true }).click();
        await expect(page, section.label).toHaveURL(new RegExp(`${section.path.replace(/\//g, "\\/")}$`), { timeout: 30_000 });
        await expect(page.getByRole("heading", { level: 1 }).first(), section.label).toBeVisible({ timeout: 30_000 });
      }

      expect(failedCalls, `failed API calls: ${failedCalls.join(", ")}`).toEqual([]);
    });
  }

  test("Billing says plainly whether a payment moves money", async ({ page, request }) => {
    const config = await request.get(`${API}/api/platform/billing/config`, {
      headers: { Authorization: `Bearer ${await freshSharedToken()}` },
    });
    const payments = ((await config.json()) as { payments?: { testMode?: boolean; available?: boolean } }).payments;

    await page.goto("/platform/billing");
    await expect(page.getByRole("heading", { level: 1, name: /billing/i })).toBeVisible({ timeout: 30_000 });
    if (payments?.testMode) {
      await expect(page.getByText(/test payments?: no money moves/i).first()).toBeVisible();
    } else {
      await expect(page.getByText(/test payments?: no money moves/i)).toHaveCount(0);
    }
    if (!payments?.available) {
      await expect(page.getByRole("button", { name: /^pay /i })).toHaveCount(0);
    }
  });
});
