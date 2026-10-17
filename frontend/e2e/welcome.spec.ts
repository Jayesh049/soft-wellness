import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { assertLocalApi, registerPatientAccount, sharedPatientToken, signIn, type TestAccount } from "./platform-session";

/**
 * The public home page at "/" and the split sign-in and sign-up screens.
 *
 * "/" is the start of the app for everyone: it never sends people to /login,
 * signed-out visitors reach sign in and sign up from it, and signed-in people
 * see "Open your dashboard" instead. These checks also hold the honesty rules
 * for these pages: no made-up statistics and no security claims this build
 * cannot back up.
 *
 * All three pages wear the Doctors & Patients theme the visitor chose for the
 * platform (stored under aa-platform-theme, Nordic Morning by default), and the
 * home page header can switch it. Nothing of the first build's reference look
 * (its cream, charcoal and terracotta palette and its typefaces) may remain.
 */

const HOME_TITLE = "One calm place for patients and their doctors.";

/** Marketing figures that would have to come from somewhere real (for example "500+ doctors", "98%", "4.9/5"). */
const MARKETING_NUMBERS: RegExp[] = [
  /\d[\d,.]*\s*\+/, // "500+", "2,000+"
  /\d[\d,.]*\s*%/, // "98%"
  /\b\d+(?:[.,]\d+)?\s*[kKmM]\b/, // "10k", "1.2M"
  /\b\d(?:\.\d)?\s*(?:\/|out of)\s*5\b/i, // "4.9/5"
  /\b24\s*\/\s*7\b/, // "24/7"
  /[★⭐]/, // star ratings
  /\b\d[\d,.]*\s+(?:happy\s+|satisfied\s+|verified\s+|trusted\s+)?(?:patients|doctors|users|clients|customers|reviews|ratings|visits|appointments|bookings|consultations|members|hospitals|clinics|cities|countries|specialists|families|downloads|deals|properties)\b/i,
];

/** Security wording that is not true for this build. */
const UNTRUE_CLAIMS: RegExp[] = [/256-bit/i, /\bHIPAA\b/i, /bank[- ]grade/i, /military[- ]grade/i, /end[- ]to[- ]end encrypt/i];

function honestyProblems(text: string): string[] {
  return [...MARKETING_NUMBERS, ...UNTRUE_CLAIMS].flatMap((pattern) => {
    const match = text.match(pattern);
    return match ? [`${pattern}: "${match[0]}"`] : [];
  });
}

/* ---- Doctors & Patients theme ---------------------------------------------- */

/** Where the platform stores the theme (components/platform/pt/theme.tsx, PT_THEME_STORAGE_KEY). */
const PT_THEME_KEY = "aa-platform-theme";

type PtTheme = {
  id: "nordic" | "harbor" | "sage";
  /** The picker label (PT_THEMES). */
  label: string;
  /** --pt-bg in styles/pt/pt-core.css: the themed root's background. */
  bg: string;
  /** The html and body canvas pt-core.css paints behind the themed root. */
  canvas: string;
  /** The first family of --pt-font. */
  font: string;
};

const PT_THEMES: PtTheme[] = [
  { id: "nordic", label: "Nordic Morning", bg: "#eef1f2", canvas: "#eef1f2", font: "Albert Sans" },
  { id: "harbor", label: "Deep Harbor", bg: "#0f1e2c", canvas: "#0a1520", font: "Sora" },
  { id: "sage", label: "Sage Journal", bg: "#f3f5f1", canvas: "#f3f5f1", font: "DM Sans" },
];
const [NORDIC, HARBOR, SAGE] = PT_THEMES;

/**
 * The reference template's look the first build used: its cream, charcoal and
 * terracotta, the shades derived from them (accent text, focus rings, field
 * border) and its typefaces. None of it may be left on these pages.
 */
const OLD_PALETTE: { name: string; rgb: [number, number, number] }[] = [
  { name: "cream #f7f4ef", rgb: [247, 244, 239] },
  { name: "charcoal #1c1817", rgb: [28, 24, 23] },
  { name: "terracotta #d9734e", rgb: [217, 115, 78] },
  { name: "terracotta text #b4532f", rgb: [180, 83, 47] },
  { name: "terracotta ring #a5492b", rgb: [165, 73, 43] },
  { name: "light terracotta ring #f0a184", rgb: [240, 161, 132] },
  { name: "sand field border #a0907f", rgb: [160, 144, 127] },
];
const OLD_FONTS = ["Instrument Serif", "Figtree", "DM Mono"];

/** "#eef1f2" as getComputedStyle reports it: "rgb(238, 241, 242)". */
function rgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** Store a theme before every page script runs, as a visitor who picked it earlier would have it. */
async function storeThemeBeforeLoad(page: Page, id: PtTheme["id"]): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* storage blocked: the page falls back to Nordic Morning */
      }
    },
    [PT_THEME_KEY, id] as const
  );
}

async function storedTheme(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), PT_THEME_KEY);
}

