"use client";

import { useEffect } from "react";
import { useTour } from "../../lib/tour/TourContext";
import type { TourDef } from "../../lib/tour/types";

/**
 * Floating "Take a tour" button. Optionally auto-runs the tour once per browser
 * (gated by the tour's `autoOnce` + localStorage) when `auto` is true.
 */
export function TourLauncher({
  def,
  onNavigate,
  label = "Take a tour",
  auto = false
}: {
  def: TourDef;
  onNavigate?: (key: string) => void;
  label?: string;
  auto?: boolean;
}) {
  const { startTour } = useTour();

  useEffect(() => {
    if (auto) {
      const t = window.setTimeout(() => startTour(def, { onNavigate }), 600);
      return () => window.clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, def.id]);

  return (
    <button
      type="button"
      className="tour-launcher"
      onClick={() => startTour(def, { onNavigate, force: true })}
      title="Take a guided tour"
    >
      <span className="tour-launcher-emoji" aria-hidden>❓</span>
      {label}
    </button>
  );
}
