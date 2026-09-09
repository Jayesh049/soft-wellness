/**
 * Local Prisma Postgres (`prisma dev`) lifecycle with pinned ports.
 *
 *   npm run db:dev           start it (survives closing the terminal)
 *   npm run db:dev:status    is it really answering? (a listening port is not enough)
 *   npm run db:dev:stop
 *   npm run db:dev:restart   fixes "P1001 / Can't reach database server at 127.0.0.1:51214"
 *
 * Why this exists: the dev DB is a background server, and it can wedge — the
 * ports keep listening while every query fails with P1001 — after which nothing
 * can read the database until it is restarted. Nothing in the repo owned that
 * lifecycle, so a dead dev DB looked like broken Prisma code.
 *
 * Notes for anyone editing this:
 *   - Health means "a query succeeded", never "the port accepts a connection".
 *   - Probe sparingly and always disconnect cleanly: connection churn is what
 *     wedges the dev server.
 *   - Every wait is bounded. These commands must never hang a terminal.
 */
import { execSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./load-env-override.mjs";
import { resolveNodeExe } from "./resolve-node.mjs";
import { serverName, readServer, staleLockPaths, streamLogPath } from "./prisma-dev-state.mjs";

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SELF), "..");
const NODE = resolveNodeExe();
const PRISMA = path.join(ROOT, "node_modules", "prisma", "build", "index.js");
const LOG_DIR = path.join(ROOT, ".tools");
const LOG = path.join(LOG_DIR, "prisma-dev.log");
const LOG_ERR = path.join(LOG_DIR, "prisma-dev.err.log");

const PORT = process.env.PRISMA_DEV_PORT?.trim() || "51213";
const DB_PORT = process.env.PRISMA_DEV_DB_PORT?.trim() || "51214";
const SHADOW_PORT = process.env.PRISMA_DEV_SHADOW_PORT?.trim() || "51215";
/** Prisma Streams / WAL listener — leftover listeners here also block a clean restart. */
const STREAM_PORT = process.env.PRISMA_DEV_STREAM_PORT?.trim() || "51216";
const ALL_PORTS = [PORT, DB_PORT, SHADOW_PORT, STREAM_PORT];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * What `prisma dev` prints, plus `pgbouncer=true`: the dev server pools
 * connections, so Prisma's named prepared statements collide across sessions
 * (`42P05: prepared statement "s0" already exists`) without it.
 */
function dbUrl(port = DB_PORT) {
  return (
    `postgres://postgres:postgres@127.0.0.1:${port}/template1?sslmode=disable&pgbouncer=true` +
    "&connection_limit=10&connect_timeout=10&pool_timeout=15" +
    "&max_idle_connection_lifetime=0&socket_timeout=0"
  );
}

/** Bounded timeouts — the app URL's `connect_timeout=0` would wait forever. */
function probeUrl(port = DB_PORT) {
  return (
    `postgres://postgres:postgres@127.0.0.1:${port}/template1?sslmode=disable&pgbouncer=true` +
    "&connection_limit=1&connect_timeout=5&pool_timeout=5&socket_timeout=8"
  );
}

/* ── low-level helpers ───────────────────────────────────────────────────── */

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function portInUse(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const sock = net.connect({ port: Number(port), host });
    const done = (v) => {
      sock.destroy();
      resolve(v);
    };
    sock.setTimeout(1500);
    sock.once("connect", () => done(true));
    sock.once("timeout", () => done(true)); // listening but wedged still counts as taken
    sock.once("error", () => done(false));
  });
}

/** `prisma dev` refuses to start while its ports look busy. */
async function waitForPortsFree(ports, ms) {
  const deadline = Date.now() + ms;
  for (;;) {
    const taken = [];
    for (const p of ports) if (await portInUse(p)) taken.push(p);
    if (!taken.length) return true;
    if (Date.now() >= deadline) {
      console.error(`  ports still in use: ${taken.join(", ")}`);
      return false;
    }
    await sleep(1000);
  }
}

/** Kill whatever still listens on a port — clears orphans left by a crashed server. */
function killListeners(port) {
  try {
    if (process.platform === "win32") {
      const out = execSync(`netstat -ano | findstr :${port}`, { encoding: "utf8" });
      const pids = new Set();
      for (const line of out.split(/\r?\n/)) {
        const m = line.match(/LISTENING\s+(\d+)\s*$/);
        if (m) pids.add(m[1]);
      }
      for (const pid of pids) {
        spawnSync("taskkill", ["/pid", pid, "/T", "/F"], { stdio: "ignore" });
        console.log(`  freed port ${port} (killed pid ${pid})`);
      }
    } else {
      const out = execSync(`lsof -ti tcp:${port}`, { encoding: "utf8" });
      for (const pid of out.split(/\s+/).filter(Boolean)) {
        try {
          process.kill(Number(pid), "SIGKILL");
          console.log(`  freed port ${port} (killed pid ${pid})`);
        } catch {
          /* already gone */
        }
      }
    }
  } catch {
    /* nothing listening */
  }
}

