"use client";

/**
 * Lifestyle — every non-food action from the report in one checklist, plus the
 * yoga recommendation (asana / pranayama with classical citations) when the
 * analysis produced one.
 */
import type { ElementOrganAnalysis, YogaRecommendation } from "../../../lib/types";

export function LifestyleView({
  needs,
  yoga,
  checked,
  onToggle
}: {
  needs: ElementOrganAnalysis[];
  yoga: YogaRecommendation | null;
  checked: Set<string>;
  onToggle: (key: string) => void;
}) {
  const seen = new Set<string>();
  const actions: Array<{ key: string; step: string; marker: string }> = [];
  for (const a of needs) {
    (a.howToFix ?? []).forEach((step, i) => {
      const norm = step.toLowerCase().replace(/\s+/g, " ").trim();
      if (seen.has(norm)) return;
      seen.add(norm);
      actions.push({ key: `${a.elementKey}:${i}`, step, marker: a.elementName });
    });
  }

  return (
    <section className="hj-view">
      {actions.length ? (
        <div className="hj-life-block">
          <h3>Daily actions from this report</h3>
          <ul className="hj-life-list">
            {actions.slice(0, 14).map((t) => {
              const on = checked.has(t.key);
              return (
                <li key={t.key}>
                  <button
                    type="button"
                    className={`hj-check${on ? " on" : ""}`}
                    onClick={() => onToggle(t.key)}
                    aria-pressed={on}
                  >
                    <span className="hj-box" aria-hidden>
                      {on ? "✓" : ""}
                    </span>
                    <span>
                      {t.step} <em className="hj-life-marker">({t.marker})</em>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="hj-empty">No lifestyle actions were flagged in this report.</p>
      )}

      {yoga && (yoga.asanas?.length || yoga.pranayama?.length) ? (
        <div className="hj-life-block">
          <h3>Yoga for {yoga.diseaseName || "this report"}</h3>
          <div className="hj-yoga-cols">
            {yoga.asanas?.length ? (
              <div>
                <h4>🧘 Asanas</h4>
                {yoga.asanas.slice(0, 5).map((p) => (
                  <p className="hj-yoga-item" key={p.name}>
                    <strong>{p.name}</strong>
                    {p.purpose ? ` — ${p.purpose}` : ""}
                    {p.duration ? ` · ${p.duration}` : ""}
                  </p>
                ))}
              </div>
            ) : null}
            {yoga.pranayama?.length ? (
              <div>
                <h4>🌬 Pranayama</h4>
                {yoga.pranayama.slice(0, 5).map((p) => (
                  <p className="hj-yoga-item" key={p.name}>
                    <strong>{p.name}</strong>
                    {p.purpose ? ` — ${p.purpose}` : ""}
                    {p.duration ? ` · ${p.duration}` : ""}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
          {yoga.contraindications?.length ? (
            <p className="hj-yoga-caution">⚠ {yoga.contraindications.slice(0, 3).join(" · ")}</p>
          ) : null}
          {yoga.citations?.length ? (
            <p className="hj-yoga-cite">
              Sources: {[...new Set(yoga.citations.map((c) => c.sourceTitle))].slice(0, 3).join(" · ")}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
