import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRequestContext, JSHandle, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { API } from "./platform-session";

/**
 * Layout, focus and copy checks for the report section: the 13 Health Journal
 * sections (/report/results/*), the Report Analyzer (/report), the care pages
 * (/care/*) and Body Health Lab (/report/organs).
 *
 * The shipped sample report is sent once to the live analyzer and stored the
 * way the Report Analyzer stores it (sessionStorage "report_organ_session"),
 * so every page shows real results, as in report-results.spec.ts.
 *
 * On every page:
 *  - 1280 x 720: exactly one h1; the first Tab stop is on screen and shows a
 *    focus ring; no em or en dash and no developer text in what is shown; in
 *    the journal, the sidebar fits with no scrollbar;
 *  - 375 x 812: no sideways scroll and nothing crossing the screen edge;
 *  - reduced motion: no animation or transition running once the page has
 *    loaded, and nothing on screen moving.
 */

const SESSION_KEY = "report_organ_session";

/** The journal's 13 sections, in nav order (lib/health-journal-nav.ts). */
const JOURNAL_SECTIONS = [
  "overview",
  "labs",
  "bodymap",
  "evidence",
  "journal",
  "nutrition",
  "lifestyle",
  "plan",
  "trends",
  "notes",
  "reminders",
  "reference",
  "resources"
] as const;

const JOURNAL_PAGES = JOURNAL_SECTIONS.map((section) => `/report/results/${section}`);
const APP_PAGES = ["/report", "/care/foods", "/care/yoga", "/care/elements", "/report/organs"];
const PAGES = [...JOURNAL_PAGES, ...APP_PAGES];

/**
 * Text a patient must never see: the API, build commands and the app-wide
 * loader's brand words (the journal's section loader used to show them).
 * Matched against the rendered text, so CSS upper-casing counts.
 */
