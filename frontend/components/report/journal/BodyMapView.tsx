"use client";

/**
 * Body map: the body view (figure with callouts) or a grid of every system,
 * plus the detail sheet for the selected system.
 * The outline follows the report's sex when the report gives one.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { loadReportOrganSession } from "../../../lib/report-organ-session";
import type { OrganElementResult, OrganReport, OrganReportEntry } from "../../../lib/types";
import {
  bodyMapHero,
  findOrganDef,
  organsForGender,
  type BodyMapGender,
  type BodyMapSlug
} from "../../../lib/body-map-data";
import {
  buildElementPool,
  matchFactor,
  measuredCount,
  resolveEntry,
  toneForEntry,
  toneLabel,
  type Tone
} from "../../../lib/body-map-status";
import { HJ_HEADINGS } from "../../../lib/health-journal-nav";
import { BodyMapCinema } from "./BodyMapCinema";
import { OrganDetailSheet } from "./OrganDetailSheet";
import { OrganVisibilityAtlas } from "./OrganVisibilityAtlas";
import { JournalHeader, SegmentedControl } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";
import { useHealthJournal } from "../../../lib/use-health-journal-session";
import { ageMonthsOf, isChildPatient, patientAgeText } from "../../../lib/nutrition-kb";

type MapMode = "cinema" | "atlas";

const MAP_MODES = [
  { value: "cinema", label: "Body view", icon: "ti-body-scan" },
  { value: "atlas", label: "All systems", icon: "ti-layout-grid" }
] as const;

/** The legend, in the order a reader scans it: good news first, then what needs a look. */
const LEGEND_TONES: Tone[] = ["good", "attention", "high", "critical", "nodata"];

/** Prefer report patient.sex; fall back to male/female hints in reference text. */
function genderFromReport(report: OrganReport | null): BodyMapGender | null {
  const sex = report?.patient?.sex;
  if (sex === "F") return "female";
  if (sex === "M") return "male";
  if (!report?.organs?.length) return null;

  let maleHits = 0;
  let femaleHits = 0;
  for (const organ of report.organs) {
    for (const el of organ.elements) {
      const blob = `${el.normalText ?? ""} ${el.rangeText ?? ""}`.toLowerCase();
      if (/\(female\)|\bfemale\b|\bwomen\b/.test(blob)) femaleHits += 1;
      if (/\(male\)|\bmale\b|\bmen\b/.test(blob)) maleHits += 1;
      const name = el.name.toLowerCase();
      if (/testosterone|psa|sperm/.test(name) && el.status !== "not-found") maleHits += 2;
      if (/estradiol|progesterone|amh|anti-?mullerian/.test(name) && el.status !== "not-found") {
        femaleHits += 2;
      }
    }
  }
  if (femaleHits > maleHits && femaleHits > 0) return "female";
  if (maleHits > femaleHits && maleHits > 0) return "male";
  return null;
}

