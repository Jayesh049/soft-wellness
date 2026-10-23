import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { API } from "./platform-session";

/**
 * Layout and honesty checks for the journal's Nutrition page (/report/results/nutrition),
 * DESIGN 8.4. Each test sends a report to the live analyzer (POST /api/report/analyze with
 * pdfText), stores the answer the way the Report Analyzer does (sessionStorage
 * "report_organ_session"), then opens the page at 1440 x 900 and 375 x 812 and walks every body
 * system and every result that needs attention.
 *
 * For every result:
 *  - the Needs attention list has no inner scrollbar and no row cut off;
 *  - one body system is a heading (no lone tab);
 *  - the foods panel lists at least one food, with exactly one help level, and the page never
 *    says "0 foods" or the old "no food" lines;
 *  - at most one doctor box, and no old red note;
 *  - the scale's end labels never overlap, and a value outside the range sits at least 12 px
 *    from the nearest end;
 *  - at 375 px nothing scrolls sideways.
 * Plus: the 7-day plan has no drink, herbal juice, sunlight or oil in a meal slot; an
 * 8-month-old's foods have no whole nuts, honey, juice or coconut water; with Veg only on every
 * result still lists foods and no egg or non-veg food shows.
 *
 * Reports: semen pH 8 High (synthetic, inline), the 8-month infant with anaemia, severe kidney
 * failure and mild anaemia (data/test-reports). No patient name is printed.
 */

const SESSION_KEY = "report_organ_session";

/** Synthetic semen analysis (no real patient): pH 8.0 above 7.2 to 7.8, normal total and progressive motility. */
const SEMEN_PH_HIGH = [
  "ANDROLOGY LABORATORY REPORT (synthetic)",
  "Patient ID: SYN-0115 | Age: 31 | Gender: Male",
  "Report Date: 2026-10-10 | Lab: Synthetic Diagnostics",
  "",
  "SEMEN ANALYSIS",
  "",
  "Semen Volume:                          2.8 ml       [NORMAL]         Normal: 1.4-5.5 ml",
  "Semen pH:                              8.0          [HIGH]           Normal: 7.2-7.8",
  "Sperm Concentration:                   6.6 million/ml [LOW]          Normal: >16 million/ml",
  "Total Sperm Count:                     18.5 million [LOW]            Normal: >39 million",
  "Total Motility (PR+NP):                62 %         [NORMAL]         Normal: >42 %",
  "Progressive Motility (PR):             41 %         [NORMAL]         Normal: >30 %",
  "Non-Progressive Motility (NP):         21 %         [HIGH]           Normal: <20 %",
  "Non Motile:                            38 %         [HIGH]           Normal: <35 %",
  "Morphology (% Normal):                 3 %          [LOW]            Normal: >4 %"
].join("\n");

/** The strings the old page showed for a result with no foods (DESIGN A4). */
const OLD_EMPTY_LINES =
  /\b0 foods\b|Food is not the way to treat this result|No specific food is known to correct this result|No meal plan is made for this result because it needs medical care/;

const VIEWPORTS = [
  { label: "1440", width: 1440, height: 900 },
  { label: "375", width: 375, height: 812 }
] as const;

type AnalysisJson = Record<string, unknown> & { organReport?: unknown; medicalAnalysis?: unknown[] };

/** A repository file (Playwright runs from frontend/). */
function repoFile(...parts: string[]): string {
  const candidates = [join(process.cwd(), "..", ...parts), join(process.cwd(), ...parts)];
  const file = candidates.find((p) => existsSync(p));
  if (!file) throw new Error(`${parts.join("/")} not found`);
  return readFileSync(file, "utf8");
}

async function analyze(request: APIRequestContext, text: string): Promise<AnalysisJson> {
  const res = await request.post(`${API}/api/report/analyze`, { data: { pdfText: text } });
  expect(res.status(), await res.text().catch(() => "")).toBe(200);
  return (await res.json()) as AnalysisJson;
}

/** Store the analysis as the Report Analyzer does, before any page script runs (Veg only optional). */
async function useReport(page: Page, result: AnalysisJson, vegOnly = false) {
  const session = {
    organReport: result.organReport,
    labCatalog: result.labCatalog,
    filename: "e2e-report.pdf",
    analyzedAt: Date.now(),
    detectedDiseases: result.detectedDiseases,
    medicalAnalysis: result.medicalAnalysis,
    yogaRecommendation: result.yogaRecommendation ?? null,
    carePlan: result.carePlan ?? null,
    analysisResult: result
  };
  await page.addInitScript(
    ([key, value, veg]) => {
      try {
        sessionStorage.setItem(key, value);
        localStorage.setItem("hj_veg_only", veg);
      } catch {
        /* storage blocked: the page then shows its own empty state */
      }
    },
    [SESSION_KEY, JSON.stringify(session), vegOnly ? "1" : "0"] as const
  );
}

