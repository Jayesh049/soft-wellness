/**
 * Feature flags, read from the environment at call time.
 *
 * FEATURE_MARKETPLACE=1 turns the doctor marketplace on (doctor directory,
 * care team, consultations, ratings, board, tips, billing, DigiLocker).
 * Unset, "0" or anything else keeps it parked: those routes answer 404.
 */
export function isMarketplaceEnabled(): boolean {
  const value = (process.env.FEATURE_MARKETPLACE ?? "").trim().toLowerCase();
  return value === "1" || value === "true";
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
 * True when a platform path (already stripped of "/api/platform") is a marketplace route.
 * Segment-bounded, so "/care-tips" (kept) never matches "/care-team" or "/tips".
 */
export function isMarketplacePath(path: string): boolean {
  return MARKETPLACE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