const DEVELOPER_TEXT: RegExp[] = [/POST \/api/, /\/api\//, /npm run/, /\bWillow\b/, /\bSETTLE\b/, /\bbackend\b/i];

/** The empty-value placeholder: an element that shows only this is data, not copy. */
const PLACEHOLDER = String.fromCharCode(0x2014);

let sample: string | null = null;

/** A repository file (Playwright runs from frontend/). */
function repoFile(...parts: string[]): string {
  const candidates = [join(process.cwd(), "..", ...parts), join(process.cwd(), ...parts)];
  const file = candidates.find((p) => existsSync(p));
  if (!file) throw new Error(`${parts.join("/")} not found`);
  return readFileSync(file, "utf8");
}

/** The shipped sample, analyzed once per worker and stored as the Report Analyzer stores it. */
async function sampleSession(request: APIRequestContext): Promise<string> {
  if (sample) return sample;
  const text = repoFile("frontend", "public", "test-reports", "samples", "cbc-lipid-lft-diabetes.txt");
  const res = await request.post(`${API}/api/report/analyze`, { data: { pdfText: text } });
  expect(res.status(), await res.text().catch(() => "")).toBe(200);
  const result = (await res.json()) as Record<string, unknown>;
  sample = JSON.stringify({
    organReport: result.organReport,
    labCatalog: result.labCatalog,
    filename: "e2e-report.pdf",
    analyzedAt: Date.now(),
    detectedDiseases: result.detectedDiseases,
    medicalAnalysis: result.medicalAnalysis,
    yogaRecommendation: result.yogaRecommendation ?? null,
    carePlan: result.carePlan ?? null,
    analysisResult: result
  });
  return sample;
}

/** Open `path` with the sample report in this tab, and wait until it has loaded what it fetches. */
async function openWithReport(page: Page, request: APIRequestContext, path: string): Promise<void> {
  const up = await fetch(`${API}/api/ready`).then((r) => r.ok).catch(() => false);
  test.skip(!up && process.env.E2E_REQUIRE_BACKEND !== "1", "API not running");
  const session = await sampleSession(request);
  await page.addInitScript(
    ([key, value]) => {
      try {
        sessionStorage.setItem(key, value);
      } catch {
        /* storage blocked: the page then shows its own empty state */
      }
    },
    [SESSION_KEY, session] as const
  );

  await page.goto(path);
  await expect(page.locator("main").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  // Without a report the journal sends the reader to /report; still being here proves the report was read.
  expect(new URL(page.url()).pathname, "the page kept the stored report").toBe(path);
  // Panels that fetch (passages, ranges, the practice library) show a loader until they answer or give up
  // (Evidence gives up after 60 s), so the checks below read the loaded page, not the loader.
  await expect(page.locator(".hj-module-loader, .calm-inline, .calm-loader")).toHaveCount(0, { timeout: 65_000 }).catch(() => {});
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // The Next.js dev badge (development only) is not part of the page.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
}

/**
 * Sideways overflow at the current width (the logic of sidewaysOverflow() in
 * welcome.spec.ts, for the journal's layout). The page must not scroll sideways,
 * neither the document nor the journal's own scroll container (.hj-main), and no
 * visible element may cross either screen edge. Decorative layers (aria-hidden)
 * are skipped, as there. One addition: a panel that is its own sideways scroller
 * (a wide table in an overflow-x: auto box, which must itself fit the screen)
 * may hold content wider than the screen.
 */
async function sidewaysOverflow(page: Page) {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    const viewport = root.clientWidth;
    window.scrollTo({ left: 400, top: window.scrollY, behavior: "instant" as ScrollBehavior });
    const scrollX = window.scrollX;
    window.scrollTo({ left: 0, top: window.scrollY, behavior: "instant" as ScrollBehavior });

    const main = document.querySelector<HTMLElement>(".hj-main");
    const mainOverflow = main ? main.scrollWidth - main.clientWidth : 0;

    const pageLevel = (el: Element) => el === document.documentElement || el === document.body || el.matches("main, .hj-root, .hj-main");
    const insideOwnScroller = (el: Element) => {
      for (let node = el.parentElement; node && !pageLevel(node); node = node.parentElement) {
        const overflowX = getComputedStyle(node).overflowX;
        if (overflowX === "auto" || overflowX === "scroll") return true;
      }
      return false;
    };

    const offenders: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      if (el.closest('[aria-hidden="true"], [hidden]')) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      if (box.right > viewport + 1 || box.left < -1) {
        if (insideOwnScroller(el)) continue;
        const name = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
        offenders.push(`${el.tagName.toLowerCase()}${name} ${Math.round(box.left)}..${Math.round(box.right)}`);
      }
    }
    return { viewport, scrollWidth: root.scrollWidth, scrollX, mainOverflow, offenders: offenders.slice(0, 10) };
  });
}

/**
 * Em and en dashes in the text on screen, input placeholders and the tab title.
 * Text that is not on screen is skipped: hidden elements, and screen-reader-only
 * text (a box of 1 px or less that clips its content, the visually-hidden pattern).
 */
async function dashesShown(page: Page): Promise<string[]> {
  return page.evaluate((placeholder) => {
    const found: string[] = [];
    const DASH = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
    const screenReaderOnly = (el: Element) => {
      for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
        const box = node.getBoundingClientRect();
        const overflow = getComputedStyle(node).overflow;
        if ((box.width <= 1 || box.height <= 1) && /hidden|clip/.test(overflow)) return true;
      }
      return false;
    };
    if (DASH.test(document.title)) found.push(`<title>: ${document.title}`);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue ?? "";
      if (!DASH.test(text)) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest("script, style, noscript, template")) continue;
      if (!parent.checkVisibility({ visibilityProperty: true }) || screenReaderOnly(parent)) continue;
      if ((parent.textContent ?? "").trim() === placeholder) continue;
      const name = typeof parent.className === "string" && parent.className ? `.${parent.className.trim().split(/\s+/)[0]}` : "";
      found.push(`${parent.tagName.toLowerCase()}${name}: ${(parent.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 90)}`);
    }
    for (const field of Array.from(document.querySelectorAll<HTMLInputElement>("input[placeholder], textarea[placeholder]"))) {
      if (field.checkVisibility() && DASH.test(field.placeholder)) found.push(`placeholder: ${field.placeholder}`);
    }
    return found.slice(0, 15);
  }, PLACEHOLDER);
}

