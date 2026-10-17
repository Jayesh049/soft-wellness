"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type Ref } from "react";
import { Icon } from "../../ds/icons";
import { MARKETPLACE_ENABLED } from "../../../lib/features";
import { AuthActions } from "./AuthActions";
import { HomeBrand } from "./HomeBrand";
import { HomeThemePicker } from "./theme";

type NavItem = { href: string; label: string };

const NAV: NavItem[] = [
  { href: "#how-it-works", label: "How it works" },
  ...(MARKETPLACE_ENABLED ? [{ href: "#for-doctors", label: "For doctors" }] : []),
  { href: "#honest-ai", label: "Honest AI" },
  { href: "/hub", label: "Medical Hub" },
];

const WIDE = "(min-width: 1024px)";

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * In-page links glide to their section (instantly under reduced motion), keep
 * the address bar in step and move keyboard focus to the section, like a
 * normal fragment link would. Returns false when there is nothing to do.
 */
function goToSection(e: MouseEvent<HTMLAnchorElement>, href: string): boolean {
  if (!href.startsWith("#") || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return false;
  const target = document.getElementById(href.slice(1));
  if (!target) return false;
  e.preventDefault();
  target.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  try {
    window.history.pushState(null, "", href);
  } catch {
    /* history unavailable: the scroll still happened */
  }
  target.focus({ preventScroll: true });
  return true;
}

function NavLinks({ onFollow, firstRef }: { onFollow?: () => void; firstRef?: Ref<HTMLAnchorElement> }) {
  return (
    <>
      {NAV.map((item, i) => (
        <li key={item.href}>
          {item.href.startsWith("#") ? (
            <a
              ref={i === 0 ? firstRef : undefined}
              href={item.href}
              onClick={(e) => {
                goToSection(e, item.href);
                onFollow?.();
              }}
            >
              {item.label}
            </a>
          ) : (
            <Link ref={i === 0 ? firstRef : undefined} href={item.href} onClick={() => onFollow?.()}>
              {item.label}
            </Link>
          )}
        </li>
      ))}
    </>
  );
}

export function HomeHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);

  // Firmer background and a hairline once the page has scrolled (rAF-throttled, passive).
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolled(window.scrollY > 8);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  }, []);

  // While the menu is open: focus its first link, close on Escape, outside press,
  // focus leaving the header (Tab past the last item) or a wide screen.
  useEffect(() => {
    if (!open) return;
    firstLinkRef.current?.focus();
    const header = headerRef.current;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (header && !header.contains(e.target as Node)) close(false);
    };
    // Focus moved to something outside: close without pulling it back, so the
    // control it landed on is not hidden under the open sheet (WCAG 2.4.11).
    // A null relatedTarget (the window lost focus) leaves the menu open.
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget;
      if (next instanceof Node && header && !header.contains(next)) close(false);
    };
    let mq: MediaQueryList | null = null;
    const onWide = (e: MediaQueryListEvent) => {
      if (e.matches) close(false);
    };
    try {
      mq = window.matchMedia(WIDE);
      mq.addEventListener("change", onWide);
    } catch {
      mq = null;
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    header?.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
      header?.removeEventListener("focusout", onFocusOut);
      mq?.removeEventListener("change", onWide);
    };
  }, [open, close]);

  return (
    <header
      ref={headerRef}
      className="sw-header sw-enter sw-enter--drop"
      data-scrolled={scrolled ? "true" : undefined}
      data-open={open ? "true" : undefined}
    >
      <div className="sw-container sw-header__row">
        <HomeBrand sub="Doctors & Patients" />

        <nav aria-label="Main" className="sw-header__nav">
          <ul className="sw-header__links">
            <NavLinks />
          </ul>
        </nav>

        {/* Wide screens: the platform's theme swatches, then the account actions. */}
        <div className="sw-header__end">
          <HomeThemePicker />
          <AuthActions placement="header" className="sw-header__actions" />
        </div>

        <button
          ref={buttonRef}
          type="button"
          className="sw-header__menu-btn"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          aria-controls="sw-menu"
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? "x" : "menu"} size={22} />
        </button>
      </div>

      <div id="sw-menu" className="sw-header__sheet" hidden={!open}>
        <div className="sw-container">
          <nav aria-label="Main">
            <ul className="sw-header__sheet-links">
              <NavLinks firstRef={firstLinkRef} onFollow={() => setOpen(false)} />
            </ul>
          </nav>
          <AuthActions placement="menu" className="sw-header__sheet-actions" onNavigate={() => setOpen(false)} />
          {/* Phones and tablets: the theme row sits at the foot of the menu, as in the platform's own. */}
          <div className="sw-header__sheet-theme">
            <span id="sw-menu-theme">Theme</span>
            <HomeThemePicker labelledBy="sw-menu-theme" />
          </div>
        </div>
      </div>
    </header>
  );
}
