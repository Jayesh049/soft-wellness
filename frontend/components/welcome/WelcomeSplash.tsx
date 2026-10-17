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
 * over the hero and add a second h1). It still shows once per session on the
 * Medical Hub routes.
 */
export function WelcomeSplash() {
  const pathname = usePathname() ?? "";
  const onAuth = AUTH_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const skip = onAuth || pathname === "/";
  const [show, setShow] = useState(false);
  const [closing, setClosing] = useState(false);
  const [broken, setBroken] = useState(false);
  const ctaRef = useRef<HTMLButtonElement>(null);
  useScrollLock(show && !closing && !skip);

  useEffect(() => {
    if (skip) {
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
      if (e.key === "Escape") dismiss();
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
      <div className="ds-welcome" data-closing={closing ? "true" : undefined} role="dialog" aria-modal="true" aria-labelledby="ds-welcome-title">
        <div className="ds-welcome__card">
          <div className="ds-welcome__art" aria-hidden={broken || undefined}>
            {broken ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/ds/organs/glow/heart.webp" alt="" className="ds-welcome__organ" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={WELCOME_IMAGE} alt="A doctor examining a child in a calm clinic" onError={() => setBroken(true)} />
            )}
          </div>
          <div className="ds-welcome__body">
            <span className="ds-welcome__mark" aria-hidden>
              <BrandGlyph size={22} />
            </span>
            <div className="ds-welcome__kick">Welcome to</div>
            <h1 id="ds-welcome-title" className="ds-welcome__title">
              Agents Assemble
            </h1>
            <div className="ds-welcome__tag">Medical intelligence · for education</div>
            <p className="ds-welcome__sub">
              Calm, accurate medical intelligence — analyze reports against real reference ranges, screen disease pipelines,
              and follow nature-first care.
            </p>
            <ul className="ds-welcome__points">
              <li>
                <Icon name="scan-line" size={15} /> Imaging, clinical and signal models that show only what was measured
              </li>
              <li>
                <Icon name="file-search" size={15} /> Lab reports mapped organ by organ
              </li>
              <li>
                <Icon name="shield-check" size={15} /> Educational support — never a diagnosis
              </li>
            </ul>
            <div className="ds-welcome__actions">
              <button ref={ctaRef} type="button" className="ds-btn ds-btn--primary ds-btn--lg" onClick={dismiss}>
                <span className="ds-btn__label">
                  Enter the workspace <Icon name="arrow-right" size={18} />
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