/**
 * A stopped or killed server can leave pglite's data-dir lock behind, and the
 * next start then dies with "Lock file is already being held". Only safe once
 * the ports are free, i.e. no server is using the data dir.
 */
async function clearStaleLock(ms = 8000) {
  const deadline = Date.now() + ms;
  for (const lock of staleLockPaths()) {
    while (fs.existsSync(lock) && Date.now() < deadline) await sleep(500);
    if (!fs.existsSync(lock)) continue;
    try {
      fs.rmSync(lock, { recursive: true, force: true });
      console.log(`  removed stale lock ${path.basename(lock)}`);
    } catch (e) {
      console.error(`  could not remove ${lock}: ${e.message}`);
    }
  }
}

/** A multi-GB stream log is a common cause of a sluggish/wedging dev server. */
function warnIfStreamLogHuge() {
  try {
    const file = streamLogPath();
    const gb = fs.statSync(file).size / 1024 ** 3;
    if (gb < 0.5) return;
    console.log(`\n  note: dev-server stream log is ${gb.toFixed(1)} GB — this makes it wedge.`);
    console.log("        Stop the server, then move it aside (it is telemetry, not your data):");
    console.log(`        npm run db:dev:stop  &&  mv "${file}" "${file}.bak"  &&  npm run db:dev`);
  } catch {
    /* no stream log yet */
  }
}

/**
 * Rotate durable-streams.sqlite when oversized (telemetry only — not app data).
 * Called on stop/restart so the next start does not inherit a wedged stream log.
 * Threshold: 100 MB (well below the multi-GB wedge cases).
 */
function rotateStreamLogIfNeeded(opts = {}) {
  const force = Boolean(opts.force);
  const minBytes = Number(opts.minBytes) || 100 * 1024 * 1024;
  try {
    const file = streamLogPath();
    if (!fs.existsSync(file)) return false;
    const size = fs.statSync(file).size;
    if (!force && size < minBytes) return false;
    const bak = `${file}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.renameSync(file, bak);
    console.log(
      `  rotated stream log (${(size / 1024 ** 2).toFixed(0)} MB) → ${path.basename(bak)} (telemetry, not your data)`
    );
    return true;
  } catch (e) {
    console.error(`  could not rotate stream log: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

/* ── health ──────────────────────────────────────────────────────────────── */

/** Run one real query, disconnecting cleanly (dropped sockets wedge the server). */
async function query(url, deadlineMs = 10000) {
  let client;
  try {
    const { PrismaClient } = await import("@prisma/client");
    client = new PrismaClient({ datasources: { db: { url } } });
    await Promise.race([
      client.$queryRawUnsafe("SELECT 1"),
      sleep(deadlineMs).then(() => {
        throw new Error(`probe timed out after ${deadlineMs}ms (port listening but not answering)`);
      }),
    ]);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e).replace(/\s+/g, " ").trim().slice(0, 200) };
  } finally {
    await client?.$disconnect().catch(() => {});
  }
}

async function status({ quiet = false } = {}) {
  const state = readServer();
  const port = state?.databasePort ? String(state.databasePort) : DB_PORT;
  const probe = await query(probeUrl(port));
  const info = { port, pid: state?.pid, alive: pidAlive(state?.pid), healthy: probe.ok, error: probe.error };
  if (!quiet) {
    console.log(`prisma dev "${serverName()}"`);
    console.log(`  db port : ${port}${port === DB_PORT ? "" : `  (pinned default is ${DB_PORT})`}`);
    console.log(`  pid     : ${info.pid ?? "—"}${info.pid ? (info.alive ? " (alive)" : " (dead — stale state)") : ""}`);
    console.log(`  query   : ${info.healthy ? "OK" : `FAIL — ${info.error ?? "unknown"}`}`);
    if (info.healthy) console.log(`\n  DATABASE_URL_DEV=${dbUrl(port)}`);
    else console.log(`\n  fix: npm run db:dev:restart`);
    warnIfStreamLogHuge();
  }
  return info;
}

/**
 * One probe per child process, hard-killed on timeout. Connecting to a booting
 * pglite can leave the query engine wedged, which would deadlock a long-lived
 * poller — a fresh process keeps every attempt independent.
 */
