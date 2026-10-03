/**
 * The doctor marketplace switch for the browser build.
 *
 * Same rule as isMarketplaceEnabled() in src/lib/featureFlags.ts: on unless the
 * value is 0, false, no or off (case and surrounding whitespace ignored), so an
 * unset or empty value means on. next.config.js passes the result to the bundle
 * as NEXT_PUBLIC_MARKETPLACE_ENABLED (read by lib/features.ts), and
 * tests/test-feature-flags.ts checks that both sides agree.
 *
 * CommonJS because next.config.js loads it with require().
 */
const OFF = new Set(["0", "false", "no", "off"]);

/**
 * @param {string | undefined | null} value raw FEATURE_MARKETPLACE value
 * @returns {"1" | "0"}
 */
function marketplaceFlag(value) {
  return OFF.has(String(value ?? "").trim().toLowerCase()) ? "0" : "1";
}

module.exports = { marketplaceFlag };
