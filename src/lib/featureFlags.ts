/**
 * Feature flags, read from the environment at call time.
 *
 * The doctor marketplace (doctor directory, care team, consultations, ratings,
 * board, tips, billing, DigiLocker) is on by default. FEATURE_MARKETPLACE=0
 * (or false, no, off) parks it: those routes answer 404.
 * frontend/next.config.js applies the same rule to the browser build.
 */
const MARKETPLACE_OFF = new Set(["0", "false", "no", "off"]);

export function isMarketplaceEnabled(): boolean {
  const value = (process.env.FEATURE_MARKETPLACE ?? "").trim().toLowerCase();
  return !MARKETPLACE_OFF.has(value);
}

/** First path segments under /api/platform that belong to the doctor marketplace. */
const MARKETPLACE_PREFIXES = [
  "/doctors",
  "/care-team",
  "/board-leaves",
  "/patients",
  "/posts",
  "/tips",
  "/desk-props",
  "/billing",
  "/consultations",
  "/earnings",
  "/ratings",
] as const;

/**
 * Signed payment-provider callbacks. They settle payments that were already
 * taken, so they keep working while the marketplace is parked.
 */
const PROVIDER_CALLBACKS = new Set(["/billing/webhook", "/billing/razorpay-webhook"]);

/**
 * True when a platform path (already stripped of "/api/platform") is a marketplace route.
 * Segment-bounded, so "/care-tips" (kept) never matches "/care-team" or "/tips".
 */
export function isMarketplacePath(path: string): boolean {
  if (PROVIDER_CALLBACKS.has(path)) return false;
  return MARKETPLACE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
