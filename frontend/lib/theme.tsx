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
  { id: "dark", label: "Dark", dark: true, swatch: ACCENT, glyph: "ti-moon" },
  { id: "light", label: "Light", dark: false, swatch: ACCENT, glyph: "ti-sun" }
];

/** Light is the primary expression of the product; dark mirrors it. */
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
  toggleTheme: () => void;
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
    setThemeState(stored);
    applyTheme(stored);
  }, []);

  const setTheme = useCallback((t: ThemeId) => {
    setThemeState(t);
    applyTheme(t);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeId = prev === "dark" ? "light" : "dark";
      applyTheme(next);
      return next;
    });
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
      onClick={toggleTheme}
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
