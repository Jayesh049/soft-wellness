import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures";
import { API } from "./platform-session";

/**
 * Phase 2 and 4 of the hardening roadmap: every number the app shows about a
 * model is measured, and a model that cannot be served says so instead of
 * answering. Expectations come from data/imaging-test/metrics-summary.json (the
 * file the API reads), never from literals, so a re-evaluation cannot leave the
 * test asserting yesterday's numbers.
 */

type NotServedReason = "withdrawn" | "leakage" | "duplicates" | "stale" | "not-evaluated" | "no-model";

type Summary = {
  slug: string;
  category: string;
  accuracy: number | null;
  evaluation:
    | {
        kind: "held-out";
        accuracy: number;
        n: number;
        ci95: [number, number];
        auroc: number | null;
        servable: true;
        leakage: string;
        artifactSha256: string | null;
      }
    | { kind: "not-served"; notServedReason: NotServedReason; reason: string; withdrawn: { reason: string } | null }
    | { kind: "rule-tests"; passed: number; total: number }
    | { kind: "not-evaluated"; reason: string };
};

type SummaryRow = {
  status?: string;
  servable?: boolean;
  accuracy?: number;
  samples?: number;
  withdrawn?: { reason?: string } | null;
};

/** The metrics summary the API reads (Playwright runs from frontend/). */
function readMetricsSummary(): Record<string, SummaryRow> {
  const candidates = [join(process.cwd(), "..", "data", "imaging-test", "metrics-summary.json"), join(process.cwd(), "data", "imaging-test", "metrics-summary.json")];
  const file = candidates.find((p) => existsSync(p));
  if (!file) throw new Error("data/imaging-test/metrics-summary.json not found");
  return (JSON.parse(readFileSync(file, "utf8")) as { diseases?: Record<string, SummaryRow> }).diseases ?? {};
}

const NUMBER_KEYS = ["accuracy", "ci95", "n", "samples", "precision", "recall", "auroc", "aurocCi95", "metadataOnlyAccuracy", "sensitivity", "specificity", "brier", "ece"];

const TINY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

/** "12.3%", "85%" and the like: a percentage anywhere in a string. */
const PERCENT = /\d+(\.\d+)?\s?%/;

async function listDiseases(request: Parameters<Parameters<typeof test>[2]>[0]["request"]): Promise<Summary[]> {
  const res = await request.get(`${API}/api/diseases`);
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { diseases: Summary[] }).diseases;
}

