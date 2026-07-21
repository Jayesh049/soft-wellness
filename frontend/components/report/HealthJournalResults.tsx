"use client";

/**
 * My Health Journal — shell for /report/results. Loads the analyzed-report
 * session, detects the patient's diet (Platform profile → veg-only default),
 * auto-saves a journal entry, and switches between the nine sections.
 * The section bodies live in ./journal/*.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  loadReportOrganSession,
  restoreReportAnalysisResult,
  type ReportOrganSession
} from "../../lib/report-organ-session";
import { saveEntry } from "../../lib/journal-store";
import { getPlatformToken } from "../../lib/platform-client";
import { platformApi } from "../platform/platform-api";
import type { ReportAnalysisResult } from "../../lib/types";
import { InlineLoader } from "../ui/Loader";
import { isAbnormal, LeafMark, MarkerCard, type NavId } from "./journal/shared";
import { OverviewView } from "./journal/OverviewView";
import { EvidenceView } from "./journal/EvidenceView";
import { JournalView } from "./journal/JournalView";
import { NutritionView } from "./journal/NutritionView";
import { LifestyleView } from "./journal/LifestyleView";
import { TrendsView } from "./journal/TrendsView";
import { NotesView } from "./journal/NotesView";
import { RemindersView } from "./journal/RemindersView";
import { ResourcesView } from "./journal/ResourcesView";
import { ReferenceRangesView } from "./journal/ReferenceRangesView";

type TabId = "needs" | "normal" | "all";

const NAV: { id: NavId; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "ti-layout-dashboard" },
  { id: "labs", label: "Lab Results", icon: "ti-flask" },
  { id: "evidence", label: "Evidence", icon: "ti-zoom-check" },
  { id: "journal", label: "Journal", icon: "ti-book" },
  { id: "nutrition", label: "Nutrition", icon: "ti-salad" },
  { id: "lifestyle", label: "Lifestyle", icon: "ti-walk" },
  { id: "trends", label: "Trends", icon: "ti-chart-line" },
  { id: "notes", label: "Notes", icon: "ti-notes" },
  { id: "reminders", label: "Reminders", icon: "ti-bell" },
  { id: "reference", label: "Reference Ranges", icon: "ti-ruler-2" },
  { id: "resources", label: "Resources", icon: "ti-books" }
];

const HEADINGS: Record<NavId, { title: string; sub: string }> = {
  overview: { title: "Overview", sub: "Your report at a glance." },
  labs: { title: "Lab Results", sub: "Key results that need a little extra care." },
  evidence: { title: "Evidence", sub: "Which book, which lines — the source behind every suggestion." },
  journal: { title: "Journal", sub: "Every report you've analyzed, in one place." },
  nutrition: { title: "Nutrition", sub: "Your combined healing-foods plan." },
  lifestyle: { title: "Lifestyle", sub: "Daily actions and yoga drawn from this report." },
  trends: { title: "Trends", sub: "How your markers move between reports." },
  notes: { title: "Notes", sub: "Thoughts and questions for your doctor." },
  reminders: { title: "Reminders", sub: "Gentle nudges for your day." },
  reference: { title: "Reference Ranges", sub: "The correct measurement for each element — and where it came from." },
  resources: { title: "Resources", sub: "The texts and guidelines behind this journal." }
};

const VEG_KEY = "hj_veg_only";

function guestName(): string {
  if (typeof window === "undefined") return "Alex";
  try {
    const raw = localStorage.getItem("soft_wellness_profile");
    if (raw) {
      const p = JSON.parse(raw) as { name?: string };
      if (p?.name?.trim()) return p.name.trim().split(/\s+/)[0]!;
    }
  } catch {
    /* ignore */
  }
  return "Alex";
}

function formatUpdated(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return "—";
  }
}

