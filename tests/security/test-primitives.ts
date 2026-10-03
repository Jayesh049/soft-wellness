/**
 * The request-safety building blocks behave as documented: body caps answer
 * before buffering, the CORS allowlist admits only configured origins, rate
 * limits and the LLM quota count and reset, and outbound calls time out.
 * Run:  npx tsx tests/security/test-primitives.ts
 */
import http from "node:http";
import { once } from "node:events";
import { applyCors, applySecurityHeaders, clientIp, corsOriginFor, JSON_BODY_LIMIT, PayloadTooLargeError, readBodyLimited, readJsonLimited } from "../../src/lib/httpSecurity.js";
import { createRateLimiter } from "../../src/lib/rateLimit.js";
import { fetchWithTimeout, UpstreamTimeoutError } from "../../src/lib/fetchWithTimeout.js";
import { llmQuotaStatus, resetLlmQuota, takeLlmQuota } from "../../src/llm/quota.js";
import * as xlsx from "xlsx";
import { extractTextFromXlsxBase64 } from "../../src/report/tabularText.js";
import { digilockerApiUrl } from "../../src/api/digilocker.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

async function listen(handler: http.RequestListener): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address() as { port: number };
  return { url: `http://127.0.0.1:${addr.port}`, close: () => new Promise((r) => server.close(() => r())) };
}

console.log("body limits");
{
  const srv = await listen(async (req, res) => {
    try {
      const body = await readJsonLimited<{ n?: number }>(req, 1024);
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, n: body?.n ?? null }));
    } catch (e) {
      res.statusCode = e instanceof PayloadTooLargeError ? e.status : 500;
      res.end(JSON.stringify({ ok: false, code: e instanceof PayloadTooLargeError ? e.code : "error" }));
    }
  });
  const small = await fetch(srv.url, { method: "POST", body: JSON.stringify({ n: 1 }), headers: { "Content-Type": "application/json" } });
  check(small.status === 200 && ((await small.json()) as { n: number }).n === 1, "a body under the limit is parsed");
  const big = await fetch(srv.url, { method: "POST", body: "x".repeat(4096), headers: { "Content-Type": "application/json" } });
  check(big.status === 413 && ((await big.json()) as { code: string }).code === "payload_too_large", "a body over the limit answers 413 payload_too_large");
  const chunked = await fetch(srv.url, {
    method: "POST",
    // No Content-Length: a stream that only reveals its size as it arrives.
    body: new ReadableStream({
      start(controller) {
        for (let i = 0; i < 8; i++) controller.enqueue(new TextEncoder().encode("y".repeat(512)));
        controller.close();
      }
    }),
    duplex: "half",
    headers: { "Content-Type": "application/json" }
  } as RequestInit).catch(() => null);
  check(chunked === null || chunked.status === 413, `a chunked body is cut off at the limit (${chunked ? chunked.status : "connection closed"})`);
  const invalid = await fetch(srv.url, { method: "POST", body: "{not json", headers: { "Content-Type": "application/json" } });
  check(invalid.status === 200 && ((await invalid.json()) as { n: null }).n === null, "invalid JSON is null, not an exception");
  await srv.close();
  check(JSON_BODY_LIMIT === 1024 * 1024, "the JSON limit is 1 MB");
  check(typeof readBodyLimited === "function", "readBodyLimited is exported for raw bodies");
}