test.describe("what the API says about its models", () => {
  test.beforeEach(async ({ request }) => {
    const health = await request.get(`${API}/api/health`).catch(() => null);
    test.skip(!health || !health.ok(), "Backend API not available");
  });

  test("no model claims 100% and every number has a sample size and interval", async ({ request }) => {
    const diseases = await listDiseases(request);
    const rows = readMetricsSummary();
    const imagingSlugs = Object.keys(rows);
    expect(diseases.filter((d) => d.category === "imaging").map((d) => d.slug).sort()).toEqual(imagingSlugs.sort());
    for (const d of diseases) {
      expect(d.accuracy, d.slug).not.toBe(1);
      const row = rows[d.slug];
      if (row?.servable === true && !row.withdrawn) {
        // The summary builder and the API apply the same gate; they must agree.
        expect(d.evaluation.kind, `${d.slug}: servable in the summary, so served by the API`).toBe("held-out");
      }
      if (d.evaluation.kind === "held-out") {
        expect(row?.servable, `${d.slug} is served only when the summary marks it servable`).toBe(true);
        expect(row?.withdrawn ?? null, `${d.slug} is served, so not withdrawn`).toBeNull();
        expect(d.evaluation.accuracy, d.slug).toBe(row?.accuracy);
        expect(d.evaluation.n, d.slug).toBe(row?.samples);
        expect(d.evaluation.ci95[0], d.slug).toBeLessThanOrEqual(d.evaluation.accuracy);
        expect(d.evaluation.ci95[1], d.slug).toBeGreaterThanOrEqual(d.evaluation.accuracy);
        expect(d.evaluation.artifactSha256, d.slug).toMatch(/^[0-9a-f]{64}$/);
        expect(d.accuracy, d.slug).toBe(d.evaluation.accuracy);
      }
      if (d.evaluation.kind === "not-served") {
        // No measured number reaches the API for a model that is not served.
        expect(d.accuracy, `${d.slug} is not served`).toBeNull();
        const keys = Object.keys(d.evaluation);
        for (const k of NUMBER_KEYS) expect(keys, `${d.slug} carries no ${k}`).not.toContain(k);
        if (rows[d.slug]?.withdrawn) expect(d.evaluation.notServedReason, d.slug).toBe("withdrawn");
      }
      if (d.category !== "imaging") {
        expect(d.accuracy, `${d.slug} is rule-based`).toBeNull();
        expect(d.evaluation.kind, d.slug).not.toBe("held-out");
      }
    }
  });

  test("a model that is not served answers 503 with its reason, never a score", async ({ request }) => {
    const diseases = await listDiseases(request);
    const blocked = diseases.filter((d) => d.category === "imaging" && d.evaluation.kind === "not-served");
    test.skip(blocked.length === 0, "every imaging model is currently servable");
    for (const d of blocked) {
      const res = await request.post(`${API}/api/diseases/${d.slug}/predict`, { data: { imageBase64: TINY_PNG, imageMimeType: "image/png" } });
      expect(res.status(), d.slug).toBe(503);
      const body = (await res.json()) as { code: string; error: string };
      expect(body.code, d.slug).toBe("model_unavailable");
      if (d.evaluation.kind === "not-served") expect(body.error, d.slug).toBe(d.evaluation.reason);
      expect(body.error, `${d.slug}: the 503 quotes no accuracy`).not.toMatch(PERCENT);
    }
  });

  test("a withdrawn model's 503 carries the withdrawal reason", async ({ request }) => {
    const rows = readMetricsSummary();
    const slug = Object.keys(rows).find((s) => rows[s]?.withdrawn?.reason);
    test.skip(!slug, "no model is withdrawn in the current summary");
    const res = await request.post(`${API}/api/diseases/${slug}/predict`, { data: { imageBase64: TINY_PNG, imageMimeType: "image/png" } });
    expect(res.status()).toBe(503);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe("model_unavailable");
    expect(body.error).toContain("Not available while this model is retrained.");
    expect(body.error).toContain(rows[slug!]!.withdrawn!.reason!);
  });

  test("a condition with no trained model answers 503", async ({ request }) => {
    const rows = readMetricsSummary();
    const slug = Object.keys(rows).find((s) => rows[s]?.status === "no-model");
    test.skip(!slug, "every imaging condition has a model in the current summary");
    const res = await request.post(`${API}/api/diseases/${slug}/predict`, { data: { imageBase64: TINY_PNG, imageMimeType: "image/png" } });
    expect(res.status()).toBe(503);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe("model_unavailable");
    expect(body.error).toBe("No model yet.");
  });

  test("a rule with a missing input answers 400 instead of assuming a value", async ({ request }) => {
    const res = await request.post(`${API}/api/diseases/heart-disease/predict`, { data: { form: { age: 60, sex: "male", hdl: 45, systolicBp: 130 } } });
    expect(res.status()).toBe(400);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe("invalid_input");
    expect(body.error).toMatch(/cholesterol/i);
  });

  test("diabetes answers from HbA1c alone and no longer needs BMI", async ({ request }) => {
    const res = await request.post(`${API}/api/diseases/diabetes/predict`, { data: { form: { a1c: 6.1 } } });
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { detection: { classification: string; riskLevel: string } };
    expect(body.detection.classification).toBe("prediabetes_risk");
    expect(body.detection.riskLevel).toBe("medium");
  });
});

