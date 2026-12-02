"use client";

import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";

/**
 * Scroll reveal for the public home page and the sign-in screens
 * (styles in styles/ds/pages/welcome.css).
 *
 * Content is visible by default. An element is hidden only after this module
 * "arms" it, which happens only when all of these hold:
 *   - IntersectionObserver exists,
 *   - the person has not asked for reduced motion,
 *   - the element starts below the fold (so nobody sees it disappear).
 * Once the element enters the viewport it gets the visible class, once, and
 * stays visible. Without JavaScript, or in any other case, nothing is hidden.
 *
 * Markup: put data-sw-reveal="rise" (default), "fade", "scale", "left",
 * "right" or "stagger" on the element. "stagger" reveals the direct children
 * one after another.
 */

/** Added while an element waits below the fold (welcome.css hides it). */
export const REVEAL_ARMED = "sw-armed";
/** Added once, when the element first enters the viewport. */
export const REVEAL_VISIBLE = "is-visible";

export type RevealVariant = "rise" | "fade" | "scale" | "left" | "right" | "stagger";

/** An element whose top starts above this share of the viewport height is never hidden. */
const FOLD = 0.92;

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const noop = () => {};

let sharedIo: IntersectionObserver | null = null;
const onEnter = new WeakMap<Element, () => void>();

function getObserver(): IntersectionObserver | null {
  if (typeof window === "undefined" || !("IntersectionObserver" in window)) return null;
  if (!sharedIo) {
    sharedIo = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) onEnter.get(entry.target)?.();
        }
      },
      // Any pixel past a line 10% above the bottom edge counts. Threshold 0 so
      // a section taller than the screen still triggers on a small phone.
      { rootMargin: "0px 0px -10% 0px", threshold: 0 }
    );
  }
  return sharedIo;
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  } catch {
    return false;
  }
}

/**
 * Arm one element for a scroll reveal. Returns a cleanup that stops watching
 * it and, if it has not been shown yet, makes it visible again.
 */
export function armReveal(el: HTMLElement): () => void {
  if (el.classList.contains(REVEAL_VISIBLE)) return noop;
  const io = getObserver();
  if (!io || prefersReducedMotion()) return noop;
  if (el.getBoundingClientRect().top < window.innerHeight * FOLD) return noop;

  const stop = () => {
    onEnter.delete(el);
    io.unobserve(el);
    el.removeEventListener("focusin", onFocus);
  };
  // Scrolled into the trigger zone: play the reveal once.
  const reveal = () => {
    el.classList.add(REVEAL_VISIBLE);
    stop();
  };
  // Keyboard focus can land inside before the trigger line is crossed (focus
  // scrolling stops at the bottom edge). Show it at once, with no fade, so the
  // focused control and its focus ring are never invisible (WCAG 2.4.7).
  function onFocus() {
    el.classList.remove(REVEAL_ARMED);
    el.classList.add(REVEAL_VISIBLE);
    stop();
  }

  el.classList.add(REVEAL_ARMED);
  onEnter.set(el, reveal);
  el.addEventListener("focusin", onFocus);
  io.observe(el);

  return () => {
    stop();
    if (!el.classList.contains(REVEAL_VISIBLE)) el.classList.remove(REVEAL_ARMED);
  };
}

/** Reveal one element: `const ref = useReveal<HTMLElement>(); <section ref={ref} data-sw-reveal="rise">`. */
export function useReveal<T extends HTMLElement = HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    return el ? armReveal(el) : undefined;
  }, []);
  return ref;
}

/** Reveal every [data-sw-reveal] element inside a root (present when it mounts). */
export function useRevealWithin(root: RefObject<HTMLElement | null>): void {
  useIsoLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const cleanups = Array.from(el.querySelectorAll<HTMLElement>("[data-sw-reveal]"), armReveal);
    return () => cleanups.forEach((stop) => stop());
  }, [root]);
}

/** data-* attributes passed straight to the element (for example data-pt for the theme). */
type DataAttributes = { [key: `data-${string}`]: string | undefined };

/**
 * A client wrapper that arms every [data-sw-reveal] element inside it, so the
 * sections themselves can stay server components:
 *   <RevealScope className="sw-welcome">...sections...</RevealScope>
 * Other attributes (data-*, suppressHydrationWarning, aria-*) go on the element.
 */
export function RevealScope({
  as = "div",
  children,
  ...attributes
}: {
  as?: "div" | "main" | "section";
  children?: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "children"> &
  DataAttributes) {
  const ref = useRef<HTMLElement | null>(null);
  useRevealWithin(ref);
  // eslint-disable-next-line react-hooks/refs -- hands the ref object to the element (JSX ref= in a .ts file); .current is not read here
  return createElement(as, { ...attributes, ref }, children);
}