export function BodyMapView({
  filename,
  onOpenLabs
}: {
  filename?: string | null;
  onOpenLabs?: () => void;
}) {
  const { analyzedAt } = useHealthJournal();
  const [report, setReport] = useState<OrganReport | null>(null);
  const [ready, setReady] = useState(false);
  const [gender, setGender] = useState<BodyMapGender>("male");
  const [lockedGender, setLockedGender] = useState<BodyMapGender | null>(null);
  const [selSlug, setSelSlug] = useState<BodyMapSlug | null>("liver");
  const [sheetOpen, setSheetOpen] = useState(true);
  const [mapMode, setMapMode] = useState<MapMode>("cinema");
  const sheetRef = useRef<HTMLElement | null>(null);
  // Bring the sheet into view only after the reader picks a system, never on
  // first load (that jumped phones past the header and the figure).
  const pickedByReader = useRef(false);

  const atlas = useMemo(() => organsForGender(gender), [gender]);

  useEffect(() => {
    const session = loadReportOrganSession();
    if (session?.organReport?.organs?.length) {
      setReport(session.organReport);
      const fromReport = genderFromReport(session.organReport);
      if (fromReport) {
        setLockedGender(fromReport);
        setGender(fromReport);
      }
      const priority =
        session.organReport.organs.find(
          (o) => o.hasData && (o.overallStatus === "high" || o.overallStatus === "low")
        ) ??
        session.organReport.organs.find((o) => o.hasData) ??
        null;
      if (priority?.organSlug) {
        setSelSlug(priority.organSlug as BodyMapSlug);
        setSheetOpen(true);
      }
    }
    setReady(true);
  }, [filename]);

  // Drop selection that isn't on this gender's atlas (e.g. breasts on male).
  useEffect(() => {
    if (selSlug && !atlas.some((o) => o.slug === selSlug)) {
      setSelSlug("liver");
      setSheetOpen(true);
    }
  }, [atlas, selSlug]);

  const organs = useMemo(() => report?.organs ?? [], [report]);

  const elementPool = useMemo<OrganElementResult[]>(() => buildElementPool(organs), [organs]);

  const entryBySlug = useMemo(() => {
    const map = new Map<BodyMapSlug, OrganReportEntry | null>();
    for (const def of atlas) {
      const own = organs.find((o) => o.organSlug === def.slug) ?? null;
      map.set(def.slug, resolveEntry(def, own, elementPool));
    }
    return map;
  }, [organs, elementPool, atlas]);

  const statusPayload = useMemo(() => {
    const map: Record<string, Tone> = {};
    for (const def of atlas) {
      map[def.slug] = toneForEntry(entryBySlug.get(def.slug) ?? null);
    }
    return map;
  }, [entryBySlug, atlas]);

  const organEntry = useMemo(
    () => (selSlug ? entryBySlug.get(selSlug) ?? null : null),
    [entryBySlug, selSlug]
  );

  const def = findOrganDef(selSlug, gender);
  const tone = toneForEntry(organEntry);
  const measured = measuredCount(organEntry);

  const factorRows = useMemo(() => {
    if (!def) return [];
    return def.factors.map((f) => {
      const { value, tone: factorTone } = matchFactor(organEntry, elementPool, f);
      return { ...f, value, tone: factorTone };
    });
  }, [def, organEntry, elementPool]);

  const counts = useMemo(() => {
    const tally = { critical: 0, high: 0, attention: 0, good: 0, nodata: 0 };
    for (const t of Object.values(statusPayload)) tally[t] += 1;
    return tally;
  }, [statusPayload]);

  const selectOrgan = (slug: BodyMapSlug) => {
    pickedByReader.current = true;
    setSelSlug(slug);
    setSheetOpen(true);
    if (mapMode === "atlas") setMapMode("cinema");
  };

  const selectGender = (next: BodyMapGender) => {
    if (lockedGender && next !== lockedGender) return;
    setGender(next);
  };

  useEffect(() => {
    if (!sheetOpen || !selSlug || !pickedByReader.current) return;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    sheetRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
  }, [sheetOpen, selSlug]);

  if (!ready) {
    return (
      <section className="hj-view">
        <HjModuleLoader label="Loading the body map" />
      </section>
    );
  }

  const heading = HJ_HEADINGS.bodymap;
  const genderLabel = gender === "female" ? "Female" : "Male";
  const maleEnabled = !lockedGender || lockedGender === "male";
  const femaleEnabled = !lockedGender || lockedGender === "female";
  // Say what the map assumed: the outline is an adult one, and male when the sex is unknown.
  const patient = report?.patient ?? null;
  const ageText = patientAgeText(patient);
  const sexChip = lockedGender
    ? null
    : `Sex not on the report: showing the ${genderLabel.toLowerCase()} outline`;
  const ageChip = isChildPatient(patient)
    ? `Age on the report: ${ageText ?? "a child"}. The outline is an adult body, for orientation only`
    : ageMonthsOf(patient) === null
      ? "Age not on the report"
      : `Age on the report: ${ageText}`;
  const lockTitle = (shown: string) => `This report says ${shown}, so the ${shown} outline is shown`;

  const sheet =
    sheetOpen && def ? (
      <OrganDetailSheet
        def={def}
        gender={gender}
        index={atlas.findIndex((o) => o.slug === def.slug) + 1}
        organEntry={organEntry}
        hasReport={Boolean(report)}
        measured={measured}
        tone={tone}
        factorRows={factorRows}
        onClose={() => setSheetOpen(false)}
        onOpenLabs={onOpenLabs}
        sheetRef={sheetRef}
      />
    ) : null;

  return (
    <section className="hj-view hj-cinema-view">
      <JournalHeader
        title={heading.title}
        subtitle={heading.sub}
        kicker={`${genderLabel} body`}
        analyzedAt={analyzedAt}
      >
        <div className="hj-bodymap-chips" aria-label="What the map assumes">
          {sexChip ? <span className="hj-bodymap-chip">{sexChip}</span> : null}
          <span className="hj-bodymap-chip">{ageChip}</span>
        </div>
      </JournalHeader>

      <div className="hj-bodymap-toolbar">
        <div className="hj-bodymap-controls">
          <SegmentedControl
            options={MAP_MODES}
            value={mapMode}
            onChange={setMapMode}
            label="How to show the body map"
            className="hj-bodymap-mode"
          />
          <div className="hj-seg hj-gender-toggle" role="group" aria-label="Body outline">
            <button
              type="button"
              className="hj-seg-btn"
              aria-pressed={gender === "male"}
              disabled={!maleEnabled}
              title={!maleEnabled ? lockTitle("female") : undefined}
              onClick={() => selectGender("male")}
            >
              Male
            </button>
            <button
              type="button"
              className="hj-seg-btn"
              aria-pressed={gender === "female"}
              disabled={!femaleEnabled}
              title={!femaleEnabled ? lockTitle("male") : undefined}
              onClick={() => selectGender("female")}
            >
              Female
            </button>
          </div>
          {lockedGender ? (
            <p className="hj-gender-lock-note">Set from the sex on this report</p>
          ) : null}
        </div>
        <ul className="hj-cinema-legend" aria-label="Body systems by status">
          {LEGEND_TONES.filter((t) => t !== "critical" || counts.critical > 0).map((t) => (
            <li key={t} className={`t-${t}`}>
              <i aria-hidden />
              {toneLabel(t)} <span className="hj-cinema-legend-count">{counts[t]}</span>
            </li>
          ))}
        </ul>
      </div>

      {mapMode === "cinema" ? (
        <div className="hj-cinema-layout">
          <BodyMapCinema
            gender={gender}
            status={statusPayload}
            selected={selSlug}
            onSelect={selectOrgan}
            onOpenLabs={onOpenLabs}
          />
          {sheet}
        </div>
      ) : (
        <div className="hj-cinema-layout hj-atlas-layout">
          <OrganVisibilityAtlas
            gender={gender}
            organs={atlas}
            status={statusPayload}
            selected={selSlug}
            onSelect={selectOrgan}
            onOpenLabs={onOpenLabs}
          />
          {sheet}
        </div>
      )}

      {mapMode === "cinema" ? (
        <nav className="hj-cinema-rail" aria-label="All body systems">
          {atlas.map((o) => {
            const t = statusPayload[o.slug] ?? "nodata";
            const active = selSlug === o.slug;
            return (
              <button
                key={o.slug}
                type="button"
                className={`hj-cinema-rail-item t-${t}${active ? " is-active" : ""}`}
                aria-pressed={active}
                onClick={() => selectOrgan(o.slug)}
              >
                <img src={bodyMapHero(o.slug, gender)} alt="" />
                <span>{o.label}</span>
                <small className="hj-cinema-rail-status">{toneLabel(t)}</small>
              </button>
            );
          })}
        </nav>
      ) : null}
    </section>
  );
}
