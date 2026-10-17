"use client";

import { useEffect } from "react";

/** The cards that light up: every lifting card on the home page. */
const CARD = ".sw-home .sw-card--lift";

/**
 * Only where a real pointer hovers and motion is welcome. Read on every move,
 * so plugging in a mouse or changing the motion setting needs no extra listener.
 */
const WANTED = "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

/**
 * A soft glow that follows the pointer across the card under it. This is the
 * one listener the home page adds for it: a passive pointermove on the
 * document, throttled to one style write per animation frame, which puts the
 * pointer position on the card as --sw-mx and --sw-my. The glow itself (a
 * radial gradient at that point, shown only while the card is hovered) lives
 * in the "Pointer glow" rules of styles/ds/pages/welcome.css. Renders nothing.
 */
export function CardGlow(): null {
  useEffect(() => {
    let wanted: MediaQueryList;
    try {
      wanted = window.matchMedia(WANTED);
    } catch {
      return;
    }
    let frame = 0;
    let card: HTMLElement | null = null;
    let x = 0;
    let y = 0;

    const paint = () => {
      frame = 0;
      if (!card) return;
      const box = card.getBoundingClientRect();
      card.style.setProperty("--sw-mx", `${Math.round(x - box.left)}px`);
      card.style.setProperty("--sw-my", `${Math.round(y - box.top)}px`);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch" || !wanted.matches) return;
      const target = e.target instanceof Element ? e.target.closest<HTMLElement>(CARD) : null;
      if (!target) return;
      card = target;
      x = e.clientX;
      y = e.clientY;
      if (!frame) frame = window.requestAnimationFrame(paint);
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
