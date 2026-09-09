/**
 * Smoke test: GET /api/health and GET /api/ready on a running server.
 * Usage: BASE_URL=http://127.0.0.1:3333 node scripts/smoke-http-health.mjs
 */
const raw = process.env.BASE_URL ?? process.env.SMOKE_URL ?? "http://127.0.0.1:3333";
const base = raw.endsWith("/") ? raw : `${raw}/`;

async function check(path, expectOk = true) {
  const url = new URL(path, base);
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    console.error("Non-JSON response", path, res.status, text.slice(0, 500));
    process.exit(1);
  }
  if (expectOk && (!res.ok || body?.ok !== true)) {
    console.error("Check failed", path, res.status, body);
    process.exit(1);
  }
  console.log("OK", url.href, body);
  return body;
}

await check("/api/health");
await check("/api/ready");
