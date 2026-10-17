"use client";

/**
 * Health Journal loader: a small leaf on two ripples and one plain line, inside
 * the panel that is loading. No brand words and no full-screen cover.
 */
import { CalmInlineLoader } from "../../ui/CalmLoader";

export function HjModuleLoader({
  label,
  fill = false,
}: {
  /** What is loading, in plain words (for example "Opening notes"). */
  label?: string;
  /** Section change: covers the content area only (HealthJournalShell). */
  fill?: boolean;
}) {
  return (
    <div className={`hj-module-loader${fill ? " hj-module-loader--fill" : ""}`}>
      <CalmInlineLoader label={label ?? "Loading"} />
    </div>
  );
}
