"use client";

/**
 * Shared session/state for My Health Journal routes under /report/results/*.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { useRouter } from "next/navigation";
import {
  loadReportOrganSession,
  restoreReportAnalysisResult,
  type ReportOrganSession
} from "./report-organ-session";
import { saveEntry, warmJournalEntries } from "./journal-store";
import { isSignedInHint } from "./platform-client";
import { sessionFetch } from "./session-fetch";
import { platformApi } from "../components/platform/platform-api";
import type { ElementOrganAnalysis, ReportAnalysisResult } from "./types";
import { isAbnormal } from "../components/report/journal/shared";
import { HjModuleLoader } from "../components/report/journal/HjModuleLoader";

const VEG_KEY = "hj_veg_only";
const PROFILE_CACHE_KEY = "hj_profile_name_v1";

function firstName(full: string | null | undefined, fallback = "Guest"): string {
  const t = full?.trim();
  if (!t) return fallback;
  return t.split(/\s+/)[0] || fallback;
}

/** Avatar glyph — prefer first letter (skip leading digits like "049_Jayesh"). */
export function profileAvatarLetter(name: string): string {
  const m = name.match(/[A-Za-z\u0900-\u097F]/);
  return (m?.[0] || name.trim()[0] || "?").toUpperCase();
}

function cachedProfileName(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const v = localStorage.getItem(PROFILE_CACHE_KEY)?.trim();
    return v || null;
  } catch {
    return null;
  }
}

function rememberProfileName(full: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PROFILE_CACHE_KEY, full.trim());
  } catch {
    /* ignore */
  }
}

/** Call from Settings/Profile when the account name is known — keeps journal sidebar in sync. */
export function syncJournalProfileName(full: string | null | undefined) {
  const t = full?.trim();
  if (!t) return;
  rememberProfileName(t);
}

/**
 * Same identity as Soft Wellness chrome (`user.name` from GET /auth/me).
 * Profile / settings are fallbacks only — settings.name can be a stale demo.
 */
async function resolveProfileNameFromSettings(): Promise<string | null> {
  if (!isSignedInHint()) return null;

  const tryPaths: Array<{ path: string; pick: (d: Record<string, unknown>) => string | null }> = [
    {
      path: "/api/platform/auth/me",
      pick: (d) => {
        const u = d.user as { name?: string } | undefined;
        return u?.name?.trim() || null;
      },
    },
    {
      path: "/api/platform/profile",
      pick: (d) => {
        const p = d.profile as { name?: string } | undefined;
        const u = d.user as { name?: string } | undefined;
        return p?.name?.trim() || u?.name?.trim() || null;
      },
    },
    {
      path: "/api/platform/settings",
      pick: (d) => {
        const s = d.settings as { name?: string } | undefined;
        return s?.name?.trim() || null;
      },
    },
  ];

  for (const { path, pick } of tryPaths) {
    try {
      const res = await sessionFetch(path);
      if (!res.ok) continue;
      const data = (await res.json()) as Record<string, unknown>;
      const name = pick(data);
      if (name) {
        rememberProfileName(name);
        return name;
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

function initialSidebarName(): string {
  const cached = cachedProfileName();
  if (cached) return firstName(cached);
  return "Guest";
}

type HealthJournalContextValue = {
  session: ReportOrganSession;
  result: ReportAnalysisResult;
  analyses: ElementOrganAnalysis[];
  needs: ElementOrganAnalysis[];
  normals: ElementOrganAnalysis[];
  checked: Set<string>;
  onToggle: (key: string) => void;
  profileName: string;
  vegOnly: boolean;
  toggleVeg: () => void;
  analyzedAt: number;
};

const HealthJournalContext = createContext<HealthJournalContextValue | null>(null);

export function HealthJournalProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<ReportOrganSession | null>(null);
  const [result, setResult] = useState<ReportAnalysisResult | null>(null);
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [profileName, setProfileName] = useState(initialSidebarName);
  const [vegOnly, setVegOnly] = useState(false);

  useEffect(() => {
    const s = loadReportOrganSession();
    if (!s?.organReport?.organs?.length) {
      router.replace("/report");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved report from sessionStorage after mount; the server render has none
    setSession(s);
    const restored = restoreReportAnalysisResult(s);
    setResult(restored);
    setProfileName(initialSidebarName());
    // Same account name Soft Wellness shows in the top bar (`/auth/me` → user.name).
    void resolveProfileNameFromSettings().then((full) => {
      if (full) setProfileName(firstName(full));
    });
    // Warm journal list while the shell boots so Journal section opens faster.
    warmJournalEntries();
    try {
      const checks = localStorage.getItem(`hj_checks_${s.analyzedAt}`);
      // Only the ticks the reader made: nothing starts done. The first step of
      // every flagged result used to start ticked in Lifestyle and Lab results.
      setChecked(new Set(checks ? (JSON.parse(checks) as string[]) : []));
    } catch {
      /* ignore */
    }

    try {
      const saved = localStorage.getItem(VEG_KEY);
      if (saved !== null) {
        setVegOnly(saved === "1");
      } else if (isSignedInHint()) {
        void platformApi<{ profile?: { diet?: string | null } }>("/profile")
          .then((d) => {
            if (d?.profile?.diet && /veg/i.test(d.profile.diet) && !/non/i.test(d.profile.diet)) {
              setVegOnly(true);
            }
          })
          .catch(() => undefined);
      }
    } catch {
      /* ignore */
    }

    const markers = (restored.medicalAnalysis ?? []).map((a) => ({
      elementKey: a.elementKey,
      elementName: a.elementName,
      value: a.measuredValue ?? null,
      unit: a.measuredUnit ?? null,
      status: a.status
    }));
    if (markers.length) {
      void saveEntry({
        analyzedAt: s.analyzedAt,
        filename: s.filename ?? null,
        needsCare: (restored.medicalAnalysis ?? []).filter(isAbnormal).length,
        markers
      });
    }

    setReady(true);
  }, [router]);

  const analyses = useMemo(() => result?.medicalAnalysis ?? [], [result]);
  const needs = useMemo(() => analyses.filter(isAbnormal), [analyses]);
  const normals = useMemo(() => analyses.filter((a) => !isAbnormal(a)), [analyses]);

  const onToggle = useCallback(
    (key: string) => {
      setChecked((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        if (session) {
          try {
            localStorage.setItem(`hj_checks_${session.analyzedAt}`, JSON.stringify([...next]));
          } catch {
            /* ignore */
          }
        }
        return next;
      });
    },
    [session]
  );

  const toggleVeg = useCallback(() => {
    setVegOnly((v) => {
      try {
        localStorage.setItem(VEG_KEY, v ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !v;
    });
  }, []);

  if (!ready || !session || !result) {
    return (
      <div className="hj-root hj-loading">
        {/* The journal's own loader (as on a section change): no app brand words. */}
        <HjModuleLoader fill label="Opening your Health Journal" />
      </div>
    );
  }

  const value: HealthJournalContextValue = {
    session,
    result,
    analyses,
    needs,
    normals,
    checked,
    onToggle,
    profileName,
    vegOnly,
    toggleVeg,
    analyzedAt: session.analyzedAt
  };

  return <HealthJournalContext.Provider value={value}>{children}</HealthJournalContext.Provider>;
}

export function useHealthJournal(): HealthJournalContextValue {
  const ctx = useContext(HealthJournalContext);
  if (!ctx) {
    throw new Error("useHealthJournal must be used within HealthJournalProvider");
  }
  return ctx;
}
