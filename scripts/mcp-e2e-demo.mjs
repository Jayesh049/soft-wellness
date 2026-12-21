// End-to-end MCP automator: starts the real MCP server, connects an MCP CLIENT
// over the Streamable-HTTP transport, then drives the full flow step by step —
// client -> transport -> MCP server -> handleToolCall -> tool -> source — asserting
// each step and writing a timeline the demo player renders. Run: npm run demo:mcp
import "./load-env-override.mjs";
import "tsx";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// Load the TypeScript sources after tsx registers its module resolver.
const { validateEnvOrExit } = await import("../src/config/env.ts");
const { onRealPatientDatabase } = await import("../src/payments/mode.ts");
const { createMcpServer } = await import("../src/mcp/server.ts");
const { startHttpTransport } = await import("../src/mcp/httpServer.ts");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const smoke = process.argv.includes("--smoke");
const OUT_DIR = join(root, "docs", "mcp-demo");

const C = { g: "\x1b[32m", y: "\x1b[33m", r: "\x1b[31m", c: "\x1b[36m", d: "\x1b[2m", b: "\x1b[1m", x: "\x1b[0m" };
const timeline = [];
let stepNo = 0;

function record({ title, layer, tool, request, status, response, ms, note }) {
  stepNo += 1;
  const preview = request?.imageBase64 ? { ...request, imageBase64: "[image omitted]" } : request;
  const snip = typeof response === "string" ? response.slice(0, 260) : JSON.stringify(response ?? "").slice(0, 260);
  timeline.push({ n: stepNo, title, layer, tool: tool ?? null, request: preview ?? null, status, response: snip, ms: ms ?? 0, note: note ?? null });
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
  if (process.argv.slice(2).some((arg) => arg !== "--smoke")) {
    throw new Error("Usage: npm run demo:mcp [-- --smoke]");
  }
  // This process is a local demo, never an existing deployment. Both clients
  // share a fresh non-admin key. Do not use a key from the developer's .env.
  if (process.env.NODE_ENV === "production" || ["1", "2"].includes(process.env.USE_PRODUCTION_DB?.trim()) || onRealPatientDatabase()) {
    throw new Error("Run the MCP demo with a development database and USE_PRODUCTION_DB=0.");
  }
  const key = randomBytes(32).toString("hex");
  process.env.MCP_API_KEYS = key;
  process.env.MCP_ADMIN_KEYS = "";
  process.env.HOST = "127.0.0.1";
  validateEnvOrExit({ role: "mcp-only" });

  // Port zero lets the OS choose a free port. Never connect to another process
  // simply because it happened to answer a health check on a fixed port.
  const port = Number(process.env.DEMO_PORT || 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid DEMO_PORT.");
  const server = await startHttpTransport(createMcpServer(), { port, includeRestApi: false });
  const base = `http://127.0.0.1:${server.port}`;
  const transportFor = (headers = {}) => new StreamableHTTPClientTransport(new URL("/mcp", base), {
    requestInit: { headers: { ...headers, Authorization: `Bearer ${key}` } }
  });

  try {
    await runClients(base, transportFor);
  } finally {
    await server.close();
  }
  const ok = !timeline.some((step) => step.status === "FAIL");
  if (!smoke) finish(ok, base);
  else process.exitCode = ok ? 0 : 1;
}

async function runClients(base, transportFor) {
  record({ title: `MCP server started on ${base} (Streamable HTTP at /mcp)`, layer: "server", status: "PASS" });
  const client = new Client({ name: "mcp-e2e-demo", version: "1.0.0" }, { capabilities: {} });
  try {
    const started = Date.now();
    await client.connect(transportFor());
    record({ title: "MCP client connected", layer: "client -> transport -> server", status: "PASS", ms: Date.now() - started });

    const t0 = Date.now();
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);
    const required = ["ask_medical_assistant", "analyze_patient_report_pdf", "get_patient_facts", "ask_bank_rag"];
    const missing = required.filter((name) => !names.includes(name));
    if (missing.length) throw new Error(`Missing tools: ${missing.join(", ")}`);
    if (new Set(names).size !== names.length) throw new Error("Duplicate MCP tool names.");
    record({
      title: `tools/list returned ${names.length} tools`,
      layer: "server (ListTools)",
      status: "PASS",
      response: names.slice(0, 12).join(", "),
      ms: Date.now() - t0
    });
    if (!smoke) await runOptionalTools(client);
  } finally {
    await client.close();
  }

  // This second session exercises the repository's synthetic fixture. It
  // needs neither a real FHIR endpoint nor an external access token.
  const fhirClient = new Client({ name: "mcp-e2e-demo-fhir", version: "1.0.0" }, { capabilities: {} });
  try {
    await fhirClient.connect(transportFor({
      "X-FHIR-Server-URL": smoke ? "mock://synthetic" : process.env.DEMO_FHIR_URL || "mock://synthetic",
      "X-Patient-ID": "p001"
    }));
    const { body, res } = await callStep({
      client: fhirClient,
      title: "Read synthetic FHIR fixture",
      tool: "get_patient_facts",
      args: {},
      layer: "client (FHIR headers) -> server -> handleToolCall"
    });
    if (!res || res.isError || JSON.parse(body).patientId !== "p001") {
      throw new Error("The synthetic FHIR fixture did not return p001.");
    }
  } finally {
    await fhirClient.close();
  }
}

async function runOptionalTools(client) {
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
  const { body: asst } = await callStep({ client, title: "Medical assistant (through MCP)", tool: "ask_medical_assistant", args: { question: "In one line, what does a high HbA1c indicate?" } });
  try {
    const provider = JSON.parse(asst || "{}").provider;
    if (provider) console.log(`     ${C.d}LLM provider that answered: ${provider}${C.x}`);
  } catch {
    /* ignore */
  }
}

function finish(ok, base) {
  mkdirSync(OUT_DIR, { recursive: true });
  const summary = {
    generatedAt: new Date().toISOString(),
    base,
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
