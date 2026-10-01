"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode, type Ref } from "react";

/**
 * Scroll reveal for meaningful sections only (~20–30% of elements).
 * Content that is already on screen at mount is never hidden, so there is no
 * flash on first paint and nothing depends on JavaScript to become visible.
 */
export function Reveal({
  children,
  as: Tag = "div",
  variant = "rise",
  index = 0,
  className,
  style,
  id,
  ...aria
}: {
  children: ReactNode;
  as?: "div" | "section" | "li" | "article" | "aside";
  variant?: "rise" | "fade" | "scale";
  index?: number;
  className?: string;
  style?: CSSProperties;
  id?: string;
  "aria-labelledby"?: string;
  "aria-label"?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined" || !("IntersectionObserver" in window)) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92) return; // already visible — leave it alone
    el.setAttribute("data-ds-reveal", variant === "rise" ? "" : variant);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            el.classList.add("is-visible");
            io.disconnect();
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.08 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [variant]);

  return (
    <Tag
      ref={ref as Ref<never>}
      id={id}
      className={className}
      {...aria}
      style={{ ...(index ? { ["--ds-i" as string]: index } : {}), ...style }}
    >
      {children}
    </Tag>
  );
}
