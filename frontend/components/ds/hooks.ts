"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** True when the user asked the OS for reduced motion. SSR-safe (false until mounted). */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

export function useMediaQuery(query: string, initial = false): boolean {
  const [match, setMatch] = useState(initial);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const update = () => setMatch(mq.matches);
    update();
    mq.addEventListener?.("change", update);
    return () => mq.removeEventListener?.("change", update);
  }, [query]);
  return match;
}

export function useMounted(): boolean {
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the point of this hook: false on the server and in the hydrating render, true after mount
  useEffect(() => setMounted(true), []);
  return mounted;
}

/* ---- One shared IntersectionObserver for every reveal / count-up ---------- */
type IoCallback = (visible: boolean) => void;
let sharedIo: IntersectionObserver | null = null;
const ioCallbacks = new WeakMap<Element, IoCallback>();

function getIo(): IntersectionObserver | null {
  if (typeof window === "undefined" || !("IntersectionObserver" in window)) return null;
  if (!sharedIo) {
    sharedIo = new IntersectionObserver(
      (entries) => {
        for (const e of entries) ioCallbacks.get(e.target)?.(e.isIntersecting);
      },
      // Fire slightly before an element scrolls in so its animation starts on entry.
      { rootMargin: "0px 0px 60px 0px", threshold: 0 }
    );
  }
  return sharedIo;
}

/** Fires once when the element first enters the viewport (immediately if it already is). */
export function useInView<T extends Element>(ref: RefObject<T | null>, once = true): boolean {
  const [inView, setInView] = useState(false);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = getIo();
    const r = el.getBoundingClientRect();
    const visibleNow = r.top < window.innerHeight && r.bottom > 0;
    if (!io || (visibleNow && once)) {
      setInView(true);
      return;
    }
    ioCallbacks.set(el, (visible) => {
      if (visible) {
        setInView(true);
        if (once) {
          io.unobserve(el);
          ioCallbacks.delete(el);
        }
      } else if (!once) {
        setInView(false);
      }
    });
    io.observe(el);
    return () => {
      io.unobserve(el);
      ioCallbacks.delete(el);
    };
  }, [ref, once]);
  return inView;
}

/**
 * Animated number that counts up once visible. The server renders the real
 * value (correct without JS); the count-up only replaces it on the client.
 */
export function useCountUp(
  target: number,
  { durationMs = 1100, start = true, decimals = 0 }: { durationMs?: number; start?: boolean; decimals?: number } = {}
): number {
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(target);
  const raf = useRef(0);
  const played = useRef(false);

  // Hold at 0 until the element enters, so the count starts from zero on screen.
  useIsoLayoutEffect(() => {
    if (!played.current && !start && !reduced) setValue(0);
  }, [start, reduced]);

  useEffect(() => {
    if (!start) return;
    if (reduced || !Number.isFinite(target)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- with motion off the count jumps to its end once the element is in view; the animated path sets it from requestAnimationFrame
      setValue(target);
      return;
    }
    played.current = true;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs);
      const eased = 1 - Math.pow(1 - p, 4);
      const f = Math.pow(10, decimals);
      setValue(Math.round(target * eased * f) / f);
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target, durationMs, start, reduced, decimals]);

  return value;
}

/** Seconds elapsed while `active` is true (for honest long-running request feedback). */
export function useElapsed(active: boolean): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t0 = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restarts the count at zero as the interval starts; the last count stays readable after it stops
    setMs(0);
    const id = window.setInterval(() => setMs(Date.now() - t0), 250);
    return () => window.clearInterval(id);
  }, [active]);
  return ms;
}

/** localStorage-backed state that never throws (private mode, quota). */
export function useStoredState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [state, setState] = useState<T>(initial);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage after mount; the server render has no storage
      if (raw != null) setState(JSON.parse(raw) as T);
    } catch {
      /* ignore */
    }
    loaded.current = true;
  }, [key]);

  const set = useCallback(
    (v: T | ((p: T) => T)) => {
      setState((prev) => {
        const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [key]
  );

  return [state, set];
}

/** Close a popover on outside click / Escape. */
export function useDismiss(
  open: boolean,
  onClose: () => void,
  refs: Array<RefObject<HTMLElement | null>>
) {
  const cb = useRef(onClose);
  useIsoLayoutEffect(() => {
    cb.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (refs.some((r) => r.current?.contains(t))) return;
      cb.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cb.current();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown, { passive: true });
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

/* ---- Scroll lock ---------------------------------------------------------------------------
   The legacy modal hook only sets body overflow, which doesn't stop the viewport
   from scrolling (html carries the overflow). This locks the document itself and
   pads for the scrollbar it removes so nothing shifts. Ref-counted for nesting. */
let scrollLocks = 0;
let savedScroll: { overflow: string; padding: string } | null = null;

export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    const html = document.documentElement;
    const body = document.body;
    if (scrollLocks === 0) {
      const gap = window.innerWidth - html.clientWidth;
      savedScroll = { overflow: html.style.overflow, padding: body.style.paddingRight };
      html.style.overflow = "hidden";
      if (gap > 0) body.style.paddingRight = `${gap}px`;
    }
    scrollLocks += 1;
    return () => {
      scrollLocks = Math.max(0, scrollLocks - 1);
      if (scrollLocks === 0 && savedScroll) {
        html.style.overflow = savedScroll.overflow;
        body.style.paddingRight = savedScroll.padding;
        savedScroll = null;
      }
    };
  }, [active]);
}
