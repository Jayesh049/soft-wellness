/**
 * Journal entries: one row per analysed report, even when saves arrive together.
 * Against a real in-process server and the local dev database.
 *
 * The journal saves the report's entry when it opens, and React runs that effect twice in
 * development, so two POST /api/journal/entries with the same analyzedAt arrive at once.
 * Both used to find no row and create one; the second create failed on
 * @@unique([userId, analyzedAt]) and the server answered 500 (final verification, 2026-10-28).
 * Every account it creates is deleted at the end.
 * Run:  node scripts/run-env-cmd.mjs npx tsx tests/test-journal-entries.ts
 */
let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}${got === undefined ? "" : ` (got ${JSON.stringify(got).slice(0, 300)})`}`);
  }
}

// Pick the database the way every command does (USE_PRODUCTION_DB=0 means the local one).
await import("../scripts/load-env-override.mjs");
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "journal-test-secret-0123456789abcdef-0123456789";
delete process.env.PLATFORM_JWT_SECRET;

// This suite creates and deletes an account, so it only ever runs against a database on this machine.
const dbHost = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").hostname;
  } catch {
    return "";
  }
})();
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(dbHost)) {
  console.log(`✗ DATABASE_URL points at "${dbHost || "nothing"}"; this suite runs only against a local database.`);
  process.exit(1);
}
// The local prisma dev server takes about ten connections in all: this process keeps to three.
process.env.DATABASE_URL = (process.env.DATABASE_URL ?? "").replace(/connection_limit=\d+/, "connection_limit=3");

const { createMcpServer } = await import("../src/mcp/server.js");
const { startHttpTransport } = await import("../src/mcp/httpServer.js");
const { prisma } = await import("../src/lib/prisma.js");

const running = await startHttpTransport(createMcpServer(), { port: 0, includeRestApi: true });
const base = `http://127.0.0.1:${running.port}`;
const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;

async function post(path: string, body: unknown, bearer?: string) {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Auth-Mode": "bearer", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* not JSON */
  }
  return { status: res.status, body: json };
}

try {
  const email = `journal_${stamp}@example.test`;
  const reg = await post("/api/platform/auth/register", { email, password: "StrongPass!123", name: "Journal Test", role: "PATIENT" });
  if (reg.status !== 201 || typeof reg.body.token !== "string") throw new Error(`register: ${reg.status} ${JSON.stringify(reg.body)}`);
  const token = reg.body.token as string;
  const userId = String(reg.body.userId);

  const analyzedAt = new Date().toISOString();
  const markers = [{ elementKey: "hemoglobin", elementName: "Hemoglobin", value: 9.8, unit: "g/dL", status: "low" }];
  const entry = (needsCare: number) => ({ analyzedAt, filename: "report.pdf", needsCare, markers });

  console.log("\n1) saves of one report that arrive together");
  const together = await Promise.all(Array.from({ length: 4 }, () => post("/api/journal/entries", entry(1), token)));
  check(together.every((r) => r.status === 200 && r.body.ok === true), "every save answers 200 (none fails on the unique key)", together.map((r) => r.status));
  const rows = await prisma.journalEntry.findMany({ where: { userId, analyzedAt: new Date(analyzedAt) } });
  check(rows.length === 1, "exactly one entry is stored for the report", rows.length);
  check(new Set(together.map((r) => (r.body.entry as { id?: string } | undefined)?.id)).size === 1, "every answer names that one entry");

  console.log("\n2) a later save of the same report updates it");
  const later = await post("/api/journal/entries", entry(3), token);
  const after = await prisma.journalEntry.findMany({ where: { userId, analyzedAt: new Date(analyzedAt) } });
  check(later.status === 200 && after.length === 1 && after[0].needsCare === 3, "still one entry, now with the new count", { status: later.status, rows: after.length, needsCare: after[0]?.needsCare });

  console.log("\n3) a signed-out save is refused");
  check((await post("/api/journal/entries", entry(1))).status === 401, "no token, 401");
} catch (e) {
  failed++;
  console.log(`  FAIL  unexpected error: ${e instanceof Error ? e.stack : String(e)}`);
} finally {
  const removed = await prisma.platformUser.deleteMany({ where: { email: { startsWith: `journal_${stamp}` } } }).catch(() => ({ count: -1 }));
  console.log(`\n(cleaned up ${removed.count} test account)`);
  await running.close();
  await prisma.$disconnect();
}

console.log(failed === 0 ? "\n✓ journal entry checks passed" : `\n✗ ${failed} journal entry check(s) failed`);
process.exit(failed ? 1 : 0);
