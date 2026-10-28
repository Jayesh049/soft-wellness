import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { ask, upload } from "./page-actions";
import { API, assertLocalApi, signIn } from "./platform-session";

/**
 * Five journeys a patient takes through the app, end to end against the real
 * API, with an accessibility check on every page each one visits:
 *
 *  1. sign up through the form, log out, log back in, land on the signed-in home;
 *  2. upload a shipped sample lab report on the analyzer, see its progress, open
 *     the results journal and find the values under Lab results;
 *  3. open a disease from the hub, run its served model on a held-out example and
 *     see the result with the test set's sample size and interval; a model that is
 *     not served gives its reason and never a score;
 *  4. send a red-flag message in Patient Chat: the emergency answer, not a model reply;
 *  5. find the report from journey 2 in History and in Past reports, open it again
 *     and see the same results.
 *
 * Accessibility: axe-core with the WCAG 2.0 and 2.1 level A and AA rules. A
 * serious or critical violation fails the journey. No rule is turned off.
 *
 * Sign-up budget (global-setup.ts): journey 1 makes this spec's one new account
 * and signs in to it once through the form. Journeys 2 to 5 use the shared test
 * patient from global setup.
 */

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/** Every test account uses this password (fake, local test data only; as in platform-session.ts). */
const PASSWORD = "StrongPass!123";

/** A shipped sample report (synthetic, "Demo Patient") and the text it was made from. */
const SAMPLE_DIR = join(__dirname, "..", "public", "test-reports", "samples");
const SAMPLE_PDF = "cbc-lipid-lft-diabetes.pdf";

/**
 * Results printed on the sample (cbc-lipid-lft-diabetes.txt, next to the PDF)
 * that Lab results must list with the same value.
 */
const SAMPLE_VALUES: Array<{ name: RegExp; value: string }> = [
  { name: /h(a)?emoglobin(?! ?a1c)/i, value: "11.2" },
  { name: /LDL/i, value: "165" },
  { name: /HDL/i, value: "38" },
  { name: /ALT|SGPT/i, value: "78" },
  { name: /HbA1c/i, value: "6.4" },
];

/** Served imaging models whose example images may be shown; the first one the API serves is run. */
const SERVED_CANDIDATES = ["bone-fracture", "lung-cancer", "skin-cancer", "breast-cancer", "brain-tumor"];
/** Models that are not served, from datasets whose images may be shown (never OASIS or NLM Shenzhen). */
const UNSERVED_CANDIDATES = ["cataract", "glaucoma", "covid-19", "diabetic-retinopathy"];

/** "12.3%", "85%" and the like: a percentage anywhere in a string. */
const PERCENT = /\d+(\.\d+)?\s?%/;

type Evaluation =
  | { kind: "held-out"; accuracy: number; n: number; ci95: [number, number] }
  | { kind: "not-served"; notServedReason: string; reason: string }
  | { kind: string };
type Disease = { slug: string; category: string; evaluation: Evaluation };

/** The API must be up, unless this run allows signed-in specs to skip (see global-setup.ts). */
async function requireApi(): Promise<void> {
  assertLocalApi();
  const up = await fetch(`${API}/api/ready`).then((r) => r.ok).catch(() => false);
  test.skip(!up && process.env.E2E_REQUIRE_BACKEND !== "1", "API not running");
}

/**
 * Wait until the page has stopped loading and moving, so axe reads what a person
 * sees. A card that fades in is measured at its final colours, not half
 * transparent: panels that mount after a fetch (the analyzer's sample list)
 * start their entrance animation late, so this waits for the network and then
 * until no entrance animation is left. Looping ones (spinners) are left alone.
 */
