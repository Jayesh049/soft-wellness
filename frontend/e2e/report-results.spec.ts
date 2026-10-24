import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { API } from "./platform-session";

/**
 * The pages a reader sees after a report is analysed: the Health Journal
 * (/report/results/*) and the care pages (/care/*).
 *
 * Each test sends report text to the live analyzer (POST /api/report/analyze
 * with pdfText), stores the answer the way the Report Analyzer does
 * (sessionStorage "report_organ_session"), then opens the pages. So the test
 * covers the real analysis and the real pages, without depending on the
 * upload screen.
 *
 * What it guards:
 *  - a fertility report (the de-identified gold fixture): its named findings
 *    show, the diet is the fertility pattern with herbs only as "talk to your
 *    doctor", and /care/foods agrees with the journal's Nutrition tab;
 *  - a newborn: breast milk or formula only, no honey, tea, alcohol or adult
 *    yoga, tummy time instead, ranges are the lab's printed ones;
 *  - a prediabetes (ADA risk range) is labelled as one on every page;
 *  - a report with no readable values is never shown as an all-clear;
 *  - the shipped sample: a count's range in the count's own unit, no Lungs or
 *    Eyes status from a blood panel, and /care/yoga leaves out what the plan
 *    leaves out for the heart results;
 *  - the journal's first paint is its own loader, without the app's brand
 *    words (Willow, settle);
 *  - "Download Report" prints every section, not only the open one.
 */

const SESSION_KEY = "report_organ_session";

/** No real patient: synthetic records with an id in place of a name. */
const NEWBORN_REPORT = [
  "CITY CHILDREN'S DIAGNOSTICS",
  "Patient ID: E2E-NEWBORN-01      Age: 5 Days      Sex: Male",
  "Collected: 01/01/2026",
  "",
  "LIVER FUNCTION TEST",
  "Test Name                 Result    Unit     Biological Reference Interval",
  "Total Bilirubin           11.8      mg/dL    1.5 - 12.0",
  "Direct Bilirubin          0.4       mg/dL    0.0 - 0.6",
  "",
  "THYROID",
  "TSH                       9.5       uIU/mL   1.0 - 39.0",
  "",
  "HAEMATOLOGY",
  "Haemoglobin               12.0      g/dL     14.5 - 22.5"
].join("\n");

const PREDIABETES_REPORT = [
  "NATIONAL REFERENCE LAB",
  "Patient ID: E2E-PREDIABETES-01      Age: 45 Years      Sex: Male",
  "",
  "DIABETES PANEL",
  "Test Name                 Result    Unit     Biological Reference Interval",
  "HbA1c                     6.0       %        4.0 - 5.6",
  "Fasting Blood Sugar       110       mg/dL    70 - 99"
].join("\n");

const ADOLESCENT_DIABETES_REPORT = [
  "CITY CHILDREN'S DIAGNOSTICS",
  "Patient ID: E2E-TEEN-01      Age: 15 Years      Sex: Female",
  "",
  "DIABETES PANEL",
  "Test Name                 Result    Unit     Biological Reference Interval",
  "HbA1c                     7.0       %        4.0 - 5.6",
  "Fasting Blood Sugar       140       mg/dL    70 - 99"
].join("\n");

/** Herbal preparations: never a food, a meal, or a dose. */
const HERBS = /ashwagandha|shatavari|kaunch|mucuna|safed musli/i;

type AnalysisJson = {
  organReport?: { organs?: unknown[]; patient?: { ageBand?: string } };
  labCatalog?: unknown[];
  detectedDiseases?: Array<{ slug: string; name: string; tier?: string }>;
  medicalAnalysis?: unknown[];
  yogaRecommendation?: unknown;
  carePlan?: { audience?: string; medicationNote?: string; topDoctors?: Array<{ medications: unknown[] }> } | null;
  reproductiveFindings?: Array<{ label: string }>;
  input?: Record<string, unknown>;
  notes?: string[];
};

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