function probeOnce() {
  const r = spawnSync(NODE, [SELF, "probe"], { cwd: ROOT, timeout: 15000, shell: false, stdio: "ignore" });
  return r.status === 0;
}

/* ── lifecycle ───────────────────────────────────────────────────────────── */

function assertPrismaCli() {
  if (!fs.existsSync(PRISMA)) {
    console.error(`Prisma CLI not found at ${PRISMA}. Run npm install in the repo root.`);
    process.exit(1);
  }
}

/**
 * Launch the server so it outlives this command *and* the terminal that ran it.
 * On Windows a plain `detached` child still dies with the shell's job object
 * (that is how the dev DB kept disappearing), so hand the launch to
 * Start-Process, which starts a genuinely independent process.
 */
function launchDetached(args) {
  assertPrismaCli();
  fs.mkdirSync(LOG_DIR, { recursive: true });

  // App `.env` sets PORT=3333 for the API. Prisma Dev reuses `PORT` for its
  // HTTP/stream listener — if left alone the DB steals 3333 and `free-port`
  // kills the database when starting the backend.
  const childEnv = { ...process.env, PORT };

  if (process.platform === "win32") {
    const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
    // Start-Process joins -ArgumentList with spaces verbatim, so each argument
    // has to carry its own quotes or paths like "MCPServer (2)" get split.
    const argList = [PRISMA, ...args].map((a) => q(`"${String(a).replace(/"/g, '\\"')}"`)).join(",");
    const ps =
      `$env:PORT = ${q(PORT)}; ` +
      `$p = Start-Process -FilePath ${q(NODE)} -ArgumentList ${argList} ` +
      `-WorkingDirectory ${q(ROOT)} -WindowStyle Hidden ` +
      `-RedirectStandardOutput ${q(LOG)} -RedirectStandardError ${q(LOG_ERR)} -PassThru; $p.Id`;
    const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: 30000,
      shell: false,
      env: childEnv,
    });
    const pid = Number(String(r.stdout ?? "").trim().split(/\s+/).pop());
    if (!pid) {
      console.error("  Start-Process did not report a pid.\n" + String(r.stderr ?? "").trim());
      return null;
    }
    return pid;
  }

  const out = fs.openSync(LOG, "w"); // fresh per launch — startupFailed() reads only this attempt
  const child = spawn(NODE, [PRISMA, ...args], {
    cwd: ROOT,
    detached: true,
    shell: false,
    stdio: ["ignore", out, out],
    env: childEnv,
  });
  child.unref();
  return child.pid;
}

/** The launcher wrote a fatal error and exited — waiting for a probe is pointless. */
function startupFailed() {
  for (const file of [LOG, LOG_ERR]) {
    try {
      if (/Lock file is already being held|already running and listening/i.test(fs.readFileSync(file, "utf8"))) {
        return true;
      }
    } catch {
      /* not written yet */
    }
  }
  return false;
}

function tailLogs(lines = 15) {
  for (const file of [LOG, LOG_ERR]) {
    try {
      const text = fs.readFileSync(file, "utf8").trimEnd();
      if (text) console.error(`\n--- ${path.relative(ROOT, file)} ---\n${text.split(/\r?\n/).slice(-lines).join("\n")}`);
    } catch {
      /* not written yet */
    }
  }
}