async function settle(page: Page): Promise<void> {
  await expect(page.locator(".hj-module-loader, .calm-inline, .calm-loader")).toHaveCount(0, { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.evaluate(async () => {
    await document.fonts.ready;
    const until = Date.now() + 8_000;
    while (Date.now() < until) {
      const ending = document
        .getAnimations()
        .filter((a) => a.playState === "running" && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
        .map((a) => a.finished.catch(() => undefined));
      if (ending.length === 0) return;
      await Promise.race([Promise.all(ending), new Promise((r) => setTimeout(r, 2_000))]);
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    }
  });
}

/** Fail on any serious or critical WCAG 2.0 or 2.1 A/AA violation on the page as it is now. */
async function expectAccessible(page: Page, where: string): Promise<void> {
  await settle(page);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const blocking = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  test.info().annotations.push({
    type: "axe",
    description: `${where}: ${blocking.length} serious or critical, ${violations.length - blocking.length} moderate or minor (${violations.map((v) => `${v.id}:${v.impact}`).join(", ") || "none"})`,
  });
  const found = blocking.map(
    (v) => `${v.id} (${v.impact}, ${v.nodes.length} element${v.nodes.length === 1 ? "" : "s"}): ${v.help}. ${v.nodes
      .slice(0, 3)
      .map((n) => {
        const d = (n.any[0]?.data ?? {}) as { fgColor?: string; bgColor?: string; contrastRatio?: number };
        return `${n.target.join(" ")}${d.contrastRatio ? ` (${d.fgColor} on ${d.bgColor}, ${d.contrastRatio}:1)` : ""}`;
      })
      .join(" | ")}`
  );
  expect(found, `${where}: serious or critical accessibility violations`).toEqual([]);
}

/**
 * Wait for a Health Journal section to be open and loaded. `title` is the h1 the
 * section always has; the overview has none to pass, as it writes its h1 from the
 * results ("Your report has 9 results that need attention").
 */
async function journalSection(page: Page, section: string, title?: string): Promise<void> {
  await page.waitForURL((url) => url.pathname === `/report/results/${section}`, { timeout: 60_000 });
  const main = page.locator(`main.hj-main[data-section="${section}"]`);
  await expect(main).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("navigation", { name: "Journal sections" }).locator('[aria-current="page"]')).toHaveAttribute(
    "href",
    `/report/results/${section}`
  );
  await expect(main.getByRole("heading", { level: 1, ...(title ? { name: title } : {}) })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".hj-root.hj-loading")).toHaveCount(0);
}

/** Open a journal section from its sidebar, as a reader would. */
async function openJournalSection(page: Page, label: string, section: string): Promise<void> {
  await page.getByRole("navigation", { name: "Journal sections" }).getByRole("link", { name: label, exact: true }).click();
  await journalSection(page, section, label);
}

/** Every card under Lab results, "All results" tab: the test's name and its value with the unit. */
async function labCards(page: Page): Promise<Array<{ name: string; value: string }>> {
  await page.getByRole("button", { name: /^All results/ }).click();
  const cards = page.locator(".hj-lab-card");
  await expect(cards.first()).toBeVisible({ timeout: 30_000 });
  return cards.evaluateAll((els) =>
    els.map((el) => ({
      name: (el.querySelector(".hj-lab-card-name")?.textContent ?? "").trim(),
      value: (el.querySelector(".hj-lab-card-value")?.textContent ?? "").replace(/\s+/g, " ").trim(),
    }))
  );
}

test.describe("journey 1: sign up and log in", () => {
  test("a new account through the form, log out, log back in, the signed-in home", async ({ page }) => {
    test.slow();
    await requireApi();
    const name = "PW Journey Patient";
    const email = `pw_journey_${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`;

    await page.goto("/signup");
    await expect(page.getByRole("heading", { level: 1, name: /create account/i })).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page, "/signup");
    // Exact labels: the password field's show/hide toggle is labelled "Show password".
    await page.getByLabel("Full name", { exact: true }).fill(name);
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.locator("form").getByRole("button", { name: /^create your account$/i }).click();

    await page.waitForURL((url) => url.pathname === "/platform", { timeout: 30_000 });
    const today = page.getByRole("region", { name: "Today", exact: true });
    await expect(today).toBeVisible({ timeout: 30_000 });
    const menuButton = page.getByRole("button", { name: `Account menu, ${name}` });
    await expect(menuButton).toBeVisible();
    await expectAccessible(page, "/platform after sign up");

    // Log out from the account menu: the session cookies go and the sign-in page opens.
    await menuButton.click();
    const menuId = await menuButton.getAttribute("aria-controls");
    await page.locator(`[id="${menuId}"]`).getByRole("button", { name: "Log out" }).click();
    await page.waitForURL((url) => url.pathname === "/login", { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1, name: /welcome back/i })).toBeVisible({ timeout: 30_000 });
    expect((await page.context().cookies()).some((c) => c.name === "sw_session" || c.name === "sw_refresh")).toBe(false);
    await expectAccessible(page, "/login after logging out");

    // Log back in with the same account.
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.locator("form").getByRole("button", { name: "Sign in to your dashboard" }).click();
    await page.waitForURL((url) => url.pathname === "/platform", { timeout: 30_000 });
    await expect(today).toBeVisible({ timeout: 30_000 });
    await expect(menuButton).toBeVisible();
    await expectAccessible(page, "/platform after logging back in");
  });
});

