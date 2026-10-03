/**
 * Which database does a given environment resolve to?
 *
 * scripts/load-env-override.mjs picks DATABASE_URL for every local command.
 * The rule this test pins: dev mode (USE_PRODUCTION_DB=0) never ends up on the
 * database named by DATABASE_URL_PRODUCTION. Two things it cannot know are
 * left alone and documented in the cases below: NODE_ENV=production always
 * selects the production branch (Render and compose rely on it), and a lone
 * DATABASE_URL is trusted because that is how CI passes its database.
 *
 * Each case runs the real module in a child process, inside an empty temp
 * folder (so no real .env is read), with only the variables the case lists.
 * Run:  npx tsx tests/test-env-resolution.ts
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const MODULE_URL = pathToFileURL(join(process.cwd(), "scripts", "load-env-override.mjs")).href;

const DEV = "postgres://postgres:postgres@127.0.0.1:59999/devdb";
const PROD = "postgresql://user:pw@ep-prod-123.us-east-2.aws.neon.tech/neondb?sslmode=require";
const PROD_POOLER = "postgresql://user:pw@ep-prod-123-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require";
const OTHER = "postgresql://user:pw@ep-staging-456.us-east-2.aws.neon.tech/neondb";

type Resolved = { url: string; flag: string; port: string; transport: string; jwt: string; imaging: string };
type Result = Resolved & { status: number | null; stderr: string };

const PRINT_RESULT = `
await import(${JSON.stringify(MODULE_URL)});
process.stdout.write("RESULT=" + JSON.stringify({
  url: process.env.DATABASE_URL ?? "",
  flag: process.env.FEATURE_MARKETPLACE ?? "",
  port: process.env.PORT ?? "",
  transport: process.env.MCP_TRANSPORT ?? "",
  jwt: process.env.JWT_SECRET ?? "",
  imaging: process.env.IMAGING_ML_URL ?? "",
}));`;

/** Run the resolver with exactly these variables, optionally with a .env file in the folder. */
function resolve(env: Record<string, string>, dotEnv?: Record<string, string>): Result {
  const dir = mkdtempSync(join(tmpdir(), "env-resolution-"));
  try {
    if (dotEnv) {
      writeFileSync(join(dir, ".env"), Object.entries(dotEnv).map(([k, v]) => `${k}=${v}`).join("\n"));
    }
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", PRINT_RESULT], {
      cwd: dir,
      encoding: "utf8",
      timeout: 60_000,
      // Only the system basics plus the case's own variables.
      env: { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", ...env },
    });
    const printed = /RESULT=(.*)$/.exec(run.stdout ?? "")?.[1];
    const resolved: Resolved = printed ? JSON.parse(printed) : { url: "", flag: "", port: "", transport: "" };
    return { ...resolved, status: run.status, stderr: run.stderr ?? "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const host = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

console.log("dev mode (USE_PRODUCTION_DB=0)");
{
  const r = resolve({ USE_PRODUCTION_DB: "0", DATABASE_URL_DEV: DEV, DATABASE_URL_PRODUCTION: PROD, DATABASE_URL: PROD });
  check(r.status === 0 && host(r.url) === "127.0.0.1", "uses DATABASE_URL_DEV when it is set, even with production URLs present");
}
{
  const r = resolve({ USE_PRODUCTION_DB: "0", DATABASE_URL_PRODUCTION: PROD });
  check(r.status === 0 && r.url === "", "never falls back to DATABASE_URL_PRODUCTION when nothing else is set");
}
{
  const r = resolve({ USE_PRODUCTION_DB: "0", DATABASE_URL_PRODUCTION: PROD, DATABASE_URL: PROD });
  check(r.status === 1, "refuses to start when the only URL available is the production database");
  check(/only database URL available is the production database/.test(r.stderr), "and says why");
}
{
  const r = resolve({ USE_PRODUCTION_DB: "0", DATABASE_URL_PRODUCTION: PROD, DATABASE_URL: PROD_POOLER });
  check(r.status === 1, "treats the pooled host of the production database as production too");
}
{
  const r = resolve({ USE_PRODUCTION_DB: "0", DATABASE_URL_PRODUCTION: PROD, DATABASE_URL_DEV: PROD_POOLER });
  check(r.status === 1, "refuses a DATABASE_URL_DEV that is really the production database");
}
{
  const r = resolve({ USE_PRODUCTION_DB: "0", DATABASE_URL_PRODUCTION: PROD, DATABASE_URL: OTHER });
  check(r.status === 0 && host(r.url).startsWith("ep-staging-456"), "accepts an explicit DATABASE_URL that is a different database");
}
{
  const r = resolve({ DATABASE_URL: OTHER });
  check(r.status === 0 && host(r.url).startsWith("ep-staging-456"), "no mode set means dev mode: a lone DATABASE_URL is trusted (how CI passes its database)");
}
{
  const r = resolve({});
  check(r.status === 0 && r.url === "", "nothing configured only warns (image builds run prisma generate like this)");
}

console.log("\nthe command line beats the .env files");
const PROD_ENV_FILE = { USE_PRODUCTION_DB: "1", DATABASE_URL_DEV: DEV, DATABASE_URL_PRODUCTION: PROD, DATABASE_URL: PROD };
{
  const r = resolve({ USE_PRODUCTION_DB: "0" }, PROD_ENV_FILE);
  check(r.status === 0 && host(r.url) === "127.0.0.1", "USE_PRODUCTION_DB=0 from the shell beats USE_PRODUCTION_DB=1 in .env");
}
{
  // The hazard that sent test traffic to production on 2026-10-03.
  const r = resolve({}, PROD_ENV_FILE);
  check(r.status === 0 && host(r.url) === "127.0.0.1", "USE_PRODUCTION_DB=1 only in .env falls back to the dev database");
  check(/not in the shell/.test(r.stderr), "and says why");
}
{
  const r = resolve({ USE_PRODUCTION_DB: "1" }, PROD_ENV_FILE);
  check(r.status === 0 && host(r.url).startsWith("ep-prod-123"), "USE_PRODUCTION_DB=1 given in the shell still reaches production on purpose");
}
{
  // cmd.exe: `set USE_PRODUCTION_DB=0 && npm run dev` passes the value with a trailing space.
  const r = resolve({ USE_PRODUCTION_DB: "0 " }, PROD_ENV_FILE);
  check(r.status === 0 && host(r.url) === "127.0.0.1", 'a shell value of "0 " (trailing space from cmd.exe) still means dev');
}
{
  const r = resolve({ FEATURE_MARKETPLACE: "1", PORT: "3999", MCP_TRANSPORT: "stdio" }, { FEATURE_MARKETPLACE: "0", PORT: "3333", MCP_TRANSPORT: "http", DATABASE_URL_DEV: DEV });
  check(r.flag === "1", "FEATURE_MARKETPLACE from the shell beats the .env value");
  check(r.port === "3999" && r.transport === "stdio", "PORT and MCP_TRANSPORT from the shell beat the .env values");
}
{
  const r = resolve(
    { JWT_SECRET: "shell-secret-0123456789abcdef0123456789", IMAGING_ML_URL: "http://127.0.0.1:8091" },
    { JWT_SECRET: "stale-file-secret-0123456789abcdef012345", IMAGING_ML_URL: "http://old-host:9000", DATABASE_URL_DEV: DEV }
  );
  check(r.jwt === "shell-secret-0123456789abcdef0123456789", "a JWT_SECRET from the shell is never replaced by the .env value (OPS-14)");
  check(r.imaging === "http://127.0.0.1:8091", "neither is IMAGING_ML_URL");
}
{
  // What a hot-reloaded child sees: its launcher already copied .env into the
  // environment and recorded that nothing came from the shell.
  const r = resolve(
    { __SW_SHELL_ENV: "{}", JWT_SECRET: "parent-copied-stale-secret-0123456789abcd" },
    { JWT_SECRET: "edited-file-secret-0123456789abcdef0123456", DATABASE_URL_DEV: DEV }
  );
  check(r.jwt === "edited-file-secret-0123456789abcdef0123456", "a value the launcher copied from .env is not mistaken for a shell value on reload");
}
{
  const r = resolve({}, { FEATURE_MARKETPLACE: "1", PORT: "3333", DATABASE_URL_DEV: DEV });
  check(r.flag === "1" && r.port === "3333", "values that exist only in .env are still loaded");
}

console.log("\nproduction modes are unchanged");
{
  const r = resolve({ USE_PRODUCTION_DB: "1", DATABASE_URL_DEV: DEV, DATABASE_URL_PRODUCTION: PROD });
  check(r.status === 0 && host(r.url).startsWith("ep-prod-123"), "USE_PRODUCTION_DB=1 selects DATABASE_URL_PRODUCTION");
}
{
  const r = resolve({ NODE_ENV: "production", DATABASE_URL: OTHER });
  check(r.status === 0 && host(r.url).startsWith("ep-staging-456"), "NODE_ENV=production with only DATABASE_URL uses it (Render, compose)");
}
{
  // Documented, not a bug: the production runtime ignores the dev switch.
  const r = resolve({ NODE_ENV: "production", USE_PRODUCTION_DB: "0", DATABASE_URL_DEV: DEV, DATABASE_URL_PRODUCTION: PROD });
  check(r.status === 0 && host(r.url).startsWith("ep-prod-123"), "NODE_ENV=production selects production even with USE_PRODUCTION_DB=0 (test:all pins NODE_ENV=test for this reason)");
}

console.log(failed === 0 ? "\n✓ env resolution checks passed" : `\n✗ ${failed} env resolution check(s) failed`);
process.exit(failed ? 1 : 0);
