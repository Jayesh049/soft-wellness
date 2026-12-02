"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../ds/icons";
import { useDismiss } from "../ds/hooks";
import { ML_NAV } from "./nav";
import { PLATFORM_LABEL } from "../../lib/features";

/**
 * Still Water navigation — a floating pill bar (light theme only; the Night
 * Garden theme keeps the sidebar). A highlight slides to the current page and a
 * softer one follows the pointer. Destinations are the same as the sidebar's.
 */
type Pill = { href: string; label: string; match: (p: string) => boolean };

const PILLS: Pill[] = [
  { href: "/dashboard", label: "Home", match: (p) => p === "/dashboard" },
  { href: "/hub", label: "Models", match: (p) => p === "/hub" || p.startsWith("/diseases/") },
  { href: "/test-lab", label: "Test Lab", match: (p) => p.startsWith("/test-lab") },
  { href: "/chat", label: "Chat", match: (p) => p.startsWith("/chat") },
  { href: "/report", label: "Reports", match: (p) => p.startsWith("/report") || p.startsWith("/care/") },
  { href: "/history", label: "History", match: (p) => p.startsWith("/history") }
];

const MORE: Array<{ href: string; label: string; icon: IconName; external?: boolean }> = [
  { href: "/about", label: "About & Sources", icon: "info" },
  ...ML_NAV.map((n) => ({ href: n.href, label: n.label, icon: n.icon })),
  { href: "/platform", label: PLATFORM_LABEL, icon: "users-round", external: true }
];

export function TopNav({ pathname }: { pathname: string }) {
  const navRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useDismiss(open, () => setOpen(false), [moreRef]);

  const moreActive = pathname.startsWith("/about") || pathname.startsWith("/ml/");

  /** Move one of the two highlights under `el` (or hide it). */
  const place = useCallback((which: "ink" | "hover", el: Element | null) => {
    const nav = navRef.current;
    if (!nav) return;
    if (!(el instanceof HTMLElement) || el.offsetParent === null) {
      nav.dataset[which] = "off";
      return;
    }
    // Rects, not offsetLeft: the "More" pill sits inside its own anchor wrapper.
    const n = nav.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    nav.style.setProperty(`--${which}-x`, `${r.left - n.left - nav.clientLeft}px`);
    nav.style.setProperty(`--${which}-y`, `${r.top - n.top - nav.clientTop}px`);
    nav.style.setProperty(`--${which}-w`, `${r.width}px`);
    nav.style.setProperty(`--${which}-h`, `${r.height}px`);
    nav.dataset[which] = "on";
  }, []);

  const placeActive = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    place("ink", nav.querySelector("[data-pill][aria-current], [data-pill][data-active='true']"));
  }, [place]);

  useLayoutEffect(() => {
    placeActive();
    // First placement lands without sliding in from the left edge.
    const nav = navRef.current;
    if (nav && !nav.dataset.ready) requestAnimationFrame(() => (nav.dataset.ready = "true"));
  }, [pathname, placeActive]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the route also changes by back, forward and redirects, which no handler here sees
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => placeActive());
    ro.observe(nav);
    // Webfonts change pill widths once they arrive.
    void document.fonts?.ready.then(() => placeActive());
    return () => ro.disconnect();
  }, [placeActive]);

  return (
    <nav
      ref={navRef}
      className="ds-topnav"
      aria-label="Main"
      data-ink="off"
      data-hover="off"
      onPointerLeave={() => place("hover", null)}
    >
      <span className="ds-topnav__hover" aria-hidden />
      <span className="ds-topnav__ink" aria-hidden />
      {PILLS.map((p) => {
        const on = p.match(pathname);
        return (
          <Link
            key={p.href}
            href={p.href}
            data-pill=""
            className="ds-topnav__pill"
            aria-current={on ? (pathname === p.href ? "page" : "true") : undefined}
            onPointerEnter={(e) => place("hover", e.currentTarget)}
            onFocus={(e) => place("hover", e.currentTarget)}
            onBlur={() => place("hover", null)}
          >
            {p.label}
          </Link>
        );
      })}
      <div className="ds-anchor" ref={moreRef}>
        <button
          type="button"
          data-pill=""
          data-active={moreActive ? "true" : undefined}
          className="ds-topnav__pill ds-topnav__more"
          aria-expanded={open}
          aria-controls={open ? "ds-topnav-more" : undefined}
          onClick={() => setOpen((v) => !v)}
          onPointerEnter={(e) => place("hover", e.currentTarget)}
          onFocus={(e) => place("hover", e.currentTarget)}
          onBlur={() => place("hover", null)}
        >
          More
          <Icon name="chevron-down" size={15} className="ds-topnav__chev" />
        </button>
        {open ? (
          <div className="ds-popover ds-topnav__menu" id="ds-topnav-more">
            {MORE.map((m, i) => (
              <span key={m.href} style={{ display: "contents" }}>
                {m.external || i === 1 ? <div className="ds-menu-sep" aria-hidden /> : null}
                <Link
                  href={m.href}
                  className="ds-menu-item"
                  aria-current={pathname === m.href || (m.href === "/about" && pathname.startsWith("/about")) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                >
                  <Icon name={m.icon} size={16} />
                  <span style={{ flex: 1 }}>{m.label}</span>
                  {m.external ? <Icon name="arrow-up-right" size={14} /> : null}
                </Link>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </nav>
  );
}