/** What the page shows for the selected result, measured in the page. */
async function measure(page: Page) {
  return page.evaluate((oldLines) => {
    const q = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s));
    const list = document.querySelector<HTMLElement>(".hj-nut-marker-list");
    const listBox = list?.getBoundingClientRect();
    const cutRows = list
      ? q(".hj-nut-marker-list > button").filter((b) => {
          const r = b.getBoundingClientRect();
          return r.height < 20 || (listBox ? r.bottom > listBox.bottom + 1 || r.top < listBox.top - 1 : false);
        }).length
      : 0;
    const labels = q(".hj-mc-scale-labels:not(.is-above) > div").map((d) => d.getBoundingClientRect());
    let overlap = false;
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlap = true;
      }
    }
    const you = document.querySelector(".hj-mc-rail .dot.you")?.getBoundingClientRect();
    const ticks = q(".hj-mc-tick").map((t) => t.getBoundingClientRect());
    const youX = you ? you.left + you.width / 2 : null;
    const youToTick = youX === null || !ticks.length ? null : Math.min(...ticks.map((t) => Math.abs(t.left + t.width / 2 - youX)));
    return {
      selected: document.querySelector(".hj-mc-title h2")?.textContent?.trim() ?? "",
      listInnerScroll: list ? list.scrollHeight - list.clientHeight : 0,
      cutRows,
      sideways: document.documentElement.scrollWidth - window.innerWidth,
      help: q(".hj-nut-help").filter((h) => (h.textContent ?? "").trim().length > 0).length,
      doctor: q(".hj-nut-doctor").length,
      oldNote: q(".hj-nut-medical-note").length,
      foodRows: q(".hj-nut-food-row").length,
      oldLines: new RegExp(oldLines).test(document.body.innerText),
      labelOverlap: overlap,
      outside: Boolean(document.querySelector(".hj-mc-scale.gap-below, .hj-mc-scale.gap-above")),
      youToTick
    };
  }, OLD_EMPTY_LINES.source);
}

async function openNutrition(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto("/report/results/nutrition");
  await expect(page.locator(".hj-nutrition-v2")).toBeVisible({ timeout: 60_000 });
}

/** Every body system and every result in its list, with the checks above. */
async function walkEveryResult(page: Page, label: string) {
  const tabs = page.locator("nav.hj-nut-organ-tabs button");
  const groups = await tabs.count();
  if (groups === 0) {
    await expect(page.locator(".hj-nut-organ-head h2"), `${label}: one body system is a heading`).toBeVisible();
  } else {
    expect(groups, `${label}: tabs only for two or more body systems`).toBeGreaterThan(1);
  }
  for (let g = 0; g < Math.max(groups, 1); g++) {
    if (groups) await tabs.nth(g).click();
    const rows = page.locator(".hj-nut-marker-list > button");
    const n = await rows.count();
    expect(n, `${label}: the list has rows`).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      await rows.nth(i).click();
      const m = await measure(page);
      const where = `${label} group ${g + 1} ${m.selected}`;
      expect.soft(m.listInnerScroll, `${where}: no inner scrollbar on the list`).toBeLessThanOrEqual(1);
      expect.soft(m.cutRows, `${where}: no row cut off`).toBe(0);
      expect.soft(m.foodRows, `${where}: at least one food`).toBeGreaterThan(0);
      expect.soft(m.help, `${where}: exactly one help level`).toBe(1);
      expect.soft(m.doctor, `${where}: one doctor box at most`).toBeLessThanOrEqual(1);
      expect.soft(m.oldNote, `${where}: no old red note`).toBe(0);
      expect.soft(m.oldLines, `${where}: no "0 foods" or old no-food line`).toBe(false);
      expect.soft(m.labelOverlap, `${where}: scale labels do not overlap`).toBe(false);
      if (m.outside && m.youToTick !== null) expect.soft(m.youToTick, `${where}: "You" clear of the range end`).toBeGreaterThanOrEqual(12);
      if (label.endsWith("375")) expect.soft(m.sideways, `${where}: no sideways scroll`).toBeLessThanOrEqual(0);
    }
  }
}