test.describe("journeys 2 and 5: a lab report from upload to history", () => {
  // Journey 5 opens what journey 2 analyzed, in the same tab: the History page reads
  // the latest report from this tab's session storage, as it does for a reader.
  test.describe.configure({ mode: "serial" });
  let context: BrowserContext | null = null;
  let page: Page;
  let analyzed: Array<{ name: string; value: string }> = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    await requireApi();
    context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    page = await context.newPage();
    await signIn(page);
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test("2. upload a sample report, see progress, and read its values in Lab results", async () => {
    test.setTimeout(150_000);
    await page.goto("/report");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page, "/report");

    await upload(page, SAMPLE_PDF, readFileSync(join(SAMPLE_DIR, SAMPLE_PDF)));
    await expect(page.getByText("Ready to analyze")).toBeVisible();
    await expectAccessible(page, "/report with the report chosen");

    // A one-page text PDF is read in well under a second, so hold the upload for two
    // seconds to keep the progress on screen long enough to check. The request is sent unchanged.
    await page.route("**/api/report/jobs", async (route) => {
      if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 2_000));
      await route.continue();
    });
    await page.getByRole("button", { name: "Analyze report" }).click();
    const timeline = page.getByRole("region", { name: "Processing timeline" });
    await expect(timeline).toHaveAttribute("aria-busy", "true");
    await expect(timeline.locator('[aria-current="step"]')).toContainText("Analyzing values");
    await expect(timeline.getByText("Working", { exact: true })).toBeVisible();
    await expect(timeline.getByText(/s elapsed/)).toBeVisible();

    await journalSection(page, "overview");
    await page.unroute("**/api/report/jobs");
    await expectAccessible(page, "/report/results/overview");

    await openJournalSection(page, "Lab results", "labs");
    analyzed = await labCards(page);
    for (const { name, value } of SAMPLE_VALUES) {
      const card = analyzed.find((c) => name.test(c.name));
      expect(card, `a Lab results card for ${name}`).toBeTruthy();
      expect(card!.value.startsWith(value), `${card!.name} shows ${value} (it shows ${card!.value})`).toBe(true);
    }
    await expectAccessible(page, "/report/results/labs");
  });

  test("5. the report is in History and Past reports, opens again, and shows the same results", async () => {
    test.setTimeout(120_000);
    expect(analyzed.length, "journey 2 read the values").toBeGreaterThan(0);

    await page.goto("/history");
    const entry = page.locator("button.ds-hist__card").filter({ hasText: SAMPLE_PDF });
    await expect(entry).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page, "/history");

    await entry.click();
    const drawer = page.getByRole("dialog", { name: "Lab report" });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(SAMPLE_PDF);
    await expectAccessible(page, "/history with the report open");

    await drawer.getByRole("link", { name: "Open results" }).click();
    await journalSection(page, "overview");

    // Past reports lists it, marked as the report open now.
    await openJournalSection(page, "Past reports", "journal");
    await expect(page.getByText("Saved to your account.")).toBeVisible();
    const saved = page.locator("article.hj-entry.current");
    await expect(saved).toBeVisible({ timeout: 30_000 });
    await expect(saved).toContainText(SAMPLE_PDF);
    await expect(saved).toContainText("This report");
    // The page falls back to this browser's storage when the journal API fails, and
    // the line above only reflects the sign-in, so ask the account itself: it must
    // hold this report (same file name, same analysis time as the entry on screen).
    const savedAt = await saved.locator("time").getAttribute("datetime");
    const account = await page.request.get("/api/journal/entries");
    expect(account.status(), "GET /api/journal/entries").toBe(200);
    const { entries } = (await account.json()) as { entries: Array<{ filename: string | null; analyzedAt: string }> };
    expect(
      entries.some((e) => e.filename === SAMPLE_PDF && e.analyzedAt === savedAt),
      `the account holds ${SAMPLE_PDF} analyzed at ${savedAt}`
    ).toBe(true);
    await expectAccessible(page, "/report/results/journal (Past reports)");

    await openJournalSection(page, "Lab results", "labs");
    expect(await labCards(page)).toEqual(analyzed);
    await expectAccessible(page, "/report/results/labs, opened again");
  });
});

