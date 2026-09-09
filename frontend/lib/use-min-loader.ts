"use client";

import { useEffect, useRef, useState } from "react";
import { MIN_LOADER_MS } from "./min-loader";

/**
 * Keeps a loading flag true for at least `minMs` after it first becomes true,
 * so the leaf loader animation can finish a full beat.
 */
export function useMinLoader(loading: boolean, minMs: number = MIN_LOADER_MS): boolean {
  const [visible, setVisible] = useState(loading);
  const startedAt = useRef<number | null>(loading ? Date.now() : null);

  useEffect(() => {
    if (loading) {
      if (startedAt.current == null) startedAt.current = Date.now();
      setVisible(true);
      return;
    }

    if (startedAt.current == null) {
      setVisible(false);
      return;
    }

    const remain = Math.max(0, minMs - (Date.now() - startedAt.current));
    const t = setTimeout(() => {
      startedAt.current = null;
      setVisible(false);
    }, remain);
    return () => clearTimeout(t);
  }, [loading, minMs]);

  return visible;
}
