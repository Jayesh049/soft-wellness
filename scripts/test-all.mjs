/**
 * Run every standalone test script and print one pass/fail line per script.
 *
 *   npm run test:all            every tests/*.ts (and tests/**) script
 *   npm run test:all -- report  only scripts whose path contains "report"
 *
 * Always runs against the local dev database (USE_PRODUCTION_DB=0): tests
 * create and delete rows, so they must never see the production database.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TESTS_DIR = path.join(ROOT, "tests");
const TIMEOUT_MS = 240_000;
const filter = process.argv[2] || "";

function listTests(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listTests(full));
    else if (/^test-.*\.ts$/.test(entry.name)) found.push(full);
  }
  return found.sort();
}

const tests = listTests(TESTS_DIR).filter((file) => file.includes(filter));
const failures = [];

// These suites write to the local database through an in-process server. The local
// `prisma dev` server can stall between suites; probe it first and restart it if needed.
const DB_SUITES = /tests\/security\/test-(sessions|payments|chat-safety|marketplace)\.ts$/;

for (const file of tests) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  if (DB_SUITES.test(rel)) {
    spawnSync(process.execPath, [path.join(ROOT, "scripts", "ensure-dev-db.mjs")], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: TIMEOUT_MS,
      env: { ...process.env, USE_PRODUCTION_DB: "0", NODE_ENV: "test" },
    });
  }
  const started = Date.now();
  const run = spawnSync(
    process.execPath,
    [path.join(ROOT, "scripts", "run-env-cmd.mjs"), "npx", "tsx", rel],
    {
      cwd: ROOT,
      encoding: "utf8",
      timeout: TIMEOUT_MS,
      // NODE_ENV=production in the shell would select the production database
      // regardless of USE_PRODUCTION_DB, so it is pinned here as well.
      env: { ...process.env, USE_PRODUCTION_DB: "0", NODE_ENV: "test" },
    },
  );
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const passed = run.status === 0;
  console.log(`${passed ? "PASS" : "FAIL"}  ${rel}  (${seconds}s)`);
  if (!passed) {
    const output = `${run.stdout || ""}${run.stderr || ""}`.trim().split(/\r?\n/).slice(-25).join("\n");
    failures.push({ rel, output: run.error ? `${run.error.message}\n${output}` : output });
  }
}

for (const failure of failures) {
  console.log(`\n----- ${failure.rel} -----\n${failure.output}`);
}
console.log(`\n${tests.length - failures.length}/${tests.length} test scripts passed`);
process.exit(failures.length ? 1 : 0);
