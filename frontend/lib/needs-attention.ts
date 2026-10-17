/**
 * One "needs attention" count for the report pages.
 *
 * Overview, Body map and Body Health Lab each counted in their own way (the
 * organ names of the flagged results, the body systems with a borrowed result,
 * results in range by element), so one report read 4 organs on Overview and 7
 * systems on the Body map. They now count here, with one rule:
 *   - a result needs attention when it is high or low;
 *   - each test counts once, by its key, even when two organs list it;
 *   - an organ needs attention when one of its own results does;
 *   - a value that could not be judged against a range (a child's value with no
 *     printed range) is read, but never counted as in range.
 * Pure, no React, so tests/test-needs-attention.ts can run it.
 */
import type { ElementStatus, OrganReportEntry } from "./types";

export type NeedsAttentionCount = {
  /** Tests with a value on the report. */
  read: number;
  /** Of those, the tests judged against a range (in range, high or low). */
  judged: number;
  /** Judged tests that are in range. */
  inRange: number;
  /** Judged tests that are high or low. */
  results: number;
  /** The organs with at least one result out of range, in report order. */
  organs: Array<{ slug: string; name: string }>;
};

/** High or low: the one meaning of "needs attention" for a result. */
export function isOutOfRange(status: ElementStatus | undefined): boolean {
  return status === "high" || status === "low";
}

export function countNeedsAttention(
  organs: ReadonlyArray<OrganReportEntry | null | undefined> | null | undefined
): NeedsAttentionCount {
  const statusByKey = new Map<string, ElementStatus>();
  const flagged: NeedsAttentionCount["organs"] = [];
  for (const organ of organs ?? []) {
    if (!organ) continue;
    let needsAttention = false;
    for (const e of organ.elements) {
      if (e.measuredValue === undefined) continue;
      if (!statusByKey.has(e.key)) statusByKey.set(e.key, e.status);
      if (isOutOfRange(e.status)) needsAttention = true;
    }
    if (needsAttention && !flagged.some((o) => o.slug === organ.organSlug)) {
      flagged.push({ slug: organ.organSlug, name: organ.organName });
    }
  }
  const statuses = [...statusByKey.values()];
  const judged = statuses.filter((s) => s === "normal" || isOutOfRange(s)).length;
  const inRange = statuses.filter((s) => s === "normal").length;
  return { read: statuses.length, judged, inRange, results: judged - inRange, organs: flagged };
}