console.log("\nCORS allowlist");
{
  const fake = (origin?: string) => ({ headers: origin ? { origin } : {}, socket: { remoteAddress: "10.0.0.9" } }) as unknown as http.IncomingMessage;
  const res = () => {
    const headers = new Map<string, string>();
    return { headers, setHeader: (k: string, v: string) => headers.set(k.toLowerCase(), v) } as unknown as http.ServerResponse & { headers: Map<string, string> };
  };
  delete process.env.CORS_ORIGINS;
  delete process.env.CORS_ORIGIN;
  delete process.env.FRONTEND_URL;
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  check(!corsOriginFor(fake("http://localhost:3001")).allowed, "in production the dev origin is not allowed by default");
  process.env.CORS_ORIGINS = "https://app.example.com, https://admin.example.com/";
  const r1 = res();
  check(applyCors(fake("https://admin.example.com"), r1) && r1.headers.get("access-control-allow-origin") === "https://admin.example.com", "a listed origin (trailing slash tolerated) is echoed back");
  const r2 = res();
  check(!applyCors(fake("https://evil.example.net"), r2) && !r2.headers.has("access-control-allow-origin") && r2.headers.get("vary") === "Origin", "an unlisted origin gets no CORS headers");
  check(applyCors(fake(), res()), "a request without Origin is not a CORS request and passes");
  process.env.CORS_ORIGINS = "*";
  check(corsOriginFor(fake("https://anything.example")).allowed, "'*' must be spelled out to allow every origin");
  process.env.NODE_ENV = "development";
  delete process.env.CORS_ORIGINS;
  check(corsOriginFor(fake("http://localhost:3001")).allowed, "outside production the local frontend is allowed");
  process.env.NODE_ENV = prevEnv;
  const r3 = res();
  applySecurityHeaders(r3);
  check(r3.headers.get("x-content-type-options") === "nosniff" && r3.headers.get("x-frame-options") === "DENY" && (r3.headers.get("content-security-policy") ?? "").includes("frame-ancestors 'none'"), "security headers are set");
  delete process.env.TRUST_PROXY;
  check(clientIp({ headers: { "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "10.0.0.9" } } as unknown as http.IncomingMessage) === "10.0.0.9", "X-Forwarded-For is ignored unless TRUST_PROXY=1");
  process.env.TRUST_PROXY = "1";
  check(clientIp({ headers: { "x-forwarded-for": "6.6.6.6, 1.2.3.4" }, socket: { remoteAddress: "10.0.0.9" } } as unknown as http.IncomingMessage) === "1.2.3.4", "behind one declared proxy the entry it appended counts, not the client-written one");
  process.env.TRUST_PROXY = "true";
  check(clientIp({ headers: { "x-forwarded-for": "6.6.6.6, 1.2.3.4" }, socket: { remoteAddress: "10.0.0.9" } } as unknown as http.IncomingMessage) === "1.2.3.4", "TRUST_PROXY=true means one hop");
  process.env.TRUST_PROXY = "2";
  check(clientIp({ headers: { "x-forwarded-for": "6.6.6.6, 1.2.3.4, 10.1.1.1" }, socket: { remoteAddress: "10.0.0.9" } } as unknown as http.IncomingMessage) === "1.2.3.4", "two hops: the second entry from the right");
  check(clientIp({ headers: { "x-forwarded-for": "1.2.3.4" }, socket: { remoteAddress: "10.0.0.9" } } as unknown as http.IncomingMessage) === "10.0.0.9", "fewer entries than declared hops falls back to the socket address");
  delete process.env.TRUST_PROXY;
}

console.log("\nrate limiter");
{
  const rl = createRateLimiter({ name: "t", limit: 3, windowMs: 200 });
  const results = [1, 2, 3, 4].map(() => rl.check("a").allowed);
  check(results.join(",") === "true,true,true,false", "the fourth call in a window is refused");
  check(rl.check("b").allowed, "another key has its own window");
  const blocked = rl.check("a");
  check(!blocked.allowed && blocked.retryAfterMs > 0 && blocked.retryAfterMs <= 200, "a refused call says when to retry");
  check(rl.isBlocked("a") && !rl.isBlocked("b"), "isBlocked reports an exhausted key without counting");
  await new Promise((r) => setTimeout(r, 230));
  check(!rl.isBlocked("a") && rl.check("a").allowed, "the window resets");
}

console.log("\nLLM quota");
{
  resetLlmQuota();
  process.env.LLM_USER_DAILY_LIMIT = "2";
  process.env.LLM_GLOBAL_DAILY_LIMIT = "3";
  delete process.env.LLM_DISABLED;
  check(takeLlmQuota("u1").ok && takeLlmQuota("u1").ok, "a user may make the configured number of calls");
  const third = takeLlmQuota("u1");
  check(!third.ok && third.code === "user_quota", "the next call is refused with user_quota");
  check(takeLlmQuota("u2").ok, "another user still has quota");
  const global = takeLlmQuota("u3");
  check(!global.ok && global.code === "global_quota", "the global daily cap stops everyone");
  process.env.LLM_DISABLED = "1";
  const off = takeLlmQuota("u9");
  check(!off.ok && off.code === "llm_disabled", "the kill switch refuses before counting");
  check(llmQuotaStatus().disabled && llmQuotaStatus().total === 3, "status reports the switch and today's total");
  process.env.LLM_DISABLED = "true";
  check(!takeLlmQuota("u10").ok, "LLM_DISABLED=true is honoured like 1");
  delete process.env.LLM_DISABLED;
  delete process.env.LLM_USER_DAILY_LIMIT;
  delete process.env.LLM_GLOBAL_DAILY_LIMIT;
  resetLlmQuota();
}

console.log("\nworkbooks");
{
  const book = (rows: number, cols: number) => {
    const aoa = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (r === 0 ? `H${c}` : r * c)));
    const wb = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(aoa), "Labs");
    return (xlsx.write(wb, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer).toString("base64");
  };
  let wide: (Error & { status?: number }) | null = null;
  try {
    extractTextFromXlsxBase64(book(3, 300));
  } catch (e) {
    wide = e as Error & { status?: number };
  }
  check(wide?.status === 422, `a 300-column sheet is refused before the full parse (${wide?.message})`);
  const long = extractTextFromXlsxBase64(book(4500, 50));
  check(long.text.startsWith("--- Sheet: Labs ---") && long.text.length <= 60_000, "a long 50-column history is read from the top, not refused");
  const normal = extractTextFromXlsxBase64(book(20, 4));
  check(normal.text.includes("H3"), "a normal lab sheet reads in full");
}

console.log("\noutbound timeout");
{
  const srv = await listen(() => {
    /* never answers */
  });
  const started = Date.now();
  const err = await fetchWithTimeout(srv.url, {}, 150).then(() => null, (e: unknown) => e);
  check(err instanceof UpstreamTimeoutError && Date.now() - started < 2000, `a silent upstream times out (${err instanceof Error ? err.message : "no error"})`);
  await srv.close();
}

console.log("\nDigiLocker API paths");
{
  const base = "https://api.digitallocker.gov.in/public";
  check(digilockerApiUrl("/api/user", base).href === "https://api.digitallocker.gov.in/public/api/user", "a leading slash keeps the base path (/public)");
  check(digilockerApiUrl("api/issued", `${base}/`).href === "https://api.digitallocker.gov.in/public/api/issued", "a relative path joins under the base");
}

console.log(failed === 0 ? "\n✓ security primitive checks passed" : `\n✗ ${failed} security primitive check(s) failed`);
process.exit(failed ? 1 : 0);
