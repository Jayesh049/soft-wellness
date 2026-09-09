/**
 * Where `prisma dev` (local Prisma Postgres) keeps its per-server state.
 *
 * The dev DB is a background server whose ports live in `server.json`, not in
 * the repo. Reading that file lets the app find the DB even if the server was
 * restarted on different ports — otherwise every Prisma query fails with P1001.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** `prisma dev --name <n>`; keeps state isolated per project. Read at call time (after dotenv). */
export function serverName() {
  return process.env.PRISMA_DEV_NAME?.trim() || "mcpserver";
}

/** @deprecated prefer serverName() — frozen at import before dotenv in some entrypoints */
export const SERVER_NAME = "mcpserver";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

export function dataRoot() {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "prisma-dev-nodejs", "Data");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "prisma-dev-nodejs", "Data");
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(base, "prisma-dev-nodejs", "Data");
}

export function serverDir(name = serverName()) {
  return path.join(dataRoot(), name);
}

/**
 * Locks a hard-killed server leaves behind; both block the next start with
 * "Lock file is already being held". `server.lock.lock` is proper-lockfile's
 * lock *directory* for the durable-streams server (the file it guards,
 * `server.lock`, must stay).
 */
export function staleLockPaths(name = serverName()) {
  return [
    path.join(serverDir(name), ".lock"),
    path.join(dataRoot(), "durable-streams", name, "server.lock.lock"),
  ];
}

/**
 * Append-only query/WAL stream log. Dev-only telemetry, not the database — but
 * it grows without bound and a multi-GB log makes the server crawl and wedge.
 */
export function streamLogPath(name = serverName()) {
  return path.join(dataRoot(), "durable-streams", name, "durable-streams.sqlite");
}

/** Parsed `server.json` for one named server, or null when it has no state yet. */
export function readServer(name = serverName()) {
  try {
    const file = path.join(dataRoot(), name, "server.json");
    return { ...JSON.parse(fs.readFileSync(file, "utf8")), name, file };
  } catch {
    return null;
  }
}

/** Every dev server with state on disk (`durable-streams` is bookkeeping, not a server). */
export function listServers() {
  try {
    return fs
      .readdirSync(dataRoot(), { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "durable-streams")
      .map((d) => readServer(d.name))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Only ever touch URLs that `prisma dev` itself hands out (postgres/postgres@…/template1). */
function isPrismaDevUrl(u) {
  return (
    /^postgres(ql)?:$/.test(u.protocol) &&
    LOCAL_HOSTS.has(u.hostname) &&
    u.username === "postgres" &&
    u.pathname === "/template1"
  );
}

/**
 * Repoint a stale local prisma-dev URL at the port the server is actually on.
 * No-op for remote URLs (Neon), non-prisma-dev locals, and already-correct ports.
 */
export function reconcileLocalPrismaDevUrl(rawUrl) {
  const unchanged = { url: rawUrl, changed: false };
  if (!rawUrl) return unchanged;

  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return unchanged;
  }
  if (!isPrismaDevUrl(u)) return unchanged;

  const servers = listServers();
  if (!servers.length) return unchanged;
  if (servers.some((s) => String(s.databasePort) === u.port)) return unchanged;

  // Only repoint to THIS project's named server — never fall back to another
  // (e.g. softwell2 URL was incorrectly moved onto dead mcpserver:53014).
  const target = servers.find((s) => s.name === serverName());
  if (!target?.databasePort) return unchanged;

  const from = u.port;
  u.port = String(target.databasePort);
  return { url: u.toString(), changed: true, from, to: u.port, server: target.name };
}
