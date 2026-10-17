"use client";

/**
 * Body Map — Male/Female cinema atlas + Organ Detail sheet.
 * Gender locks to the report's parsed sex when available.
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
  wellnessScore,
  type Tone
} from "../../../lib/body-map-status";
import { BodyMapCinema } from "./BodyMapCinema";
import { OrganDetailSheet } from "./OrganDetailSheet";
import { OrganVisibilityAtlas } from "./OrganVisibilityAtlas";
import { DownloadReportButton, LeafMark } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";
import { useHealthJournal } from "../../../lib/use-health-journal-session";
import { ageMonthsOf, isChildPatient, patientAgeText } from "../../../lib/nutrition-kb";

type MapMode = "cinema" | "atlas";

function formatUpdated(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  } catch {
    return "—";
  }
}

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
  const score = wellnessScore(organEntry);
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
    setSelSlug(slug);
    setSheetOpen(true);
    if (mapMode === "atlas") setMapMode("cinema");
  };

  const selectGender = (next: BodyMapGender) => {
    if (lockedGender && next !== lockedGender) return;
    setGender(next);
  };

  useEffect(() => {
    if (!sheetOpen || !selSlug) return;
    sheetRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [sheetOpen, selSlug]);

  if (!ready) {
    return (
      <section className="hj-view">
        <HjModuleLoader label="Loading body map…" />
      </section>
    );
  }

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

  return (
    <section className="hj-view hj-cinema-view">
      <header className="hj-cinema-head">
        <div className="hj-cinema-head-left">
          <p className="hj-cinema-kicker">{genderLabel} · Head to toe</p>
          <h1>
            <LeafMark className="hj-title-leaf" />
            Body Map
          </h1>
          <p className="hj-cinema-sub">
            Explore your body systems and view key health insights.
          </p>
        </div>
        <div className="hj-cinema-head-right">
          <div className="hj-cinema-head-actions">
            <DownloadReportButton />
            <span className="hj-updated">Last updated: {formatUpdated(analyzedAt)}</span>
          </div>
          <div className="hj-cinema-head-controls">
            <div className="hj-map-mode-toggle" role="group" aria-label="Body map view mode">
              <button
                type="button"
                className={mapMode === "cinema" ? "is-active" : undefined}
                aria-pressed={mapMode === "cinema"}
                onClick={() => setMapMode("cinema")}
              >
                Cinema
              </button>
              <button
                type="button"
                className={mapMode === "atlas" ? "is-active" : undefined}
                aria-pressed={mapMode === "atlas"}
                onClick={() => setMapMode("atlas")}
              >
                Visibility Atlas
              </button>
            </div>
            <div className="hj-gender-toggle" role="group" aria-label="Body map gender">
              <button
                type="button"
                className={gender === "male" ? "is-active" : undefined}
                aria-pressed={gender === "male"}
                disabled={!maleEnabled}
                title={
                  !maleEnabled ? "This report is marked female — male map is locked" : undefined
                }
                onClick={() => selectGender("male")}
              >
                Male
              </button>
              <button
                type="button"
                className={gender === "female" ? "is-active" : undefined}
                aria-pressed={gender === "female"}
                disabled={!femaleEnabled}
                title={
                  !femaleEnabled ? "This report is marked male — female map is locked" : undefined
                }
                onClick={() => selectGender("female")}
              >
                Female
              </button>
            </div>
          </div>
          {lockedGender ? (
            <p className="hj-gender-lock-note">
              Locked to {lockedGender === "female" ? "female" : "male"} from this report
            </p>
          ) : null}
          <div className="hj-bodymap-chips" aria-label="What the map assumes">
            {sexChip ? <span className="hj-bodymap-chip">{sexChip}</span> : null}
            <span className="hj-bodymap-chip">{ageChip}</span>
          </div>
          <div className="hj-cinema-legend" aria-label="Status legend">
            {counts.critical > 0 ? (
              <span className="t-critical">
                <i /> Urgent ({counts.critical})
              </span>
            ) : null}
            <span className="t-good">
              <i /> Optimal ({counts.good})
            </span>
            <span className="t-attention">
              <i /> Monitor ({counts.attention})
            </span>
            <span className="t-high">
              <i /> Needs care ({counts.high})
            </span>
            <span className="t-nodata">
              <i /> No data ({counts.nodata})
            </span>
          </div>
        </div>
      </header>

      {mapMode === "cinema" ? (
        <div className="hj-cinema-layout">
          <BodyMapCinema
            gender={gender}
            status={statusPayload}
            selected={selSlug}
            onSelect={selectOrgan}
          />

          {sheetOpen && def ? (
            <OrganDetailSheet
              def={def}
              gender={gender}
              index={atlas.findIndex((o) => o.slug === def.slug) + 1}
              organEntry={organEntry}
              hasReport={Boolean(report)}
              score={score}
              measured={measured}
              tone={tone}
              factorRows={factorRows}
              onClose={() => setSheetOpen(false)}
              onOpenLabs={onOpenLabs}
              sheetRef={sheetRef}
            />
          ) : null}
        </div>
      ) : (
        <div className="hj-cinema-layout hj-atlas-layout">
          <OrganVisibilityAtlas
            gender={gender}
            organs={atlas}
            status={statusPayload}
            selected={selSlug}
            onSelect={selectOrgan}
          />
          {sheetOpen && def ? (
            <OrganDetailSheet
              def={def}
              gender={gender}
              index={atlas.findIndex((o) => o.slug === def.slug) + 1}
              organEntry={organEntry}
              hasReport={Boolean(report)}
              score={score}
              measured={measured}
              tone={tone}
              factorRows={factorRows}
              onClose={() => setSheetOpen(false)}
              onOpenLabs={onOpenLabs}
              sheetRef={sheetRef}
            />
          ) : null}
        </div>
      )}

      {mapMode === "cinema" ? (
        <nav className="hj-cinema-rail" aria-label="All body systems">
          {atlas.map((o) => {
            const t = statusPayload[o.slug] ?? "nodata";
            return (
              <button
                key={o.slug}
                type="button"
                className={`hj-cinema-rail-item t-${t}${selSlug === o.slug ? " is-active" : ""}`}
                onClick={() => selectOrgan(o.slug)}
              >
                <img src={bodyMapHero(o.slug, gender)} alt="" />
                <span>{o.label}</span>
              </button>
            );
          })}
        </nav>
      ) : null}
    </section>
  );
}
