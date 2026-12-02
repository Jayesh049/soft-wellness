"use client";

/**
 * Reference ranges: the standard range for every test, its other bands and
 * where each range comes from. A search and A to Z panel links stay at the top
 * while the long list scrolls.
 */
import { useEffect, useId, useMemo, useState, type MouseEvent } from "react";
import { apiUrl } from "../../../lib/api-base";
import { HjModuleLoader } from "./HjModuleLoader";
import { noDashes, plainRange } from "./plain-copy";
import { JournalButton, JournalEmptyState, JournalErrorState } from "./shared";

type Band = { min?: number; max?: number; maxInclusive?: boolean; label: string; status: string };
type Source = { org: string; guideline?: string; year?: number; url?: string };
type RefElement = {
  key: string;
  name: string;
  unit: string;
  panel: string;
  normal: string;
  bands: Band[];
  source: Source;
  note?: string | null;
  /** Ranges by sex (and, for some hormones, by cycle phase or age). */
  variants?: Array<{ sex?: "M" | "F"; ageMin?: number; ageMax?: number; phase?: string; bands: Band[] }>;
};

/** How long the list may take before the page says so and offers a retry. */
const LOAD_TIMEOUT_MS = 15_000;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function bandText(b: Band, bands: Band[], unit: string): string {
  const u = unit ? ` ${unit}` : "";
  // An upper limit that belongs to the next band reads "under" (HbA1c 6.5 % is
  // already the diabetes band, so "At risk" is 5.7 to under 6.5 %).
  if (b.min !== undefined && b.max !== undefined) return `${b.min} to ${b.maxInclusive ? "" : "under "}${b.max}${u}`;
  if (b.max !== undefined) return b.maxInclusive ? `${b.max}${u} or below` : `below ${b.max}${u}`;
  if (b.min !== undefined) {
    // When the band below includes its top value, this band starts just above it.
    const startsAbove = bands.some((o) => o !== b && o.max === b.min && o.maxInclusive);
    return startsAbove ? `above ${b.min}${u}` : `${b.min}${u} or above`;
  }
  return "";
}

/**
 * The bands shown as chips. The in-range band is already the "Standard range"
 * line, so it is not repeated, and a band that ends at or below 0 (a test that
 * cannot read below zero) is never shown.
 */
function shownBands(bands: Band[]): Band[] {
  return bands.filter((b) => b.status !== "normal" && !(b.min === undefined && b.max !== undefined && b.max <= 0));
}

/**
 * The men's and women's ranges of a test that has both. The default range is the
 * men's, and showing it alone to everyone read as a woman's range too (hemoglobin
 * 13 to 17 where hers is 12 to 15). For the cycle hormones the women's range is
 * the one that covers the whole cycle, as the analyzer uses.
 */
function sexRanges(e: RefElement): { men: string; women: string; cycle: boolean } | null {
  const plain = (v: { sex?: string; ageMin?: number; ageMax?: number; phase?: string }, sex: "M" | "F") =>
    v.sex === sex && v.ageMin === undefined && v.ageMax === undefined && !v.phase;
  const m = e.variants?.find((v) => plain(v, "M"));
  const f = e.variants?.find((v) => plain(v, "F"));
  if (!m || !f) return null;
  const inRange = (bands: Band[]) => {
    const normal = bands.find((b) => b.status === "normal");
    return normal ? bandText(normal, bands, e.unit) : "";
  };
  const men = inRange(m.bands);
  const women = inRange(f.bands);
  if (!men || !women) return null;
  return { men, women, cycle: Boolean(e.variants?.some((v) => v.phase && v.phase !== "postmenopausal")) };
}

