import { expect, test } from "./fixtures";
import { API } from "./platform-session";

/**
 * Phase 2 of the hardening roadmap: every number the app shows about a model
 * is measured, and a model that cannot be served says so instead of answering.
 */

type Summary = {
  slug: string;
  category: string;
  accuracy: number | null;
  evaluation:
    | { kind: "held-out"; accuracy: number; n: number; ci95: [number, number]; servable: boolean; leakage: string; artifactSha256: string | null }
    | { kind: "rule-tests"; passed: number; total: number }
    | { kind: "not-evaluated"; reason: string };
};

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
    expect(diseases.length).toBeGreaterThan(10);
    for (const d of diseases) {
      expect(d.accuracy, d.slug).not.toBe(1);
      if (d.evaluation.kind === "held-out") {
        expect(d.evaluation.n, d.slug).toBeGreaterThan(0);
        expect(d.evaluation.ci95[0], d.slug).toBeLessThanOrEqual(d.evaluation.accuracy);
        expect(d.evaluation.ci95[1], d.slug).toBeGreaterThanOrEqual(d.evaluation.accuracy);
        expect(d.evaluation.artifactSha256, d.slug).toMatch(/^[0-9a-f]{64}$/);
        if (!d.evaluation.servable) expect(d.accuracy, `${d.slug} is not served`).toBeNull();
      }
      if (d.category !== "imaging") {
        expect(d.accuracy, `${d.slug} is rule-based`).toBeNull();
        expect(d.evaluation.kind, d.slug).not.toBe("held-out");
      }
    }
  });

  test("a model blocked by the leakage check answers 503, never a score", async ({ request }) => {
    const diseases = await listDiseases(request);
    const blocked = diseases.find((d) => d.evaluation.kind === "held-out" && !d.evaluation.servable);
    test.skip(!blocked, "every imaging model is currently servable");
    const res = await request.post(`${API}/api/diseases/${blocked!.slug}/predict`, {
      data: { imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", imageMimeType: "image/png" }
    });
    expect(res.status()).toBe(503);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe("model_unavailable");
    expect(body.error).toMatch(/metadata/i);
  });

  test("a condition with no trained model answers 503", async ({ request }) => {
    const res = await request.post(`${API}/api/diseases/brain-tumor/predict`, {
      data: { imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", imageMimeType: "image/png" }
    });
    expect(res.status()).toBe(503);
    expect(((await res.json()) as { code: string }).code).toBe("model_unavailable");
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
    await page.goto("/hub");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    const cards = page.locator(".ds-dcard");
    await expect(cards.first()).toBeVisible();
    await expect(page.getByText(/100% (held-out|accuracy)/)).toHaveCount(0);
    await expect(page.locator(".ds-dcard", { hasText: "Not served" }).first()).toBeVisible();
    await expect(page.locator(".ds-dcard", { hasText: "held-out" }).first()).toBeVisible();
  });

  test("trust center reports sample sizes and rule tests, not accuracies for rules", async ({ page }) => {
    await page.goto("/about");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    const table = page.locator(".ds-trust__table");
    await expect(table).toBeVisible();
    await expect(table.getByText(/n=\d+ · CI \d+–\d+%/).first()).toBeVisible();
    await expect(table.getByText(/\d+\/\d+ rule tests/).first()).toBeVisible();
    await expect(table.getByText(/^100%$/)).toHaveCount(0);
  });

  test("a blocked imaging model's page says it is not served", async ({ page }) => {
    await page.goto("/diseases/tuberculosis");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    // The facts block and the explanation paragraph, not the (possibly collapsed) sidebar pill.
    await expect(page.locator(".ds-detail__facts").getByText(/not served/i).first()).toBeVisible();
    // The measured number may be quoted with its caveat, but never as a standalone accuracy fact.
    await expect(page.locator(".ds-detail__acc")).toContainText(/metadata/i);
    await expect(page.locator(".ds-detail__facts")).not.toContainText(/93\.8%/);
    await expect(page.locator(".ds-dcard__pill, .ds-detail__facts .ds-num").filter({ hasText: /^\d+%$/ })).toHaveCount(0);
  });
});
