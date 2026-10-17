"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { isSignedInHint, verifyPlatformSession } from "../../../lib/platform-client";

/**
 * Signed-in awareness for the public home page.
 *
 * "out" on the server and on the first client render, so the signed-out
 * actions paint straight away and hydration matches. After mount:
 *   - no signed-in hint on this browser: stay "out" and make no API call
 *     (a fresh visitor never triggers a 401 on /auth/me);
 *   - a hint: "checking" while /auth/me answers, then "in" or "out".
 * This page never redirects. A confirmed session only swaps the sign-in
 * buttons for "Open your dashboard".
 */
export type HomeSessionState = "out" | "checking" | "in";

const HomeSessionContext = createContext<HomeSessionState>("out");

/** If /auth/me hangs, show the signed-out actions again after this long. */
const CHECK_TIMEOUT_MS = 4000;

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function HomeSessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<HomeSessionState>("out");

  // Hide the signed-out actions before the hydrated page paints when a check is coming.
  useIsoLayoutEffect(() => {
    if (isSignedInHint()) setState("checking");
  }, []);

  useEffect(() => {
    if (!isSignedInHint()) return;
    let cancelled = false;
    const fallback = window.setTimeout(() => {
      if (!cancelled) setState((s) => (s === "checking" ? "out" : s));
    }, CHECK_TIMEOUT_MS);
    void verifyPlatformSession()
      .then((ok) => {
        if (!cancelled) setState(ok ? "in" : "out");
      })
      .catch(() => {
        if (!cancelled) setState("out");
      })
      .finally(() => window.clearTimeout(fallback));
    return () => {
      cancelled = true;
      window.clearTimeout(fallback);
    };
  }, []);

  return <HomeSessionContext.Provider value={state}>{children}</HomeSessionContext.Provider>;
}

export function useHomeSession(): HomeSessionState {
  return useContext(HomeSessionContext);
}