/** The themed root (class "pt", data-pt) and the canvas behind it. */
async function themeReport(page: Page) {
  return page.evaluate(() => {
    const roots = document.querySelectorAll<HTMLElement>(".pt[data-pt]");
    const root = roots[0] ?? null;
    const style = root ? getComputedStyle(root) : null;
    return {
      roots: roots.length,
      dataPt: root?.getAttribute("data-pt") ?? null,
      classes: root ? Array.from(root.classList) : [],
      tokenBg: style ? style.getPropertyValue("--pt-bg").trim().toLowerCase() : "",
      background: style?.backgroundColor ?? "",
      font: style ? style.fontFamily.split(",")[0].replace(/["']/g, "").trim() : "",
      html: getComputedStyle(document.documentElement).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      boot: document.documentElement.getAttribute("data-pt-boot"),
    };
  });
}

/**
 * Every colour any element (and its ::before and ::after) computes to, checked
 * against the old palette; colours with alpha count too, fully transparent ones
 * do not. Inside the themed root, every font stack is checked for the old
 * typefaces as well. Returns the first offenders.
 */
async function oldLookReport(page: Page) {
  return page.evaluate(
    ({ palette, fonts }) => {
      const PROPS = [
        "color",
        "background-color",
        "background-image",
        "border-top-color",
        "border-right-color",
        "border-bottom-color",
        "border-left-color",
        "outline-color",
        "box-shadow",
        "text-shadow",
        "text-decoration-color",
        "caret-color",
        "column-rule-color",
        "fill",
        "stroke",
        "stop-color",
        "flood-color",
        "lighting-color",
        "accent-color",
      ];
      const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "NOSCRIPT", "TEMPLATE", "TITLE", "BASE"]);
      // rgb()/rgba() and color(srgb ...) as Chrome serialises computed colours, 0 to 255 per channel.
      const colours = (value: string): number[][] => {
        const out: number[][] = [];
        for (const m of value.matchAll(/rgba?\(([^)]*)\)/g)) {
          const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
          out.push([r, g, b, a]);
        }
        for (const m of value.matchAll(/color\(srgb\s+([^)]*)\)/g)) {
          const [r, g, b, a = 1] = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
          out.push([r * 255, g * 255, b * 255, a]);
        }
        return out;
      };
      const oldName = (value: string): string | null => {
        for (const [r, g, b, a] of colours(value)) {
          if (!(a > 0)) continue;
          const hit = palette.find((p) => Math.abs(p.rgb[0] - r) <= 1.5 && Math.abs(p.rgb[1] - g) <= 1.5 && Math.abs(p.rgb[2] - b) <= 1.5);
          if (hit) return hit.name;
        }
        return null;
      };
      const describe = (el: Element): string => {
        const cls = typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
        return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}`;
      };

      const root = document.querySelector(".pt[data-pt]");
      const lowerFonts = fonts.map((f) => f.toLowerCase());
      const colourHits: string[] = [];
      const fontHits: string[] = [];
      let checked = 0;
      const elements = [document.documentElement, ...Array.from(document.querySelectorAll("body, body *"))];
      for (const el of elements) {
        if (SKIP.has(el.tagName)) continue;
        checked += 1;
        for (const pseudo of [null, "::before", "::after"] as const) {
          const style = getComputedStyle(el, pseudo);
          for (const prop of PROPS) {
            const value = style.getPropertyValue(prop);
            const name = value ? oldName(value) : null;
            if (name) colourHits.push(`${describe(el)}${pseudo ?? ""} ${prop}: ${name} (${value})`);
          }
          if (root && root.contains(el)) {
            const family = style.fontFamily.toLowerCase();
            const font = lowerFonts.find((f) => family.includes(f));
            if (font) fontHits.push(`${describe(el)}${pseudo ?? ""} font-family: ${style.fontFamily}`);
          }
        }
      }
      return { checked, colours: colourHits.slice(0, 15), fonts: fontHits.slice(0, 15) };
    },
    { palette: OLD_PALETTE, fonts: OLD_FONTS }
  );
}

/** The platform cross-fades a theme switch with a view transition; wait for it to end. */
async function themeSwitchDone(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.hasAttribute("data-pt-switching")), { timeout: 10_000 })
    .toBe(false);
}

/*
 * Timing: every page loads Google's sign-in script (components/Providers.tsx)
 * and Google Fonts, and page.goto waits for the load event, which waits for
 * them. Measured on this machine they took 2 to 14 s per page, so tests that
 * open several pages are marked slow, and checks that only read text wait for
 * the page's own heading instead of the load event.
 */

/** Wait for the entrance and reveal animations that end (the floating circles never do). */
async function settleAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    const done = Promise.all(finite.map((a) => a.finished.catch(() => undefined)));
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 5_000))]);
  });
}

/** Stays on "/" well past the 2 s the old start page took to replace itself with /login. */
async function expectStillHome(page: Page): Promise<void> {
  await page.waitForTimeout(3_000);
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);
}

/**
 * Sideways overflow at the current width. The home and auth roots clip
 * overflow-x, so a page can look fine to scrollWidth while a control is cut
 * off; this also lists every visible element that crosses either edge.
 * Decorative circles (aria-hidden) are meant to bleed and are skipped.
 */
async function sidewaysOverflow(page: Page) {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    const viewport = root.clientWidth;
    window.scrollTo({ left: 400, top: window.scrollY, behavior: "instant" as ScrollBehavior });
    const scrollX = window.scrollX;
    window.scrollTo({ left: 0, top: window.scrollY, behavior: "instant" as ScrollBehavior });
    const offenders: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      if (el.closest('[aria-hidden="true"], [hidden]')) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      if (box.right > viewport + 1 || box.left < -1) {
        const name = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).join(".")}` : "";
        offenders.push(`${el.tagName.toLowerCase()}${name} ${Math.round(box.left)}..${Math.round(box.right)}`);
      }
    }
    return { viewport, scrollWidth: root.scrollWidth, scrollX, offenders: offenders.slice(0, 10) };
  });
}

