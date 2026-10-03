"use client";

import { floraForHospital, type FloraArt } from "../../lib/care-team-art";

/** Watercolor leaf or flower — unique per hospital card, rotated each calendar day. */
export function CareTeamLeaf({
  hospitalId,
  art,
}: {
  hospitalId: string;
  art?: FloraArt;
}) {
  const resolved = art || floraForHospital(hospitalId, 0);
  return (
    <div className={`sw-ct-hosp-leaf ${resolved.className}`} aria-hidden>
      <img
        src={resolved.src}
        alt=""
        className="sw-ct-hosp-leaf-wash"
        style={{ filter: `hue-rotate(${resolved.hue || 0}deg)` }}
      />
    </div>
  );
}