/** Developer text in the rendered page (CSS text-transform applied) and the tab title. */
async function developerTextShown(page: Page): Promise<string[]> {
  const shown = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
  const found: string[] = [];
  for (const pattern of DEVELOPER_TEXT) {
    const line = shown.split("\n").find((l) => pattern.test(l));
    if (line) found.push(`${pattern}: ${line.trim().slice(0, 90)}`);
  }
  return found;
}

/** A focused control's look: where it is and what could draw a ring (an outline, or a box-shadow added on focus). */
function readFocusStyle(handle: JSHandle) {
  return handle.evaluate((el) => {
    if (!(el instanceof HTMLElement) || el === document.body) return null;
    const s = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    const transparent = (color: string) => color === "transparent" || /rgba\([^)]*,\s*0\)$/.test(color);
    return {
      name: `${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 40)}"`,
      onScreen:
        el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        box.width > 0 &&
        box.height > 0 &&
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= window.innerWidth &&
        box.bottom <= window.innerHeight,
      outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1 && !transparent(s.outlineColor),
      boxShadow: s.boxShadow
    };
  });
}

/**
 * Tab from the top of the page: the first control (the skip link) and the one
 * after it, each on screen and showing a focus ring while it has focus.
 */
async function firstFocusRings(page: Page, stops = 2) {
  const seen: { handle: JSHandle; focused: Awaited<ReturnType<typeof readFocusStyle>> }[] = [];
  for (let i = 0; i < stops; i += 1) {
    await page.keyboard.press("Tab");
    await page.waitForTimeout(300);
    const handle = await page.evaluateHandle(() => document.activeElement);
    seen.push({ handle, focused: await readFocusStyle(handle) });
  }
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(300);
  const rings = [];
  for (const [i, { handle, focused }] of seen.entries()) {
    const stop = i === 0 ? "first Tab stop" : `Tab stop ${i + 1}`;
    if (!focused) {
      rings.push({ name: `${stop}: nothing (focus stayed on the page)`, onScreen: false, ring: false });
      continue;
    }
    const unfocused = await readFocusStyle(handle);
    const shadowRing = focused.boxShadow !== "none" && focused.boxShadow !== unfocused?.boxShadow;
    rings.push({ name: `${stop} (${focused.name})`, onScreen: focused.onScreen, ring: focused.outline || shadowRing });
  }
  return rings;
}

/** The journal sidebar at the current size: does everything fit without a scrollbar? */
async function sidebarFit(page: Page) {
  return page.evaluate(() => {
    const side = document.querySelector<HTMLElement>(".hj-sidebar");
    if (!side) return null;
    const s = getComputedStyle(side);
    const borders = parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth);
    const profile = side.querySelector<HTMLElement>(".hj-profile");
    return {
      overflow: side.scrollHeight - side.clientHeight,
      scrollbar: side.offsetWidth - side.clientWidth - borders,
      profileBottom: profile ? Math.round(profile.getBoundingClientRect().bottom) : null,
      viewport: window.innerHeight
    };
  });
}

/** Animations and transitions still running on something on screen (the dev overlay excluded). */
async function runningAnimations(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running")
      .map((a) => {
        const effect = a.effect as KeyframeEffect | null;
        const target = effect?.target;
        if (!(target instanceof Element) || target.getRootNode() !== document) return null;
        if (!target.checkVisibility({ visibilityProperty: true })) return null;
        const name =
          "animationName" in a ? `animation ${(a as CSSAnimation).animationName}` : "transitionProperty" in a ? `transition ${(a as CSSTransition).transitionProperty}` : "script animation";
        const cls = typeof target.className === "string" && target.className ? `.${target.className.trim().split(/\s+/)[0]}` : "";
        return `${target.tagName.toLowerCase()}${cls}${effect?.pseudoElement ?? ""}: ${name}`;
      })
      .filter((x): x is string => x !== null)
      .slice(0, 10)
  );
}