test.describe("home page (/)", () => {
  test("signed out: / is the home page and leads to sign in and sign up", async ({ page }) => {
    test.slow();
    const sessionChecks: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/platform/auth/me") sessionChecks.push(request.url());
    });

    const response = await page.goto("/");
    expect(response?.status(), "/ answers itself, no server redirect").toBe(200);
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page).toHaveTitle("Soft Wellness · Doctors & Patients");

    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveCount(1);
    await expect(title).toHaveText(HOME_TITLE);

    // The hero, the closing panel and the footer repeat these links; the header pair is the one that matters.
    const header = page.getByRole("banner");
    const signInLink = header.getByRole("link", { name: "Sign in", exact: true });
    const signUpLink = header.getByRole("link", { name: "Create account", exact: true });
    await expect(signInLink).toHaveAttribute("href", "/login");
    await expect(signUpLink).toHaveAttribute("href", "/signup");
    await expect(page.getByRole("link", { name: "Open your dashboard" })).toHaveCount(0);

    await expectStillHome(page);
    // A visitor with no sign-in on this browser never asks the API who they are (that call would log a 401).
    expect(sessionChecks, "no /auth/me call while signed out").toEqual([]);

    await signInLink.click();
    await page.waitForURL((url) => url.pathname === "/login", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome back", { timeout: 30_000 });

    await page.goto("/");
    await page.getByRole("banner").getByRole("link", { name: "Create account", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/signup", { waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create account", { timeout: 30_000 });
  });

  test("the Medical Hub link opens the hub", async ({ page }) => {
    await page.goto("/");
    // The hero offers it too, for people who are just looking.
    await expect(page.getByRole("link", { name: "Just looking? Explore the Medical Hub" })).toHaveAttribute("href", "/hub");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Medical Hub", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/hub", { timeout: 30_000, waitUntil: "commit" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".ds-dcard").first()).toBeVisible();
  });

  test("lively hero: floating preview cards, actions one by one, an underline that draws", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);

    const hero = await page.evaluate(() => {
      const css = document.getAnimations().filter((a): a is CSSAnimation => "animationName" in a);
      const on = (el: Element | null, pseudo: string | null = null) =>
        css
          .filter((a) => {
            const effect = a.effect as KeyframeEffect | null;
            return !!el && effect?.target === el && (effect.pseudoElement ?? null) === pseudo;
          })
          .map((a) => {
            const timing = (a.effect as KeyframeEffect).getTiming();
            return { name: a.animationName, delay: Number(timing.delay), iterations: String(timing.iterations) };
          });
      const chips = Array.from(document.querySelectorAll(".sw-home-chip"));
      const actions = [
        ...Array.from(document.querySelectorAll(".sw-home-hero__cta .sw-home-btn-row > *")),
        document.querySelector(".sw-home-hero__browse"),
      ];
      return {
        chipText: chips.map((chip) => (chip.textContent ?? "").trim()),
        chipsHidden: chips.map((chip) => chip.closest('[aria-hidden="true"]') !== null),
        chipAnimations: chips.map((chip) => on(chip).map((a) => `${a.name}:${a.iterations}`)),
        wash: on(document.querySelector(".sw-home-hero"), "::before").map((a) => `${a.name}:${a.iterations}`),
        wrapper: on(document.querySelector(".sw-home-hero__cta")).length,
        actionDelays: actions.map((el) => on(el)[0]?.delay ?? null),
        underline: on(document.querySelector(".sw-home-hero__title .sw-line--accent > span"), "::after").map((a) => a.name),
      };
    });

    // Three decorative cards around the panel: hidden from assistive tech, a few words each, never a figure.
    expect(hero.chipText).toHaveLength(3);
    expect(hero.chipsHidden, "preview cards are aria-hidden").toEqual([true, true, true]);
    for (const text of hero.chipText) expect(text, "preview card text").toMatch(/^[A-Za-z]+(?: [A-Za-z]+){0,3}$/);
    for (const animations of hero.chipAnimations) {
      expect(animations, "each card pops in once").toContain("sw-chip-in:1");
      expect(animations.some((a) => /^sw-chip-drift-[abc]:Infinity$/.test(a)), "and then keeps drifting").toBe(true);
    }
    expect(hero.wash, "the gradient wash drifts behind the hero").toEqual(["sw-hero-wash:Infinity"]);

    // The buttons and the browse link arrive one after another; their wrapper (and its session fade) stays still.
    expect(hero.wrapper, "the actions wrapper has no entrance of its own").toBe(0);
    expect(hero.actionDelays).toHaveLength(3);
    expect(hero.actionDelays.every((d) => typeof d === "number"), `delays ${hero.actionDelays}`).toBe(true);
    const delays = hero.actionDelays as number[];
    expect(delays[1]).toBeGreaterThan(delays[0]);
    expect(delays[2]).toBeGreaterThan(delays[1]);
    expect(hero.underline, "the accent words get an underline that draws in").toEqual(["sw-grow-x"]);

    // Once the entrance is over, every card is fully shown.
    await settleAnimations(page);
    const opacities = await page.locator(".sw-home-chip").evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
    expect(opacities).toEqual(["1", "1", "1"]);
  });

  test("lifting cards glow under the pointer", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);
    const card = page.locator(".sw-home-trust__card").first();
    await card.scrollIntoViewIfNeeded();
    await settleAnimations(page);

    const box = await card.boundingBox();
    expect(box, "the card has a box").toBeTruthy();
    await page.mouse.move(box!.x + 40, box!.y + 30, { steps: 2 });
    // The card lifts 4px on hover, so only the horizontal position is exact.
    const glowAt = () =>
      card.evaluate((el) => [el.style.getPropertyValue("--sw-mx"), el.style.getPropertyValue("--sw-my")].map((v) => Number.parseFloat(v)));
    await expect.poll(async () => Math.abs((await glowAt())[0] - 40), { message: "--sw-mx follows the pointer" }).toBeLessThanOrEqual(1);
    const [, y] = await glowAt();
    expect(y, "--sw-my follows the pointer").toBeGreaterThanOrEqual(28);
    expect(y).toBeLessThanOrEqual(36);
    await expect.poll(() => card.evaluate((el) => Number(getComputedStyle(el, "::before").opacity))).toBeGreaterThan(0.9);

    await page.mouse.move(box!.x + box!.width - 24, box!.y + 40, { steps: 2 });
    await expect.poll(async () => Math.abs((await glowAt())[0] - (box!.width - 24))).toBeLessThanOrEqual(1);
  });

  test("the circles drift with the page scroll where the browser has scroll-driven animations", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);
    const read = () =>
      page.evaluate(() => {
        const ViewTimelineType = (window as unknown as { ViewTimeline?: abstract new (...args: never[]) => object }).ViewTimeline;
        const orbs = Array.from(document.querySelectorAll<HTMLElement>(".sw-home .sw-orb"));
        const hero = document.querySelector<HTMLElement>('.sw-home-hero [data-orb="hero-a"]');
        return {
          supported: CSS.supports("animation-timeline: view()"),
          orbs: orbs.length,
          drifting: orbs.filter((o) => o.getAnimations().some((a) => "animationName" in a && /^sw-float-[ab]$/.test((a as CSSAnimation).animationName))).length,
          scrollDriven: orbs.filter((o) => o.getAnimations().some((a) => !!ViewTimelineType && a.timeline instanceof ViewTimelineType)).length,
          heroTranslate: hero ? getComputedStyle(hero).translate : "",
        };
      });

    const top = await read();
    expect(top.orbs).toBeGreaterThanOrEqual(8);
    expect(top.drifting, "every circle keeps its slow drift").toBe(top.orbs);
    // Progressive enhancement: with view() timelines every circle also follows the scroll; without, none does.
    expect(top.scrollDriven).toBe(top.supported ? top.orbs : 0);
    if (!top.supported) return;

    await page.evaluate(() => window.scrollTo({ top: 320, behavior: "instant" as ScrollBehavior }));
    await expect.poll(async () => (await read()).heroTranslate, { message: "the hero circle moved with the scroll" }).not.toBe(top.heroTranslate);
  });

  test("no invented statistics or untrue security claims on /, /login or /signup", async ({ page }) => {
    test.slow();
    for (const path of ["/", "/login", "/signup"]) {
      // Only the text matters here, and the heading shows it is rendered.
      await page.goto(path, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
      const text = await page.locator("body").innerText();
      expect(honestyProblems(text), `${path} page text`).toEqual([]);
      if (path === "/") {
        // The medical disclaimer is on the page itself, not only behind a footer link.
        await expect(page.getByText("Not for emergencies. If someone may be in danger, call 112.")).toBeVisible();
      }
    }
  });

  test("signed in: / stays put and offers Open your dashboard", async ({ page }) => {
    test.slow();
    test.skip(!sharedPatientToken(), "Backend API not available for the shared test patient");
    await signIn(page);
    await page.goto("/");

    const header = page.getByRole("banner");
    const dashboard = header.getByRole("link", { name: "Open your dashboard" });
    await expect(dashboard).toBeVisible({ timeout: 15_000 });
    await expect(dashboard).toHaveAttribute("href", "/platform");
    await expect(header.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
    await expect(header.getByRole("link", { name: "Create account", exact: true })).toHaveCount(0);
    // The closing panel speaks to someone who already has an account.
    await expect(page.getByText("Pick up where you left off, or look around the Medical Hub.")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);

    await expectStillHome(page);

    await dashboard.click();
    await page.waitForURL((url) => url.pathname === "/platform", { timeout: 30_000, waitUntil: "commit" });
    await expect(page.getByRole("region", { name: "Today", exact: true })).toBeVisible({ timeout: 30_000 });
  });

  test("reduced motion: every section is visible at once, nothing animates", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);

    const sections = page.locator("main section, footer");
    expect(await sections.count()).toBeGreaterThanOrEqual(6);
    for (const section of await sections.all()) await expect(section).toBeVisible();

    // No waiting and no scrolling: whatever sits below the fold is already fully opaque.
    const report = await page.evaluate(() => {
      const opaque = (el: Element) => {
        for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
          if (Number(getComputedStyle(node).opacity) < 1) return false;
        }
        return true;
      };
      const hidden: string[] = [];
      for (const section of Array.from(document.querySelectorAll("main section, footer"))) {
        for (const el of [section, ...Array.from(section.querySelectorAll("h1, h2, h3, p, li, a, button"))]) {
          if (el.closest('[aria-hidden="true"], [hidden]')) continue;
          if (!opaque(el)) hidden.push(`${el.tagName.toLowerCase()}: ${(el.textContent ?? "").trim().slice(0, 40)}`);
        }
      }
      const running = document
        .getAnimations()
        .filter((a) => a.playState === "running" && "animationName" in a)
        .filter((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.closest(".sw-home");
        })
        .map((a) => (a as CSSAnimation).animationName);
      return { hidden: hidden.slice(0, 10), armed: document.querySelectorAll(".sw-armed").length, running };
    });
    expect(report.armed, "nothing is held back for a scroll reveal").toBe(0);
    expect(report.hidden, "elements below full opacity").toEqual([]);
    expect(report.running, "CSS animations still running").toEqual([]);

    // The lively layer too: no CSS animation in any state (pseudo-elements and scroll-driven ones included),
    // the decorative cards fully shown, underlines, step fills and check marks drawn at rest.
    const lively = await page.evaluate(() => {
      const animations = document
        .getAnimations()
        .filter((a): a is CSSAnimation => "animationName" in a)
        .filter((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.closest(".sw-home");
        })
        .map((a) => `${a.animationName}${(a.effect as KeyframeEffect).pseudoElement ?? ""}`);
      const shown = Array.from(document.querySelectorAll<HTMLElement>(".sw-home-chip")).filter((el) => el.checkVisibility());
      return {
        animations,
        chips: shown.map((el) => {
          const style = getComputedStyle(el);
          return `${style.opacity} ${style.transform}`;
        }),
        underlines: Array.from(document.querySelectorAll(".sw-line--accent > span")).map((el) => getComputedStyle(el, "::after").scale),
        fills: Array.from(document.querySelectorAll(".sw-home-step__num")).map((el) => getComputedStyle(el, "::before").scale),
        ticks: Array.from(document.querySelectorAll(".sw-home-tick path")).map((el) => getComputedStyle(el).strokeDashoffset),
      };
    });
    expect(lively.animations, "CSS animations of any kind").toEqual([]);
    expect(lively.chips.length, "preview cards shown").toBeGreaterThanOrEqual(2);
    for (const chip of lively.chips) expect(chip, "a preview card at rest").toBe("1 none");
    expect(lively.underlines.length, "accent underlines").toBeGreaterThanOrEqual(4);
    for (const scale of lively.underlines) expect(scale, "underline drawn").toBe("none");
    expect(lively.fills).toHaveLength(4);
    for (const scale of lively.fills) expect(scale, "step number filled").toBe("none");
    expect(lively.ticks).toHaveLength(3);
    for (const offset of lively.ticks) expect(offset, "check mark drawn").toMatch(/^0(px)?$/);

    // No glow follows the pointer either.
    const card = page.locator(".sw-home-trust__card").first();
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    await page.mouse.move(box!.x + 40, box!.y + 30, { steps: 2 });
    await page.waitForTimeout(300);
    expect(await card.evaluate((el) => el.style.getPropertyValue("--sw-mx")), "no pointer glow").toBe("");
    expect(await card.evaluate((el) => getComputedStyle(el, "::before").display)).toBe("none");
  });

  test("scroll reveal: every section ends up visible after scrolling down", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);
    // Sections below the fold wait for the reveal; without any, this test would prove nothing.
    await expect.poll(() => page.locator(".sw-armed").count(), { timeout: 10_000 }).toBeGreaterThan(0);

    const { height, step } = await page.evaluate(() => ({
      height: document.documentElement.scrollHeight,
      step: Math.round(window.innerHeight / 2),
    }));
    for (let top = 0; top <= height; top += step) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" as ScrollBehavior }), top);
      await page.waitForTimeout(120);
    }

    const stillHidden = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>("[data-sw-reveal]"))
          .flatMap((el) => (el.dataset.swReveal === "stagger" ? [el, ...Array.from(el.children)] : [el]))
          .filter((el) => (el.classList.contains("sw-armed") && !el.classList.contains("is-visible")) || Number(getComputedStyle(el).opacity) < 0.99)
          .map((el) => `${el.tagName.toLowerCase()}.${el.className}`)
      );
    await expect.poll(stillHidden, { timeout: 10_000 }).toEqual([]);

    // The footer is revealed too (as one block keyed to its top, so the bar at the very end is never stuck).
    await expect(page.locator("footer [data-sw-reveal]")).not.toHaveCount(0);

    // Inside the revealed blocks the motion played and ended at rest: heading lines risen out of their masks,
    // accent underlines drawn, step numbers popped and filled, icon tiles popped, check marks drawn, and the
    // closing panel's sentence and buttons in place.
    await settleAnimations(page);
    const motion = await page.evaluate(() => {
      const css = document.getAnimations().filter((a): a is CSSAnimation => "animationName" in a);
      const played = (selector: string, pseudo: string | null, name: string) => {
        const els = Array.from(document.querySelectorAll(selector));
        const missing = els.filter(
          (el) =>
            !css.some((a) => {
              const effect = a.effect as KeyframeEffect | null;
              return effect?.target === el && (effect.pseudoElement ?? null) === pseudo && a.animationName === name;
            })
        );
        return { count: els.length, missing: missing.length };
      };
      const label = (el: Element, pseudo = "") => `${el.tagName.toLowerCase()}.${(el.getAttribute("class") ?? "").trim().split(/\s+/).join(".")}${pseudo}`;
      const notAtRest: string[] = [];
      // "none", or every component zero ("0px", "0px 0%" after a percentage keyframe).
      const noShift = (value: string) => value === "none" || value.split(/\s+/).every((part) => Number.parseFloat(part) === 0);
      const parts = ".sw-home .sw-line > span, .sw-home-cta__lead, .sw-home-btn-row > *, .sw-home .sw-icon-tile, .sw-home-step__num, .sw-home-tick";
      for (const el of Array.from(document.querySelectorAll(parts))) {
        const style = getComputedStyle(el);
        if (Number(style.opacity) < 0.99) notAtRest.push(`${label(el)} opacity ${style.opacity}`);
        if (!["none", "1"].includes(style.scale)) notAtRest.push(`${label(el)} scale ${style.scale}`);
        if (!noShift(style.translate)) notAtRest.push(`${label(el)} translate ${style.translate}`);
      }
      for (const el of Array.from(document.querySelectorAll(".sw-line--accent > span"))) {
        const scale = getComputedStyle(el, "::after").scale;
        if (!["none", "1", "1 1"].includes(scale)) notAtRest.push(`${label(el, "::after")} scale ${scale}`);
      }
      for (const el of Array.from(document.querySelectorAll(".sw-home-step__num"))) {
        const fill = getComputedStyle(el, "::before").scale;
        const ring = getComputedStyle(el, "::after").opacity;
        if (!["none", "1"].includes(fill)) notAtRest.push(`${label(el, "::before")} scale ${fill}`);
        if (Number(ring) < 0.99) notAtRest.push(`${label(el, "::after")} opacity ${ring}`);
      }
      for (const el of Array.from(document.querySelectorAll(".sw-home-tick path"))) {
        const offset = getComputedStyle(el).strokeDashoffset;
        if (!/^0(px)?$/.test(offset)) notAtRest.push(`tick path stroke-dashoffset ${offset}`);
      }
      return {
        notAtRest: notAtRest.slice(0, 10),
        played: {
          headings: played(".sw-home-h2 .sw-line > span", null, "sw-line-up"),
          underlines: played(".sw-home-h2 .sw-line--accent > span", "::after", "sw-grow-x"),
          numbers: played(".sw-home-step__num", null, "sw-pop"),
          fills: played(".sw-home-step__num", "::before", "sw-fill"),
          tiles: played("[data-sw-reveal='stagger'] .sw-icon-tile", null, "sw-pop"),
          ticks: played(".sw-home-tick path", null, "sw-draw"),
          closingText: played(".sw-home-cta__lead", null, "sw-rise"),
          closingButtons: played(".sw-home-cta__actions .sw-home-btn-row > *", null, "sw-pop-rise"),
        },
      };
    });
    expect(motion.notAtRest, "animated parts not at rest").toEqual([]);
    for (const [part, { count, missing }] of Object.entries(motion.played)) {
      expect(count, `${part}: elements`).toBeGreaterThan(0);
      expect(missing, `${part}: elements whose reveal motion did not play`).toBe(0);
    }
  });
});

