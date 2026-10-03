"use client";

import type { DailyDeskScenePayload } from "../../../lib/desk-props";

export function DeskPropsLayer({ scene }: { scene: DailyDeskScenePayload }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={scene.plant.src}
        alt=""
        className="sw-desk-prop sw-desk-prop-plant sw-desk-prop-photo"
        aria-hidden
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={scene.leaf.src}
        alt=""
        className="sw-desk-prop sw-desk-prop-sprig-l sw-desk-prop-photo"
        aria-hidden
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={scene.leafOrder[1] || scene.leaf.src}
        alt=""
        className="sw-desk-prop sw-desk-prop-sprig-r sw-desk-prop-photo"
        aria-hidden
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={scene.pen.src}
        alt=""
        className="sw-desk-prop sw-desk-prop-pen sw-desk-prop-photo"
        aria-hidden
      />
    </>
  );
}