export function HealthJournalResults() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<ReportOrganSession | null>(null);
  const [result, setResult] = useState<ReportAnalysisResult | null>(null);
  const [tab, setTab] = useState<TabId>("needs");
  const [nav, setNav] = useState<NavId>("labs");
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [profileName, setProfileName] = useState("Alex");
  const [vegOnly, setVegOnly] = useState(false);

  useEffect(() => {
    const s = loadReportOrganSession();
    if (!s?.organReport?.organs?.length) {
      router.replace("/report");
      return;
    }
    setSession(s);
    const restored = restoreReportAnalysisResult(s);
    setResult(restored);
    setProfileName(guestName());
    try {
      const checks = localStorage.getItem(`hj_checks_${s.analyzedAt}`);
      if (checks) {
        setChecked(new Set(JSON.parse(checks) as string[]));
      } else {
        const seed = new Set<string>();
        for (const a of restored.medicalAnalysis ?? []) {
          if (isAbnormal(a)) seed.add(`${a.elementKey}:0`);
        }
        setChecked(seed);
      }
    } catch {
      /* ignore */
    }

    // Veg-only: manual choice wins; otherwise the Platform profile diet decides.
    try {
      const saved = localStorage.getItem(VEG_KEY);
      if (saved !== null) {
        setVegOnly(saved === "1");
      } else if (getPlatformToken()) {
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

    // Journal entry snapshot (Postgres when signed in, else localStorage).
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

  const visible = useMemo(() => {
    if (tab === "needs") return needs;
    if (tab === "normal") return normals;
    return analyses;
  }, [tab, needs, normals, analyses]);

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

  if (!ready || !result || !session) {
    return (
      <div className="hj-root hj-loading">
        <InlineLoader label="Opening your lab journal…" />
      </div>
    );
  }

  const analyzedAt = session.analyzedAt;
  const heading = HEADINGS[nav];
  const reminderSuggestions = needs
    .flatMap((a) => (a.howToFix ?? []).slice(0, 1))
    .filter((s, i, arr) => arr.indexOf(s) === i)
    .slice(0, 4);
  const markerOptions = analyses.map((a) => ({ key: a.elementKey, name: a.elementName }));
  const showVegToggle = nav === "labs" || nav === "nutrition";

  return (
    <div className="hj-root">
      <aside className="hj-sidebar">
        <div className="hj-brand">
          <LeafMark className="hj-brand-leaf" />
          <span>My Health Journal</span>
        </div>

        <nav className="hj-nav" aria-label="Journal">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`hj-nav-item${nav === item.id ? " active" : ""}`}
              onClick={() => setNav(item.id)}
            >
              <i className={`ti ${item.icon}`} aria-hidden />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="hj-side-widgets">
          <div className="hj-side-quote">
            <p>Small steps today, lasting wellness tomorrow.</p>
            <LeafMark className="hj-side-quote-leaf" />
          </div>
          <p className="hj-daily">
            <span>Daily reminder</span>
            You&apos;re doing better than you think.
          </p>
        </div>

        <div className="hj-profile">
          <div className="hj-avatar" aria-hidden>
            <LeafMark />
          </div>
          <div>
            <strong>{profileName}</strong>
            <button type="button" className="hj-profile-link" onClick={() => router.push("/platform")}>
              View profile
            </button>
          </div>
        </div>
      </aside>

      <main className="hj-main">
        <div className="hj-top">
          <div>
            <h1 id="hj-labs">
              <LeafMark className="hj-title-leaf" />
              {heading.title}
            </h1>
            <p className="hj-sub">{heading.sub}</p>
          </div>
          <div className="hj-top-actions">
            {showVegToggle ? (
              <button
                type="button"
                className={`hj-veg-toggle${vegOnly ? " on" : ""}`}
                aria-pressed={vegOnly}
                onClick={toggleVeg}
                title="Show only vegetarian foods"
              >
                🌱 Veg only
              </button>
            ) : null}
            <button type="button" className="hj-download" onClick={() => window.print()}>
              <i className="ti ti-download" aria-hidden />
              Download Report
            </button>
            <span className="hj-updated">Last updated: {formatUpdated(analyzedAt)}</span>
          </div>
        </div>

        {nav === "overview" ? (
          <OverviewView
            analyses={analyses}
            needs={needs}
            analyzedAt={analyzedAt}
            filename={session.filename}
            onNav={setNav}
          />
        ) : null}

        {nav === "labs" ? (
          <>
            <div className="hj-tabs" role="tablist" aria-label="Result filters">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "needs"}
                className={tab === "needs" ? "active" : ""}
                onClick={() => setTab("needs")}
              >
                Needs Care ({needs.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "normal"}
                className={tab === "normal" ? "active" : ""}
                onClick={() => setTab("normal")}
              >
                Normal
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "all"}
                className={tab === "all" ? "active" : ""}
                onClick={() => setTab("all")}
              >
                All Results
              </button>
            </div>

            <div className="hj-cards">
              {visible.length === 0 ? (
                <div className="hj-empty">
                  {tab === "needs"
                    ? "Nothing flagged for extra care in this report."
                    : tab === "normal"
                      ? "No in-range markers to show."
                      : "No marker details were available for this report."}
                </div>
              ) : (
                visible.map((a) => (
                  <MarkerCard
                    key={`${a.elementKey}-${a.organSlug}`}
                    a={a}
                    analyzedAt={analyzedAt}
                    checked={checked}
                    onToggle={onToggle}
                    vegOnly={vegOnly}
                  />
                ))
              )}
            </div>
          </>
        ) : null}

        {nav === "evidence" ? (
          <EvidenceView needs={needs} diseases={result.detectedDiseases ?? []} />
        ) : null}
        {nav === "journal" ? <JournalView currentAnalyzedAt={analyzedAt} /> : null}
        {nav === "nutrition" ? <NutritionView needs={needs} vegOnly={vegOnly} /> : null}
        {nav === "lifestyle" ? (
          <LifestyleView
            needs={needs}
            yoga={result.yogaRecommendation ?? null}
            checked={checked}
            onToggle={onToggle}
          />
        ) : null}
        {nav === "trends" ? <TrendsView /> : null}
        {nav === "notes" ? <NotesView markers={markerOptions} /> : null}
        {nav === "reminders" ? <RemindersView suggestions={reminderSuggestions} /> : null}
        {nav === "reference" ? <ReferenceRangesView /> : null}
        {nav === "resources" ? (
          <ResourcesView
            citations={analyses.flatMap((a) => a.citations ?? [])}
          />
        ) : null}

        <div className="hj-footer" id="hj-footer">
          <div className="hj-quote-bar">
            <LeafMark className="hj-quote-leaf" />
            <p>Healing is a journey, not a race. Small, consistent steps make a big difference.</p>
            <span className="hj-heart" aria-hidden>
              ♡
            </span>
          </div>
        </div>

        <p className="hj-disclaimer">
          Educational support only — not a diagnosis.{" "}
          <button type="button" className="hj-linkish" onClick={() => router.push("/report")}>
            Analyze another report
          </button>
        </p>
      </main>
    </div>
  );
}
