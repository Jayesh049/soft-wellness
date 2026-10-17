"use client";

/**
 * The Doctors & Patients theme on the public home page.
 *
 * The page follows the same choice as /platform: the value stored under
 * PT_THEME_STORAGE_KEY ("aa-platform-theme"), one of the three PT_THEMES,
 * Nordic Morning when nothing is stored. Changing it here changes it for the
 * platform too, and a change made in another tab arrives through the
 * storage event.
 *
 * Why not PtThemeProvider: it reads storage in an effect, which is fine behind
 * the platform's sign-in check but would paint this public page in Nordic
 * Morning first. Here the stored value is read during render on the client
 * (useSyncExternalStore), and for the server-rendered HTML a tiny inline
 * script sets data-pt before the page paints.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { RevealScope } from "../../../lib/use-reveal";
import {
  PT_DEFAULT_THEME,
  PT_THEMES,
  PT_THEME_STORAGE_KEY,
  isPtThemeId,
  type PtThemeId,
} from "../../platform/pt/theme";

/* ---- Store: localStorage plus this tab's own choice ---------------------- */

const listeners = new Set<() => void>();
/** The choice made in this tab, kept even when storage is blocked (private mode). */
let chosen: PtThemeId | null = null;

function readTheme(): PtThemeId {
  if (chosen) return chosen;
  try {
    const raw = localStorage.getItem(PT_THEME_STORAGE_KEY);
    if (isPtThemeId(raw)) return raw;
  } catch {
    /* storage blocked: the default */
  }
  return PT_DEFAULT_THEME;
}

function serverTheme(): PtThemeId {
  return PT_DEFAULT_THEME;
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

function onStorage(e: StorageEvent): void {
  if (e.key !== PT_THEME_STORAGE_KEY) return;
  chosen = isPtThemeId(e.newValue) ? e.newValue : null;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function commitTheme(next: PtThemeId): void {
  chosen = next;
  try {
    localStorage.setItem(PT_THEME_STORAGE_KEY, next);
  } catch {
    /* private mode: the choice lasts for this visit */
  }
  notify();
}

/** Switch theme; cross-fades with the View Transitions API, as the platform does (pt-core.css). */
function setTheme(next: PtThemeId): void {
  if (!isPtThemeId(next) || next === readTheme()) return;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || reduce) {
    commitTheme(next);
    return;
  }
  document.documentElement.setAttribute("data-pt-switching", "");
  const vt = doc.startViewTransition(() => flushSync(() => commitTheme(next)));
  void vt.finished.finally(() => document.documentElement.removeAttribute("data-pt-switching"));
}

const noopSubscribe = () => () => undefined;

/** True while rendering on the server and while hydrating; false for later client renders. */
function useServerOrHydrating(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => false,
    () => true
  );
}

/* ---- Root ---------------------------------------------------------------- */

type Ctx = { theme: PtThemeId; setTheme: (t: PtThemeId) => void };

const HomeThemeContext = createContext<Ctx>({ theme: PT_DEFAULT_THEME, setTheme: () => undefined });

/**
 * Runs while the server HTML is parsed, before the first paint: puts the stored
 * theme on its parent (the root) so a Deep Harbor or Sage Journal visitor never
 * sees Nordic Morning first. React leaves the attribute alone while it
 * hydrates (suppressHydrationWarning on the root) and then renders the same value.
 */
const BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(PT_THEME_STORAGE_KEY)});if(t==="harbor"||t==="sage"){document.currentScript.parentNode.setAttribute("data-pt",t);}}catch(e){}})();`;

/**
 * The themed root of the home page: <div class="pt ..." data-pt="...">, so
 * every --pt-* token applies inside. Also arms the scroll reveals inside it.
 */
export function HomeThemeRoot({ className, children }: { className: string; children: ReactNode }) {
  const theme = useSyncExternalStore(subscribe, readTheme, serverTheme);
  // Only the server HTML carries the script: React never creates a script
  // element on the client (it would not run there anyway).
  const withBootScript = useServerOrHydrating();
  const value = useMemo<Ctx>(() => ({ theme, setTheme }), [theme]);

  return (
    <HomeThemeContext.Provider value={value}>
      <RevealScope as="div" className={`pt ${className}`} data-pt={theme} suppressHydrationWarning>
        {withBootScript ? <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} /> : null}
        {children}
      </RevealScope>
    </HomeThemeContext.Provider>
  );
}

/* ---- Picker -------------------------------------------------------------- */

/** The platform's theme swatch (components/platform/pt/PtShell.tsx): ground, accent and a fine ink ring. */
function ThemeSwatch({ id }: { id: PtThemeId }) {
  const meta = PT_THEMES.find((t) => t.id === id) ?? PT_THEMES[0];
  const [bg, ink, accent] = meta.swatches;
  return (
    <svg width={22} height={22} viewBox="0 0 22 22" aria-hidden className="pt-swatch">
      <circle cx="11" cy="11" r="10" fill={bg} />
      <path d="M18.07 3.93 A10 10 0 0 1 3.93 18.07 Z" fill={accent} />
      <circle cx="11" cy="11" r="10" fill="none" stroke={ink} strokeOpacity="0.28" />
    </svg>
  );
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * The platform's swatch picker (same markup and styles: .pt-themeswatches in
 * styles/pt/pt-shell.css, same labels), as a proper radio group: one tab stop,
 * arrow keys move and choose, Home and End jump to the ends.
 */
export function HomeThemePicker({ labelledBy }: { labelledBy?: string }) {
  const { theme, setTheme: choose } = useContext(HomeThemeContext);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const current = PT_THEMES.findIndex((t) => t.id === theme);
      let next = -1;
      if (e.key in STEP) next = (current + STEP[e.key] + PT_THEMES.length) % PT_THEMES.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = PT_THEMES.length - 1;
      if (next < 0) return;
      e.preventDefault();
      choose(PT_THEMES[next].id);
      buttons.current[next]?.focus();
    },
    [theme, choose]
  );

  return (
    <div
      className="pt-themeswatches"
      role="radiogroup"
      aria-label={labelledBy ? undefined : "Theme"}
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
    >
      {PT_THEMES.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            buttons.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={theme === t.id}
          aria-label={t.label}
          title={t.label}
          tabIndex={theme === t.id ? 0 : -1}
          onClick={() => choose(t.id)}
        >
          <ThemeSwatch id={t.id} />
        </button>
      ))}
    </div>
  );
}
