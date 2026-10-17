/**
 * The HTTP surface as a client sees it, against a real in-process server:
 * security headers on every response, the CORS allowlist, body caps (413),
 * upload type and length checks (415, 422), the report routes with no page or
 * size cap and their background jobs (202, 404 for another caller), rate
 * limits (429), the /mcp gate (401, 403, 503, 429) and generic error bodies.
 * No database is needed: the routes used here answer from code and files.
 * Run:  npx tsx tests/security/test-http-surface.ts
 */
import { createMcpServer } from "../../src/mcp/server.js";
import { startHttpTransport } from "../../src/mcp/httpServer.js";
import { blankPdf, paddedPdf, textPdf } from "../helpers/pdfFixtures.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

// Fixed, test-only configuration. Limits are small so the tests run fast.
process.env.NODE_ENV = "test";
process.env.CORS_ORIGINS = "https://app.example.test";
process.env.MCP_API_KEYS = "test-mcp-key-0123456789abcdef,second-mcp-key-0123456789abcd";
process.env.MCP_ADMIN_KEYS = "";
process.env.MCP_MAX_SESSIONS = "2";
process.env.MCP_INIT_PER_MINUTE = "50";
// Four calls reach the predict route in the checks above the rate-limit block (the
// oversized body and the three image checks), so the fourth call of that block is
// the eighth in the window.
process.env.RATE_PREDICT_PER_MINUTE = "7";
process.env.RATE_UPLOAD_PER_MINUTE = "100";
delete process.env.TRUST_PROXY;
delete process.env.IMAGING_ML_URL;
delete process.env.IMAGING_SERVE_UNVALIDATED;
// A text-less PDF would otherwise go to OCR in the page-cap and empty-scan tests.
process.env.OCR_ENABLED = "0";

const running = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
const base = `http://127.0.0.1:${running.port}`;
const json = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body)
});

// A 1x1 PNG and a short JPEG header, as base64.
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
const NOT_AN_IMAGE = Buffer.from("%PDF-1.4 this is a pdf, not an image").toString("base64");

/** A valid PDF with the given number of (empty) pages. */
function pdfWithPages(n: number): string {
  const objects: string[] = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = Array.from({ length: n }, (_, i) => `${3 + i} 0 R`).join(" ");
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  for (let i = 0; i < n; i++) objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>");
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "latin1").toString("base64");
}

