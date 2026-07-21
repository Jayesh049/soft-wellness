"use client";

/** Overview — the landing view: summary tiles, top actions, section shortcuts. */
import type { ElementOrganAnalysis } from "../../../lib/types";
import { formatCardDate, statusPhrase, type NavId } from "./shared";

export function OverviewView({
  analyses,
  needs,
  analyzedAt,
  filename,
  onNav
}: {
  analyses: ElementOrganAnalysis[];
  needs: ElementOrganAnalysis[];
  analyzedAt: number;
  filename?: string | null;
  onNav: (id: NavId) => void;
}) {
  const organs = [...new Set(needs.map((a) => a.organName).filter(Boolean))];
  const urgent = needs.filter((a) => a.urgency === "urgent");
  const soon = needs.filter((a) => a.urgency === "soon");
  const topActions = needs
    .flatMap((a) => (a.howToFix ?? []).slice(0, 1).map((step) => ({ marker: a.elementName, step })))
    .slice(0, 3);

  return (
    <section className="hj-view">
      <div className="hj-tiles">
        <div className="hj-tile">
          <strong>{analyses.length}</strong>
          <span>Markers analyzed</span>
        </div>
        <div className={`hj-tile${needs.length ? " alert" : ""}`}>
          <strong>{needs.length}</strong>
          <span>Need care</span>
        </div>
        <div className="hj-tile">
          <strong>{organs.length}</strong>
          <span>Organs affected</span>
        </div>
        <div className={`hj-tile${urgent.length ? " alert" : ""}`}>
          <strong>{urgent.length ? "Urgent" : soon.length ? "Soon" : "Routine"}</strong>
          <span>Follow-up</span>
        </div>
      </div>

      <p className="hj-overview-meta">
        Report analyzed {formatCardDate(analyzedAt)}
        {filename ? ` · ${filename}` : ""}
        {organs.length ? ` · Focus: ${organs.slice(0, 4).join(", ")}` : ""}
      </p>

      {needs.length > 0 ? (
        <div className="hj-overview-list">
          <h3>Needs a little extra care</h3>
          {needs.slice(0, 6).map((a) => (
            <button
              key={`${a.elementKey}-${a.organSlug}`}
              type="button"
              className="hj-overview-row"
              onClick={() => onNav("labs")}
            >
              <span className="hj-overview-name">{a.elementName}</span>
              <span className="hj-overview-status">{statusPhrase(a)}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="hj-empty">Everything in this report is within range — beautiful. 🌿</p>
      )}

      {topActions.length > 0 ? (
        <div className="hj-overview-list">
          <h3>Top actions today</h3>
          {topActions.map((t, i) => (
            <p className="hj-overview-action" key={i}>
              <span aria-hidden>✦</span> {t.step} <em>({t.marker})</em>
            </p>
          ))}
        </div>
      ) : null}

      <div className="hj-shortcuts">
        <button type="button" onClick={() => onNav("nutrition")}>🥗 Nutrition plan</button>
        <button type="button" onClick={() => onNav("lifestyle")}>🧘 Lifestyle & yoga</button>
        <button type="button" onClick={() => onNav("trends")}>📈 Trends</button>
        <button type="button" onClick={() => onNav("reminders")}>🔔 Reminders</button>
      </div>
    </section>
  );
}
