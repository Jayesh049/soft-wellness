/**
 * Build-time feature flags.
 *
 * The doctor marketplace (appointments, care team, messages and board, billing,
 * doctor signup) is on unless the build sees FEATURE_MARKETPLACE=0, the same
 * variable the backend reads. next.config.js maps it to the public name below as
 * "1" or "0" (lib/marketplace-flag.js). Anything but "0" counts as on, so a bundle
 * that never got the value still shows the marketplace.
 */
export const MARKETPLACE_ENABLED = process.env.NEXT_PUBLIC_MARKETPLACE_ENABLED !== "0";

/** What the signed-in area is called in navigation. */
export const PLATFORM_LABEL = MARKETPLACE_ENABLED ? "Doctors & Patients" : "My Health Space";
