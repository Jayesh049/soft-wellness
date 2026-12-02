"use client";

/**
 * Willow — the app-wide loader.
 *
 * A leaf drifts down onto still water, touches it with a small splash, and the
 * ripples settle into clean concentric rings that keep breathing until the work
 * behind the loader is done.
 *
 * The scene is pure CSS animation (styles/calm-loader.css), so it plays from the
 * first server-rendered paint, before any JavaScript has loaded. Every animation
 * delay is offset by `--wl-t`, which places the element on one shared timeline:
 *
 *   0 … INTRO_MS   the fall, touch, ripples and rings forming (the app's opening only)
 *   ≥ INTRO_MS     the breathing loop (every later loader, and every in-panel one, starts here)
 *
 * When one loader hands over to another (sign-in check → platform boot) the new
 * one joins the running timeline, so the scene never restarts mid-fall. Overlays
 * fade out over the page instead of vanishing.
 *
 * Modes:
 * - default: in-page block
 * - overlay: full screen (portaled to document.body)
 * - compact: smaller, transparent, for panels
 */
import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

const BRAND = "Willow";
const DEFAULT_TAGLINE = "settle";

/** Length of the opening scene. Keep in sync with --wl-intro in styles/calm-loader.css. */
const INTRO_MS = 2100;
/** The opening scene only plays on a full-screen loader that appears while the app is opening. */
const OPENING_WINDOW_MS = 5000;
/** A loader that mounts this soon after the previous one left continues its timeline. */
const HANDOFF_MS = 450;
/** sessionStorage flag: the opening scene already played in this tab. Also read by the head script in app/layout.tsx. */
const INTRO_SEEN_KEY = "aa-wl-intro";
const PLATFORM_THEME_KEY = "aa-platform-theme";
/** Set by lib/session-fetch.ts while a platform session is believed valid. */
const SIGNED_IN_HINT_KEY = "platform_signed_in";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const noopSubscribe = () => () => {};

/* ---------------------------------------------------------------------------
   Shared timeline (client-only module state)
   ------------------------------------------------------------------------- */

/** performance.now() at timeline position 0. */
let timelineStart: number | null = null;
/** Whether an overlay set the running timeline (panels never play the opening). */
let timelineByOverlay = false;
/** Mounted loaders, and how many of them are overlays. */
let liveLoaders = 0;
let liveOverlays = 0;
/** Last time a loader node appeared or a loader unmounted. */
let lastActive = Number.NEGATIVE_INFINITY;
/** When the last overlay unmounted. */
let overlayGoneAt = Number.NEGATIVE_INFINITY;
/** A successor overlay this soon simply replaces the fading copy; later ones cross-fade in. */
const SEAMLESS_MS = 120;
let introPlayed = false;
/** Last status line shown, so a hand-over with the same words does not blink. */
let lastStatus: string | null = null;
/** DOM nodes already placed on the timeline (StrictMode re-attaches refs). */
const placed = new WeakSet<Element>();

