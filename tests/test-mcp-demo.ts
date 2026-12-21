// Offline integration test. Start an isolated server via the actual demo CLI.
// No .env, remote providers, imaging service or running database required.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const demo = fileURLToPath(new URL("../scripts/mcp-e2e-demo.mjs", import.meta.url));
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const work = mkdtempSync(join(tmpdir(), "wellness-demo-"));

function checkDemo(extra: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(process.execPath, [demo, "--smoke"], {
    cwd: work,
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      NODE_ENV: "test",
      USE_PRODUCTION_DB: "0",
      LLM_DISABLED: "1",
      DATABASE_URL_DEV: "postgresql://127.0.0.1:5432/synthetic",
      ...extra
    },
    timeout: 45_000
  });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

try {
  const run = checkDemo();
  assert.equal(run.status, 0, run.output);
  assert.match(run.output, /127\.0\.0\.1:\d+/);
  assert.match(run.output, /Read synthetic FHIR fixture/);
  assert.doesNotMatch(run.output, /DEGRADED|FAIL|Bearer |Timeline ->/);
  const count = run.output.match(/tools\/list returned (\d+) tools/)?.[1];
  assert.ok(count, "Expected a tool count from the local MCP client");
  assert.ok(readme.includes(`${count} registered tools`), "Update the README count to match tools/list");

  for (const env of [{ NODE_ENV: "production" }, { USE_PRODUCTION_DB: "1" }]) {
    const refused = checkDemo(env);
    assert.equal(refused.status, 1, refused.output);
    assert.match(refused.output, /development database/);
    assert.doesNotMatch(refused.output, /listening on/);
  }
  console.log("MCP demo passed: local handshake, README count, fixture and production guards.");
} finally {
  rmSync(work, { recursive: true, force: true });
}
