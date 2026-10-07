/**
 * Full-flow automation — verifies the whole app start-to-end in one command.
 *
 *   node scripts/full-flow-check.mjs            # stages 1-3 (no DB needed)
 *   node scripts/full-flow-check.mjs --backend  # + backend API e2e (needs Postgres/env)
 *
 * Stages:
 *   0. Database     — dev/prod DB actually answers a query (warn-only without --backend)
 *   1. Typecheck    — backend + frontend tsc --noEmit
 *   2. Unit tests   — deterministic report/disease accuracy (must be 100%)
 *   3. Frontend     — next build, boot next start, smoke the routes, tear down
 *   4. Backend e2e  — (optional) start server, run test-medical-hub.mjs
 *
 * No new dependencies. Run from the repo root.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { platform } from "node:os";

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
function label(s) {
  return s.ok ? "PASS" : s.warn ? "WARN" : "FAIL";
}
function record(name, ok, ms, detail = "", warn = false) {
  const s = { name, ok, ms, detail, warn: warn && !ok };
  stages.push(s);
  console.log(`\n[${label(s)}] ${name}  (${(ms / 1000).toFixed(1)}s)${detail ? " — " + detail : ""}`);
}
/** `warnOnly`: a failure is reported but does not fail the run (optional stage). */
async function stage(name, fn, { warnOnly = false } = {}) {
  const t0 = Date.now();
  console.log(`\n──────── ${name} ────────`);
  try {
    const ok = await fn();
    record(name, ok !== false, Date.now() - t0, "", warnOnly);
  } catch (e) {
    record(name, false, Date.now() - t0, e?.message ?? String(e), warnOnly);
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

/* ── Patient health-profile roundtrip ──
 * Registers a throwaway patient, saves a full Soft Wellness health card, and
 * reads it back. Guards the PlatformPatient columns + the array/string
 * normalisation the profile PUT does (chips are sent comma-joined). */
async function profileRoundtrip(base) {
  const email = `flow-patient-${Date.now()}@test.local`;
  const password = "Test1234!pw";
  const reg = await fetch(`${base}/api/platform/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Flow Patient", email, password, role: "PATIENT" })
  });
  const regBody = await reg.json().catch(() => ({}));
  if (!reg.ok) {
    console.log(`  register failed → ${reg.status} ${JSON.stringify(regBody).slice(0, 160)}`);
    return false;
  }
  // Sign in as a script would: tokens in the body (X-Auth-Mode: bearer), not httpOnly cookies.
  const login = await fetch(`${base}/api/platform/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-auth-mode": "bearer" },
    body: JSON.stringify({ email, password })
  });
  const loginBody = await login.json().catch(() => ({}));
  const token = loginBody.token;
  if (!token) {
    console.log(`  login failed → ${login.status} ${JSON.stringify(loginBody).slice(0, 160)}`);
    return false;
  }
  const auth = { "content-type": "application/json", authorization: `Bearer ${token}` };

  const want = {
    name: "Flow Patient",
    age: 32,
    bloodGroup: "B+",
    city: "Bengaluru, Karnataka",
    languages: "English, Hindi",
    medications: "Metformin 500mg",
    conditions: "Type 2 Diabetes, Asthma",
    allergies: "Penicillin, Pollen",
    gender: "Female",
    dob: "1992-05-15",
    phone: "+91 98765 43210",
    maritalStatus: "Married",
    occupation: "Product Manager",
    heightCm: 165,
    weightKg: 58,
    sleepHours: "7–8 hours",
    energyLevel: "Good",
    diet: "Vegetarian",
    exercise: "Yoga, Walking",
    waterIntake: "2–3 Liters / Day",
    smoking: "No",
    alcohol: "Occasionally",
    goals: "Improve energy and stamina\nMaintain healthy weight",
    notes: "Prefers natural and holistic therapies.",
    about: "I enjoy yoga and mindful living."
  };

  const put = await fetch(`${base}/api/platform/profile`, { method: "PUT", headers: auth, body: JSON.stringify(want) });
  const putBody = await put.json().catch(() => ({}));
  if (!put.ok) {
    console.log(`  PUT /profile failed → ${put.status} ${JSON.stringify(putBody).slice(0, 160)}`);
    return false;
  }
  if (putBody.message !== "Profile updated") {
    console.log(`  PUT /profile returned developer-facing copy: ${JSON.stringify(putBody.message)}`);
    return false;
  }

  const get = await fetch(`${base}/api/platform/profile`, { headers: auth });
  const got = (await get.json().catch(() => ({}))).profile ?? {};

  const bad = [];
  // Chips are sent comma-joined and must come back as arrays.
  if (JSON.stringify(got.conditions) !== JSON.stringify(["Type 2 Diabetes", "Asthma"])) bad.push(`conditions=${JSON.stringify(got.conditions)}`);
  if (JSON.stringify(got.allergies) !== JSON.stringify(["Penicillin", "Pollen"])) bad.push(`allergies=${JSON.stringify(got.allergies)}`);
  for (const k of ["gender", "dob", "phone", "maritalStatus", "occupation", "heightCm", "weightKg",
                   "sleepHours", "energyLevel", "diet", "exercise", "waterIntake", "smoking",
                   "alcohol", "goals", "notes", "about", "bloodGroup", "city", "languages", "age"]) {
    if (got[k] !== want[k]) bad.push(`${k}: got ${JSON.stringify(got[k])} want ${JSON.stringify(want[k])}`);
  }
  if (bad.length) {
    console.log("  health card did not round-trip:\n    " + bad.join("\n    "));
    return false;
  }
  console.log(`  health card round-tripped: ${Object.keys(want).length} fields, chips → arrays, BMI inputs intact`);

  // Partial update must not wipe untouched columns.
  await fetch(`${base}/api/platform/profile`, { method: "PUT", headers: auth, body: JSON.stringify({ city: "Mumbai" }) });
  const after = (await (await fetch(`${base}/api/platform/profile`, { headers: auth })).json()).profile ?? {};
  if (after.city !== "Mumbai" || after.gender !== "Female" || after.occupation !== "Product Manager") {
    console.log(`  partial update clobbered fields → city=${after.city} gender=${after.gender} occupation=${after.occupation}`);
    return false;
  }
  console.log("  partial update preserved untouched fields");
  return true;
}

/* The socket accepts the same 60-second ticket the browser fetches: sign up a
 * throwaway patient as a script would (X-Auth-Mode: bearer), ask for a ticket,
 * and hand it to the handshake. */
async function socketSmoke(base) {
  const reg = await fetch(`${base}/api/platform/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-auth-mode": "bearer" },
    body: JSON.stringify({ name: "Socket Smoke", email: `flow-socket-${Date.now()}@test.local`, password: "Test1234!pw", role: "PATIENT" })
  });
  const regBody = await reg.json().catch(() => ({}));
  if (!regBody.token) {
    console.log(`  sign-up for the socket smoke failed → ${reg.status} ${JSON.stringify(regBody).slice(0, 160)}`);
    return false;
  }
  const t = await fetch(`${base}/api/platform/auth/socket-ticket`, { headers: { authorization: `Bearer ${regBody.token}` } });
  const ticket = (await t.json().catch(() => ({}))).ticket;
  if (!ticket) {
    console.log(`  socket ticket refused → ${t.status}`);
    return false;
  }
  const g = await socketHandshake(base, ticket);
  console.log(`  ticket     → ${g.phase}${g.raw ? "  " + g.raw : ""}`);
  const b = await socketHandshake(base, "obviously.not.a.jwt");
  console.log(`  bad  token → ${b.phase}${b.raw ? "  " + b.raw : ""}`);
  return g.phase === "connected" && b.phase === "rejected";
}

/* ── Stage 0: database reachability ──
 * The dev DB is a background `prisma dev` server, so it can die (or half-die —
 * port still listening, queries failing with P1001) and every Prisma read then
 * returns nothing. A listening socket proves nothing, so run a real query.
 * Hard failure with --backend (stage 4 needs the DB); a warning otherwise,
 * because stages 1-3 pass without any database. */
await stage(
  "0 · Database reachable",
  async () => {
    const r = await run(NODE, ["scripts/test-db-connect.mjs"], { quiet: true, timeout: 120000 });
    const lines = r.out.split(/\r?\n/).filter((l) => /DATABASE_URL host|DB OK|DB FAIL|make sure/.test(l));
    for (const l of lines) console.log("  " + l.trim());
    if (r.code !== 0) console.log("\n  fix: npm run db:dev:restart   (local dev DB), then re-run");
    return r.code === 0;
  },
  { warnOnly: !WANT_BACKEND }
);

/* ── Stage 1: typecheck ── */
await stage("1 · Typecheck (backend)", async () => (await run(NODE, [TSC, "--noEmit", "-p", "tsconfig.json"])).code === 0);
await stage("1 · Typecheck (frontend)", async () => (await run(NODE, [TSC, "--noEmit"], { cwd: FE })).code === 0);

/* ── Stage 2: deterministic unit tests ── */
for (const f of [
  "tests/test-report-accuracy.ts",
  "tests/test-disease-accuracy.ts",
  "tests/test-nutrition-kb.ts",
  "tests/test-nutrition-elements.ts",
  "tests/test-body-map.ts",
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

  const routes = ["/", "/login", "/signup", "/platform", "/chat", "/hub", "/test-lab", "/report", "/report/organs", "/care/foods", "/care/elements", "/care/yoga", "/about"];
  let hardFail = false;
  let themeSeen = false;
  let reportSeen = false;
  // Skin markers: the chat page and Soft Wellness platform must actually render.
  let chatSeen = false;
  let softSeen = false;
  for (const route of routes) {
    try {
      const r = await fetch(base + route, { redirect: "follow" });
      const html = await r.text();
      const okStatus = r.status < 500;
      if (!okStatus) hardFail = true;
      if (html.includes("data-theme=")) themeSeen = true;
      if (html.includes("Report Analyzer")) reportSeen = true;
      if (route === "/chat" && html.includes("ds-chat-page")) chatSeen = true;
      if (route === "/platform" && html.includes('data-wellness="soft"')) softSeen = true;
      const tags = [
        html.includes("data-theme=") ? "theme" : "",
        html.includes("Report Analyzer") ? "report" : "",
        html.includes("dr-welcome") ? "splash" : "",
        html.includes("ds-chat-page") ? "chat" : "",
        html.includes('data-wellness="soft"') ? "soft-wellness" : ""
      ].filter(Boolean).join(",");
      console.log(`  ${okStatus ? "ok " : "ERR"} ${route.padEnd(14)} → ${r.status}${tags ? "  [" + tags + "]" : ""}`);
    } catch (e) {
      hardFail = true;
      console.log(`  ERR ${route.padEnd(14)} → ${e.message}`);
    }
  }
  if (!chatSeen) { hardFail = true; console.log("  ERR /chat did not render the chat page (ds-chat-page)"); }
  // /platform sits behind RequireAuth, so an anonymous smoke only ever sees the
  // auth gate — the Soft Wellness skin is asserted from the bundle instead.
  if (!softSeen) console.log("  note: /platform is auth-gated (skin checked via bundle below)");
  // Soft Wellness skin ships in the CSS/JS bundle (the /platform page itself is
  // auth-gated, so it cannot be asserted from anonymous HTML).
  try {
    const html = await (await fetch(base + "/platform", { redirect: "follow" })).text();
    const assets = [...html.matchAll(/href="(\/_next\/static\/[^"]+\.css)"/g)].map((m) => m[1]);
    let skinSeen = false;
    for (const a of assets) {
      const css = await (await fetch(base + a)).text();
      // The production minifier drops the quotes: [data-wellness=soft].
      if (/\[data-wellness=("?)soft\1\]/.test(css) && css.includes(".sw-hero")) skinSeen = true;
    }
    if (!assets.length) console.log("  note: no /_next/static css links on /platform (dev server?)");
    if (!skinSeen) { hardFail = true; console.log("  ERR Soft Wellness skin not found in the CSS bundle"); }
    else console.log("  ok  Soft Wellness skin present in CSS bundle");
  } catch (e) {
    hardFail = true;
    console.log("  ERR bundle skin check → " + e.message);
  }

  // Test Lab static data: sample manifests + one real sample of each label must resolve.
  // The manifest is { slug: [{ url, label, sourceFile, sha256 }] } from stage-disease-samples.mjs.
  const sampleAssets = [];
  try {
    const manifest = JSON.parse(readFileSync(path.join(FE, "public", "disease-samples", "manifest.json"), "utf8"));
    const all = Object.values(manifest).flat();
    for (const label of ["positive", "negative"]) {
      const s = all.find((x) => x && x.label === label && typeof x.url === "string");
      if (s) sampleAssets.push(s.url);
      else {
        hardFail = true;
        console.log(`  ERR disease-samples manifest has no ${label} sample`);
      }
    }
  } catch (e) {
    hardFail = true;
    console.log("  ERR disease-samples manifest unreadable → " + e.message);
  }
  for (const asset of ["/disease-samples/manifest.json", ...sampleAssets, "/test-reports/manifest.json", "/test-reports/severe/severe-diabetes.txt", "/test-reports/samples/cbc-lipid-lft-diabetes.pdf"]) {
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
    record("4 · Patient health profile", false, 0, "server did not start");
    record("4 · Realtime socket smoke", false, 0, "server did not start");
    killTree(server);
  } else {
    await stage("4 · Backend API e2e", async () => {
      const r = await run(NODE, ["scripts/test-medical-hub.mjs"], { env: { ...process.env, BASE_URL: baseUrl } });
      return r.code === 0;
    });
    await stage("4 · Patient health profile", async () => profileRoundtrip(baseUrl));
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
  console.log(`${label(s)}  ${s.name.padEnd(34)} ${(s.ms / 1000).toFixed(1)}s${s.detail ? "  (" + s.detail + ")" : ""}`);
}
const failed = stages.filter((s) => !s.ok && !s.warn);
const warned = stages.filter((s) => s.warn);
console.log(`\n${stages.filter((s) => s.ok).length}/${stages.length} stages passed${warned.length ? `, ${warned.length} warning(s)` : ""}`);
process.exit(failed.length ? 1 : 0);
