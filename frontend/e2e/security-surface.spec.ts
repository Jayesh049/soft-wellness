import { expect, test } from "./fixtures";
import { API } from "./platform-session";

/**
 * Phase 3a of the hardening roadmap, as a browser sees it: security headers on
 * the pages and on the API, caps and type checks on uploads, and a closed MCP
 * endpoint. The API checks need the backend; the page checks only need Next.
 */

test.describe("security headers on pages", () => {
  test("the hub page carries nosniff, same-origin framing only and a policy report", async ({ page }) => {
    const res = await page.goto("/hub");
    expect(res).not.toBeNull();
    const headers = res!.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    // SAMEORIGIN: the Body Health Lab frames /organs-3d/* from this site; other sites may not frame it.
    expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["content-security-policy-report-only"]).toContain("frame-ancestors 'self'");
  });

  test("permissions and the policy allow only what the app uses", async ({ page }) => {
    const res = await page.goto("/hub");
    const headers = res!.headers();
    const permissions = headers["permissions-policy"] ?? "";
    // Location for "Nearby hospitals" and payment for Razorpay Checkout, on this site only; no camera or microphone.
    expect(permissions).toContain("geolocation=(self)");
    expect(permissions).toContain('payment=(self "https://api.razorpay.com")');
    expect(permissions).toContain("camera=()");
    expect(permissions).toContain("microphone=()");
    const csp = headers["content-security-policy-report-only"] ?? "";
    // Google sign-in, Razorpay Checkout and the pinned Leaflet build are the only third-party code.
    expect(csp).toContain("https://accounts.google.com/gsi/client");
    expect(csp).toContain("frame-src 'self' https://api.razorpay.com https://accounts.google.com/gsi/");
    expect(csp).toContain("https://unpkg.com/leaflet@1.9.4/");
    expect(csp).not.toMatch(/script-src[^;]*https:(\s|;)/);
  });
});

test.describe("the API surface", () => {
  test.beforeEach(async ({ request }) => {
    const health = await request.get(`${API}/api/health`).catch(() => null);
    test.skip(!health || !health.ok(), "Backend API not available");
  });

  test("every API response carries the security headers", async ({ request }) => {
    const res = await request.get(`${API}/api/diseases`);
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
    expect(res.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    const missing = await request.get(`${API}/api/does-not-exist`);
    expect(missing.status()).toBe(404);
    expect(missing.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test("an unlisted browser origin gets no CORS grant", async ({ request }) => {
    const res = await request.get(`${API}/api/health`, { headers: { Origin: "https://evil.example.net" } });
    expect(res.headers()["access-control-allow-origin"]).toBeUndefined();
    const preflight = await request.fetch(`${API}/api/diseases/diabetes/predict`, {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example.net", "Access-Control-Request-Method": "POST" }
    });
    expect(preflight.status()).toBe(403);
  });

  test("a file that is not an image is refused with 415, and an oversized body with 413", async ({ request }) => {
    const notImage = await request.post(`${API}/api/diseases/lung-cancer/predict`, {
      data: { imageBase64: Buffer.from("%PDF-1.4 not an image").toString("base64"), imageMimeType: "image/png" }
    });
    expect(notImage.status()).toBe(415);
    expect(((await notImage.json()) as { code: string }).code).toBe("unsupported_media_type");
    const huge = await request.post(`${API}/api/rag/ask`, { data: { question: "x".repeat(2 * 1024 * 1024) } });
    expect(huge.status()).toBe(413);
  });

  test("/mcp is closed to anonymous callers", async ({ request }) => {
    const res = await request.post(`${API}/mcp`, {
      headers: { Accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "0" } } }
    });
    expect([401, 503]).toContain(res.status());
  });

  test("failed sign-ins lock only that account, never everyone", async ({ request }) => {
    const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const bystander = { email: `pw_bystander_${stamp}@example.com`, password: "StrongPass!123" };
    const reg = await request.post(`${API}/api/platform/auth/register`, {
      data: { ...bystander, name: "PW Bystander", role: "PATIENT" }
    });
    expect(reg.ok()).toBe(true);
    const target = `pw_target_${stamp}@example.com`;
    for (let i = 0; i < 10; i++) {
      const r = await request.post(`${API}/api/platform/auth/login`, { data: { email: target, password: "wrong-password" } });
      expect(r.status()).toBe(401);
    }
    const locked = await request.post(`${API}/api/platform/auth/login`, { data: { email: target, password: "wrong-password" } });
    expect(locked.status()).toBe(429);
    // The same address can still sign in to a different account.
    const other = await request.post(`${API}/api/platform/auth/login`, { data: bystander });
    expect(other.status()).toBe(200);
  });

  test("internal errors never leak detail", async ({ request }) => {
    const ready = await request.get(`${API}/api/ready`);
    const body = (await ready.json()) as { error?: string };
    if (ready.status() === 503) expect(body.error).toBe("Database is not reachable.");
    else expect(ready.status()).toBe(200);
  });
});
