"use client";

/**
 * Overview: editorial ribbon with hero, status strip, needs + actions columns,
 * then what the analysis itself said: findings named on the report (a semen
 * analysis), lines of a scan to check against the paper, and the notes.
 */
import type { ElementOrganAnalysis, ReportAnalysisResult, ReproductiveFinding } from "../../../lib/types";
import { DownloadReportButton, LeafMark, formatCardDate, statusPhrase, type NavId } from "./shared";

const ACTION_ICONS = ["ti-brain", "ti-flask", "ti-walk"] as const;

/** At most this many unclear scan lines are listed; the rest are counted. */
const MAX_CHECK_LINES = 12;

const SEVERITY_LABEL: Record<ReproductiveFinding["severity"], string> = {
  high: "Marked",
  medium: "Moderate",
  low: "Mild",
  info: "Note"
};

/** "3 pages read", or for a scan "1 page read from the scan, 1 blank or unreadable". */
function pagesLine(result?: ReportAnalysisResult | null): string | null {
  const ocr = result?.input?.ocr;
  if (ocr) {
    const read = `${ocr.pagesRead} ${ocr.pagesRead === 1 ? "page" : "pages"} read from the scan`;
    return ocr.pagesSkipped > 0 ? `${read}, ${ocr.pagesSkipped} blank or unreadable` : read;
  }
  const pages = result?.input?.pages ?? result?.extracted?.pages;
  return typeof pages === "number" && pages > 0 ? `${pages} ${pages === 1 ? "page" : "pages"} read` : null;
}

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
  onNav,
  result
}: {
  analyses: ElementOrganAnalysis[];
  needs: ElementOrganAnalysis[];
  analyzedAt: number;
  filename?: string | null;
  onNav: (id: NavId) => void;
  /** The full analysis: named findings, notes, pages read and unclear scan lines. */
  result?: ReportAnalysisResult | null;
}) {
  const organs = [...new Set(needs.map((a) => a.organName).filter(Boolean))];
  const places = organs.length || needs.length;
  const topActions = needs
    .flatMap((a) =>
      (a.howToFix ?? []).slice(0, 1).map((step) => ({ marker: a.elementName, step }))
    )
    .slice(0, 3);
  const shownNeeds = needs.slice(0, 6);
  const nothingRead = analyses.length === 0;
  const findings = result?.reproductiveFindings ?? [];
  const notes = (result?.notes ?? []).filter((n) => n.trim().length > 0);
  const checkLines = result?.input?.ocr?.lowConfidenceLines ?? [];
  const pages = pagesLine(result);
  // A child's values with no printed range are not judged: never counted as in range.
  const notJudged = analyses.filter((a) => a.notJudged);
  const notJudgedLine =
    notJudged.length > 0
      ? `${notJudged.length} ${notJudged.length === 1 ? "value" : "values"} ${notJudged[0].notJudged}: ${notJudged
          .slice(0, 4)
          .map((a) => a.elementName)
          .join(", ")}${notJudged.length > 4 ? ` and ${notJudged.length - 4} more` : ""}. Ask the paediatrician about them.`
      : null;

  // Never an all-clear for a report we could not read: "no values" is not "all in range".
  const heroTitle = nothingRead
    ? "No lab values could be read from this report"
    : places > 0
      ? `Your body needs care in ${places} ${places === 1 ? "place" : "places"}`
      : notJudgedLine
        ? "Some values could not be judged"
        : "Your markers look steady today";

  const heroSub = nothingRead
    ? "Nothing here is a result. Upload the lab's original PDF or a clearer scan, and see the notes below."
    : places > 0
      ? `Your report highlights what needs attention and simple actions to help you feel your best.${notJudgedLine ? ` ${notJudgedLine}` : ""}`
      : notJudgedLine
        ? `None of the values we could judge is out of range. ${notJudgedLine}`
        : "Every value we read is within its range. Keep the habits that are working.";

  return (
    <section className="hj-view hj-overview-editorial">
      <header className="hj-overview-hero">
        <div className="hj-overview-hero-copy">
          <LeafMark className="hj-overview-hero-leaf" />
          <h1>{heroTitle}</h1>
          <p>{heroSub}</p>
        </div>
        <div className="hj-overview-hero-actions">
          <DownloadReportButton />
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
            <p className="hj-overview-panel-empty">
              {nothingRead
                ? "No values were read, so nothing can be marked in or out of range."
                : notJudgedLine ?? "Everything in this report is within range."}
            </p>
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

      {findings.length > 0 ? (
        <div className="hj-overview-panel hj-overview-named" aria-label="Named on this report">
          <div className="hj-overview-panel-head">
            <i className="ti ti-clipboard-text" aria-hidden />
            <h2>Named on this report</h2>
          </div>
          <ul className="hj-overview-named-list">
            {findings.map((f) => (
              <li key={f.key}>
                <span className={`hj-overview-sev s-${f.severity}`}>{SEVERITY_LABEL[f.severity]}</span>
                <div>
                  <strong>{f.label}</strong>
                  {f.detail ? <p>{f.detail}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {checkLines.length > 0 ? (
        <div className="hj-overview-panel hj-overview-check" role="note" aria-label="Lines to check">
          <div className="hj-overview-panel-head">
            <i className="ti ti-eye-check" aria-hidden />
            <h2>Check these lines against your paper report</h2>
          </div>
          <p className="hj-overview-check-lead">
            These lines carry lab values but were hard to read on the scan. Compare each one with the printed report
            before relying on the results read from it.
          </p>
          <ul className="hj-overview-check-list">
            {checkLines.slice(0, MAX_CHECK_LINES).map((line, i) => (
              <li key={`${i}-${line}`}>
                <code>{line}</code>
              </li>
            ))}
          </ul>
          {checkLines.length > MAX_CHECK_LINES ? (
            <p className="hj-overview-check-lead">and {checkLines.length - MAX_CHECK_LINES} more.</p>
          ) : null}
        </div>
      ) : null}

      {notes.length > 0 ? (
        <div className="hj-overview-panel hj-overview-notes" aria-label="Notes from the analysis">
          <div className="hj-overview-panel-head">
            <i className="ti ti-info-circle" aria-hidden />
            <h2>Notes from the analysis</h2>
          </div>
          <ul>
            {notes.map((n, i) => (
              <li key={`${i}-${n.slice(0, 24)}`}>{n}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="hj-overview-meta">
        Report analyzed {formatCardDate(analyzedAt)}
        {filename ? ` · ${filename}` : ""}
        {pages ? ` · ${pages}` : ""}
        {organs.length ? ` · Focus: ${organs.slice(0, 4).join(", ")}` : ""}
      </p>
    </section>
  );
}
