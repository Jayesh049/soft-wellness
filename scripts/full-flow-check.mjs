/**
 * Full-flow automation — verifies the whole app start-to-end in one command.
 *
 *   node scripts/full-flow-check.mjs            # stages 1-3 (no DB needed)
 *   node scripts/full-flow-check.mjs --backend  # + backend API e2e (needs Postgres/env)
 *
 * Stages:
 *   1. Typecheck    — backend + frontend tsc --noEmit
 *   2. Unit tests   — deterministic report/disease accuracy (must be 100%)
 *   3. Frontend     — next build, boot next start, smoke the routes, tear down
 *   4. Backend e2e  — (optional) start server, run test-medical-hub.mjs
 *
 * No new dependencies. Run from the repo root.
 */
import { spawn } from "node:child_process";
import { platform } from "node:os";
import jwt from "jsonwebtoken";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const FE = path.join(ROOT, "frontend");
const NODE = process.execPath;
const isWin = platform() === "win32";
const WANT_BACKEND = process.argv.includes("--backend") || process.env.RUN_BACKEND_E2E === "1";

const TSC = path.join("node_modules", "typescript", "bin", "tsc");
const TSX = path.join("node_modules", "tsx", "dist", "cli.mjs");
const NEXT = path.join("node_modules", "next", "dist", "bin", "next");

const stages = [];
function record(name, ok, ms, detail = "") {
  stages.push({ name, ok, ms, detail });
  console.log(`\n[${ok ? "PASS" : "FAIL"}] ${name}  (${(ms / 1000).toFixed(1)}s)${detail ? " — " + detail : ""}`);
}
async function stage(name, fn) {
  const t0 = Date.now();
  console.log(`\n──────── ${name} ────────`);
  try {
    const ok = await fn();
    record(name, ok !== false, Date.now() - t0);
  } catch (e) {
    record(name, false, Date.now() - t0, e?.message ?? String(e));
  }
}

function run(cmd, args, { cwd = ROOT, env = process.env, timeout = 600000, quiet = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, shell: false });
    let out = "";
    const onData = (d) => {
      const s = d.toString();
      out += s;
      if (!quiet) process.stdout.write(s);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    const t = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      resolve({ code: 124, out: out + "\n[timeout]" });
    }, timeout);
    child.on("close", (code) => { clearTimeout(t); resolve({ code: code ?? 1, out }); });
    child.on("error", (e) => { clearTimeout(t); resolve({ code: 1, out: out + "\n" + e.message }); });
  });
}

function killTree(child) {
  if (!child || child.killed) return;
  try {
    if (isWin) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-child.pid, "SIGKILL");
  } catch {}
  try { child.kill("SIGKILL"); } catch {}
}

async function waitForHttp(url, { tries = 90, every = 1000 } = {}) {
  for (let i = 0; i < tries; i++) {
    await sleep(every);
    try {
      const r = await fetch(url, { redirect: "manual" });
      if (r.status < 500) return true;
    } catch {}
  }
  return false;
}

/* ── Socket.IO handshake smoke (dependency-free Engine.IO polling) ──
 * Proves the realtime layer is attached and the JWT auth middleware works:
 *   - a validly-signed token → CONNECT  (Socket.IO packet "40")
 *   - a bogus token          → rejected (Socket.IO packet "44" unauthorized)
 */
const eioParse = (text) => text.split("\x1e");

async function socketHandshake(base, token) {
  const open = await fetch(`${base}/socket.io/?EIO=4&transport=polling&t=${Date.now()}`);
  const openText = await open.text();
  const first = eioParse(openText)[0] || "";
  if (first[0] !== "0") return { phase: "no-open", raw: openText.slice(0, 100) };
  const sid = JSON.parse(first.slice(1)).sid;
  await fetch(`${base}/socket.io/?EIO=4&transport=polling&sid=${sid}&t=${Date.now()}`, {
    method: "POST",
    headers: { "content-type": "text/plain;charset=UTF-8" },
    body: `40${JSON.stringify({ token })}`
  });
  const poll = await fetch(`${base}/socket.io/?EIO=4&transport=polling&sid=${sid}&t=${Date.now()}`);
  const pollText = await poll.text();
  const pkt = eioParse(pollText).find((p) => p.startsWith("40") || p.startsWith("44")) || "";
  if (pkt.startsWith("40")) return { phase: "connected" };
  if (pkt.startsWith("44")) return { phase: "rejected", raw: pkt.slice(0, 80) };
  return { phase: "unknown", raw: pollText.slice(0, 100) };
}

async function socketSmoke(base) {
  const SECRET = process.env.JWT_SECRET ?? process.env.PLATFORM_JWT_SECRET ?? "change-me-in-production";
  const good = jwt.sign(
    { sub: "smoke-user", userId: "smoke-user", role: "PATIENT", name: "Smoke Test", email: "smoke@test.local" },
    SECRET,
    { expiresIn: "10m" }
  );
  const g = await socketHandshake(base, good);
  console.log(`  good token → ${g.phase}${g.raw ? "  " + g.raw : ""}`);
  const b = await socketHandshake(base, "obviously.not.a.jwt");
  console.log(`  bad  token → ${b.phase}${b.raw ? "  " + b.raw : ""}`);
  return g.phase === "connected" && b.phase === "rejected";
}

/* ── Stage 1: typecheck ── */
await stage("1 · Typecheck (backend)", async () => (await run(NODE, [TSC, "--noEmit", "-p", "tsconfig.json"])).code === 0);
await stage("1 · Typecheck (frontend)", async () => (await run(NODE, [TSC, "--noEmit"], { cwd: FE })).code === 0);

