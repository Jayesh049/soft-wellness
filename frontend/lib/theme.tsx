"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";

export type ThemeId = "green" | "dawn" | "mist" | "canopy" | "moonlit";

export type ThemeMeta = {
  id: ThemeId;
  label: string;
  sanskrit: string;
  blurb: string;
  dark: boolean;
  /** primary swatch */
  swatch: string;
  /** accent swatch */
  swatch2: string;
  /** brand glyph for this mood */
  glyph: string;
};

/** 5 calm Dr. Jungle directions — palettes mirror styles/themes.css. */
export const THEMES: ThemeMeta[] = [
  { id: "green", label: "Healing Green", sanskrit: "पर्ण", blurb: "Fresh forest sage — the clinical default.", dark: false, swatch: "#3d8c61", swatch2: "#c69a3c", glyph: "🌿" },
  { id: "dawn", label: "Pastel Dawn", sanskrit: "भोर", blurb: "Warm terracotta & rose, storybook calm.", dark: false, swatch: "#d97a52", swatch2: "#e0879f", glyph: "🌅" },
  { id: "mist", label: "Misty Teal", sanskrit: "धुंध", blurb: "Airy zen teal, generous whitespace.", dark: false, swatch: "#369a8c", swatch2: "#5fc4a8", glyph: "💧" },
  { id: "canopy", label: "Canopy", sanskrit: "वन", blurb: "Deep forest, amber sun, serif headings.", dark: false, swatch: "#2f6b4b", swatch2: "#cf9a3a", glyph: "🌳" },
  { id: "moonlit", label: "Moonlit Calm", sanskrit: "चाँदनी", blurb: "Indigo & lavender, soothing night mode.", dark: true, swatch: "#8b7fe0", swatch2: "#ffd98a", glyph: "🌙" }
];

const THEME_IDS = THEMES.map((t) => t.id);
const DEFAULT_THEME: ThemeId = "green";
const STORAGE_KEY = "aa-theme";

/** Legacy stored values from the old binary toggle map onto the new set. */
function normalizeThemeId(raw: string | null | undefined): ThemeId | null {
  if (!raw) return null;
  if (raw === "dark") return "moonlit";
  if (raw === "light") return "green";
  return (THEME_IDS as string[]).includes(raw) ? (raw as ThemeId) : null;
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
  /** cycles through the registry (kept for legacy callers) */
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
    return normalizeThemeId(localStorage.getItem(STORAGE_KEY)) ?? DEFAULT_THEME;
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
      const idx = THEME_IDS.indexOf(prev);
      const next = THEME_IDS[(idx + 1) % THEME_IDS.length];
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

/** Two-color swatch dot used in the switcher. */
function Swatch({ meta, size = 18 }: { meta: ThemeMeta; size?: number }) {
  return (
    <span
      className="theme-swatch"
      aria-hidden
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${meta.swatch} 0 55%, ${meta.swatch2} 55% 100%)`
      }}
    />
  );
}

/**
 * ThemeSwitcher — pill button that opens a radiogroup popover listing all 5
 * Dr. Jungle themes with two-color swatches. Keyboard + click-outside aware.
 */
export function ThemeSwitcher() {
  const { theme, meta, themes, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="theme-switcher" ref={rootRef}>
      <button
        type="button"
        className="theme-switcher-btn"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title="Switch theme"
      >
        <Swatch meta={meta} />
        <span className="theme-switcher-name">{meta.label}</span>
        <span className="theme-switcher-caret" aria-hidden>
          ▾
        </span>
      </button>

      {open && (
        <div className="theme-menu" role="radiogroup" aria-label="Theme">
          <div className="theme-menu-head">Choose a calm direction</div>
          {themes.map((t) => {
            const active = t.id === theme;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`theme-opt${active ? " on" : ""}`}
                onClick={() => {
                  setTheme(t.id);
                  setOpen(false);
                }}
              >
                <Swatch meta={t} size={22} />
                <span className="theme-opt-tx">
                  <span className="theme-opt-name">
                    {t.label}
                    <em className="theme-opt-sanskrit">{t.sanskrit}</em>
                  </span>
                  <span className="theme-opt-blurb">{t.blurb}</span>
                </span>
                {active && (
                  <span className="theme-opt-check" aria-hidden>
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Back-compat alias. Older callers imported `ThemeToggle`; it now opens the
 * full 5-theme switcher.
 */
export function ThemeToggle() {
  return <ThemeSwitcher />;
}