/** Store the analysis as the Report Analyzer does, before any page script runs. */
async function useReport(page: Page, result: AnalysisJson) {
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
    ([key, value]) => {
      try {
        sessionStorage.setItem(key, value);
      } catch {
        /* storage blocked: the page then shows its own empty state */
      }
    },
    [SESSION_KEY, JSON.stringify(session)] as const
  );
}

async function texts(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).allInnerTexts();
}

test.describe("results pages after a report is analysed", () => {
  test("fertility report: named findings, fertility diet, herbs only as 'talk to your doctor'", async ({ page, request }) => {
    const result = await analyze(request, repoFile("data", "report-gold", "semen-ocr-scanned.txt"));
    const labels = (result.reproductiveFindings ?? []).map((f) => f.label).join(" | ");
    expect(labels).toMatch(/Teratozoospermia/);
    expect(labels).toMatch(/Pyospermia/i);

    // A scan read by OCR also reports which value lines were unclear (contract in lib/types.ts).
    result.input = {
      kind: "pdf",
      pages: 1,
      ocr: {
        meanConfidence: 71,
        valueConfidence: 80,
        lowConfidenceLines: ["Progressive Motility (PR) 9% | >30%"],
        pagesRead: 1,
        pagesSkipped: 0
      }
    };
    await useReport(page, result);

    await page.goto("/report/results/overview");
    await expect(page.getByRole("heading", { name: "Named on this report" })).toBeVisible();
    await expect(page.locator(".hj-overview-named")).toContainText("Teratozoospermia");
    await expect(page.locator(".hj-overview-named")).toContainText(/Pyospermia/i);
    await expect(page.getByRole("heading", { name: "Check these lines against your paper report" })).toBeVisible();
    await expect(page.locator(".hj-overview-check")).toContainText("Progressive Motility (PR) 9%");
    await expect(page.locator(".hj-overview-meta")).toContainText("1 page read from the scan");

    await page.goto("/report/results/nutrition");
    const foodNames = page.locator(".hj-foodcards").first().locator(".hj-foodcard-name");
    await expect(foodNames.first()).toBeVisible();
    const foods = await foodNames.allInnerTexts();
    expect(foods.join(" | ")).toMatch(/Walnuts/);
    expect(foods.join(" | ")).toMatch(/fish/i);
    expect(foods.filter((n) => HERBS.test(n))).toEqual([]);
    expect(await texts(page, ".hj-nut-food-row strong")).not.toContainEqual(expect.stringMatching(HERBS));
    // The herb line is the semen results' shared note, shown once for the group (it was the
    // removed medical-note box, DESIGN 5.2); herbs are still never a food.
    await expect(page.locator(".hj-nut-group-note").filter({ hasText: /talk to your doctor/i }).first()).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(/bromelain/i);

    await page.getByRole("button", { name: "7-day plan" }).click();
    const meals = await texts(page, ".hj-nut-plan-meal strong");
    expect(meals.length).toBeGreaterThan(0);
    expect(meals.filter((m) => HERBS.test(m))).toEqual([]);

    // /care/foods shows the same plan as the Nutrition tab (it said "No food plan yet").
    await page.goto("/care/foods");
    await expect(page.getByText("No food plan yet")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Reproductive System" })).toBeVisible();
    await expect(page.locator(".fd-card")).toContainText(/Walnuts/);
    expect(await texts(page, ".fd-item b")).not.toContainEqual(expect.stringMatching(HERBS));
  });

  test("newborn: milk only, activity for the age, the lab's printed ranges", async ({ page, request }) => {
    const result = await analyze(request, NEWBORN_REPORT);
    expect(result.organReport?.patient?.ageBand).toBe("newborn");
    // No adult medicine or dose anywhere in the answer (a note may say aspirin is not given; it never gives a dose).
    expect(JSON.stringify(result)).not.toMatch(/sertraline|atorvastatin|paracetamol\s*1000|aspirin\s*\d+\s*mg/i);
    await useReport(page, result);

    await page.goto("/report/results/nutrition");
    await expect(page.locator(".hj-nut-age-note")).toContainText(/child/i);
    const foods = await page.locator(".hj-foodcards").first().locator(".hj-foodcard-name").allInnerTexts();
    expect(foods).toEqual(["Breast milk or infant formula only"]);
    expect(await texts(page, ".hj-nut-food-row strong")).not.toContainEqual(expect.stringMatching(/honey|tea|alcohol|nut/i));
    await page.getByRole("button", { name: "7-day plan" }).click();
    await expect(page.getByText(/A meal plan is not made for a baby under 6 months/)).toBeVisible();

    await page.goto("/report/results/labs");
    await expect(page.locator(".hj-lab-child-note")).toContainText("This report is for a child");

    await page.goto("/report/results/lifestyle");
    await expect(page.locator(".hj-lv2-child-acts")).toContainText(/Tummy time/i);
    await expect(page.locator(".hj-lv2-child-note")).toContainText(/not for children/i);

    await page.goto("/report/results/plan");
    await expect(page.locator(".hj-lv2-child-acts")).toContainText(/Tummy time/i);
    await expect(page.locator(".hj-pv2-timeline")).toHaveCount(0);

    await page.goto("/report/results/bodymap");
    await expect(page.locator(".hj-bodymap-chips")).toContainText(/adult body, for orientation only/);

    await page.goto("/care/foods");
    await expect(page.locator(".fd-card").first()).toContainText("Breast milk or infant formula only");
    expect(await texts(page, ".fd-item.eat b")).not.toContainEqual(expect.stringMatching(/honey|green tea|alcohol|\bnuts?\b/i));

    await page.goto("/care/yoga");
    // The page reads the report from this tab after it loads (a loader shows until then), and allInnerTexts does not wait.
    await expect(page.locator(".yg-item b").filter({ hasText: /Tummy time/i }).first()).toBeVisible();
    const practices = await texts(page, ".yg-item b");
    expect(practices.join(" | ")).toMatch(/Tummy time/i);
    expect(practices.filter((p) => /kapal/i.test(p))).toEqual([]);
  });

  test("adolescent with diabetes: a child's care plan has no medicine doses", async ({ request }) => {
    const result = await analyze(request, ADOLESCENT_DIABETES_REPORT);
    expect(result.organReport?.patient?.ageBand).toBe("adolescent");
    const plan = result.carePlan;
    // The plan shows in CarePlanView, which renders medicationNote in place of the medicines table.
    if (plan) {
      expect(plan.audience).toBe("child");
      expect((plan.topDoctors ?? []).every((d) => d.medications.length === 0)).toBe(true);
      expect(plan.medicationNote ?? "").toMatch(/paediatrician|pediatrician/i);
    }
    expect(JSON.stringify(result)).not.toMatch(/aspirin\s*\d+\s*mg|metformin\s*\d+\s*mg/i);
  });

  test("prediabetes is labelled a risk range on every page", async ({ page, request }) => {
    const result = await analyze(request, PREDIABETES_REPORT);
    const diabetes = (result.detectedDiseases ?? []).find((d) => d.slug === "diabetes");
    expect(diabetes?.tier).toBe("risk");
    await useReport(page, result);

    await page.goto("/care/foods");
    await expect(page.getByRole("heading", { name: /risk range, not a diagnosis/ })).toBeVisible();

    await page.goto("/care/yoga");
    // Card titles are h2 (the page h1 sits above them; h1 to h3 skipped a level).
    await expect(page.locator(".yg-card h2").filter({ hasText: /Diabetes/ }).first()).toContainText(/risk range/);

    await page.goto("/report/results/evidence");
    await expect(page.locator(".hj-evi-conditions")).toContainText(/risk range, not a diagnosis/);
  });

  test("a report with no readable values is never an all-clear", async ({ page, request }) => {
    const result = await analyze(request, "This page has no laboratory values on it. Thank you for visiting.");
    // The analyzer always lists every organ; with no values the journal must not say "all in range".
    test.skip(!(result.organReport?.organs?.length), "the analyzer returned no organ list for empty text");
    await useReport(page, { ...result, medicalAnalysis: [] });

    await page.goto("/report/results/overview");
    await expect(page.getByRole("heading", { name: "No lab values could be read from this report" })).toBeVisible();
    // The Overview's all-clear headline (it said "Your markers look steady today" before the copy pass).
    await expect(page.getByText("All the results we read are in range")).toHaveCount(0);

    await page.goto("/report/results/nutrition");
    await expect(page.getByText(/No lab values were read from this report/)).toBeVisible();
    await expect(page.getByText(/everything is in range|every value we read is in range/i)).toHaveCount(0);
  });

  test("shipped sample: ranges in the value's unit, no lungs or eyes from blood, /care/yoga as safe as the plan", async ({ page, request }) => {
    const result = await analyze(request, repoFile("frontend", "public", "test-reports", "samples", "cbc-lipid-lft-diabetes.txt"));
    await useReport(page, result);

    // WBC 7500 cells/cu.mm used to stand next to a range in x10^3/µL.
    await page.goto("/report/results/labs");
    await page.getByRole("button", { name: /^All results/ }).click();
    await expect(page.getByText(/4000 to 10000 cells\/cu\.mm/).first()).toBeVisible();

    // A low haemoglobin is not a lung result, a high HbA1c is not an eye result, and a
    // system with no test of its own (the gallbladder, from bilirubin or the lipids) is
    // not marked from loosely related tests: each reads "Not tested in this report".
    await page.goto("/report/results/bodymap");
    for (const name of ["Lungs", "Eyes", "Gallbladder", "Stomach", "Muscles", "Joints", "Skin"]) {
      await expect(page.locator(".hj-cinema-rail-item").filter({ hasText: name }).locator(".hj-cinema-rail-status")).toHaveText("Not tested in this report");
    }

    // The heart results need attention, so the plan leaves Kapalabhati and Viparita Karani out; so does /care/yoga.
    await page.goto("/care/yoga");
    await expect(page.locator(".yg-caution").filter({ hasText: /Left out for your safety/ }).first()).toBeVisible();
    const practices = await texts(page, ".yg-item b");
    expect(practices.length).toBeGreaterThan(0);
    expect(practices.filter((p) => /kapal|viparita/i.test(p))).toEqual([]);
  });

  test("the journal's first paint is its own loader, with no app brand words", async ({ browser, baseURL }) => {
    // What a reader sees before the saved report is read: the server-rendered page, scripts off.
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await page.goto("/report/results/overview");
      const root = page.locator(".hj-root.hj-loading");
      await expect(root.locator(".hj-module-loader--fill")).toBeVisible();
      await expect(root).toContainText("Opening your Health Journal");
      expect(await root.innerText()).not.toMatch(/\bWillow\b|\bsettle\b|lab journal/i);
    } finally {
      await context.close();
    }
  });

  test("Download Report prints every journal section", async ({ page, request }) => {
    const result = await analyze(request, PREDIABETES_REPORT);
    await useReport(page, result);
    // Count print calls instead of opening the browser's print dialog.
    await page.addInitScript(() => {
      const w = window as unknown as { print: () => void; __printCalls?: number };
      w.__printCalls = 0;
      w.print = () => {
        w.__printCalls = (w.__printCalls ?? 0) + 1;
      };
    });

    await page.goto("/report/results/overview");
    await page.getByRole("button", { name: "Download Report" }).first().click();
    const printView = page.getByTestId("hj-print-all");
    await expect(printView).toBeAttached();
    await expect(printView.locator(".hj-print-section")).toHaveCount(13);
    const titles = await printView.locator(".hj-print-title").allInnerTexts();
    expect(titles).toEqual(
      // Section names follow the journal's glossary (sentence case: "Lab results", "Body map").
      expect.arrayContaining(["Overview", "Lab results", "Body map", "Evidence", "Nutrition", "Lifestyle", "Trends", "Resources"])
    );
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __printCalls?: number }).__printCalls ?? 0), { timeout: 10_000 })
      .toBe(1);

    // In print, the whole journal shows and the on-screen section does not.
    await page.emulateMedia({ media: "print" });
    await expect(printView).toBeVisible();
    await expect(page.locator(".hj-main")).toBeHidden();

    // After printing, the print view goes away and the screen is as it was.
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(printView).toHaveCount(0);
    await expect(page.locator(".hj-main")).toBeVisible();
  });
});
