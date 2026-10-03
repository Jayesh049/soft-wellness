import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { API, freshSharedToken, marketplaceOn, sharedDoctorToken, sharedPatientToken, signIn, signInAsDoctor } from "./platform-session";

/**
 * The Doctors & Patients sections a patient relies on (Appointments, Care team,
 * Messages, Billing) and the ones a doctor relies on (Appointments, My patients,
 * Messages, Earnings) are on by default. Every theme must show them in the menu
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

/**
 * The doctor's menu, with each section's page heading in the three themes.
 * Earnings has no URL of its own (it shares /platform with Home), so its
 * heading is what shows that it opened.
 */
const DOCTOR_SECTIONS = [
  { label: "Appointments", path: "/platform/appointments", heading: /^(your visits|appointments)$/i },
  { label: "My patients", path: "/platform/care-team", heading: /^my patients$/i },
  { label: "Messages", path: "/platform/messages", heading: /^(messages|board questions)$/i },
  { label: "Earnings", path: "/platform", heading: /^earnings$/i },
  { label: "Reminders", path: "/platform/reminders", heading: /^reminders$/i },
  { label: "Home", path: "/platform", heading: /good (morning|afternoon|evening)/i },
];

async function useTheme(page: Page, id: string): Promise<void> {
  await page.addInitScript((theme) => {
    try {
      localStorage.setItem("aa-platform-theme", theme);
    } catch {
      /* ignore */
    }
  }, id);
}

/** Collects 404 and 5xx answers from the platform API while the page is open. */
function watchFailedCalls(page: Page): string[] {
  const failedCalls: string[] = [];
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith("/api/platform/") && (response.status() === 404 || response.status() >= 500)) {
      failedCalls.push(`${response.status()} ${url.pathname}`);
    }
  });
  return failedCalls;
}

test.describe("Doctors & Patients sections", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await marketplaceOn()), "the marketplace is parked on this API");
    const token = sharedPatientToken();
    test.skip(!token, "Backend API not available for the shared test patient");
    await signIn(page, token!);
  });

  for (const theme of THEMES) {
    test(`${theme.label}: the menu shows every section and each one opens`, async ({ page }) => {
      await useTheme(page, theme.id);
      const failedCalls = watchFailedCalls(page);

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
      // An owed invoice (payment-honesty.spec.ts makes one) still shows a Pay button, always disabled.
      await expect(page.getByRole("button", { name: /^pay /i, disabled: false })).toHaveCount(0);
    }
  });
});

test.describe("Doctors & Patients sections for a doctor", () => {
  test.beforeEach(async ({ page }) => {
    test.skip(!(await marketplaceOn()), "the marketplace is parked on this API");
    test.skip(!sharedDoctorToken(), "Backend API not available for the shared test doctor");
    await signInAsDoctor(page);
  });

  for (const theme of THEMES) {
    test(`${theme.label}: the doctor's menu shows every section and each one opens`, async ({ page }) => {
      await useTheme(page, theme.id);
      const failedCalls = watchFailedCalls(page);

      await page.goto("/platform");
      await expect(page.getByRole("region", { name: "Today", exact: true })).toBeVisible({ timeout: 30_000 });
      const nav = page.getByRole("navigation", { name: "Main" }).first();
      for (const section of DOCTOR_SECTIONS) {
        await expect(nav.getByRole("button", { name: section.label, exact: true }), section.label).toBeVisible();
      }

      for (const section of DOCTOR_SECTIONS) {
        await nav.getByRole("button", { name: section.label, exact: true }).click();
        await expect(page, section.label).toHaveURL(new RegExp(`${section.path.replace(/\//g, "\\/")}$`), { timeout: 30_000 });
        await expect(page.getByRole("heading", { level: 1, name: section.heading }).first(), section.label).toBeVisible({ timeout: 30_000 });
      }

      expect(failedCalls, `failed API calls: ${failedCalls.join(", ")}`).toEqual([]);
    });
  }
});
