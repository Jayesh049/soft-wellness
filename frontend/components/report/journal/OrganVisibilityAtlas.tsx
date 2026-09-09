"use client";

/**
 * Organ Visibility Atlas — Soft Wellness plate + interactive organ grid.
 * Uses male-atlas-ref / female-atlas-ref as the hero plate (old figure removed).
 */
import {
  bodyMapHero,
  cinemaAtlasSrc,
  type BodyMapGender,
  type BodyMapOrganDef,
  type BodyMapSlug
} from "../../../lib/body-map-data";
import { toneLabel, type Tone } from "../../../lib/body-map-status";
import { cinemaIconForSlug } from "../../../lib/cinema-icons";

type Props = {
  gender: BodyMapGender;
  organs: BodyMapOrganDef[];
  status: Record<string, Tone>;
  selected: BodyMapSlug | null;
  onSelect: (slug: BodyMapSlug) => void;
};

export function OrganVisibilityAtlas({
  gender,
  organs,
  status,
  selected,
  onSelect
}: Props) {
  const title =
    gender === "female" ? "Female Organ Visibility Atlas" : "Male Organ Visibility Atlas";
  const plateSrc = cinemaAtlasSrc(gender);
  const optimalCount = organs.filter((o) => (status[o.slug] ?? "nodata") === "good").length;
  const score = Math.round((optimalCount / Math.max(1, organs.length)) * 100);

  return (
    <section className="hj-vis-atlas hj-vis-atlas-ref" data-gender={gender} aria-label={title}>
      <header className="hj-vis-atlas-brand">
        <div className="hj-vis-brand-left">
          <span className="hj-vis-brand-mark" aria-hidden>
            {gender === "female" ? "♀" : "⚕"}
          </span>
          <div>
            <strong>Soft Wellness</strong>
            <small>Cinema of self awareness</small>
          </div>
        </div>
        <div className="hj-vis-brand-center">
          <h3>{title}</h3>
          <p>
            {gender === "female"
              ? "Complete visibility. Total awareness. Optimal you."
              : "Anatomy. Visibility. Optimal."}
          </p>
        </div>
        <div className="hj-vis-brand-right">
          <span className={`hj-vis-score t-${score >= 70 ? "good" : score >= 40 ? "attention" : "high"}`}>
            <strong>{score}%</strong>
            <small>Visibility score</small>
          </span>
        </div>
      </header>

      <div className="hj-vis-atlas-plate-wrap">
        <img
          className="hj-vis-atlas-plate"
          src={plateSrc}
          alt={`${title} reference plate`}
          draggable={false}
        />
      </div>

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
                className={`hj-vis-card hj-vis-card-ref t-${tone}${active ? " is-active" : ""}`}
                onClick={() => onSelect(o.slug)}
                aria-pressed={active}
              >
                <span className="hj-vis-card-index">{num}</span>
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
                    <span className="hj-vis-check" aria-hidden>
                      ✓
                    </span>
                    {toneLabel(tone)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {gender === "female" ? (
          <aside className="hj-vis-cycle-panel" aria-label="Female cycle awareness">
            <h4>Female cycle awareness</h4>
            <ol>
              <li className="on">
                <span className="hj-vis-phase-ico f" aria-hidden />
                <div>
                  <strong>Follicular</strong>
                  <small>Current phase</small>
                </div>
              </li>
              <li>
                <span className="hj-vis-phase-ico m" aria-hidden />
                <div>
                  <strong>Menstrual</strong>
                  <small>Days 1–5</small>
                </div>
              </li>
              <li>
                <span className="hj-vis-phase-ico o" aria-hidden />
                <div>
                  <strong>Ovulation</strong>
                  <small>Days 14–15</small>
                </div>
              </li>
              <li>
                <span className="hj-vis-phase-ico l" aria-hidden />
                <div>
                  <strong>Luteal</strong>
                  <small>Days 16–28</small>
                </div>
              </li>
            </ol>
            <p>Your cycle. Your power. In tune. In balance.</p>
          </aside>
        ) : null}
      </div>

      <footer className="hj-vis-atlas-foot">
        <span>See deeper. Know more. Live better.</span>
      </footer>
    </section>
  );
}
