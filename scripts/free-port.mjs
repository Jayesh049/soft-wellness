/**
 * Free a TCP port before dev start (avoids EADDRINUSE from a stale backend).
 * Usage: node scripts/free-port.mjs 3333
 */
import { execSync } from "node:child_process";

const port = Number(process.argv[2] ?? process.env.PORT ?? 3333);
if (!Number.isFinite(port) || port < 1 || port > 65535) {
  process.stderr.write(`Invalid port: ${process.argv[2]}\n`);
  process.exit(1);
}

function freeOnWindows(p) {
  try {
    const out = execSync(`netstat -ano | findstr ":${p}" | findstr LISTENING`, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "ignore"],
    });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const m = line.trim().match(/(\d+)\s*$/);
      if (m) pids.add(m[1]);
    }
    for (const pid of pids) {
      try {
        execSync(`taskkill /PID ${pid} /F`, { stdio: "ignore" });
        process.stdout.write(`[free-port] Stopped PID ${pid} on port ${p}\n`);
      } catch {
        process.stderr.write(
          `[free-port] Could not stop PID ${pid} — close that terminal or run PowerShell as Administrator\n`
        );
      }
    }
  } catch {
    /* nothing listening */
  }
}

function freeOnUnix(p) {
  try {
    const out = execSync(`lsof -ti :${p}`, { encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
    for (const pid of out.trim().split(/\s+/).filter(Boolean)) {
      try {
        process.kill(Number(pid), "SIGTERM");
        process.stdout.write(`[free-port] Stopped PID ${pid} on port ${p}\n`);
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* nothing listening */
  }
}

if (process.platform === "win32") freeOnWindows(port);
else freeOnUnix(port);