try {
  console.log("security headers");
  {
    const res = await fetch(`${base}/api/health`);
    check(res.status === 200, "GET /api/health answers 200");
    check(res.headers.get("x-content-type-options") === "nosniff", "X-Content-Type-Options: nosniff");
    check(res.headers.get("x-frame-options") === "DENY", "X-Frame-Options: DENY");
    check((res.headers.get("content-security-policy") ?? "").includes("frame-ancestors 'none'"), "CSP with frame-ancestors 'none'");
    check(res.headers.get("referrer-policy") === "no-referrer", "Referrer-Policy: no-referrer");
    check(res.headers.get("permissions-policy") !== null, "Permissions-Policy set");
    const notFound = await fetch(`${base}/nowhere`);
    check(notFound.status === 404 && notFound.headers.get("x-content-type-options") === "nosniff", "a 404 carries the same headers and is JSON");
    const body = (await notFound.json()) as { ok: boolean };
    check(body.ok === false, "the 404 body is a stable JSON shape");
  }

  console.log("\nCORS allowlist");
  {
    const allowed = await fetch(`${base}/api/health`, { headers: { Origin: "https://app.example.test" } });
    check(allowed.headers.get("access-control-allow-origin") === "https://app.example.test", "a listed origin is echoed back");
    const denied = await fetch(`${base}/api/health`, { headers: { Origin: "https://evil.example.net" } });
    check(denied.status === 200 && denied.headers.get("access-control-allow-origin") === null, "an unlisted origin gets no CORS headers (the browser blocks it)");
    const preflight = await fetch(`${base}/api/diseases/diabetes/predict`, { method: "OPTIONS", headers: { Origin: "https://evil.example.net", "Access-Control-Request-Method": "POST" } });
    check(preflight.status === 403, "a preflight from an unlisted origin is refused with 403");
    const okPreflight = await fetch(`${base}/api/diseases/diabetes/predict`, { method: "OPTIONS", headers: { Origin: "https://app.example.test", "Access-Control-Request-Method": "POST" } });
    check(okPreflight.status === 204 && (okPreflight.headers.get("access-control-allow-headers") ?? "").includes("Authorization"), "a preflight from a listed origin answers 204 with the allowed headers");
    const platform = await fetch(`${base}/api/platform/auth/me`, { headers: { Origin: "https://evil.example.net" } });
    check(platform.headers.get("access-control-allow-origin") === null, "the platform API uses the same allowlist");
  }

  console.log("\nbody caps and upload checks");
  {
    const big = await fetch(`${base}/api/diseases/diabetes/predict`, json({ form: { a1c: 6.1 }, pad: "x".repeat(11 * 1024 * 1024) }));
    check(big.status === 413 && ((await big.json()) as { code: string }).code === "payload_too_large", "an 11 MB upload body answers 413 payload_too_large");
    const bigJson = await fetch(`${base}/api/rag/ask`, json({ question: "x".repeat(2 * 1024 * 1024) }));
    check(bigJson.status === 413, "a 2 MB body on a JSON route answers 413");
    const bigPlatform = await fetch(`${base}/api/platform/auth/password`, json({ newPassword: "x".repeat(2 * 1024 * 1024) }));
    check(bigPlatform.status === 413, `a 2 MB body on a platform route answers 413 before the route runs (${bigPlatform.status})`);
    const notImage = await fetch(`${base}/api/diseases/lung-cancer/predict`, json({ imageBase64: NOT_AN_IMAGE, imageMimeType: "image/png" }));
    const notImageBody = (await notImage.json()) as { code: string };
    check(notImage.status === 415 && notImageBody.code === "unsupported_media_type", "a PDF sent as an image answers 415 unsupported_media_type");
    const lying = await fetch(`${base}/api/diseases/lung-cancer/predict`, json({ imageBase64: PNG_1PX, imageMimeType: "image/jpeg" }));
    check(lying.status === 415, "a PNG declared as JPEG answers 415");
    const realImage = await fetch(`${base}/api/diseases/lung-cancer/predict`, json({ imageBase64: PNG_1PX, imageMimeType: "image/png" }));
    const realBody = (await realImage.json()) as { code: string };
    check(realImage.status === 503 && realBody.code === "model_unavailable", "a real PNG passes the checks and reaches the (absent) model: 503 model_unavailable");
    const notPdf = await fetch(`${base}/api/report/analyze`, json({ pdfBase64: PNG_1PX, pdfFilename: "x.pdf" }));
    check(notPdf.status === 415, "a PNG sent as a PDF answers 415");
    // The page cap stays on the other PDF routes; the report routes have none (owner's choice, BE-13 superseded there).
    const q4Long = await fetch(`${base}/api/manual/q4`, json({ pdfBase64: pdfWithPages(21) }));
    const q4Body = (await q4Long.json()) as { error: string };
    check(q4Long.status === 422 && /21 pages/.test(q4Body.error), `/api/manual/q4 still refuses a 21-page PDF with 422 (${q4Body.error})`);
    const bigChat = await fetch(`${base}/api/chat/patient`, json({ message: "hi", pad: "x".repeat(11 * 1024 * 1024) }));
    check(bigChat.status === 413, `/api/chat/patient still answers 413 at 11 MB (${bigChat.status})`);
  }

  console.log("\nreport routes: no page or size cap");
  {
    type Analysis = { extracted: { pages?: number }; detectedDiseases: Array<{ slug: string }>; labCatalog: unknown[]; input?: { kind: string; pages?: number; filename?: string } };
    const b64 = (pdf: Buffer) => pdf.toString("base64");
    for (const pages of [21, 150]) {
      const res = await fetch(`${base}/api/report/analyze`, json({ pdfBase64: b64(textPdf(pages)), pdfFilename: `long-${pages}.pdf` }));
      const body = (await res.json()) as Analysis;
      check(res.status === 200 && body.extracted.pages === pages && body.input?.pages === pages, `a ${pages}-page text PDF is analysed in full (${res.status}, ${body.extracted?.pages} pages)`);
    }
    const blank = await fetch(`${base}/api/report/analyze`, json({ pdfBase64: b64(blankPdf(2)), pdfFilename: "scan.pdf" }));
    const blankBody = (await blank.json()) as { code: string; error: string };
    check(blank.status === 422 && blankBody.code === "unprocessable_input" && /text reader is switched off/.test(blankBody.error), `a text-less PDF with OCR off answers 422, never an empty 200 (${blank.status})`);
    const tooBigJson = await fetch(`${base}/api/report/analyze`, json({ pdfBase64: "A".repeat(11 * 1024 * 1024) }));
    const tooBigBody = (await tooBigJson.json()) as { code: string; error: string };
    check(tooBigJson.status === 413 && tooBigBody.code === "payload_too_large" && /POST \/api\/report\/jobs/.test(tooBigBody.error), `the JSON route keeps its 10 MB cap and names the job route (${tooBigBody.error})`);

    const pdfPost = (pdf: Buffer, headers: Record<string, string> = {}) =>
      fetch(`${base}/api/report/jobs`, { method: "POST", headers: { "Content-Type": "application/pdf", ...headers }, body: pdf });
    type JobView = { jobId: string; state: string; statusUrl?: string; progress: { phase: string; message: string }; result?: Analysis; error?: { status: number; code: string } };
    async function settle(jobId: string, headers: Record<string, string> = {}): Promise<JobView> {
      for (let i = 0; i < 600; i++) {
        const view = (await (await fetch(`${base}/api/report/jobs/${jobId}`, { headers })).json()) as JobView;
        if (["done", "failed", "cancelled"].includes(view.state)) return view;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`job ${jobId} did not finish`);
    }

    const pdf = textPdf(4);
    const started = await pdfPost(pdf);
    const startedBody = (await started.json()) as JobView;
    check(started.status === 202 && typeof startedBody.jobId === "string" && started.headers.get("location") === `/api/report/jobs/${startedBody.jobId}`, `POST /api/report/jobs answers 202 with the job's address (${started.status})`);
    const done = await settle(startedBody.jobId);
    const sync = (await (await fetch(`${base}/api/report/analyze`, json({ pdfBase64: b64(pdf), pdfFilename: "same.pdf" }))).json()) as Analysis;
    check(done.state === "done" && done.progress.phase === "done", `the job finishes (${done.state}: ${done.progress.message})`);
    check(
      done.result?.extracted.pages === sync.extracted.pages &&
        done.result?.labCatalog.length === sync.labCatalog.length &&
        done.result?.detectedDiseases.map((d) => d.slug).join(",") === sync.detectedDiseases.map((d) => d.slug).join(","),
      `the job's result equals the synchronous route's (${done.result?.labCatalog.length} rows, ${sync.detectedDiseases.map((d) => d.slug).join(",")})`
    );
    check(done.result?.input?.filename === undefined && sync.input?.filename === "same.pdf", "the job never receives a file name (names often carry the patient's)");

    const big = await pdfPost(paddedPdf(11 * 1024 * 1024));
    const bigBody = (await big.json()) as JobView;
    check(big.status === 202, `an 11 MB PDF is accepted by the job route, no 413 (${big.status})`);
    const bigDone = await settle(bigBody.jobId);
    check(bigDone.state === "done" && bigDone.result?.extracted.pages === 1, `and analysed (${bigDone.state})`);

    const png = await pdfPost(Buffer.from(PNG_1PX, "base64"));
    check(png.status === 415, `a PNG body sent as application/pdf answers 415 (${png.status})`);
    const jsonType = await fetch(`${base}/api/report/jobs`, json({ pdfBase64: b64(pdf) }));
    check(jsonType.status === 415, `a JSON body answers 415: the job route takes the PDF itself (${jsonType.status})`);
    const empty = await pdfPost(Buffer.alloc(0));
    check(empty.status === 400, `an empty body answers 400 (${empty.status})`);
    const unknown = await fetch(`${base}/api/report/jobs/00000000-0000-4000-8000-000000000000`);
    const unknownBody = (await unknown.json()) as { code: string };
    check(unknown.status === 404 && unknownBody.code === "job_not_found", "an unknown job id answers 404 job_not_found");

    // Another caller: two client addresses through one trusted proxy.
    process.env.TRUST_PROXY = "1";
    try {
      const mine = { "X-Forwarded-For": "198.51.100.10" };
      const theirs = { "X-Forwarded-For": "198.51.100.20" };
      const own = (await (await pdfPost(pdf, mine)).json()) as JobView;
      await settle(own.jobId, mine);
      const peek = await fetch(`${base}/api/report/jobs/${own.jobId}`, { headers: theirs });
      check(peek.status === 404, `another caller gets 404 for someone else's job, not 403 (${peek.status})`);
      const theirDelete = await fetch(`${base}/api/report/jobs/${own.jobId}`, { method: "DELETE", headers: theirs });
      check(theirDelete.status === 404, `and cannot delete it (${theirDelete.status})`);
      const ownerView = await fetch(`${base}/api/report/jobs/${own.jobId}`, { headers: mine });
      check(ownerView.status === 200, "the owner still sees it");
    } finally {
      delete process.env.TRUST_PROXY;
    }

    const toCancel = (await (await pdfPost(textPdf(150))).json()) as JobView;
    const cancel = await fetch(`${base}/api/report/jobs/${toCancel.jobId}`, { method: "DELETE" });
    const cancelBody = (await cancel.json()) as { ok: boolean; state: string; removed: boolean };
    check(cancel.status === 200 && cancelBody.ok && (cancelBody.state === "cancelled" || cancelBody.removed), `DELETE cancels the job (${cancelBody.state})`);
  }

  console.log("\nrate limits");
  {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await fetch(`${base}/api/diseases/diabetes/predict`, json({ form: { a1c: 6.1 } }));
      statuses.push(r.status);
      if (r.status === 429) {
        check(r.headers.get("retry-after") !== null, "a 429 carries Retry-After");
        check(((await r.json()) as { code: string }).code === "rate_limited", "a 429 has code rate_limited");
        break;
      }
    }
    check(statuses.slice(0, 3).every((s) => s === 200) && statuses[3] === 429, `the eighth prediction in a minute is refused (${statuses.join(",")})`);
    const spoofed = await fetch(`${base}/api/diseases/diabetes/predict`, json({ form: { a1c: 6.1 } }, { "X-Forwarded-For": "203.0.113.9" }));
    check(spoofed.status === 429, "a spoofed X-Forwarded-For does not reset the limit (TRUST_PROXY unset)");
  }

  console.log("\n/mcp gate");
  {
    const init = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "0" } }
    };
    const mcpHeaders = { Accept: "application/json, text/event-stream" };
    const noKey = await fetch(`${base}/mcp`, json(init, mcpHeaders));
    check(noKey.status === 401 && (noKey.headers.get("www-authenticate") ?? "").startsWith("Bearer"), "without a key /mcp answers 401 with WWW-Authenticate");
    const wrongKey = await fetch(`${base}/mcp`, json(init, { ...mcpHeaders, Authorization: "Bearer not-the-key-0123456789abcdef" }));
    check(wrongKey.status === 401, "a wrong key answers 401");
    const badOrigin = await fetch(`${base}/mcp`, json(init, { ...mcpHeaders, Authorization: "Bearer test-mcp-key-0123456789abcdef", Origin: "https://evil.example.net" }));
    check(badOrigin.status === 403, "a valid key from an unlisted Origin answers 403");
    const sessions: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`${base}/mcp`, json(init, { ...mcpHeaders, Authorization: "Bearer test-mcp-key-0123456789abcdef" }));
      if (r.status === 200) {
        const id = r.headers.get("mcp-session-id");
        if (id) sessions.push(id);
        await r.text();
      } else {
        check(i === 2 && r.status === 429, `session ${i + 1} is refused once the cap of 2 is reached (${r.status})`);
        await r.text();
      }
    }
    check(sessions.length === 2, `two sessions opened with the key (${sessions.length})`);
    const stolen = await fetch(`${base}/mcp`, json({ jsonrpc: "2.0", id: 9, method: "tools/list" }, { ...mcpHeaders, Authorization: "Bearer second-mcp-key-0123456789abcd", "Mcp-Session-Id": sessions[0] ?? "" }));
    check(stolen.status === 404, `another key cannot use a session it did not open (${stolen.status})`);
    await stolen.text();
    const noSession = await fetch(`${base}/mcp`, json({ jsonrpc: "2.0", id: 2, method: "tools/list" }, { ...mcpHeaders, Authorization: "Bearer test-mcp-key-0123456789abcdef" }));
    check(noSession.status === 400, "a non-initialize request without a session id answers 400");
    const tooBig = await fetch(`${base}/mcp`, json({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { pad: "x".repeat(11 * 1024 * 1024) } }, { ...mcpHeaders, Authorization: "Bearer test-mcp-key-0123456789abcdef", "Mcp-Session-Id": sessions[0] ?? "" }));
    check(tooBig.status === 413, "an oversized MCP body answers 413");
    for (const id of sessions) {
      await fetch(`${base}/mcp`, { method: "DELETE", headers: { Authorization: "Bearer test-mcp-key-0123456789abcdef", "Mcp-Session-Id": id } }).then((r) => r.text());
    }
    const disabled = await (async () => {
      const saved = process.env.MCP_API_KEYS;
      delete process.env.MCP_API_KEYS;
      try {
        return await fetch(`${base}/mcp`, json(init, mcpHeaders));
      } finally {
        process.env.MCP_API_KEYS = saved;
      }
    })();
    check(disabled.status === 503, "with no keys configured /mcp is closed (503)");
  }

  console.log("\nerror bodies");
  {
    const res = await fetch(`${base}/api/diseases/not-a-disease/predict`, json({ form: {} }));
    check(res.status === 404 && ((await res.json()) as { code: string }).code === "unknown_disease", "an unknown disease is a coded 404");
    const invalid = await fetch(`${base}/api/diseases/diabetes/predict`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{not json" });
    check(invalid.status === 400 || invalid.status === 429, `malformed JSON never crashes the server (${invalid.status})`);
  }
} finally {
  await running.close();
}

console.log(failed === 0 ? "\n✓ http surface checks passed" : `\n✗ ${failed} http surface check(s) failed`);
process.exit(failed ? 1 : 0);
