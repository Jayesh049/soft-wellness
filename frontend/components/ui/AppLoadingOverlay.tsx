"use client";

/**
 * Single app-wide loading overlay — Still Water / CalmLoader.
 * Driven by the loading gate (panels register via useTrackedLoading)
 * plus an optional explicit busy label from navigation.
 */
import { usePendingCount } from "../../lib/loading-gate";
import { CalmLoader } from "./CalmLoader";

export function AppLoadingOverlay({
  busy,
  label = "Loading…",
  sub = "settle",
}: {
  /** Explicit nav / boot busy (e.g. route transition). */
  busy?: boolean;
  label?: string;
  sub?: string;
}) {
  const pending = usePendingCount();
  if (!busy && pending <= 0) return null;
  return <CalmLoader overlay label={label} sub={sub} />;
}