async function start() {
  if (probeOnce()) {
    console.log(`prisma dev "${serverName()}" already answering on port ${readServer()?.databasePort ?? DB_PORT}.`);
    return 0;
  }

  const state = readServer();
  if (state?.pid && pidAlive(state.pid)) {
    console.log("Server process is up but not answering queries — restarting it.");
    await stop();
  }
  if (!(await waitForPortsFree(ALL_PORTS, 15000))) {
    for (const p of ALL_PORTS) killListeners(p);
    if (!(await waitForPortsFree(ALL_PORTS, 15000))) {
      console.error("Could not free the dev DB ports — close whatever holds them and retry.");
      return 1;
    }
  }
  await clearStaleLock();

  console.log(`Starting prisma dev "${serverName()}" (db :${DB_PORT}, main :${PORT}, shadow :${SHADOW_PORT})…`);
  const pid = launchDetached([
    "dev", "--name", serverName(),
    "--port", PORT, "--db-port", DB_PORT, "--shadow-db-port", SHADOW_PORT,
  ]);
  if (!pid) return 1;
  console.log(`  server pid ${pid}, log → ${path.relative(ROOT, LOG)}`);

  // Wait on the cheap signal first (TCP), so the DB is not asked for sessions
  // while pglite is still opening its data dir.
  const portDeadline = Date.now() + 60000;
  let listening = false;
  while (Date.now() < portDeadline) {
    await sleep(2000);
    if (startupFailed()) {
      console.error("\nLauncher failed to open the data dir.");
      tailLogs();
      console.error("\nRetry: npm run db:dev:restart");
      return 1;
    }
    if (await portInUse(DB_PORT)) {
      listening = true;
      break;
    }
  }
  if (!listening) {
    console.error("\nDev DB port never opened.");
    tailLogs();
    return 1;
  }

  await sleep(4000); // pglite opens the data dir after binding
  for (let i = 1; i <= 5; i++) {
    if (probeOnce()) {
      const port = readServer()?.databasePort ?? DB_PORT;
      console.log(`\nDev DB is up on port ${port}.`);
      console.log(`  DATABASE_URL_DEV=${dbUrl(port)}`);
      return 0;
    }
    if (i < 5) await sleep(4000);
  }

  // Half-open state (e.g. shadow port stolen): hard-free ports and try one more launch.
  console.error("\nPort is listening but queries still fail — freeing ports and retrying once…");
  await stop();
  for (const p of ALL_PORTS) killListeners(p);
  await waitForPortsFree(ALL_PORTS, 20000);
  await clearStaleLock();
  rotateStreamLogIfNeeded({ force: true });

  const pid2 = launchDetached([
    "dev", "--name", serverName(),
    "--port", PORT, "--db-port", DB_PORT, "--shadow-db-port", SHADOW_PORT,
  ]);
  if (!pid2) return 1;
  console.log(`  retry server pid ${pid2}`);
  await sleep(8000);
  for (let i = 1; i <= 4; i++) {
    if (probeOnce()) {
      const port = readServer()?.databasePort ?? DB_PORT;
      console.log(`\nDev DB is up on port ${port} (after retry).`);
      console.log(`  DATABASE_URL_DEV=${dbUrl(port)}`);
      return 0;
    }
    if (i < 4) await sleep(4000);
  }

  console.error("\nPort is listening but queries still fail. Check the log, then retry:");
  console.error("  npm run db:dev:status     npm run db:dev:restart");
  tailLogs();
  return 1;
}

async function stop() {
  assertPrismaCli();
  // A wedged server can hang the graceful stop, so bound it and fall back to a kill.
  spawnSync(NODE, [PRISMA, "dev", "stop", serverName()], {
    cwd: ROOT,
    stdio: "inherit",
    shell: false,
    timeout: 30000,
    killSignal: "SIGKILL",
  });
  const state = readServer();
  if (state?.pid && pidAlive(state.pid)) {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(state.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      try {
        process.kill(state.pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }
    console.log(`  killed leftover prisma dev process ${state.pid}`);
  }
  if (!(await waitForPortsFree(ALL_PORTS, 20000))) {
    for (const p of ALL_PORTS) killListeners(p);
    await waitForPortsFree(ALL_PORTS, 10000);
  }
  // The dying server holds pglite's lock for a moment; clear it so the next
  // start does not lose the race.
  await clearStaleLock();
  // Telemetry stream log — rotating oversized files prevents the next start from wedging.
  rotateStreamLogIfNeeded({ minBytes: 100 * 1024 * 1024 });
  return 0;
}

/* ── entry point ─────────────────────────────────────────────────────────── */

/** Nothing here may hang a terminal, whatever the dev server is doing. */
async function withDeadline(promise, ms, onTimeout) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => {
          onTimeout();
          resolve(1);
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const cmd = (process.argv[2] ?? "status").toLowerCase();
let code = 0;
switch (cmd) {
  case "status":
    code = (await status()).healthy ? 0 : 1;
    break;
  case "probe": // silent single-shot health check used by start()
    code = (await status({ quiet: true })).healthy ? 0 : 1;
    break;
  case "start":
    code = await withDeadline(start(), 180000, () =>
      console.error("\nGave up after 180s. Check: npm run db:dev:status")
    );
    break;
  case "stop":
    code = await withDeadline(stop(), 90000, () => console.error("\nStop did not finish within 90s."));
    break;
  case "restart":
    code = await withDeadline(
      (async () => {
        await stop();
        // Always clear stream telemetry on restart when the DB was wedged —
        // stop() already rotates if >100MB; force when still unhealthy history.
        rotateStreamLogIfNeeded({ force: process.env.OPS_FORCE_STREAM_ROTATE === "1", minBytes: 50 * 1024 * 1024 });
        return start();
      })(),
      240000,
      () => console.error("\nRestart did not finish within 240s. Check: npm run db:dev:status")
    );
    break;
  default:
    console.error("Usage: node scripts/prisma-dev.mjs status|start|stop|restart|probe");
    code = 1;
}
process.exit(code);
