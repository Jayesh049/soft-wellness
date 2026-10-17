"use client";

/**
 * Body map, "All systems": one card per body system with its status in words.
 * The old reference plate (a picture with "Optimal" printed on every organ and
 * a fixed cycle phase) is not shown: it said things this report did not.
 */
import { bodyMapHero, type BodyMapGender, type BodyMapOrganDef, type BodyMapSlug } from "../../../lib/body-map-data";
import { toneLabel, type Tone } from "../../../lib/body-map-status";
import { cinemaIconForSlug } from "../../../lib/cinema-icons";
import { TypicalCycleNote } from "./BodyMapCinema";

type Props = {
  gender: BodyMapGender;
  organs: BodyMapOrganDef[];
  status: Record<string, Tone>;
  selected: BodyMapSlug | null;
  onSelect: (slug: BodyMapSlug) => void;
  /** Opens Lab results (the typical-cycle note points there). */
  onOpenLabs?: () => void;
};

/** A line icon per status, so the status never rests on colour alone. */
const TONE_ICON: Record<Tone, string> = {
  good: "ti-circle-check",
  attention: "ti-alert-circle",
  high: "ti-alert-triangle",
  critical: "ti-alert-octagon",
  nodata: "ti-circle-dashed"
};

export function OrganVisibilityAtlas({
  gender,
  organs,
  status,
  selected,
  onSelect,
  onOpenLabs
}: Props) {
  const title = gender === "female" ? "Female body systems" : "Male body systems";
  const tested = organs.filter((o) => (status[o.slug] ?? "nodata") !== "nodata").length;
  const inRange = organs.filter((o) => (status[o.slug] ?? "nodata") === "good").length;

  return (
    <section className="hj-vis-atlas hj-vis-atlas-ref" data-gender={gender} aria-labelledby="hj-vis-title">
      <header className="hj-vis-atlas-brand">
        <div className="hj-vis-brand-center">
          <h2 id="hj-vis-title">{title}</h2>
          <p>Select a system to see the tests from this report that relate to it.</p>
        </div>
        <p className="hj-vis-score">
          <strong>
            {inRange} of {tested}
          </strong>
          <small>tested systems have every result in range</small>
        </p>
      </header>

      <div className={`hj-vis-atlas-body${gender === "female" ? " has-cycle" : ""}`}>
        <div className="hj-vis-atlas-grid">
          {organs.map((o, index) => {
            const tone = status[o.slug] ?? "nodata";
            const active = selected === o.slug;
            const parts = o.expandParts ?? [];
            const num = String(index + 1).padStart(2, "0");
            return (
              <button
                key={o.slug}
                type="button"
                className={`hj-vis-card hj-vis-card-ref hj-lift t-${tone}${active ? " is-active" : ""}`}
                onClick={() => onSelect(o.slug)}
                aria-pressed={active}
              >
                <span className="hj-vis-card-index" aria-hidden>
                  {num}
                </span>
                <span className="hj-vis-card-thumb">
                  <img src={bodyMapHero(o.slug, gender)} alt="" />
                  <span className="hj-vis-card-ico" aria-hidden>
                    {cinemaIconForSlug(o.slug)}
                  </span>
                </span>
                <span className="hj-vis-card-body">
                  <span className="hj-vis-card-top">
                    <strong>{o.label}</strong>
                  </span>
                  {parts.length ? (
                    <span className="hj-vis-card-sub">
                      {parts.map((p) => p.short ?? p.label).join(" · ")}
                    </span>
                  ) : (
                    <span className="hj-vis-card-sub">{o.keywords}</span>
                  )}
                  <span className={`hj-vis-optimal t-${tone}`}>
                    <i className={`ti ${TONE_ICON[tone]}`} aria-hidden />
                    {toneLabel(tone)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {gender === "female" ? (
          <aside className="hj-vis-cycle-panel" aria-label="A typical menstrual cycle">
            <TypicalCycleNote onOpenLabs={onOpenLabs} headingLevel="h3" />
          </aside>
        ) : null}
      </div>
    </section>
  );
}
