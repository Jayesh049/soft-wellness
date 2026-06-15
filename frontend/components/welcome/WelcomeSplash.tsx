"use client";

import { useEffect, useState } from "react";
import { WELCOME_IMAGE } from "../ui/Loader";

const SEEN_KEY = "aa-welcome-seen";

/**
 * Full-screen Dr. Jungle welcome splash, shown once per browser session.
 * Themed via tokens (the backdrop uses the active theme's --hero-bg), with a
 * graceful emoji fallback when the illustration isn't present.
 */
export function WelcomeSplash() {
  const [show, setShow] = useState(false);
  const [closing, setClosing] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    try {
      if (!sessionStorage.getItem(SEEN_KEY)) setShow(true);
    } catch {
      /* private mode — just skip the splash */
    }
  }, []);

  function dismiss() {
    setClosing(true);
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* ignore */
    }
    window.setTimeout(() => setShow(false), 400);
  }

  if (!show) return null;

  return (
    <div className={`dr-welcome${closing ? " closing" : ""}`} role="dialog" aria-modal="true" aria-label="Welcome">
      <div className="dr-welcome-card">
        {broken ? (
          <div className="dr-welcome-art dr-welcome-art-fallback" aria-hidden>
            🌿🩺
          </div>
        ) : (
          <img
            className="dr-welcome-art"
            src={WELCOME_IMAGE}
            alt="Dr. Jungle examining a child in a calm jungle clinic"
            onError={() => setBroken(true)}
          />
        )}
        <div className="dr-welcome-body">
          <div className="dr-welcome-kick">Welcome to</div>
          <div className="dr-welcome-title">Dr. Jungle · Medical Hub</div>
          <div className="dr-welcome-tag">
            Be Healthy · Be Happy · <b>Nature Heals</b>
          </div>
          <p className="dr-welcome-sub">
            Calm, accurate medical intelligence — analyze reports against real reference ranges,
            screen 20 disease pipelines, and follow nature-first care.
          </p>
          <button type="button" className="dr-welcome-btn" onClick={dismiss}>
            Enter the hub →
          </button>
          <button type="button" className="dr-welcome-skip" onClick={dismiss}>
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}
