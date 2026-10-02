"use client";

import { useEffect, type CSSProperties } from "react";

/**
 * Ambient, decorative motion. Everything here is aria-hidden, pointer-events:none
 * and frozen under prefers-reduced-motion (see motion.css).
 */

/** Still Water — slow concentric ripples spreading from behind a headline. */
export function Ripples({ className }: { className?: string }) {
  return (
    <div className={`ds-ripples${className ? ` ${className}` : ""}`} aria-hidden>
      <svg className="ds-ripples__still" viewBox="0 0 1400 1000" fill="none" preserveAspectRatio="xMidYMid slice">
        {[220, 330, 450, 580, 720].map((r, i) => (
          <circle key={r} cx="700" cy="520" r={r} stroke="currentColor" strokeOpacity={0.085 - i * 0.012} />
        ))}
      </svg>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="ds-ripples__wave" style={{ ["--ds-i" as string]: i } as CSSProperties} />
      ))}
    </div>
  );
}

/** Integer LCG — identical on server and client, so particle positions hydrate cleanly. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Night Garden — gold dust drifting slowly upward. */
export function GoldDust({ count = 22, seed = 7, className }: { count?: number; seed?: number; className?: string }) {
  const rnd = seeded(seed);
  const dots = Array.from({ length: count }, () => ({
    left: Math.round(rnd() * 1000) / 10,
    top: Math.round(rnd() * 1000) / 10,
    size: Math.round((1.4 + rnd() * 2.6) * 10) / 10,
    dur: Math.round(9 + rnd() * 11),
    delay: -Math.round(rnd() * 140) / 10,
    drift: Math.round((rnd() - 0.5) * 40)
  }));
  return (
    <div className={`ds-dust${className ? ` ${className}` : ""}`} aria-hidden>
      {dots.map((d, i) => (
        <span
          key={i}
          style={
            {
              left: `${d.left}%`,
              top: `${d.top}%`,
              width: d.size,
              height: d.size,
              animationDuration: `${d.dur}s`,
              animationDelay: `${d.delay}s`,
              ["--drift" as string]: `${d.drift}px`
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/**
 * Pointer-follow glow for any element marked `data-glow`: one passive listener
 * for the whole app writes the pointer position into --gx/--gy (rAF-throttled).
 * Skipped on touch-only devices and under reduced motion.
 */
export function useGlowTracker() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (!window.matchMedia?.("(hover: hover)").matches) return;
    let raf = 0;
    let last: PointerEvent | null = null;
    const onMove = (e: PointerEvent) => {
      last = e;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const ev = last;
        if (!ev) return;
        const el = (ev.target as Element | null)?.closest?.("[data-glow]") as HTMLElement | null;
        if (!el) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--gx", `${Math.round(ev.clientX - r.left)}px`);
        el.style.setProperty("--gy", `${Math.round(ev.clientY - r.top)}px`);
      });
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
}