export function ReferenceRangesView() {
  const [elements, setElements] = useState<RefElement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState("");
  const uid = useId();
  const searchId = `${uid}-search`;
  const panelId = (panel: string) => `${uid}-${panel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LOAD_TIMEOUT_MS);
    void fetch(apiUrl("/api/report/reference/catalog"), { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { elements?: RefElement[] } | null) => {
        if (cancelled) return;
        if (Array.isArray(d?.elements)) setElements(d.elements);
        else setFailed(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [attempt]);

  function retry() {
    setFailed(false);
    setElements(null);
    setAttempt((n) => n + 1);
  }

  // Panels A to Z, each with its tests in the library's own order.
  const grouped = useMemo(() => {
    const map = new Map<string, RefElement[]>();
    const needle = q.trim().toLowerCase();
    for (const e of elements ?? []) {
      // The key is the test's short name ("tsh", "free-t4"), so "TSH" finds its test too.
      const key = e.key.replace(/-/g, " ");
      if (needle && !e.name.toLowerCase().includes(needle) && !e.panel.toLowerCase().includes(needle) && !key.includes(needle))
        continue;
      map.set(e.panel, [...(map.get(e.panel) ?? []), e]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [elements, q]);

  // Each letter links to the first panel that starts with it.
  const byLetter = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [panel] of grouped) {
      const letter = panel.charAt(0).toUpperCase();
      m.set(letter, [...(m.get(letter) ?? []), panel]);
    }
    return m;
  }, [grouped]);

  const sourceCount = useMemo(() => new Set((elements ?? []).map((e) => e.source.org)).size, [elements]);
  const shownCount = grouped.reduce((n, [, els]) => n + els.length, 0);

  function jump(e: MouseEvent<HTMLAnchorElement>, id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    target.focus({ preventScroll: true });
  }

  if (elements === null) {
    return (
      <section className="hj-view hj-ref-view">
        {failed ? (
          <JournalErrorState title="Reference ranges did not load" onRetry={retry} />
        ) : (
          <HjModuleLoader label="Loading reference ranges" />
        )}
      </section>
    );
  }

  if (elements.length === 0) {
    return (
      <section className="hj-view hj-ref-view">
        <JournalEmptyState title="No reference ranges to show yet." icon="ti-ruler-2" />
      </section>
    );
  }

  return (
    <section className="hj-view hj-ref-view">
      <p className="hj-ref-note">
        Results on an adult&apos;s report are usually checked against these ranges. A child&apos;s results use the
        range their lab printed.
      </p>

      <div className="hj-ref-bar">
        <div className="hj-ref-search-wrap" role="search">
          <label htmlFor={searchId} className="sr-only">
            Search tests and panels
          </label>
          <i className="ti ti-search" aria-hidden />
          <input
            id={searchId}
            className="hj-ref-search"
            type="search"
            placeholder="Search a test or panel, like LDL"
            autoComplete="off"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <nav className="hj-ref-az" aria-label="Panels A to Z">
          {LETTERS.map((letter) => {
            const panels = byLetter.get(letter);
            return panels ? (
              <a
                key={letter}
                href={`#${panelId(panels[0]!)}`}
                aria-label={`${letter}: ${panels.join(", ")}`}
                title={panels.join(", ")}
                onClick={(e) => jump(e, panelId(panels[0]!))}
              >
                {letter}
              </a>
            ) : (
              <span key={letter} className="off" aria-hidden>
                {letter}
              </span>
            );
          })}
        </nav>
      </div>

      <p className="hj-ref-count" aria-live="polite">
        {q.trim()
          ? `${shownCount} of ${elements.length} tests match`
          : `${elements.length} tests in ${grouped.length} panels, from ${sourceCount} sources`}
      </p>

      {grouped.length === 0 ? (
        <JournalEmptyState
          title={`No test or panel matches “${q.trim()}”.`}
          icon="ti-search"
          action={
            <JournalButton variant="outline" size="sm" onClick={() => setQ("")}>
              Clear search
            </JournalButton>
          }
        />
      ) : null}

      {grouped.map(([panel, els]) => (
        <div className="hj-res-block hj-ref-panel" key={panel}>
          <h2 id={panelId(panel)} tabIndex={-1}>
            {panel} <span className="hj-res-count">{els.length === 1 ? "1 test" : `${els.length} tests`}</span>
          </h2>
          {els.map((e) => {
            const sexes = sexRanges(e);
            // The band chips are the men's (the default) bands, so they are left out when both ranges are shown.
            const bands = sexes ? [] : shownBands(e.bands);
            return (
              <div className="hj-ref-row" key={e.key}>
                <div className="hj-ref-main">
                  <strong>{noDashes(e.name)}</strong>
                  {sexes ? (
                    <span className="hj-ref-normal">
                      Standard range for men: {sexes.men}; for women: {sexes.women}
                      {sexes.cycle ? " across the menstrual cycle" : ""}
                    </span>
                  ) : (
                    <span className="hj-ref-normal">Standard range: {e.normal ? plainRange(e.normal) : "\u2014"}</span>
                  )}
                </div>
                {bands.length ? (
                  <ul className="hj-ref-bands">
                    {bands.map((b, i) => (
                      <li key={i} className={`hj-ref-band s-${b.status}`}>
                        {noDashes(b.label)}
                        {bandText(b, e.bands, e.unit) ? `: ${bandText(b, e.bands, e.unit)}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="hj-ref-source">
                  Source:{" "}
                  {e.source.url ? (
                    <a href={e.source.url} target="_blank" rel="noopener noreferrer">
                      {e.source.org}
                      <i className="ti ti-external-link" aria-hidden />
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : (
                    e.source.org
                  )}
                  {e.source.guideline ? `, ${noDashes(e.source.guideline)}` : ""}
                  {e.source.year ? `, ${e.source.year}` : ""}
                </p>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}