/** The 7-day plan of the first result: real meals only. */
async function checkWeekPlan(page: Page, label: string) {
  const tabs = page.locator("nav.hj-nut-organ-tabs button");
  if (await tabs.count()) await tabs.first().click();
  await page.locator(".hj-nut-marker-list > button").first().click();
  await page.getByRole("button", { name: "7-day plan" }).click();
  const meals = await page.locator(".hj-nut-plan-meal strong").allInnerTexts();
  const noPlan = await page.locator(".hj-nut-support .hj-nut-no-foods").count();
  expect(meals.length > 0 || noPlan > 0, `${label}: a plan or a plain sentence`).toBe(true);
  expect(
    meals.filter((m) => /\bwater\b(?!-rich)|\btea\b|juice|sunlight|\boils?\b|fast sugar/i.test(m)),
    `${label}: no drink, juice, sunlight or oil as a meal`
  ).toEqual([]);
  await page.getByRole("button", { name: "All foods for this system" }).click();
}

const REPORTS: Array<{ id: string; text: () => string }> = [
  { id: "semen pH high", text: () => SEMEN_PH_HIGH },
  { id: "infant 8 months", text: () => repoFile("data", "test-reports", "children", "infant-anaemia-8-months.txt") },
  { id: "kidney failure", text: () => repoFile("data", "test-reports", "severe", "severe-kidney-failure.txt") },
  { id: "mild anaemia", text: () => repoFile("data", "test-reports", "minor", "minor-mild-anemia.txt") }
];

test.describe("Nutrition page layout for every result", () => {
  for (const report of REPORTS) {
    test(`${report.id}: foods, one help level and at most one doctor box per result; no inner scroll, overlap or sideways scroll`, async ({ page, request }) => {
      test.setTimeout(240_000);
      const result = await analyze(request, report.text());
      expect((result.medicalAnalysis ?? []).length, "the analyzer read the report").toBeGreaterThan(0);
      await useReport(page, result);
      for (const vp of VIEWPORTS) {
        await openNutrition(page, vp.width, vp.height);
        await walkEveryResult(page, `${report.id} at ${vp.label}`);
        await checkWeekPlan(page, `${report.id} at ${vp.label}`);
      }
    });
  }

  test("semen pH high: one body system as a heading, the entry's own help wording, no doctor box for normal motility", async ({ page, request }) => {
    const result = await analyze(request, SEMEN_PH_HIGH);
    await useReport(page, result);
    await openNutrition(page, 1440, 900);
    await expect(page.locator("nav.hj-nut-organ-tabs")).toHaveCount(0);
    await expect(page.locator(".hj-nut-organ-head h2")).toHaveCount(1);
    // One h1 on the page: the body system and the result are h2.
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await page.locator(".hj-nut-marker-list > button").filter({ hasText: "Semen pH" }).click();
    await expect(page.locator(".hj-nut-help")).toContainText(/delay before testing can raise it/);
    await expect(page.locator(".hj-nut-corrective > header")).toContainText(/Everyday foods for your reproductive system/);
    await expect(page.locator(".hj-mc-compare")).toContainText("0.2 pH units above the range");
    await page.locator(".hj-nut-marker-list > button").filter({ hasText: /Non.?Motile/i }).click();
    await expect(page.locator(".hj-nut-help")).toContainText(/usually not a concern/);
    await expect(page.locator(".hj-nut-doctor")).toHaveCount(0);
  });

  test("infant 8 months: no whole nuts, honey, juice or coconut water in any food list", async ({ page, request }) => {
    const result = await analyze(request, repoFile("data", "test-reports", "children", "infant-anaemia-8-months.txt"));
    await useReport(page, result);
    await openNutrition(page, 1440, 900);
    await expect(page.locator(".hj-nut-age-note")).toContainText(/child/i);
    const names = [
      ...(await page.locator(".hj-foodcards").first().locator(".hj-foodcard-name").allInnerTexts()),
      ...(await page.locator(".hj-nut-food-row strong").allInnerTexts())
    ];
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((n) => /honey|juice|coconut water/i.test(n))).toEqual([]);
    expect(names.filter((n) => /\b(nuts?|almonds?|walnuts?|peanuts?|cashews?)\b/i.test(n) && !/ground|paste|butter|powder/i.test(n))).toEqual([]);
  });

  test("Veg only: every result still lists foods, and no egg or non-veg food shows", async ({ page, request }) => {
    test.setTimeout(120_000);
    const result = await analyze(request, repoFile("data", "test-reports", "minor", "minor-mild-anemia.txt"));
    await useReport(page, result, true);
    await openNutrition(page, 1440, 900);
    const rows = page.locator(".hj-nut-marker-list > button");
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      await rows.nth(i).click();
      expect.soft(await page.locator(".hj-nut-food-row").count(), `result ${i + 1}: foods with Veg only`).toBeGreaterThan(0);
      await expect.soft(page.locator(".hj-foodcards .hj-diet-badge.d-egg, .hj-foodcards .hj-diet-badge.d-nonveg")).toHaveCount(0);
    }
  });
});
