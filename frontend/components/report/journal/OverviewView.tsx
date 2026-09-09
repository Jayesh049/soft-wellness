"use client";

/** Overview — editorial ribbon: hero, status strip, needs + actions columns. */
import type { ElementOrganAnalysis } from "../../../lib/types";
import { LeafMark, formatCardDate, statusPhrase, type NavId } from "./shared";

const ACTION_ICONS = ["ti-brain", "ti-flask", "ti-walk"] as const;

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
  const places = organs.length || needs.length;
  const topActions = needs
    .flatMap((a) =>
      (a.howToFix ?? []).slice(0, 1).map((step) => ({ marker: a.elementName, step }))
    )
    .slice(0, 3);
  const shownNeeds = needs.slice(0, 6);

  const heroTitle =
    places > 0
      ? `Your body needs care in ${places} ${places === 1 ? "place" : "places"}`
      : "Your markers look steady today";

  const heroSub =
    places > 0
      ? "Your report highlights what needs attention and simple actions to help you feel your best."
      : "Nothing urgent stood out in this report — keep the habits that are working.";

  return (
    <section className="hj-view hj-overview-editorial">
      <header className="hj-overview-hero">
        <div className="hj-overview-hero-copy">
          <LeafMark className="hj-overview-hero-leaf" />
          <h1>{heroTitle}</h1>
          <p>{heroSub}</p>
        </div>
        <div className="hj-overview-hero-actions">
          <button type="button" className="hj-download" onClick={() => window.print()}>
            <i className="ti ti-download" aria-hidden />
            Download Report
          </button>
          <span className="hj-updated">Last updated: {formatUpdated(analyzedAt)}</span>
        </div>
      </header>

      <div className="hj-overview-ribbon" role="group" aria-label="Report summary">
        <div className="hj-overview-ribbon-cell">
          <strong>{analyses.length}</strong>
          <div>
            <span>Markers analyzed</span>
            <small>Across key systems</small>
          </div>
        </div>
        <div className={`hj-overview-ribbon-cell${needs.length ? " is-alert" : ""}`}>
          <strong>{needs.length}</strong>
          <div>
            <span>Need care</span>
            <small>Out of range</small>
          </div>
        </div>
        <div className="hj-overview-ribbon-cell">
          <strong>{organs.length}</strong>
          <div>
            <span>Organs affected</span>
            <small>Needing support</small>
          </div>
        </div>
      </div>

      <div className="hj-overview-split">
        <div className="hj-overview-panel">
          <div className="hj-overview-panel-head">
            <i className="ti ti-heart" aria-hidden />
            <h2>Needs care</h2>
          </div>
          {shownNeeds.length > 0 ? (
            <ul className="hj-overview-need-list">
              {shownNeeds.map((a) => (
                <li key={`${a.elementKey}-${a.organSlug}`}>
                  <button type="button" onClick={() => onNav("labs")}>
                    <span>{a.elementName}</span>
                    <em>{statusPhrase(a)}</em>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hj-overview-panel-empty">Everything in this report is within range.</p>
          )}
          <button type="button" className="hj-overview-panel-link" onClick={() => onNav("labs")}>
            View all markers <span aria-hidden>›</span>
          </button>
        </div>

        <div className="hj-overview-panel">
          <div className="hj-overview-panel-head">
            <LeafMark className="hj-overview-panel-leaf" />
            <h2>Top actions today</h2>
          </div>
          {topActions.length > 0 ? (
            <ul className="hj-overview-action-list">
              {topActions.map((t, i) => (
                <li key={`${t.marker}-${i}`}>
                  <span className="hj-overview-action-ico" aria-hidden>
                    <i className={`ti ${ACTION_ICONS[i % ACTION_ICONS.length]}`} />
                  </span>
                  <p>
                    {t.step} <em>({t.marker})</em>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hj-overview-panel-empty">No action items yet — check Lab Results for detail.</p>
          )}
          <button
            type="button"
            className="hj-overview-panel-link"
            onClick={() => onNav("plan")}
          >
            View all actions <span aria-hidden>›</span>
          </button>
        </div>
      </div>

      <p className="hj-overview-meta">
        Report analyzed {formatCardDate(analyzedAt)}
        {filename ? ` · ${filename}` : ""}
        {organs.length ? ` · Focus: ${organs.slice(0, 4).join(", ")}` : ""}
      </p>
    </section>
  );
}