function clock(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** A loader is on screen, or one left (or appeared) a moment ago. */
function timelineRunning(at: number): boolean {
  return timelineStart !== null && (liveLoaders > 0 || at - lastActive <= HANDOFF_MS);
}

function introSeen(): boolean {
  if (introPlayed) return true;
  try {
    return sessionStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markIntroPlayed(): void {
  introPlayed = true;
  try {
    sessionStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    /* private mode: once per page instead of once per tab */
  }
}

/** Timeline position (ms) for a node that starts animating now. Starts a new timeline if none is on screen. */
function joinTimeline(at: number, overlay: boolean): { position: number; fresh: boolean } {
  if (timelineRunning(at)) return { position: at - (timelineStart as number), fresh: false };
  const playIntro = overlay && !introSeen() && at < OPENING_WINDOW_MS;
  if (playIntro) markIntroPlayed();
  const position = playIntro ? 0 : INTRO_MS;
  timelineStart = at - position;
  timelineByOverlay = overlay;
  return { position, fresh: true };
}

function cssTimeMs(value: string): number {
  const v = value.trim();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  if (v.endsWith("ms")) return n;
  if (v.endsWith("s")) return n * 1000;
  return n;
}

/**
 * A server-rendered loader has been animating since first paint. Read how far it
 * got so any loader that takes over continues from the same moment.
 */
function adoptServerNode(el: HTMLElement, at: number, overlay: boolean): void {
  // A server-painted overlay outranks a panel loader adopted just before it.
  if (timelineRunning(at) && (timelineByOverlay || !overlay)) return;
  let elapsed = 0;
  try {
    for (const a of el.getAnimations({ subtree: true })) {
      const t = a.currentTime;
      if (typeof t === "number" && t > elapsed) elapsed = t;
    }
  } catch {
    /* engines without getAnimations: treat it as just painted */
  }
  // --wl-t itself computes to unresolved text ("calc(2.1s * -1)"); the plane's
  // animation-delay is exactly var(--wl-t), resolved to a time.
  const plane = el.querySelector(".wl-plane");
  const offset = plane ? cssTimeMs(getComputedStyle(plane).animationDelay.split(",")[0]) : 0;
  timelineStart = at - (elapsed - offset);
  timelineByOverlay = overlay;
  if (overlay && offset === 0) markIntroPlayed();
}

/**
 * Night water for the dark themes: Night Garden (Medical Hub, html[data-theme])
 * and Deep Harbor (Doctors & Patients, stored per browser). "/" only redirects,
 * so it follows the area it is about to open. Mirrors the head script in app/layout.tsx.
 */
function syncNightMode(): void {
  try {
    const root = document.documentElement;
    const path = window.location.pathname;
    const platform =
      path === "/platform" ||
      path.startsWith("/platform/") ||
      (path === "/" && localStorage.getItem(SIGNED_IN_HINT_KEY) === "1");
    const harbor = platform && localStorage.getItem(PLATFORM_THEME_KEY) === "harbor";
    const night = platform ? harbor : root.getAttribute("data-theme") === "dark";
    root.classList.toggle("wl-night", night);
    root.classList.toggle("wl-harbor", harbor);
  } catch {
    /* storage blocked: keep whatever the head script decided */
  }
}

function clearLeavingOverlays(): void {
  document.querySelectorAll(".calm-loader--leaving").forEach((n) => n.remove());
}

/** Fade an unmounted overlay out over the page instead of cutting to it. */
function fadeOutOverlay(el: HTMLElement, instanceAlive: RefObject<boolean>): void {
  if (instanceAlive.current || el.isConnected || liveOverlays > 0) return;
  if (typeof document === "undefined" || !document.body) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.classList.add("calm-loader--leaving");
  ghost.removeAttribute("role");
  ghost.removeAttribute("aria-live");
  ghost.removeAttribute("aria-label");
  ghost.removeAttribute("data-wl-enter");
  ghost.setAttribute("aria-hidden", "true");
  ghost.setAttribute("inert", "");
  if (timelineStart !== null) {
    ghost.style.setProperty("--wl-t", `${-Math.round(clock() - timelineStart)}ms`);
  }
  document.body.appendChild(ghost);
  const remove = () => ghost.remove();
  ghost.addEventListener("animationend", (e) => {
    if (e.target === ghost) remove();
  });
  window.setTimeout(remove, 800);
}

/* ---------------------------------------------------------------------------
   Scene
   ------------------------------------------------------------------------- */

const LEAF_BODY =
  "M0 -33C9.5 -25 14 -12.5 13 0C12 11 7 19.5 0.4 25.5C-6.4 19.6 -11.6 11 -12.4 0C-13.4 -12.5 -9 -25 0 -33Z";
const LEAF_SHEEN = "M0 -31C-8 -23.5 -11.6 -12 -10.8 0C-10.1 9.6 -5.8 17.4 0.2 23C0.9 10 0.9 -12 0 -31Z";
const LEAF_RIB = "M0 -30C1.1 -16 1.3 -2 0.5 12C0.3 16.5 0.3 20.5 0.4 24.5";
const LEAF_STEM = "M0.4 24C0.9 28.5 1.9 33 3.6 37";
const LEAF_VEINS = [
  "M0.9 -20C3.8 -21.7 6.4 -23.5 8.3 -25.6",
  "M1.2 -10C4.8 -12 8.2 -14.3 10.9 -17.2",
  "M1.2 0C5 -2 8.8 -4.6 11.8 -7.8",
  "M0.9 10C4.3 8.2 7.6 5.8 10.4 2.6",
  "M0.8 -15C-2.4 -16.8 -5 -18.8 -7.2 -21.3",
  "M1 -5C-2.8 -7 -6.4 -9.4 -9.8 -12.6",
  "M1 5C-2.6 3 -6.2 0.4 -9.6 -2.8",
  "M0.6 15C-2.2 13.4 -4.8 11.3 -7.4 8.6",
];

function Leaf({ uid, detail }: { uid: string; detail: boolean }) {
  return (
    <div className="wl-leaf">
      <div className="wl-leaf__flat">
        <div className="wl-leaf__sway">
          <div className="wl-leaf__bob">
            <svg className="wl-leaf__svg" viewBox="-40 -40 80 80" focusable="false">
              <path className="wl-leaf__stem" d={LEAF_STEM} />
              <path className="wl-leaf__body" d={LEAF_BODY} fill={`url(#${uid}-leaf)`} />
              {detail ? (
                <>
                  <path className="wl-leaf__sheen" d={LEAF_SHEEN} fill={`url(#${uid}-sheen)`} />
                  <path className="wl-leaf__rib" d={LEAF_RIB} />
                  <g className="wl-leaf__veins">
                    {LEAF_VEINS.map((d) => (
                      <path key={d} d={d} />
                    ))}
                  </g>
                </>
              ) : null}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

function WillowScene({ uid }: { uid: string }) {
  return (
    <div className="wl-stage" aria-hidden="true">
      <svg className="wl-defs" width="0" height="0" focusable="false">
        <defs>
          <linearGradient id={`${uid}-leaf`} x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0" className="wl-stop-a" />
            <stop offset="0.55" className="wl-stop-b" />
            <stop offset="1" className="wl-stop-c" />
          </linearGradient>
          <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.4" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>

      {/* The water: tilted while the leaf falls, then seen from above once it settles. */}
      <div className="wl-plane">
        <span className="wl-pool" />
        <span className="wl-shadow" />
        <span className="wl-ripple wl-ripple--1" />
        <span className="wl-ripple wl-ripple--2" />
        <span className="wl-ripple wl-ripple--3" />
        <span className="wl-ring wl-ring--1" />
        <span className="wl-ring wl-ring--2" />
        <span className="wl-ring wl-ring--3" />
        <span className="wl-ring wl-ring--4" />
        <span className="wl-wave wl-wave--1" />
        <span className="wl-wave wl-wave--2" />
        <span className="wl-spark wl-spark--1" />
        <span className="wl-spark wl-spark--2" />
        <span className="wl-spark wl-spark--3" />
        <span className="wl-spark wl-spark--4" />
      </div>

      {/* Reflection: the same leaf mirrored in the surface, visible just before touch. */}
      <div className="wl-refl">
        <Leaf uid={uid} detail={false} />
      </div>

      <div className="wl-splash">
        <span className="wl-flash" />
        <span className="wl-drop wl-drop--1" />
        <span className="wl-drop wl-drop--2" />
        <span className="wl-drop wl-drop--3" />
        <span className="wl-drop wl-drop--4" />
        <span className="wl-drop wl-drop--5" />
        <span className="wl-drop wl-drop--6" />
      </div>

      <Leaf uid={uid} detail />
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Loader
   ------------------------------------------------------------------------- */

function isGenericLabel(value: string) {
  const v = value.trim().toLowerCase();
  return (
    !v ||
    v === "loading…" ||
    v === "loading..." ||
    v === "loading" ||
    v === "working…" ||
    v === "working..." ||
    v === BRAND.toLowerCase()
  );
}

function isBrandTagline(value: string) {
  const v = value.trim().toLowerCase();
  return v === DEFAULT_TAGLINE || v === "soft wellness";
}

export type CalmLoaderProps = {
  /** Accessible status + optional quiet status line under the tagline. */
  label?: string;
  /** Shown as the status line when `label` is generic ("Loading…"); "settle" is ignored. */
  sub?: string;
  overlay?: boolean;
  compact?: boolean;
};

export function CalmLoader({
  label = "Loading…",
  sub,
  overlay = false,
  compact = false,
}: CalmLoaderProps) {
  // false while rendering on the server and during hydration, true afterwards.
  const onClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [serverRendered] = useState(() => !onClient);

  const uid = `wl${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const status = !isGenericLabel(label)
    ? label.trim()
    : sub && !isBrandTagline(sub)
      ? sub.trim()
      : null;

  // A loader taking over from another with the same words keeps them still.
  const [steadyStatus] = useState(() =>
    onClient && status !== null && status === lastStatus && timelineRunning(clock()) ? status : null
  );

  const nodeRef = useRef<HTMLDivElement | null>(null);
  const alive = useRef(false);
  const overlayRef = useRef(overlay);
  // eslint-disable-next-line react-hooks/refs -- attach (a callback ref) reads this during commit, before any layout effect of this component could update it
  overlayRef.current = overlay;
  const adopted = useRef(false);

  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return;
      nodeRef.current = el;
      if (placed.has(el)) return;
      placed.add(el);
      const at = clock();
      if (serverRendered && !adopted.current) {
        // The hydrated server node: it is already playing, never re-time it.
        adopted.current = true;
        adoptServerNode(el, at, overlayRef.current);
        lastActive = at;
        return;
      }
      const { position, fresh } = joinTimeline(at, overlayRef.current);
      lastActive = at;
      el.style.setProperty("--wl-t", `${-Math.round(position)}ms`);
      if (fresh) {
        syncNightMode();
        el.setAttribute("data-wl-enter", "");
      } else if (overlayRef.current && liveOverlays === 0) {
        // Taking over from an overlay that just left: same moment of the scene.
        if (at - overlayGoneAt <= SEAMLESS_MS) clearLeavingOverlays();
        else el.setAttribute("data-wl-enter", "");
      }
    },
    [serverRendered]
  );

  useIsoLayoutEffect(() => {
    const countedOverlay = overlayRef.current;
    alive.current = true;
    liveLoaders += 1;
    if (countedOverlay) liveOverlays += 1;
    return () => {
      alive.current = false;
      liveLoaders = Math.max(0, liveLoaders - 1);
      if (countedOverlay) liveOverlays = Math.max(0, liveOverlays - 1);
      lastActive = clock();
      if (countedOverlay) overlayGoneAt = lastActive;
      const el = nodeRef.current;
      if (countedOverlay && el) {
        // After the commit: skip if this was a StrictMode re-run or another overlay took over.
        queueMicrotask(() => fadeOutOverlay(el, alive));
      }
    };
  }, []);

  useIsoLayoutEffect(() => {
    if (status) lastStatus = status;
  }, [status]);

  const node = (
    <div
      ref={attach}
      className={`calm-loader${overlay ? " calm-loader--overlay" : ""}${compact ? " calm-loader--compact" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <WillowScene uid={uid} />
      <div className="calm-loader__wordmark">
        <div className="calm-loader__name">{BRAND}</div>
        <div className="calm-loader__tagline">{DEFAULT_TAGLINE}</div>
        {/* Always present (empty when there is nothing to say) so a hand-over never shifts the scene. */}
        <div
          key={status ?? ""}
          className={`calm-loader__status${status && status === steadyStatus ? " is-steady" : ""}`}
          aria-hidden={status ? undefined : true}
        >
          {status}
        </div>
      </div>
    </div>
  );

  if (overlay && onClient && typeof document !== "undefined") {
    return createPortal(node, document.body);
  }

  return node;
}

/** Compact inline Willow — a small leaf on two ripples, for buttons and list rows. */
export function CalmInlineLoader({ label }: { label?: string }) {
  return (
    <span className="calm-inline" role="status" aria-live="polite" aria-label={label || "Loading"}>
      <span className="calm-inline__ripples" aria-hidden>
        <span className="calm-inline__ripple" />
        <span className="calm-inline__ripple" />
        <svg className="calm-inline__leaf" viewBox="-16 -36 32 76" focusable="false">
          <path d={LEAF_BODY} />
          <path className="calm-inline__rib" d={LEAF_RIB} />
        </svg>
      </span>
      {label ? <span>{label}</span> : null}
    </span>
  );
}