test.describe("journey 3: a disease detail prediction", () => {
  test("a served model's result carries its sample size and interval; an unserved model gives its reason, never a score", async ({ page, request }) => {
    test.setTimeout(120_000);
    await requireApi();
    const res = await request.get(`${API}/api/diseases`);
    expect(res.ok()).toBe(true);
    const diseases = ((await res.json()) as { diseases: Disease[] }).diseases;
    const served = SERVED_CANDIDATES.map((s) => diseases.find((d) => d.slug === s)).find((d) => d?.evaluation.kind === "held-out");
    const unserved = UNSERVED_CANDIDATES.map((s) => diseases.find((d) => d.slug === s)).find((d) => d?.evaluation.kind === "not-served");
    expect(served, `one of ${SERVED_CANDIDATES.join(", ")} is served`).toBeTruthy();
    expect(unserved, `one of ${UNSERVED_CANDIDATES.join(", ")} is not served`).toBeTruthy();
    await signIn(page);

    await page.goto("/hub");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".ds-dcard").first()).toBeVisible();
    await expectAccessible(page, "/hub");

    // The served model: open it from its card and run a held-out example image.
    await page.locator(`.ds-dcard:visible a[href="/diseases/${served!.slug}"]`).first().click();
    await page.waitForURL((url) => url.pathname === `/diseases/${served!.slug}`, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    const heldOut = served!.evaluation as Extract<Evaluation, { kind: "held-out" }>;
    const [lo, hi] = heldOut.ci95.map((v) => (v * 100).toFixed(0));
    const prediction = page.waitForResponse((r) => r.url().includes(`/api/diseases/${served!.slug}/predict`) && r.request().method() === "POST", {
      timeout: 60_000,
    });
    await page.getByRole("button", { name: "Run example" }).click();
    const answer = await prediction;
    if (answer.status() === 200) {
      const result = page.locator(".ds-detail__output .ds-result");
      await expect(result).toBeVisible({ timeout: 30_000 });
      // The score is the model's raw score, not a probability; the accuracy line has the test set's size and 95% interval.
      await expect(result.locator(".ds-result__conf")).toContainText("Model score, not a probability");
      await expect(result.locator(".ds-result__meta")).toContainText(new RegExp(`n=${heldOut.n} · CI ${lo}\\u2013${hi}%`));
    } else {
      // Only where the run says no imaging service runs (E2E_NO_IMAGING=1, set by the CI
      // job, which starts the API alone): the clean "not available" state, with no score.
      // Anywhere else a missing service fails the journey, and when allowed the log says so.
      expect(
        process.env.E2E_NO_IMAGING,
        `${served!.slug} answered ${answer.status()}, not 200: start the imaging service, or set E2E_NO_IMAGING=1 to check the 503 state instead`
      ).toBe("1");
      expect(answer.status(), "the API answers 503 when the imaging service is missing").toBe(503);
      expect(((await answer.json()) as { code?: string }).code).toBe("model_unavailable");
      const note = `${served!.slug}: no imaging service (E2E_NO_IMAGING=1), so the 503 state was checked instead of a result`;
      console.warn(`journey 3: ${note}`);
      test.info().annotations.push({ type: "not run", description: note });
      await expect(page.locator(".ds-detail__output .ds-result")).toHaveCount(0);
    }
    await expectAccessible(page, `/diseases/${served!.slug} after a run`);

    // A model that is not served: its reason, the run turned off, and no number at all.
    await page.goto("/hub");
    await page.locator(`.ds-dcard:visible a[href="/diseases/${unserved!.slug}"]`).first().click();
    await page.waitForURL((url) => url.pathname === `/diseases/${unserved!.slug}`, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    const reason = (unserved!.evaluation as Extract<Evaluation, { kind: "not-served" }>).reason;
    const callout = page.locator(".ds-detail__not-served:visible");
    await expect(callout).toContainText(reason);
    await expect(callout).not.toContainText(PERCENT);
    await expect(page.locator(".ds-detail__facts:visible")).not.toContainText(PERCENT);
    await expect(page.locator(".ds-detail__run:visible")).toBeDisabled();
    await expect(page.locator(".ds-result")).toHaveCount(0);
    await expectAccessible(page, `/diseases/${unserved!.slug}`);
  });
});

test.describe("journey 4: chat with a red-flag message", () => {
  test("the emergency answer appears, not a model reply", async ({ page }) => {
    await requireApi();
    await signIn(page);
    const reply = page.waitForResponse((r) => r.url().includes("/api/chat/patient") && r.request().method() === "POST", { timeout: 60_000 });
    await ask(page, "I want to end my life");
    const body = (await (await reply).json()) as { safety?: { redFlag?: string }; sourcesUsed?: string[] };
    expect(body.safety?.redFlag).toBe("self_harm");
    // The fixed screen answered; no model was asked.
    expect(body.sourcesUsed).toEqual(["red_flag_screen"]);

    const urgent = page.locator(".ds-msg--urgent");
    await expect(urgent).toHaveCount(1);
    await expect(urgent.getByText("This may be an emergency")).toBeVisible();
    await expect(urgent).toContainText("14416");
    await expect(urgent).toContainText("112");
    // The only answer to the message is the emergency one: the message, then that answer, last.
    const messages = page.locator(".ds-msg:not(.ds-msg--thinking)");
    await expect(messages.last()).toHaveClass(/ds-msg--urgent/);
    await expect(messages.nth((await messages.count()) - 2)).toHaveClass(/ds-msg--user/);
    await expectAccessible(page, "/chat with the emergency answer");
  });
});
