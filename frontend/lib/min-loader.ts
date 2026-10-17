/**
 * Loader timing policy.
 *
 * These are **floors**, never caps: a loader hides when the work is finished
 * AND the floor has elapsed. Using them as a cap (`setTimeout(hide, MIN)`) is a
 * bug — it drops the loader onto half-rendered content when the work is slower.
 */

/** Boot, sign-in check and entry splash — full branded beat. */
export const MIN_LOADER_MS = 2000;

/** Route / section changes — long enough to read as deliberate, not a flash. */
export const ROUTE_LOADER_MIN_MS = 700;

/** In-panel list loaders — brief beat only; route overlay covers navigation. */
export const PANEL_LOADER_MIN_MS = 400;

/**
 * Health Journal section changes (HealthJournalShell only): the content-area
 * loader shows only while the next section is still loading, and only once
 * that has taken this long, so a quick switch never flashes it. A delay before
 * showing, not a floor: the journal does not hold a loader up on ready content.
 */
export const JOURNAL_SECTION_LOADER_DELAY_MS = 150;

/** Hard safety cap: never pin an overlay forever on a hung request. */
export const LOADER_MAX_MS = 12_000;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Wait until at least `minMs` has passed since `startedAt`. */
export async function waitAtLeast(startedAt: number, minMs: number = MIN_LOADER_MS): Promise<void> {
  const remain = minMs - (Date.now() - startedAt);
  if (remain > 0) await sleep(remain);
}
