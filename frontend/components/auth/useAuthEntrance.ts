"use client";

import { useEffect, useRef, useState } from "react";

/*
 * /login and /signup are separate routes, so every switch between them (the
 * tabs, the links under the form, the redirect after sign-up) mounts a new
 * split screen with the same panel. The entrance in ds/pages/welcome.css should
 * play when the auth screen opens, not on each switch, so a screen that
 * replaces another one renders still (.sw-auth--still).
 *
 * Module state is safe for hydration: effects never run on the server and a
 * fresh page load starts with no screen mounted, so the first client render
 * matches the server HTML.
 */
let mountedScreens = 0;
let lastLeftAt = Number.NEGATIVE_INFINITY;

/** A screen that mounts this soon after another one left counts as a switch. */
const SWITCH_WINDOW_MS = 1000;

function now(): number {
  return typeof performance === "undefined" ? 0 : performance.now();
}

export function useAuthEntrance<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  // Decided once per mount: the other screen is still mounted while this one renders.
  const [animate] = useState(() => mountedScreens === 0 && now() - lastLeftAt > SWITCH_WINDOW_MS);

  useEffect(() => {
    mountedScreens += 1;
    // Tie the floating circles to the page clock, so the new panel's circles
    // carry on from where the old panel's were instead of jumping back.
    ref.current?.querySelectorAll(".sw-orb").forEach((orb) => {
      orb.getAnimations?.().forEach((a) => {
        a.startTime = 0;
      });
    });
    return () => {
      mountedScreens -= 1;
      lastLeftAt = now();
    };
  }, []);

  return { ref, animate };
}
