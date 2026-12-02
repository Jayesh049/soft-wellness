"use client";

/**
 * Themes for the signed-in Doctors & Patients area. The Medical Hub keeps its own
 * Still Water / Night Garden pair (lib/theme.tsx); these three only apply under
 * /platform. Each theme has its own layout, so the choice is a layout switch as
 * well as a colour switch.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

export type PtThemeId = "nordic" | "harbor" | "sage";

export type PtThemeMeta = {
  id: PtThemeId;
  label: string;
  /** One short line for the switcher and Settings. */
  hint: string;
  /** One word for tight places (the Deep Harbor rail). */
  short: string;
  dark: boolean;
  /** Three swatches (ground, ink, accent) for the preview chips. */
  swatches: [string, string, string];
};

export const PT_THEMES: PtThemeMeta[] = [
  { id: "nordic", label: "Nordic Morning", short: "Nordic", hint: "Light, quiet and roomy", dark: false, swatches: ["#EEF1F2", "#20262B", "#B8873A"] },
  { id: "harbor", label: "Deep Harbor", short: "Harbor", hint: "Dark, three panes", dark: true, swatches: ["#0F1E2C", "#E8F0F6", "#6EE7C8"] },
  { id: "sage", label: "Sage Journal", short: "Sage", hint: "Warm paper and sage", dark: false, swatches: ["#F3F5F1", "#1F2A24", "#3D5A4A"] },
];

/** Nordic Morning is what a first-time visitor sees. */
export const PT_DEFAULT_THEME: PtThemeId = "nordic";
export const PT_THEME_STORAGE_KEY = "aa-platform-theme";

export function isPtThemeId(v: unknown): v is PtThemeId {
  return v === "nordic" || v === "harbor" || v === "sage";
}

export function ptThemeMeta(id: PtThemeId): PtThemeMeta {
  return PT_THEMES.find((t) => t.id === id) ?? PT_THEMES[0];
}

function readStored(): PtThemeId {
  if (typeof window === "undefined") return PT_DEFAULT_THEME;
  try {
    const raw = localStorage.getItem(PT_THEME_STORAGE_KEY);
    return isPtThemeId(raw) ? raw : PT_DEFAULT_THEME;
  } catch {
    return PT_DEFAULT_THEME;
  }
}

type Ctx = {
  theme: PtThemeId;
  meta: PtThemeMeta;
  /** Switch theme; cross-fades with the View Transitions API when it is available. */
  setTheme: (t: PtThemeId) => void;
};

const PtThemeContext = createContext<Ctx | null>(null);

export function PtThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<PtThemeId>(PT_DEFAULT_THEME);

  // The shell renders only after sign-in is checked, so reading storage in an
  // effect lands before anything themed is on screen.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved theme from localStorage after mount; the server render has no storage
    setThemeState(readStored());
  }, []);

  const setTheme = useCallback((next: PtThemeId) => {
    if (!isPtThemeId(next)) return;
    const commit = () => {
      flushSync(() => setThemeState(next));
      try {
        localStorage.setItem(PT_THEME_STORAGE_KEY, next);
      } catch {
        /* private mode: the choice lasts for this visit */
      }
    };
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || reduce) {
      commit();
      return;
    }
    document.documentElement.setAttribute("data-pt-switching", "");
    const vt = doc.startViewTransition(commit);
    void vt.finished.finally(() => document.documentElement.removeAttribute("data-pt-switching"));
  }, []);

  const value = useMemo<Ctx>(() => ({ theme, meta: ptThemeMeta(theme), setTheme }), [theme, setTheme]);
  return <PtThemeContext.Provider value={value}>{children}</PtThemeContext.Provider>;
}

export function usePtTheme(): Ctx {
  const ctx = useContext(PtThemeContext);
  if (!ctx) {
    // Outside the provider (tests, storybook-style renders): behave as the default theme.
    return { theme: PT_DEFAULT_THEME, meta: ptThemeMeta(PT_DEFAULT_THEME), setTheme: () => undefined };
  }
  return ctx;
}