test.describe("Doctors & Patients theme on /, /login and /signup", () => {
  for (const theme of PT_THEMES) {
    test(`${theme.label}: the pages open in the stored theme, with nothing of the old look`, async ({ page }) => {
      test.slow();
      await storeThemeBeforeLoad(page, theme.id);

      // Before any page script runs: the server HTML and its inline boot scripts
      // alone already show the stored theme, so it never flashes Nordic Morning.
      await page.route("**/*", (route) => (route.request().resourceType() === "script" ? route.abort() : route.continue()));
      for (const path of ["/", "/login"]) {
        await page.goto(path);
        const first = await themeReport(page);
        expect(first.boot, `${path} without page scripts: <html data-pt-boot>`).toBe(theme.id);
        expect(first.html, `${path} without page scripts: canvas`).toBe(rgb(theme.canvas));
        if (path === "/") expect(first.roots, "/ server HTML has the themed root").toBe(1);
        // A production build renders the sign-in form in the browser; when the server sends it, it is themed too.
        if (first.roots > 0) {
          expect(first.dataPt, `${path} without page scripts: data-pt`).toBe(theme.id);
          expect(first.background, `${path} without page scripts: root background`).toBe(rgb(theme.bg));
        }
      }
      await page.unroute("**/*");

      for (const path of ["/", "/login", "/signup"]) {
        await page.goto(path, { waitUntil: "domcontentloaded" });
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
        await expect.poll(async () => (await themeReport(page)).background, { message: `${path} root background` }).toBe(rgb(theme.bg));

        const report = await themeReport(page);
        expect(report.roots, `${path}: one themed root`).toBe(1);
        expect(report.classes, `${path}: the root carries the theme class`).toContain("pt");
        expect(report.classes, `${path}: the page root`).toContain(path === "/" ? "sw-home" : "sw-auth");
        expect(report.dataPt, `${path}: data-pt is the stored theme`).toBe(theme.id);
        expect(report.tokenBg, `${path}: --pt-bg from pt-core.css`).toBe(theme.bg);
        expect(report.font, `${path}: the theme's typeface`).toBe(theme.font);
        expect(report.html, `${path}: html canvas`).toBe(rgb(theme.canvas));
        expect(report.body, `${path}: body canvas`).toBe(rgb(theme.canvas));

        const old = await oldLookReport(page);
        expect(old.checked, `${path}: elements checked`).toBeGreaterThan(50);
        expect(old.colours, `${path}: elements painted in the old reference palette`).toEqual([]);
        expect(old.fonts, `${path}: elements set in the old reference typefaces`).toEqual([]);
      }
    });
  }

  test("the header theme picker switches the page and stores the choice for the platform", async ({ page }) => {
    test.slow();
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);
    const root = page.locator(".pt.sw-home");
    // Nothing stored yet: Nordic Morning, the platform's default.
    await expect(root).toHaveAttribute("data-pt", NORDIC.id);
    expect(await storedTheme(page)).toBeNull();

    const picker = page.getByRole("banner").getByRole("radiogroup", { name: "Theme" });
    const radios = picker.getByRole("radio");
    await expect(radios).toHaveCount(3);
    expect(await radios.evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))).toEqual(PT_THEMES.map((t) => t.label));
    await expect(picker.getByRole("radio", { name: NORDIC.label, exact: true })).toHaveAttribute("aria-checked", "true");

    for (const theme of [HARBOR, SAGE, NORDIC]) {
      const radio = picker.getByRole("radio", { name: theme.label, exact: true });
      // Retried until the header has hydrated; choosing the current theme again does nothing.
      await expect(async () => {
        await radio.click();
        await expect(root).toHaveAttribute("data-pt", theme.id, { timeout: 2_000 });
      }).toPass({ timeout: 20_000 });
      await expect(radio).toHaveAttribute("aria-checked", "true");
      await expect(picker.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
      await expect.poll(() => storedTheme(page), { message: `${theme.label} stored` }).toBe(theme.id);
      await expect.poll(async () => (await themeReport(page)).background, { message: `${theme.label} background` }).toBe(rgb(theme.bg));
      expect((await themeReport(page)).html, `${theme.label} canvas`).toBe(rgb(theme.canvas));
    }

    // Keyboard: one tab stop, and an arrow key moves to the next theme and chooses it.
    await themeSwitchDone(page);
    await expect(picker.locator('[tabindex="0"]')).toHaveCount(1);
    await picker.getByRole("radio", { name: NORDIC.label, exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(root).toHaveAttribute("data-pt", HARBOR.id);
    await expect(picker.getByRole("radio", { name: HARBOR.label, exact: true })).toBeFocused();
    await expect.poll(() => storedTheme(page)).toBe(HARBOR.id);

    // The stored value is what the next visit and the sign-in screen open in.
    await themeSwitchDone(page);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HOME_TITLE);
    await expect(root).toHaveAttribute("data-pt", HARBOR.id);
    await expect(picker.getByRole("radio", { name: HARBOR.label, exact: true })).toHaveAttribute("aria-checked", "true");
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome back", { timeout: 30_000 });
    await expect(page.locator(".pt.sw-auth")).toHaveAttribute("data-pt", HARBOR.id);

    expect(pageErrors, "uncaught errors in the page").toEqual([]);
  });
});