/* ── Stage 2: deterministic unit tests ── */
for (const f of [
  "tests/test-report-accuracy.ts",
  "tests/test-disease-accuracy.ts",
  "tests/test-nutrition-kb.ts",
  "tests/test-nutrition-elements.ts",
  "tests/test-tours.ts",
  "scripts/eval-disease-accuracy.ts"
]) {
  await stage(`2 · Unit (${f})`, async () => (await run(NODE, [TSX, f])).code === 0);
}

/* ── Stage 3: frontend build + boot + route smoke ── */
await stage("3 · Frontend build", async () => {
  // next/font/google fetches fonts at build time; a flaky network can fail the
  // first attempt. Retry once before declaring a real (code) build failure.
  let r = await run(NODE, [NEXT, "build"], { cwd: FE, timeout: 900000 });
  if (r.code !== 0 && /fonts\.gstatic|font\/google|requesting resource/i.test(r.out)) {
    console.log("\n  build hit a transient Google-Fonts fetch error — retrying once…\n");
    r = await run(NODE, [NEXT, "build"], { cwd: FE, timeout: 900000 });
  }
  return r.code === 0;
});

await stage("3 · Frontend boot + route smoke", async () => {
  const child = spawn(NODE, [NEXT, "start", "-p", "3001"], {
    cwd: FE,
    env: { ...process.env, PORT: "3001" },
    shell: false
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d.toString()));
  child.stderr.on("data", (d) => (log += d.toString()));

  const base = "http://localhost:3001";
  const up = await waitForHttp(base + "/login");
  if (!up) {
    console.log("  server did not come up. Last log:\n" + log.slice(-1500));
    killTree(child);
    return false;
  }
  console.log("  server is up on :3001");

  const routes = ["/", "/login", "/signup", "/platform", "/hub", "/test-lab", "/report", "/report/organs", "/care/foods", "/care/elements", "/care/yoga", "/about"];
  let hardFail = false;
  let themeSeen = false;
  let reportSeen = false;
  for (const route of routes) {
    try {
      const r = await fetch(base + route, { redirect: "follow" });
      const html = await r.text();
      const okStatus = r.status < 500;
      if (!okStatus) hardFail = true;
      if (html.includes("data-theme=")) themeSeen = true;
      if (html.includes("Report Analyzer")) reportSeen = true;
      const tags = [
        html.includes("data-theme=") ? "theme" : "",
        html.includes("Report Analyzer") ? "report" : "",
        html.includes("dr-welcome") ? "splash" : ""
      ].filter(Boolean).join(",");
      console.log(`  ${okStatus ? "ok " : "ERR"} ${route.padEnd(10)} → ${r.status}${tags ? "  [" + tags + "]" : ""}`);
    } catch (e) {
      hardFail = true;
      console.log(`  ERR ${route.padEnd(10)} → ${e.message}`);
    }
  }
  // Test Lab static data: sample manifests + one real sample must resolve.
  for (const asset of ["/disease-samples/manifest.json", "/disease-samples/tuberculosis/1.jpg", "/test-reports/manifest.json", "/test-reports/severe/severe-diabetes.txt", "/test-reports/samples/cbc-lipid-lft-diabetes.pdf"]) {
    try {
      const r = await fetch(base + asset, { redirect: "follow" });
      if (r.status !== 200) hardFail = true;
      console.log(`  ${r.status === 200 ? "ok " : "ERR"} ${asset} → ${r.status}`);
    } catch (e) {
      hardFail = true;
      console.log(`  ERR ${asset} → ${e.message}`);
    }
  }
  killTree(child);
  await sleep(500);
  if (!themeSeen) console.log("  note: no data-theme marker seen (theme system not detected)");
  if (!reportSeen) console.log("  note: Report Analyzer copy not seen (route may be auth-gated without backend)");
  return !hardFail && themeSeen;
});

/* ── Stage 4 (optional): backend API e2e + realtime socket smoke ──
 * One server boot shared by both checks (REST e2e + Socket.IO handshake). */
if (WANT_BACKEND) {
  const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:3333";
  const server = spawn(NODE, [TSX, "src/index.ts"], {
    cwd: ROOT,
    env: { ...process.env, MCP_HTTP: "1", PORT: process.env.PORT ?? "3333" },
    shell: false
  });
  let log = "";
  server.stdout.on("data", (d) => (log += d.toString()));
  server.stderr.on("data", (d) => (log += d.toString()));

  const up = await waitForHttp(baseUrl + "/api/health", { tries: 40 });
  if (!up) {
    console.log("  backend did not come up (needs DATABASE_URL + Postgres). Last log:\n" + log.slice(-1200));
    record("4 · Backend API e2e", false, 0, "server did not start");
    record("4 · Realtime socket smoke", false, 0, "server did not start");
    killTree(server);
  } else {
    await stage("4 · Backend API e2e", async () => {
      const r = await run(NODE, ["scripts/test-medical-hub.mjs"], { env: { ...process.env, BASE_URL: baseUrl } });
      return r.code === 0;
    });
    await stage("4 · Realtime socket smoke", async () => socketSmoke(baseUrl));
    killTree(server);
    await sleep(500);
  }
} else {
  console.log("\n(skipping backend API e2e + socket smoke — pass --backend or RUN_BACKEND_E2E=1 with Postgres configured)");
}

/* ── Summary ── */
console.log("\n========== SUMMARY ==========");
for (const s of stages) {
  console.log(`${s.ok ? "PASS" : "FAIL"}  ${s.name.padEnd(34)} ${(s.ms / 1000).toFixed(1)}s${s.detail ? "  (" + s.detail + ")" : ""}`);
}
const failed = stages.filter((s) => !s.ok);
console.log(`\n${stages.length - failed.length}/${stages.length} stages passed`);
process.exit(failed.length ? 1 : 0);
