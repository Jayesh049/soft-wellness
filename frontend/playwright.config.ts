import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3001);
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${port}`;

/**
 * Browser E2E for the Next.js frontend (port 3001 by default).
 *
 * Local:  npm run test:e2e          — starts `next dev` if nothing is on 3001
 * CI:     build first, then test:e2e — uses `next start`
 * Against a running app: PLAYWRIGHT_BASE_URL=http://127.0.0.1:3001 npm run test:e2e
 */
export default defineConfig({
  testDir: "./e2e",
  // Creates the one shared test patient (the API rate-limits sign-ups).
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // One worker: the local `prisma dev` database wedges (P1001) under parallel
  // API traffic from two browsers, and the signed-in specs share one account.
  workers: 1,
  timeout: 60_000,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }], ["list"]]
    : [["list"], ["html", { open: "on-failure" }]],
  outputDir: "test-results",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure"
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] }
    }
  ],
  webServer: {
    // Webpack for local e2e: Turbopack can panic under parallel navigations and
    // leave client routing / auth state stuck (tests then flake on /).
    command: process.env.CI ? "npm run start" : "npm run dev:webpack",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      MCP_API_BASE_URL: process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333"
    }
  }
});
