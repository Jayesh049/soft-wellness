"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { useRecentActivity, useSharedSystemHealth } from "../shell/hooks";
import { parseSampleManifest, type SampleManifest } from "../hub/useSampleManifests";
import { StillWaterHome } from "./StillWaterHome";
import { NightGardenHome } from "./NightGardenHome";

/** Held-out example-image manifest served from /public (same file the Test Lab uses). */
function useSampleManifest() {
  const [samples, setSamples] = useState<SampleManifest>({});
  useEffect(() => {
    let cancelled = false;
    void fetch("/disease-samples/manifest.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((m: unknown) => !cancelled && setSamples(parseSampleManifest(m)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return samples;
}

/**
 * Home. Each theme has its own layout — Still Water is ask-first, Night Garden
 * is a hero dashboard. Both render from the same live data; CSS shows the one
 * that matches the active theme (so there is no layout flash on first paint).
 */
export function DashboardPage({ diseases }: { diseases: DiseaseSummary[] }) {
  const health = useSharedSystemHealth();
  const samples = useSampleManifest();
  const bySlug = useMemo(() => new Map(diseases.map((d) => [d.slug, d])), [diseases]);
  const categoryOf = useCallback((slug: string) => bySlug.get(slug)?.category, [bySlug]);
  const activity = useRecentActivity(categoryOf, 6);
  const sampleCount = Object.values(samples).reduce((n, list) => n + list.length, 0);

  return (
    <div className="ds-home">
      <div className="ds-when-light">
        <StillWaterHome diseases={diseases} health={health} sampleCount={sampleCount} />
      </div>
      <div className="ds-when-dark">
        <NightGardenHome diseases={diseases} health={health} activity={activity.items} activityLoading={activity.loading} />
      </div>
    </div>
  );
}
