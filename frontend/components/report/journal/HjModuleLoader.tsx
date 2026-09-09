"use client";

/**
 * Still Water loader for My Health Journal modules (in-panel + section pulse).
 */
import { CalmLoader } from "../../ui/CalmLoader";

export function HjModuleLoader({
  label,
  fill = false,
}: {
  /** Quiet status under Willow / settle (e.g. module name). */
  label?: string;
  /** Full-screen section transition (portaled Still Water). */
  fill?: boolean;
}) {
  if (fill) {
    return <CalmLoader overlay label={label} />;
  }

  return (
    <div className="hj-module-loader">
      <CalmLoader compact label={label} />
    </div>
  );
}
