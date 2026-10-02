/**
 * Phase 1 removed several dangerous routes from the source. This test keeps
 * them removed by reading the code, so it never has to send a destructive
 * request to a live server (the wipe-all route would delete every saved
 * answer on any API that still had it).
 * Run:  npx tsx tests/test-removed-routes.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

console.log("wipe-all answers route");
{
  const api = read("src/api/httpApi.ts");
  const persist = read("src/answers/persist.ts");
  check(!/deleteAllAnswers/.test(persist), "persist.ts has no deleteAllAnswers helper");
  check(!/deleteAllAnswers/.test(api), "httpApi.ts does not call a wipe-all helper");
  check(!/"DELETE"\s*&&\s*url\.pathname\s*===\s*"\/api\/answers"/.test(api), "httpApi.ts has no DELETE /api/answers route");
  check(/requireUserId\(req, res\)/.test(api), "answer routes require a session");
  check(!/url\.pathname === "\/api\/questions"/.test(api), "the open GET /api/questions listing is gone");
}

console.log("\nhealer and tester");
{
  const api = read("src/api/httpApi.ts");
  const server = read("src/mcp/httpServer.ts");
  check(!existsSync(join(process.cwd(), "src", "healer")), "src/healer is gone");
  check(!existsSync(join(process.cwd(), "src", "api", "healerApi.ts")), "src/api/healerApi.ts is gone");
  check(!/healer/i.test(api), "httpApi.ts no longer mounts a healer");
  check(!/\/tester/.test(server), "the backend tester page is gone");
  check(!/public.*platform|\/platform\//.test(server), "the backend static platform page is gone");
  check(!existsSync(join(process.cwd(), "public")), "root public/ (legacy static pages) is gone");
}

console.log("\nmarketplace guard");
{
  const platform = read("src/api/doctorPlatformApi.ts");
  check(!/verification\/simulate/.test(platform), "the doctor verification simulator is gone");
  const guardAt = platform.indexOf("isMarketplacePath(path)");
  const authAt = platform.indexOf("requireAuth(req, res)");
  check(guardAt > 0 && authAt > guardAt, "the marketplace guard runs before any auth check (404, never 401)");
}

console.log("\nscripts");
{
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
  for (const name of ["healer", "dev:heal", "dev:plan", "db:promote:neon", "db:promote:neon:dry"]) {
    check(!(name in pkg.scripts), `npm script "${name}" is gone`);
  }
  check(!existsSync(join(process.cwd(), "scripts", "promote-data-to-neon.ts")), "the production data promote script is gone");
}

console.log(failed === 0 ? "\n✓ removed-route checks passed" : `\n✗ ${failed} removed-route check(s) failed`);
process.exit(failed ? 1 : 0);
