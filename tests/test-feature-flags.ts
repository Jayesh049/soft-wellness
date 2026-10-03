/**
 * The marketplace flag and its route guard.
 * Parked routes must be matched exactly: a kept route that shares a prefix
 * ("/care-tips" vs "/care-team", "/tips") must never be parked by accident.
 * Run:  npx tsx tests/test-feature-flags.ts
 */
import { isMarketplaceEnabled, isMarketplacePath } from "../src/lib/featureFlags.js";

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    failed++;
    console.log(`  FAIL  ${msg}`);
  }
}

function withFlag(value: string | undefined, run: () => void) {
  const before = process.env.FEATURE_MARKETPLACE;
  if (value === undefined) delete process.env.FEATURE_MARKETPLACE;
  else process.env.FEATURE_MARKETPLACE = value;
  try {
    run();
  } finally {
    if (before === undefined) delete process.env.FEATURE_MARKETPLACE;
    else process.env.FEATURE_MARKETPLACE = before;
  }
}

console.log("flag values");
for (const off of ["0", "false", "FALSE", "no", "off", " 0 "]) {
  withFlag(off, () => check(!isMarketplaceEnabled(), `FEATURE_MARKETPLACE=${JSON.stringify(off)} parks the marketplace`));
}
for (const on of [undefined, "", " ", "1", "true", "TRUE", "yes", " 1 "]) {
  withFlag(on, () => check(isMarketplaceEnabled(), `FEATURE_MARKETPLACE=${JSON.stringify(on)} turns the marketplace on`));
}

console.log("\nmarketplace paths");
const PARKED = [
  "/doctors",
  "/doctors/verification-status",
  "/doctors/digilocker/callback",
  "/doctors/abc123/slots",
  "/care-team/match",
  "/board-leaves/daily",
  "/patients",
  "/posts",
  "/posts/abc/reply",
  "/tips",
  "/tips/order",
  "/tips/received",
  "/desk-props/file/2026-10-01/a.png",
  "/billing/invoices",
  "/billing/checkout",
  "/billing/webhook/extra",
  "/consultations",
  "/consultations/abc/message",
  "/earnings",
  "/ratings/doctor",
];
for (const path of PARKED) check(isMarketplacePath(path), `${path} is a marketplace route`);

console.log("\nkept paths");
const KEPT = [
  "/auth/register",
  "/auth/login",
  "/auth/me",
  "/auth/2fa/verify",
  "/care-tips/daily",
  "/care-tips/use",
  "/reminders",
  "/reminders/abc",
  "/dashboard",
  "/settings",
  "/notifications",
  "/notifications/read",
  "/profile",
  "/health-records",
  "/health-records/abc",
  // signed provider callbacks settle payments already taken, even while the marketplace is parked
  "/billing/webhook",
  "/billing/razorpay-webhook",
  // look-alikes that must not be caught by a prefix match
  "/doctorsx",
  "/tipsy",
  "/care-teams",
  "/postscript",
  "",
  "/",
];
for (const path of KEPT) check(!isMarketplacePath(path), `${JSON.stringify(path)} is not a marketplace route`);

console.log(failed === 0 ? "\n✓ feature flag checks passed" : `\n✗ ${failed} feature flag check(s) failed`);
process.exit(failed ? 1 : 0);
