"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { StartTourOptions, TourDef, TourStep } from "./types";

const SEEN_PREFIX = "aa-tour-";

function hasSeen(id: string): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(SEEN_PREFIX + id) === "1";
  } catch {
    return false;
  }
}
function markSeen(id: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SEEN_PREFIX + id, "1");
  } catch {
    /* private mode — ignore */
  }
}

type ActiveTour = { def: TourDef; opts: StartTourOptions };

type TourContextValue = {
  active: TourDef | null;
  index: number;
  step: TourStep | null;
  total: number;
  startTour: (def: TourDef, opts?: StartTourOptions) => void;
  next: () => void;
  prev: () => void;
  skip: () => void;
  finished: boolean;
  closeCelebration: () => void;
};

const TourContext = createContext<TourContextValue | null>(null);

export function TourProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveTour | null>(null);
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState(false);
  const navRef = useRef<StartTourOptions["onNavigate"]>(undefined);
  const activeRef = useRef<ActiveTour | null>(null);
  useLayoutEffect(() => {
    activeRef.current = active;
  });

  const runNavigate = useCallback((step: TourStep | undefined) => {
    if (step?.navigate && navRef.current) navRef.current(step.navigate);
  }, []);

  const startTour = useCallback(
    (def: TourDef, opts: StartTourOptions = {}) => {
      if (!opts.force) {
        if (activeRef.current) return; // never interrupt a running tour
        if (def.autoOnce && hasSeen(def.id)) return;
      }
      navRef.current = opts.onNavigate;
      setFinished(false);
      setActive({ def, opts });
      setIndex(0);
      runNavigate(def.steps[0]);
    },
    [runNavigate]
  );

  const goTo = useCallback(
    (i: number) => {
      setActive((cur) => {
        if (!cur) return cur;
        const clamped = Math.max(0, Math.min(cur.def.steps.length - 1, i));
        runNavigate(cur.def.steps[clamped]);
        setIndex(clamped);
        return cur;
      });
    },
    [runNavigate]
  );

  const finish = useCallback((celebrate: boolean) => {
    setActive((cur) => {
      if (cur) markSeen(cur.def.id);
      return null;
    });
    setIndex(0);
    if (celebrate) setFinished(true);
  }, []);

  const next = useCallback(() => {
    setActive((cur) => {
      if (!cur) return cur;
      if (index >= cur.def.steps.length - 1) {
        // last step → finish + celebrate
        markSeen(cur.def.id);
        setFinished(true);
        setIndex(0);
        return null;
      }
      const ni = index + 1;
      runNavigate(cur.def.steps[ni]);
      setIndex(ni);
      return cur;
    });
  }, [index, runNavigate]);

  const prev = useCallback(() => goTo(index - 1), [goTo, index]);
  const skip = useCallback(() => finish(false), [finish]);
  const closeCelebration = useCallback(() => setFinished(false), []);

  const value = useMemo<TourContextValue>(() => {
    const def = active?.def ?? null;
    return {
      active: def,
      index,
      step: def ? def.steps[index] ?? null : null,
      total: def ? def.steps.length : 0,
      startTour,
      next,
      prev,
      skip,
      finished,
      closeCelebration
    };
  }, [active, index, startTour, next, prev, skip, finished, closeCelebration]);

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}

export function useTour(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error("useTour must be used within <TourProvider>");
  return ctx;
}

export { hasSeen as tourSeen };