test.describe("sign in and sign up screens", () => {
  test("sign in: split layout, labelled fields and a show-password toggle", async ({ page }) => {
    await page.goto("/login");
    await expect(page).toHaveTitle("Sign in · Soft Wellness");

    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveCount(1);
    await expect(title).toHaveText("Welcome back");
    await expect(page.getByText("Sign in to your account to continue", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");

    // Left: the dark brand panel with three feature cards (no numbers). Right: the form.
    const panel = page.getByRole("complementary", { name: "About Soft Wellness" });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("Care that stays close between visits.");
    await expect(panel.locator(".sw-auth__feature")).toHaveCount(3);
    await settleAnimations(page);
    const panelBox = await panel.boundingBox();
    const formBox = await page.getByRole("main").boundingBox();
    expect(panelBox && formBox, "both halves have a box").toBeTruthy();
    expect(panelBox!.x + panelBox!.width, "panel ends where the form half starts").toBeLessThanOrEqual(formBox!.x + 1);
    expect(Math.abs(panelBox!.y - formBox!.y), "the halves sit side by side").toBeLessThanOrEqual(1);

    const email = page.getByLabel("Email", { exact: true });
    const password = page.getByLabel("Password", { exact: true });
    await expect(email).toHaveAttribute("type", "email");
    await expect(password).toHaveAttribute("type", "password");

    // The eye button shows and hides the password and reports its state.
    const toggle = page.getByRole("button", { name: "Show password" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await password.fill("not-a-real-password");
    await toggle.click();
    await expect(password).toHaveAttribute("type", "text");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(password).toHaveValue("not-a-real-password");
    await toggle.click();
    await expect(password).toHaveAttribute("type", "password");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    await expect(page.locator("form").getByRole("button", { name: "Sign in to your dashboard" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await expect(page.locator(".auth-tab", { hasText: /^Sign in$/ })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("Secure access: your session is kept in httpOnly cookies.")).toBeVisible();
  });

  test("reduced motion: the sign-in screen shows everything at once", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome back");
    const report = await page.evaluate(() => {
      const faded = Array.from(document.querySelectorAll(".sw-auth .sw-enter, .sw-auth .sw-enter-group > *, .sw-auth .sw-line > span"))
        .filter((el) => Number(getComputedStyle(el).opacity) < 1)
        .map((el) => (el.textContent ?? "").trim().slice(0, 40));
      const running = document
        .getAnimations()
        .filter((a) => a.playState === "running" && "animationName" in a)
        .filter((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.closest(".sw-auth");
        })
        .map((a) => (a as CSSAnimation).animationName);
      return { faded, running };
    });
    expect(report.faded).toEqual([]);
    expect(report.running).toEqual([]);
  });
});

test.describe("sign in with a test account", () => {
  // One fresh patient for both tests: one sign-up and two form sign-ins from the
  // shared per-address budget (see global-setup.ts).
  test.describe.configure({ mode: "serial" });
  let account: TestAccount | null = null;

  test.beforeAll(async () => {
    assertLocalApi();
    account = await registerPatientAccount("PW Welcome Patient");
    test.skip(!account && process.env.E2E_REQUIRE_BACKEND !== "1", "API not running");
    if (!account) throw new Error("The API is not reachable, so there is no test account to sign in with.");
  });

  test("a wrong password shows the error and keeps the form", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(account!.email);
    await page.getByLabel("Password", { exact: true }).fill("Not-The-Password-1");
    await page.locator("form").getByRole("button", { name: "Sign in to your dashboard" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "Invalid credentials" })).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).pathname).toBe("/login");
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(account!.email);
    const cookies = await page.context().cookies();
    expect(cookies.some((c) => c.name === "sw_session"), "no session after a wrong password").toBe(false);
  });

  test("?next= survives the tabs and the sign-in itself", async ({ page }) => {
    test.slow();
    const next = "/platform/reminders";
    const kept = `?next=${encodeURIComponent(next)}`;
    await page.goto(`/login${kept}`);

    const signUpTab = page.locator(".auth-tab", { hasText: /^Sign up$/ });
    await expect(signUpTab).toHaveAttribute("href", `/signup${kept}`);
    await expect(page.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", `/signup${kept}`);

    // Over to sign up and back, as someone unsure which one they need would.
    await signUpTab.click();
    await page.waitForURL((url) => url.pathname === "/signup" && url.searchParams.get("next") === next);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create account");
    await expect(page.locator(".sw-auth__foot").getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", `/login${kept}`);
    await page.locator(".auth-tab", { hasText: /^Sign in$/ }).click();
    await page.waitForURL((url) => url.pathname === "/login" && url.searchParams.get("next") === next);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome back");

    await page.getByLabel("Email", { exact: true }).fill(account!.email);
    await page.getByLabel("Password", { exact: true }).fill(account!.password);
    await page.locator("form").getByRole("button", { name: "Sign in to your dashboard" }).click();

    await page.waitForURL((url) => url.pathname === next, { timeout: 30_000, waitUntil: "commit" });
    await expect(page.getByRole("heading", { name: /^reminders$/i })).toBeVisible({ timeout: 30_000 });
  });
});

test.describe("phone width (375 px)", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of ["/", "/login", "/signup"]) {
    test(`${path} has no sideways scroll`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
      await settleAnimations(page);

      const report = await sidewaysOverflow(page);
      expect(report.scrollWidth, "page width").toBeLessThanOrEqual(report.viewport);
      expect(report.scrollX, "sideways scroll position after trying to scroll").toBe(0);
      expect(report.offenders, "elements crossing the screen edge").toEqual([]);

      if (path === "/") {
        // The floating preview cards are aria-hidden (so skipped above), yet they stay on screen while they
        // drift: two of them on a phone, sampled over a few seconds of the drift.
        for (let sample = 0; sample < 3; sample += 1) {
          const chips = await page.evaluate(() =>
            Array.from(document.querySelectorAll<HTMLElement>(".sw-home-chip"))
              .filter((el) => el.checkVisibility())
              .map((el) => {
                const box = el.getBoundingClientRect();
                return { left: box.left, right: box.right };
              })
          );
          expect(chips, "preview cards shown on a phone").toHaveLength(2);
          for (const chip of chips) {
            expect(chip.left, "preview card inside the left edge").toBeGreaterThanOrEqual(0);
            expect(chip.right, "preview card inside the right edge").toBeLessThanOrEqual(report.viewport);
          }
          await page.waitForTimeout(1_500);
        }
      }

      if (path !== "/") {
        // The brand panel becomes a short band above the form.
        const panelBox = await page.getByRole("complementary", { name: "About Soft Wellness" }).boundingBox();
        const formBox = await page.getByRole("main").boundingBox();
        expect(panelBox!.y + panelBox!.height, "panel sits above the form").toBeLessThanOrEqual(formBox!.y + 1);
      }
    });
  }
});
