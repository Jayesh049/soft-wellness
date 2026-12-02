"use client";

/**
 * Loading gate — lets a route-level overlay know when "the whole part" is loaded.
 *
 * Panels register their existing `loading` flag via `useTrackedLoading`; the
 * overlay reads `usePendingCount()` and stays up while anything is in flight.
 *
 * Actions and the counter are separate contexts on purpose: `begin`/`end` must
 * keep a stable identity, otherwise every count change would re-run consumers'
 * effects (and fire their unmount cleanup, double-releasing the counter).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";

type GateActions = { begin: () => void; end: () => void };

const GateActionsContext = createContext<GateActions | null>(null);
const GatePendingContext = createContext(0);

export function LoadingGateProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState(0);

  const actions = useMemo<GateActions>(
    () => ({
      begin: () => setPending((n) => n + 1),
      end: () => setPending((n) => Math.max(0, n - 1))
    }),
    []
  );

  return (
    <GateActionsContext.Provider value={actions}>
      <GatePendingContext.Provider value={pending}>{children}</GatePendingContext.Provider>
    </GateActionsContext.Provider>
  );
}

/**
 * Register a component's loading flag with the gate.
 * No-op when rendered outside a provider, so panels stay usable standalone.
 */
export function useTrackedLoading(loading: boolean): void {
  const actions = useContext(GateActionsContext);
  const held = useRef(false);

  // Keep the latest actions in a ref so the unmount cleanup below never needs
  // `actions` as a dependency.
  const actionsRef = useRef<GateActions | null>(actions);
  useLayoutEffect(() => {
    actionsRef.current = actions;
  });

  useEffect(() => {
    const a = actionsRef.current;
    if (!a) return;
    if (loading && !held.current) {
      held.current = true;
      a.begin();
    } else if (!loading && held.current) {
      held.current = false;
      a.end();
    }
  }, [loading]);

  // Release on unmount so navigating away mid-fetch can't strand the counter.
  useEffect(() => {
    return () => {
      if (held.current) {
        held.current = false;
        actionsRef.current?.end();
      }
    };
  }, []);
}

/** Number of in-flight loads registered with the gate. */
export function usePendingCount(): number {
  return useContext(GatePendingContext);
}