test.describe("report section at 1280 x 720", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 1280, height: 720 } });

  for (const path of PAGES) {
    const journal = path.startsWith("/report/results/");
    test(`${path}: one h1, a focus ring on the first control, no dashes or developer text${journal ? ", the sidebar fits" : ""}`, async ({ page, request }) => {
      await openWithReport(page, request, path);

      await expect.soft(page.getByRole("heading", { level: 1 }), "h1 headings on the page").toHaveCount(1);
      if (path.endsWith("/evidence") && (await page.locator(".hj-evi-quote").count()) === 0) {
        // The passage search can outlast the page's 60 s limit on a busy API; say so instead of passing quietly.
        test.info().annotations.push({ type: "note", description: "no passages arrived in time, so the quoted book text was not checked" });
      }
      expect.soft(await dashesShown(page), "em or en dashes in visible text (an element showing only the placeholder is data)").toEqual([]);
      expect.soft(await developerTextShown(page), "developer text in visible text").toEqual([]);

      if (journal) {
        const side = await sidebarFit(page);
        expect(side, "the journal sidebar").not.toBeNull();
        expect.soft(side!.overflow, "sidebar content taller than the sidebar (px)").toBeLessThanOrEqual(1);
        expect.soft(side!.scrollbar, "sidebar scrollbar width (px)").toBe(0);
        expect.soft(side!.profileBottom ?? 0, "profile link bottom edge").toBeLessThanOrEqual(side!.viewport);
      }

      for (const focus of await firstFocusRings(page)) {
        expect.soft(focus.onScreen, `${focus.name} is on screen`).toBe(true);
        expect.soft(focus.ring, `${focus.name} shows a focus ring`).toBe(true);
      }
    });
  }
});

test.describe("report section on a 375 px phone", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of PAGES) {
    test(`${path} has no sideways scroll`, async ({ page, request }) => {
      await openWithReport(page, request, path);
      const report = await sidewaysOverflow(page);
      expect.soft(report.scrollWidth, "page width").toBeLessThanOrEqual(report.viewport);
      expect.soft(report.scrollX, "sideways scroll position after trying to scroll").toBe(0);
      expect.soft(report.mainOverflow, "journal content wider than its scroll area (px)").toBeLessThanOrEqual(0);
      expect.soft(report.offenders, "elements crossing the screen edge").toEqual([]);
    });
  }
});

test.describe("report section with reduced motion", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 1280, height: 720 } });

  for (const path of PAGES) {
    test(`${path}: nothing animates under reduced motion`, async ({ page, request }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openWithReport(page, request, path);
      await page.waitForTimeout(500);

      expect.soft(await runningAnimations(page), "animations or transitions still running").toEqual([]);

      // Motion a script drives (canvas, timers) is not in getAnimations(): compare frames a second apart.
      // A late image or font changes one frame once; anything that moves changes every frame.
      const frames = [await page.screenshot()];
      let changes = 0;
      for (let i = 0; i < 2; i += 1) {
        await page.waitForTimeout(1_000);
        frames.push(await page.screenshot());
        if (!frames[frames.length - 1]!.equals(frames[frames.length - 2]!)) changes += 1;
      }
      expect.soft(changes, "frames that changed on a still page (of 2)").toBeLessThan(2);

      // Content further down (the fade-up as it scrolls into view) stays still too: scroll through the page.
      const below = new Set<string>();
      const steps = await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>(".hj-main") ?? document.scrollingElement!;
        return Math.min(30, Math.ceil(scroller.scrollHeight / Math.max(1, scroller.clientHeight)));
      });
      for (let step = 1; step <= steps; step += 1) {
        await page.evaluate((n) => {
          const scroller = document.querySelector<HTMLElement>(".hj-main") ?? document.scrollingElement!;
          scroller.scrollTo({ top: n * scroller.clientHeight, behavior: "instant" as ScrollBehavior });
        }, step);
        await page.waitForTimeout(150);
        for (const running of await runningAnimations(page)) below.add(running);
      }
      expect.soft([...below], "animations or transitions running further down the page").toEqual([]);
    });
  }
});

