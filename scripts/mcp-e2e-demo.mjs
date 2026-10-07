// End-to-end MCP automator: spawns the real MCP server, connects an MCP CLIENT
// over the Streamable-HTTP transport, then drives the full flow step by step —
// client -> transport -> MCP server -> handleToolCall -> tool -> source — asserting
// each step and writing a timeline the demo player renders. Run: npm run demo:mcp
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.DEMO_PORT || 3939);
const BASE = `http://localhost:${PORT}`;
const MCP_URL = new URL(`${BASE}/mcp`);
const OUT_DIR = join(root, "docs", "mcp-demo");

const C = { g: "\x1b[32m", y: "\x1b[33m", r: "\x1b[31m", c: "\x1b[36m", d: "\x1b[2m", b: "\x1b[1m", x: "\x1b[0m" };
const timeline = [];
let stepNo = 0;

function record({ title, layer, tool, request, status, response, ms, note }) {
  stepNo += 1;
  const snip = typeof response === "string" ? response.slice(0, 260) : JSON.stringify(response ?? "").slice(0, 260);
  timeline.push({ n: stepNo, title, layer, tool: tool ?? null, request: request ?? null, status, response: snip, ms: ms ?? 0, note: note ?? null });
  const badge = status === "PASS" ? `${C.g}PASS${C.x}` : status === "DEGRADED" ? `${C.y}DEGRADED${C.x}` : `${C.r}FAIL${C.x}`;
  console.log(`${C.b}${String(stepNo).padStart(2, "0")}${C.x} [${badge}] ${C.c}${layer}${C.x} ${title}${ms ? ` ${C.d}(${ms}ms)${C.x}` : ""}`);
  if (note) console.log(`     ${C.d}${note}${C.x}`);
}

/**
 * One held-out example image from frontend/public/disease-samples/manifest.json
 * ({ slug: [{ url, label, sourceFile, sha256 }] }): the negative sample of a model
 * the metrics summary marks servable when there is one, else of the first staged
 * model (which then answers 503 with its reason). Sent with its real MIME type.
 */
function sampleImage() {
  try {
    const manifest = JSON.parse(readFileSync(join(root, "frontend", "public", "disease-samples", "manifest.json"), "utf8"));
    let rows = {};
    try {
      rows = JSON.parse(readFileSync(join(root, "data", "imaging-test", "metrics-summary.json"), "utf8")).diseases ?? {};
    } catch {
      /* no summary: fall back to the first staged model */
    }
    const slugs = Object.keys(manifest).sort();
    const slug = slugs.find((s) => rows[s]?.servable === true && !rows[s]?.withdrawn) ?? slugs[0];
    if (!slug) return null;
    const list = manifest[slug];
    const sample = list.find((x) => x.label === "negative") ?? list[0];
    const p = join(root, "frontend", "public", ...sample.url.replace(/^\/+/, "").split("/"));
    if (!existsSync(p)) return null;
    const ext = p.split(".").pop().toLowerCase();
    const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    return { slug, label: sample.label, base64: readFileSync(p).toString("base64"), mime };
  } catch {
    return null;
  }
}
function sampleReportText() {
  const p = join(root, "frontend", "public", "test-reports", "severe", "severe-diabetes.txt");
  return existsSync(p) ? readFileSync(p, "utf8") : "Hemoglobin 11.2 g/dL\nHbA1c 9.1 %\nFasting Glucose 180 mg/dL";
}

function waitForHealth(timeoutMs = 40000) {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = async () => {
      try {
        const r = await fetch(`${BASE}/health`);
        if (r.ok) return resolve(true);
      } catch {
        /* not up yet */
      }
      if (Date.now() - started > timeoutMs) return resolve(false);
      setTimeout(tick, 400);
    };
    tick();
  });
}

// Parse the text content out of an MCP tool result.
function textOf(res) {
  const c = Array.isArray(res?.content) ? res.content : [];
  return c.map((b) => (b?.type === "text" ? b.text : "")).join("").trim();
}

async function callStep({ client, title, tool, args, layer = "handleToolCall -> tool -> source" }) {
  const t0 = Date.now();
  try {
    const res = await client.callTool({ name: tool, arguments: args });
    const ms = Date.now() - t0;
    const body = textOf(res);
    if (res?.isError) {
      record({ title, layer, tool, request: args, status: "DEGRADED", response: body, ms, note: "tool returned an error envelope (round-trip OK, downstream degraded)" });
    } else {
      record({ title, layer, tool, request: args, status: "PASS", response: body, ms });
    }
    return { res, body };
  } catch (e) {
    record({ title, layer, tool, request: args, status: "FAIL", response: String(e?.message ?? e), ms: Date.now() - t0 });
    return { res: null, body: "" };
  }
}