test.describe("what the pages show", () => {
  test("hub cards never show 100% and label unserved models", async ({ page }) => {
    const rows = readMetricsSummary();
    const served = Object.keys(rows).filter((s) => rows[s]?.servable === true && !rows[s]?.withdrawn);
    await page.goto("/hub");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    const cards = page.locator(".ds-dcard");
    await expect(cards.first()).toBeVisible();
    await expect(page.getByText(/100% (held-out|accuracy)/)).toHaveCount(0);
    if (Object.keys(rows).length > served.length) {
      await expect(page.locator(".ds-dcard", { hasText: /Withdrawn|Not served|Not evaluated|No model/ }).first()).toBeVisible();
    }
    // The accuracy badge itself, on the served model's own card: "N held-out examples"
    // in a card's Tests row must not satisfy this.
    for (const slug of served) {
      const card = page.locator(".ds-dcard:visible", { has: page.locator(`a[href="/diseases/${slug}"]`) }).first();
      const percent = Math.round((rows[slug]!.accuracy ?? Number.NaN) * 100);
      await expect(card.locator(".ds-dcard__over"), slug).toContainText(`${percent}% held-out`);
    }
    await expect(page.locator(".ds-dcard:visible", { hasText: /\d+% held-out/ })).toHaveCount(served.length);
  });

  test("trust center reports sample sizes and rule tests, not accuracies for rules", async ({ page }) => {
    const rows = readMetricsSummary();
    const servedCount = Object.values(rows).filter((r) => r.servable === true && !r.withdrawn).length;
    await page.goto("/about");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    // ":visible": the dev server can leave a hidden streamed copy of the page in the DOM.
    const table = page.locator(".ds-trust__table:visible");
    await expect(table).toBeVisible();
    if (servedCount) await expect(table.getByText(/n=\d+ · CI \d+–\d+%/).first()).toBeVisible();
    await expect(table.getByText(/\d+\/\d+ rule tests/).first()).toBeVisible();
    await expect(table.getByText(/^100%$/)).toHaveCount(0);
    // A model that is not served shows its status in the table, never a percentage.
    for (const slug of Object.keys(rows).filter((s) => !(rows[s]?.servable === true && !rows[s]?.withdrawn))) {
      const row = table.locator("tr", { has: page.locator(`a[href="/diseases/${slug}"]`) });
      await expect(row, slug).toHaveCount(1);
      await expect(row.locator("td").last(), slug).not.toContainText(PERCENT);
    }
  });

  test("a blocked imaging model's page says it is not served and shows no number", async ({ page, request }) => {
    const res = await request.get(`${API}/api/diseases`).catch(() => null);
    test.skip(!res || !res.ok(), "Backend API not available");
    const diseases = ((await res!.json()) as { diseases: Summary[] }).diseases;
    const blocked = diseases.find((d) => d.evaluation.kind === "not-served" && d.evaluation.notServedReason !== "withdrawn" && d.evaluation.notServedReason !== "no-model");
    test.skip(!blocked, "no measured-but-blocked imaging model in the current summary");
    await page.goto(`/diseases/${blocked!.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".ds-detail__facts:visible").getByText(/not served|not evaluated/i).first()).toBeVisible();
    await expect(page.locator(".ds-detail__not-served:visible")).toBeVisible();
    await expect(page.locator(".ds-detail__facts:visible")).not.toContainText(PERCENT);
    await expect(page.locator(".ds-detail__acc:visible")).not.toContainText(PERCENT);
    await expect(page.locator(".ds-detail__not-served:visible")).not.toContainText(PERCENT);
    await expect(page.locator(".ds-detail__run:visible")).toBeDisabled();
  });

  test("a withdrawn model's page stays, says why, shows no percentage and cannot run", async ({ page }) => {
    const rows = readMetricsSummary();
    const slug = Object.keys(rows).find((s) => rows[s]?.withdrawn?.reason);
    test.skip(!slug, "no model is withdrawn in the current summary");
    const reason = rows[slug!]!.withdrawn!.reason!;
    await page.goto(`/diseases/${slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    // The description stays.
    await expect(page.locator(".ds-detail__desc:visible")).not.toBeEmpty();
    const callout = page.locator(".ds-detail__not-served:visible");
    await expect(callout).toContainText("Not available while this model is retrained.");
    await expect(callout).toContainText(reason);
    await expect(page.locator(".ds-detail__facts:visible")).toContainText("Withdrawn");
    for (const sel of [".ds-detail__facts:visible", ".ds-detail__acc:visible", ".ds-detail__not-served:visible"]) {
      // The withdrawal reason may hold counts ("391 of its 1,038 images"), never a percentage.
      await expect(page.locator(sel), sel).not.toContainText(PERCENT);
    }
    await expect(page.locator(".ds-detail__run:visible")).toBeDisabled();
  });
});
