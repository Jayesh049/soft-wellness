/**
 * Build-time feature flags.
 *
 * The doctor marketplace (appointments, care team, messages and board, billing,
 * doctor signup) is parked unless the build sees FEATURE_MARKETPLACE=1, the same
 * variable the backend reads. next.config.js maps it to the public name below.
 */
export const MARKETPLACE_ENABLED = process.env.NEXT_PUBLIC_MARKETPLACE_ENABLED === "1";

/** What the signed-in area is called in navigation. */
export const PLATFORM_LABEL = MARKETPLACE_ENABLED ? "Doctors & Patients" : "My Health Space";