async function main() {
  console.log(`${C.b}== MCP end-to-end automator ==${C.x}`);
  // 1) Spawn the real MCP server (MCP-only HTTP transport) on an isolated port.
  const tsx = join(root, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsx, "src/index-mcp-http.ts"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let serverLog = "";
  child.stdout.on("data", (d) => (serverLog += d));
  child.stderr.on("data", (d) => (serverLog += d));

  const up = await waitForHealth();
  if (!up) {
    record({ title: "Boot MCP server", layer: "server", status: "FAIL", response: serverLog.slice(-400) });
    child.kill();
    finish(false);
    return;
  }
  record({ title: `MCP server booted on ${BASE} (Streamable HTTP at /mcp)`, layer: "server", status: "PASS" });

  // 2) Connect an MCP client over the transport (initialize handshake).
  const transport = new StreamableHTTPClientTransport(MCP_URL);
  const client = new Client({ name: "mcp-e2e-demo", version: "1.0.0" }, { capabilities: {} });
  let connected = false;
  {
    const t0 = Date.now();
    try {
      await client.connect(transport);
      connected = true;
      record({ title: "MCP client connected — initialize handshake, session established", layer: "client -> transport -> server", status: "PASS", ms: Date.now() - t0 });
    } catch (e) {
      record({ title: "MCP client connect", layer: "client -> transport -> server", status: "FAIL", response: String(e?.message ?? e), ms: Date.now() - t0 });
    }
  }

  if (connected) {
    // 3) tools/list
    {
      const t0 = Date.now();
      try {
        const list = await client.listTools();
        const names = (list.tools ?? []).map((t) => t.name);
        const hasAssistant = names.includes("ask_medical_assistant");
        record({
          title: `tools/list returned ${names.length} tools (ask_medical_assistant: ${hasAssistant ? "yes" : "no"})`,
          layer: "server (ListTools)",
          status: names.length > 0 ? "PASS" : "FAIL",
          response: names.slice(0, 12).join(", "),
          ms: Date.now() - t0
        });
      } catch (e) {
        record({ title: "tools/list", layer: "server (ListTools)", status: "FAIL", response: String(e?.message ?? e), ms: Date.now() - t0 });
      }
    }

    // 4) tools/call — one per family
    const img = sampleImage();
    if (img) {
      await callStep({
        client,
        title: `Disease pipeline: ${img.slug} (held-out ${img.label} example)`,
        tool: `disease_${img.slug.replace(/-/g, "_")}_pipeline`,
        args: { imageBase64: img.base64, imageMimeType: img.mime }
      });
    } else {
      record({ title: "Disease pipeline (no held-out example image staged)", layer: "handleToolCall -> tool -> source", status: "DEGRADED", response: "run: node scripts/stage-disease-samples.mjs", note: "no sample in frontend/public/disease-samples/manifest.json" });
    }
    await callStep({ client, title: "Report analysis — severe diabetes panel", tool: "analyze_patient_report_pdf", args: { pdfText: sampleReportText() } });
    await callStep({ client, title: "Care plan — diabetes (synthetic)", tool: "care_plan_for_disease", args: { diseaseSlug: "diabetes" } });
    await callStep({ client, title: "Ayurveda yoga (RAG + citations) — diabetes", tool: "suggest_ayurveda_yoga", args: { diseaseSlug: "diabetes" } });
    await callStep({ client, title: "Manual Q4 — report → disease/cure/solution", tool: "manual_q4_health_report_outline", args: { pdfText: sampleReportText() } });
    await callStep({ client, title: "Web RAG (Wikipedia + embeddings)", tool: "ask_web_rag", args: { question: "What is tuberculosis?" } });
    const { body: asst } = await callStep({ client, title: "🟣 Claude Haiku assistant (through MCP)", tool: "ask_medical_assistant", args: { question: "In one line, what does a high HbA1c indicate?" } });
    try {
      const provider = JSON.parse(asst || "{}").provider;
      if (provider) console.log(`     ${C.d}LLM provider that answered: ${provider}${C.x}`);
    } catch {
      /* ignore */
    }

    await client.close().catch(() => {});
  }

  // 5) Care-gap (SHARP) with FHIR context headers on a separate transport.
  {
    const t0 = Date.now();
    try {
      const fhirTransport = new StreamableHTTPClientTransport(MCP_URL, {
        requestInit: {
          headers: {
            "X-FHIR-Server-URL": process.env.DEMO_FHIR_URL || "https://example-fhir.invalid/r4",
            "X-FHIR-Access-Token": "demo-token",
            "X-Patient-ID": "demo-patient-1"
          }
        }
      });
      const fhirClient = new Client({ name: "mcp-e2e-demo-fhir", version: "1.0.0" }, { capabilities: {} });
      await fhirClient.connect(fhirTransport);
      await callStep({ client: fhirClient, title: "SHARP care-gap — get_patient_facts (FHIR context required)", tool: "get_patient_facts", args: {}, layer: "client (FHIR headers) -> server -> handleToolCall" });
      await fhirClient.close().catch(() => {});
    } catch (e) {
      record({ title: "Care-gap (FHIR)", layer: "client (FHIR headers) -> server", status: "FAIL", response: String(e?.message ?? e), ms: Date.now() - t0 });
    }
  }

  child.kill();
  const ok = !timeline.some((s) => s.status === "FAIL");
  finish(ok);
}

function finish(ok) {
  mkdirSync(OUT_DIR, { recursive: true });
  const summary = {
    generatedAt: new Date().toISOString(),
    base: BASE,
    steps: timeline,
    counts: {
      pass: timeline.filter((s) => s.status === "PASS").length,
      degraded: timeline.filter((s) => s.status === "DEGRADED").length,
      fail: timeline.filter((s) => s.status === "FAIL").length
    }
  };
  writeFileSync(join(OUT_DIR, "timeline.json"), JSON.stringify(summary, null, 2));
  console.log(`\n${C.b}Summary:${C.x} ${C.g}${summary.counts.pass} PASS${C.x} · ${C.y}${summary.counts.degraded} DEGRADED${C.x} · ${C.r}${summary.counts.fail} FAIL${C.x}`);
  console.log(`Timeline -> docs/mcp-demo/timeline.json`);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
