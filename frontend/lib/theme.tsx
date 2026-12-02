"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { flushSync } from "react-dom";

export type ThemeId = "dark" | "light";

export type ThemeMeta = {
  id: ThemeId;
  label: string;
  dark: boolean;
  /** accent swatch (used for the toggle dot + Razorpay checkout theme) */
  swatch: string;
  /** Tabler icon name for the mode */
  glyph: string;
};

const ACCENT = "#5e6ad2";

export const THEMES: ThemeMeta[] = [
  { id: "dark", label: "Night Garden", dark: true, swatch: ACCENT, glyph: "ti-moon" },
  { id: "light", label: "Still Water", dark: false, swatch: ACCENT, glyph: "ti-sun" }
];

/** Still Water (light) is what a first-time visitor sees; Night Garden (dark) is one toggle away. */
const DEFAULT_THEME: ThemeId = "light";
const STORAGE_KEY = "aa-theme";

/** Map any stored value (incl. legacy palette ids) onto the two modes. */
function normalizeThemeId(raw: string | null | undefined): ThemeId {
  const dark = new Set(["dark", "lab", "moonlit", "interactive"]);
  return raw && dark.has(raw) ? "dark" : "light";
}

export function themeMeta(id: ThemeId): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

type ThemeContextValue = {
  theme: ThemeId;
  meta: ThemeMeta;
  themes: ThemeMeta[];
  isDark: boolean;
  setTheme: (t: ThemeId) => void;
  /** Optional origin (viewport px) for the circular reveal between the two themes. */
  toggleTheme: (origin?: { x: number; y: number }) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyTheme(theme: ThemeId) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* private mode */
  }
}

function readStoredTheme(): ThemeId {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    return normalizeThemeId(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(DEFAULT_THEME);

  useEffect(() => {
    const stored = readStoredTheme();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved theme from localStorage after mount; the server render has no storage
    setThemeState(stored);
    applyTheme(stored);
  }, []);

  const setTheme = useCallback((t: ThemeId) => {
    setThemeState(t);
    applyTheme(t);
  }, []);

  const toggleTheme = useCallback((origin?: { x: number; y: number }) => {
    const root = document.documentElement;
    const next: ThemeId = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    const commit = () => {
      flushSync(() => setThemeState(next));
      applyTheme(next);
    };
    // The two themes have different layouts, so the switch is staged as one
    // circular reveal from the toggle (View Transitions) instead of a jump.
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || reduce) {
      commit();
      return;
    }
    const x = typeof origin?.x === "number" ? origin.x : window.innerWidth - 72;
    const y = typeof origin?.y === "number" ? origin.y : 32;
    const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    root.style.setProperty("--ds-vt-x", `${x}px`);
    root.style.setProperty("--ds-vt-y", `${y}px`);
    root.style.setProperty("--ds-vt-r", `${Math.ceil(r)}px`);
    root.setAttribute("data-theme-switch", next);
    const vt = doc.startViewTransition(commit);
    void vt.finished.finally(() => root.removeAttribute("data-theme-switch"));
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    const meta = themeMeta(theme);
    return { theme, meta, themes: THEMES, isDark: meta.dark, setTheme, toggleTheme };
  }, [theme, setTheme, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}

/**
 * ThemeSwitcher — a compact dark/light toggle (sun/moon). Replaces the old
 * multi-theme popover.
 */
export function ThemeSwitcher() {
  const { theme, isDark, toggleTheme } = useTheme();
  const nextLabel = isDark ? "light" : "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={() => toggleTheme()}
      title={`Switch to ${nextLabel} mode`}
      aria-label={`Switch to ${nextLabel} mode`}
    >
      <i className={`ti ${isDark ? "ti-moon" : "ti-sun-high"}`} aria-hidden />
      <span className="theme-toggle-label">{theme === "dark" ? "Dark" : "Light"}</span>
    </button>
  );
}

/** Back-compat alias. */
export function ThemeToggle() {
  return <ThemeSwitcher />;
}
