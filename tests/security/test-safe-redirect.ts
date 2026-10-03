/**
 * Where the sign-in page sends people afterwards (roadmap test 26): a `next`
 * value is honoured only when it is a page on this site.
 * Run:  npx tsx tests/security/test-safe-redirect.ts
 */
let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

// The helper runs in the browser; give it the one thing it reads.
(globalThis as unknown as { window: unknown }).window = { location: { origin: "https://app.example.test" } };
const { safeNextPath } = await import("../../frontend/lib/safe-redirect.js");

const kept: Array<[string, string]> = [
  ["/platform", "/platform"],
  ["/report?tab=labs#top", "/report?tab=labs#top"],
  ["/diseases/heart", "/diseases/heart"],
];
for (const [input, want] of kept) check(safeNextPath(input) === want, `keeps ${JSON.stringify(input)}`);

const refused = [
  "https://evil.example/phish",
  "//evil.example",
  "///evil.example",
  "/\\evil.example",
  "\\\\evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  // Dot segments that normalise to "//host" (the router would leave the site).
  "/.//evil.example",
  "/..//evil.example",
  "/a/..//evil.example",
  "/%2e//evil.example",
  "/%2e%2e//evil.example/path?x=1",
  "javascript:alert(1)",
  "evil.example",
  "",
  "data:text/html,hi",
];
for (const input of refused) check(safeNextPath(input) === "/platform", `refuses ${JSON.stringify(input)}`);
check(safeNextPath(null) === "/platform" && safeNextPath(undefined, "/") === "/", "missing values take the fallback");

console.log(failed === 0 ? "\n✓ redirect checks passed" : `\n✗ ${failed} redirect check(s) failed`);
process.exit(failed ? 1 : 0);
