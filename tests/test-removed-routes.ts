/**
 * Phase 1 removed several dangerous routes from the source. This test keeps
 * them removed by reading the code, so it never has to send a destructive
 * request to a live server (the wipe-all route would delete every saved
 * answer on any API that still had it).
 * Run:  npx tsx tests/test-removed-routes.ts
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

console.log("\nsimulated payments");
{
  // Phase 3c removed every path that marked something paid without a provider (or the
  // labelled sandbox) confirming it. These checks keep them from coming back.
  const platform = read("src/api/doctorPlatformApi.ts");
  check(!/simulat/i.test(platform), "the platform API has no simulated payment branch");
  check(!/`sim_\$\{/.test(platform), "no invoice is marked paid with a sim_ id");
  // Every platformTip.create(...) call: none may write status "PAID".
  const tipCreates = platform.split("platformTip.create(").slice(1).map((rest) => rest.slice(0, 600));
  check(tipCreates.length > 0 && tipCreates.every((c) => !/status:\s*[^,}\n]*"PAID"/.test(c)), `no tip is created PAID (${tipCreates.length} create calls checked)`);
  const tipModel = /model PlatformTip \{[\s\S]*?\n\}/.exec(read("prisma/schema.prisma"))?.[0] ?? "";
  check(/status\s+String\s+@default\("CREATED"\)/.test(tipModel) && !/@default\("PAID"\)/.test(tipModel), "PlatformTip.status defaults to CREATED, never PAID");
  const platformDir = join(process.cwd(), "frontend", "components", "platform");
  const uiFiles: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(tsx?|css)$/.test(e.name)) uiFiles.push(full);
    }
  };
  walk(platformDir);
  const ui = uiFiles.map((f) => readFileSync(f, "utf8")).join("\n");
  check(!/demo mode|\(demo\)|simulat/i.test(ui), `no platform screen reports a demo or simulated payment (${uiFiles.length} files)`);
  check(!/100% goes to the doctor|unlocks direct consultation/i.test(ui), "the tip dialog makes no promise the code does not keep");
}

console.log("\ninvoice creation");
{
  // Invoices are created in one place, under the per-patient lock: never at booking,
  // where a request the doctor may still decline would be billed (and could race the lock).
  const platform = read("src/api/doctorPlatformApi.ts");
  const start = platform.indexOf("async function createMissingInvoices(");
  const end = platform.indexOf("\n}\n", start);
  const body = start >= 0 && end > start ? platform.slice(start, end) : "";
  const all = platform.split("platformInvoice.create(").length - 1;
  const inLock = body.split("platformInvoice.create(").length - 1;
  check(inLock > 0 && all === inLock, `every platformInvoice.create call is inside createMissingInvoices (${inLock} of ${all})`);
}

console.log(failed === 0 ? "\n✓ removed-route checks passed" : `\n✗ ${failed} removed-route check(s) failed`);
process.exit(failed ? 1 : 0);
