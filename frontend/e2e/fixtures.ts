import { expect, test as base } from "@playwright/test";

/**
 * Seeds sessionStorage so WelcomeSplash never blocks pointer events in e2e.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      try {
        sessionStorage.setItem("aa-welcome-seen", "1");
      } catch {
        /* ignore */
      }
    });
    // eslint-disable-next-line react-hooks/rules-of-hooks -- use is Playwright's fixture callback, not a React hook
    await use(page);
  }
});

export { expect };
