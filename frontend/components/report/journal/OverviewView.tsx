"use client";

/**
 * Overview: the journal header with the headline, a three-figure summary, the
 * results that need attention and first steps, then what the analysis itself
 * said: findings named on the report (a semen analysis), lines of a scan to
 * check against the paper, and the notes.
 */
import { useId } from "react";
import type { ElementOrganAnalysis, ReportAnalysisResult, ReproductiveFinding } from "../../../lib/types";
import { countNeedsAttention, splitFindings } from "../../../lib/needs-attention";
import {
  JournalBadge,
  JournalButton,
  JournalCard,
  JournalHeader,
  LeafMark,
  statusPhrase,
  statusTone,
  type JournalTone,
  type NavId
} from "./shared";

/** At most this many unclear scan lines are listed; the rest are counted. */
const MAX_CHECK_LINES = 12;

const SEVERITY: Record<ReproductiveFinding["severity"], { label: string; tone: JournalTone }> = {
  high: { label: "Marked", tone: "crit" },
  medium: { label: "Moderate", tone: "warn" },
  low: { label: "Mild", tone: "neutral" },
  info: { label: "Note", tone: "info" }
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

/**
 * US spelling, the journal's page names and no dashes in text the analyzer
 * wrote (its notes and finding details). Number ranges read "7 to 56".
 */
function plainText(text: string): string {
  return text
    .replace(/(\d)\s*[–—]\s*(\d)/g, "$1 to $2")
    .replace(/\s*[–—]\s*/g, ", ")
    .replace(/paediatric/gi, (m) => (m[0] === "P" ? "Pediatric" : "pediatric"))
    .replace(/haemoglobin/gi, (m) => (m[0] === "H" ? "Hemoglobin" : "hemoglobin"))
    .replace(/anaemia/gi, (m) => (m[0] === "A" ? "Anemia" : "anemia"))
    .replace(/\banalysed\b/g, "analyzed")
    .replace(/\bBody Map\b/g, "body map");
}

/** The risk scores a "not computed from this report" note names, in plain words. */
const FORMULA_PLAIN: Record<string, string> = {
  "Framingham 10-year risk": "The 10-year heart risk estimate (Framingham score)",
  "CKD-EPI eGFR": "The kidney filtering estimate (eGFR)",
  "NAFLD fibrosis score": "The liver scarring estimate (NAFLD fibrosis score)",
  "ADA glucose thresholds": "The diabetes check against the ADA glucose levels"
};

/** Why a score was not worked out, from the analyzer's form-style reason. */
function plainGapReason(reason: string): string {
  const r = reason.trim().replace(/\.$/, "");
  if (/validated for adults only/i.test(r)) return ", because it is made for adults and this report is for a child.";
  const missing = /^(.+?) is required$/i.exec(r);
  if (missing) return `, because the report does not show the ${lowerFirst(missing[1]!)}.`;
  const unusable = /^(.+?) must be .+$/i.exec(r);
  if (unusable) return `, because the ${lowerFirst(unusable[1]!)} on the report could not be used.`;
  return ".";
}

/** "Systolic blood pressure" to "systolic blood pressure"; "eGFR" and "AST" stay as they are. */
function lowerFirst(s: string): string {
  return /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s;
}

/**
 * A note from the analysis in plain words, keeping its facts: no form-style
 * "is required", no "keyword matching" or "PHI", no setting names. A note
 * meant only for whoever runs the server is left out (null).
 */
export function plainNote(note: string): string | null {
  const n = note.trim();
  if (/^Set REPORT_STRICT_GATE/i.test(n)) return null;
  const gap = /^(.+?) not computed from this report:\s*(.+)$/i.exec(n);
  if (gap) {
    const name = FORMULA_PLAIN[gap[1]!] ?? `The ${gap[1]}`;
    return `${name} was not worked out from this report${plainGapReason(gap[2]!)}`;
  }
  if (/^Lab values are judged against this app's sourced reference ranges/i.test(n)) {
    return "Each result is compared with a standard range from a published source. When your lab printed a different range, the test's details in Lab results show it too. For a child, and for troponin, your lab's range decides. Possible conditions come from your results and from words found in the report.";
  }
  if (/^Educational only/i.test(n)) {
    return "A flagged result is not a diagnosis. For your privacy, remove names and other personal details from a report before you upload it.";
  }
  if (/^Warning: this document may not be a medical report/i.test(n)) {
    return "This file may not be a lab report, so some findings here may be wrong.";
  }
  if (/^Blocked: this document does not look like a medical report/i.test(n)) {
    return "This file does not look like a lab report (it may be a letter or a resume), so it was not analyzed.";
  }
  return plainText(n.replace(/the diseases in its registry/i, "the conditions it covers"));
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
  const ids = useId();
  // The same organ count as Body map and Body Health Lab (lib/needs-attention.ts).
  const organs = countNeedsAttention(result?.organReport?.organs).organs.map((o) => o.name);
  // The same results total too: results with a number are counted; findings printed in words
  // (a urine dipstick) are named on their own line.
  const { results: numbered, findings: inWords } = splitFindings(needs);
  const inWordsLine =
    inWords.length > 0 && numbered.length > 0
      ? `The lab also printed ${inWords.length} ${inWords.length === 1 ? "finding" : "findings"} in words that ${
          inWords.length === 1 ? "needs" : "need"
        } attention: ${inWords
          .slice(0, 4)
          .map((a) => a.elementName)
          .join(", ")}${inWords.length > 4 ? ` and ${inWords.length - 4} more` : ""}.`
      : null;
  const topActions = needs
    .flatMap((a) =>
      (a.howToFix ?? []).slice(0, 1).map((step) => ({ marker: a.elementName, step }))
    )
    .slice(0, 3);
  const shownNeeds = needs.slice(0, 6);
  const nothingRead = analyses.length === 0;
  const findings = result?.reproductiveFindings ?? [];
  const notes = (result?.notes ?? [])
    .filter((n) => n.trim().length > 0)
    .map(plainNote)
    .filter((n): n is string => n !== null);
  const checkLines = result?.input?.ocr?.lowConfidenceLines ?? [];
  const pages = pagesLine(result);
  const meta = [filename ? `File: ${filename}` : null, pages].filter(Boolean).join(" · ");
  // A child's values with no printed range are not judged: never counted as in range.
  const notJudged = analyses.filter((a) => a.notJudged);
  const notJudgedLine =
    notJudged.length > 0
      ? `${notJudged.length} ${notJudged.length === 1 ? "result" : "results"} ${notJudged[0]!.notJudged}: ${notJudged
          .slice(0, 4)
          .map((a) => a.elementName)
          .join(", ")}${notJudged.length > 4 ? ` and ${notJudged.length - 4} more` : ""}. Ask the pediatrician about them.`
      : null;

  // Never an all-clear for a report we could not read: "no values" is not "all in range".
  const heroTitle = nothingRead
    ? "No lab values could be read from this report"
    : numbered.length > 0
      ? `Your report has ${numbered.length} ${numbered.length === 1 ? "result that needs" : "results that need"} attention`
      : inWords.length > 0
        ? `Your report has ${inWords.length} ${inWords.length === 1 ? "finding that needs" : "findings that need"} attention`
      : notJudgedLine
        ? "Some results could not be judged"
        : "All the results we read are in range";

  const heroSub = nothingRead
    ? "Nothing here is a result. Upload the lab's original PDF or a clearer scan, and see the notes below."
    : needs.length > 0
      ? `They are listed below with a few simple first steps. Go through them with your doctor.${inWordsLine ? ` ${inWordsLine}` : ""}${notJudgedLine ? ` ${notJudgedLine}` : ""}`
      : notJudgedLine
        ? `None of the results we could judge is out of range. ${notJudgedLine}`
        : "Keep the habits that are working, and go through the report with your doctor at your next visit.";

  return (
    <section className="hj-view hj-overview-editorial">
      <JournalHeader
        className="hj-overview-head"
        title={heroTitle}
        subtitle={heroSub}
        analyzedAt={analyzedAt}
      />

      <div className="hj-overview-ribbon" role="group" aria-label="Report summary">
        <div className="hj-overview-ribbon-cell">
          <strong>{analyses.length}</strong>
          <span>Results read</span>
          <small>From this report</small>
        </div>
        <div className={`hj-overview-ribbon-cell${needs.length ? " is-alert" : ""}`}>
          <strong>{numbered.length || needs.length}</strong>
          <span>Need attention</span>
          <small>
            {inWords.length && numbered.length
              ? `High or low; ${inWords.length} more printed in words`
              : inWords.length
                ? "Printed in words, out of range"
                : "High, low or out of range"}
          </small>
        </div>
        <div className="hj-overview-ribbon-cell">
          <strong>{organs.length}</strong>
          <span>{organs.length === 1 ? "Organ" : "Organs"} involved</span>
          <small>{organs.length ? organs.slice(0, 3).join(", ") + (organs.length > 3 ? " and more" : "") : "None"}</small>
        </div>
      </div>

      <div className="hj-overview-split">
        <JournalCard as="section" className="hj-overview-panel" aria-labelledby={`${ids}-needs`}>
          <div className="hj-overview-panel-head">
            <i className="ti ti-alert-circle" aria-hidden />
            <h2 id={`${ids}-needs`}>Needs attention</h2>
          </div>
          {shownNeeds.length > 0 ? (
            <ul className="hj-overview-need-list">
              {shownNeeds.map((a) => (
                <li key={`${a.elementKey}-${a.organSlug}`}>
                  <button type="button" onClick={() => onNav("labs")}>
                    <span>{a.elementName}</span>
                    <JournalBadge tone={statusTone(a)}>{statusPhrase(a)}</JournalBadge>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hj-overview-panel-empty">
              {nothingRead
                ? "No values were read, so nothing can be marked in or out of range."
                : notJudgedLine ?? "Every result in this report is in range."}
            </p>
          )}
          {needs.length > shownNeeds.length ? (
            <p className="hj-overview-panel-more">and {needs.length - shownNeeds.length} more in Lab results</p>
          ) : null}
          <JournalButton variant="link" className="hj-overview-panel-link" iconAfter="ti-arrow-right" onClick={() => onNav("labs")}>
            View all lab results
          </JournalButton>
        </JournalCard>

        <JournalCard as="section" className="hj-overview-panel" aria-labelledby={`${ids}-steps`}>
          <div className="hj-overview-panel-head">
            <LeafMark className="hj-overview-panel-leaf" />
            <h2 id={`${ids}-steps`}>Simple first steps</h2>
          </div>
          {topActions.length > 0 ? (
            <ul className="hj-overview-action-list">
              {topActions.map((t, i) => (
                <li key={`${t.marker}-${i}`}>
                  {/* The step's number, as on Lifestyle: a check mark read as already done. */}
                  <span className="hj-overview-action-ico" aria-hidden>
                    {i + 1}
                  </span>
                  <p>
                    {plainText(t.step)}
                    <small>For {t.marker}</small>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hj-overview-panel-empty">No first steps yet. Lab results has the detail for each test.</p>
          )}
          <JournalButton variant="link" className="hj-overview-panel-link" iconAfter="ti-arrow-right" onClick={() => onNav("plan")}>
            Open the day-by-day plan
          </JournalButton>
        </JournalCard>
      </div>

      {findings.length > 0 ? (
        <JournalCard as="section" className="hj-overview-panel hj-overview-named" aria-labelledby={`${ids}-named`}>
          <div className="hj-overview-panel-head">
            <i className="ti ti-clipboard-text" aria-hidden />
            <h2 id={`${ids}-named`}>Named on this report</h2>
          </div>
          <ul className="hj-overview-named-list">
            {findings.map((f) => (
              <li key={f.key}>
                <JournalBadge tone={SEVERITY[f.severity].tone} className="hj-overview-sev">
                  {SEVERITY[f.severity].label}
                </JournalBadge>
                <div>
                  <strong>{f.label}</strong>
                  {f.detail ? <p>{plainText(f.detail)}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </JournalCard>
      ) : null}

      {checkLines.length > 0 ? (
        <JournalCard
          as="section"
          tone="attention"
          className="hj-overview-panel hj-overview-check"
          role="note"
          aria-labelledby={`${ids}-check`}
        >
          <div className="hj-overview-panel-head">
            <i className="ti ti-eye-check" aria-hidden />
            <h2 id={`${ids}-check`}>Check these lines against your paper report</h2>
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
        </JournalCard>
      ) : null}

      {notes.length > 0 ? (
        <JournalCard as="section" className="hj-overview-panel hj-overview-notes" aria-labelledby={`${ids}-notes`}>
          <div className="hj-overview-panel-head">
            <i className="ti ti-info-circle" aria-hidden />
            <h2 id={`${ids}-notes`}>Notes from the analysis</h2>
          </div>
          <ul>
            {notes.map((n, i) => (
              <li key={`${i}-${n.slice(0, 24)}`}>{n}</li>
            ))}
          </ul>
        </JournalCard>
      ) : null}

      {meta ? <p className="hj-overview-meta">{meta}</p> : null}
    </section>
  );
}