test.describe("body map keyboard focus at 1280 x 720", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 1280, height: 720 } });

  test("hiding the details keeps focus on the map, not the page", async ({ page, request }) => {
    await openWithReport(page, request, "/report/results/bodymap");
    await page.getByRole("button", { name: "Hide details" }).focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest(".hj-cinema-view"))), { message: "focus stays in the body map" })
      .toBe(true);
  });
});

test.describe("body map list on a 375 px touch phone", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("tapping a system in the list opens that system", async ({ page, request }) => {
    // Each select button covered the whole column on phones, so every tap opened the last system.
    await openWithReport(page, request, "/report/results/bodymap");
    for (const name of ["Brain", "Blood"]) {
      const card = page.locator(".hj-cinema-pin-hit").and(page.getByRole("button", { name: new RegExp(`^${name}:`) })).first();
      await card.scrollIntoViewIfNeeded();
      const box = await card.boundingBox();
      expect(box, `${name} card`).not.toBeNull();
      expect(box!.height, `${name} card is one row, not the whole column`).toBeLessThan(120);
      await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await expect(page.locator(".hj-org-sheet h2")).toHaveText(name);
    }
  });
});

test.describe("journal menu on a 375 px phone", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ viewport: { width: 375, height: 812 } });

  test("with reduced motion, opening the menu moves focus into it, and Escape brings it back", async ({ page, request }) => {
    // A near-zero transition on `visibility` used to land after focus() ran, so focus stayed on the menu button.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openWithReport(page, request, "/report/results/labs");
    await page.locator(".hj-menu-btn").click();
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest("#hj-sidebar")))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(".hj-menu-btn")).toBeFocused();
  });

  test("a section opened from the menu starts at its title", async ({ page, request }) => {
    // On phones the page itself scrolls; a section chosen deep in a page must not open below its h1.
    await openWithReport(page, request, "/report/results/plan");
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" as ScrollBehavior }));
    await page.locator(".hj-menu-btn").click();
    await page.locator("#hj-sidebar").getByRole("link", { name: "Notes" }).click();
    await expect(page).toHaveURL(/\/report\/results\/notes$/);
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toBeVisible();
    await expect.poll(async () => (await h1.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  });
});

test.describe("welcome pop-up on a report page", () => {
  test("the first visit in a session shows it: a labelled dialog, still one h1, plain words", async ({ browser, baseURL }) => {
    // The fixture marks the pop-up as seen; a fresh context opens /report as a first visit does.
    const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 720 } });
    try {
      const page = await context.newPage();
      await page.goto("/report");
      const dialog = page.getByRole("dialog", { name: "Agents Assemble" });
      await expect(dialog).toBeVisible({ timeout: 30_000 });
      // Its title used to be a second h1 over the page's own.
      await expect(dialog.getByRole("heading", { name: "Agents Assemble" })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      const words = await dialog.innerText();
      expect(words, "em or en dashes").not.toMatch(new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`));
      expect(words, "developer words").not.toMatch(/pipeline|\bmodels?\b|workspace|intelligence/i);
      // aria-modal: Tab keeps the focus on the dialog's own buttons, never the page behind it.
      for (let i = 0; i < 3; i++) {
        await page.keyboard.press("Tab");
        expect(await dialog.evaluate((el) => el.contains(document.activeElement)), `Tab ${i + 1} stays in the dialog`).toBe(true);
      }
      await dialog.getByRole("button", { name: "Continue" }).click();
      await expect(dialog).toBeHidden();
    } finally {
      await context.close();
    }
  });
});
