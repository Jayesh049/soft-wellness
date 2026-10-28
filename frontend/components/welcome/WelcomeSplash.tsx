"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { WELCOME_IMAGE } from "../ui/Loader";
import { BrandGlyph } from "../ds/BrandMark";
import { Icon } from "../ds/icons";
import { useScrollLock } from "../ds/hooks";

const SEEN_KEY = "aa-welcome-seen";
const AUTH_PATHS = ["/login", "/signup", "/verify-2fa"];

/**
 * Welcome splash, shown once per browser session (same key and behaviour as before).
 * Uses the illustration in /public/welcome when present, luminous organ art otherwise.
 * Skipped on sign-in routes so it cannot cover the login form, and on the
 * public home page "/", which is the welcome itself (a modal there would sit
 * over the hero). It still shows once per session on the Medical Hub and
 * report routes; its title is an h2, so the page keeps its one h1.
 */
export function WelcomeSplash() {
  const pathname = usePathname() ?? "";
  const onAuth = AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const skip = onAuth || pathname === "/";
  const [show, setShow] = useState(false);
  const [closing, setClosing] = useState(false);
  const [broken, setBroken] = useState(false);
  const ctaRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useScrollLock(show && !closing && !skip);

  useEffect(() => {
    if (skip) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hides the splash on routes that skip it; elsewhere this effect reads sessionStorage after mount
      setShow(false);
      return;
    }
    try {
      if (!sessionStorage.getItem(SEEN_KEY)) setShow(true);
    } catch {
      /* private mode — just skip the splash */
    }
  }, [skip]);

  useEffect(() => {
    if (!show) return;
    const t = window.setTimeout(() => ctaRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        dismiss();
        return;
      }
      // aria-modal: Tab and Shift+Tab stay on the dialog's buttons, never the page behind it.
      if (e.key !== "Tab" || !dialogRef.current) return;
      const buttons = Array.from(dialogRef.current.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"));
      if (!buttons.length) return;
      const first = buttons[0]!;
      const last = buttons[buttons.length - 1]!;
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  function dismiss() {
    setClosing(true);
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* ignore */
    }
    window.setTimeout(() => setShow(false), 380);
  }

  if (!show) return null;

  return (
    <div className="ds-portal">
      <div
        ref={dialogRef}
        className="ds-welcome"
        data-closing={closing ? "true" : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ds-welcome-title"
      >
        <div className="ds-welcome__card">
          <div className="ds-welcome__art" aria-hidden={broken || undefined}>
            {broken ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/ds/organs/glow/heart.webp" alt="" className="ds-welcome__organ" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={WELCOME_IMAGE} alt="A doctor listening to a child's heartbeat outdoors" onError={() => setBroken(true)} />
            )}
          </div>
          <div className="ds-welcome__body">
            <span className="ds-welcome__mark" aria-hidden>
              <BrandGlyph size={22} />
            </span>
            <div className="ds-welcome__kick">Welcome to</div>
            {/* An h2, not an h1: the page under the dialog keeps the only h1. The dialog is labelled by this title. */}
            <h2 id="ds-welcome-title" className="ds-welcome__title">
              Agents Assemble
            </h2>
            <div className="ds-welcome__tag">Health information · for education</div>
            <p className="ds-welcome__sub">
              Read your lab report against published reference ranges, learn about common health conditions, and find
              gentle, nature-first care ideas.
            </p>
            <ul className="ds-welcome__points">
              <li>
                <Icon name="scan-line" size={15} /> Health checks for scans, ECGs and health details, showing only what was measured
              </li>
              <li>
                <Icon name="file-search" size={15} /> Your lab report explained organ by organ
              </li>
              <li>
                <Icon name="shield-check" size={15} /> Educational support, never a diagnosis
              </li>
            </ul>
            <div className="ds-welcome__actions">
              <button ref={ctaRef} type="button" className="ds-btn ds-btn--primary ds-btn--lg" onClick={dismiss}>
                <span className="ds-btn__label">
                  Continue <Icon name="arrow-right" size={18} />
                </span>
              </button>
              <button type="button" className="ds-btn ds-btn--ghost" onClick={dismiss}>
                <span className="ds-btn__label">Skip</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
