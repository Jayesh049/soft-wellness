"use client";

/**
 * Passage page viewer: only the cited lines (highlighted) plus a short window
 * around them. Never opens the whole book or a local file path.
 * A dialog: focus moves in and stays in, Escape closes, focus returns after.
 */
import { useEffect, useRef, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { useModalA11y } from "../../../lib/use-modal-a11y";
import { JournalButton, passageProvenance, type ClassicalPassage } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";
import { cleanScannedText, clipText } from "./plain-text";

type PageLine = { n: number; text: string; hit: boolean };

type PagePayload = {
  ok: boolean;
  sourceId: string;
  title?: string | null;
  author?: string | null;
  totalLines: number;
  highlight: { lineStart: number; lineEnd: number };
  window: { from: number; to: number };
  lines: PageLine[];
  error?: string;
};

/** "unavailable": this book has no page text here; "error": the request failed or took too long. */
type PageFailure = "unavailable" | "error";

const PAGE_TIMEOUT_MS = 20_000;

function cleanQuote(s: string): string {
  return s
    .replace(/[^\S\n]+/g, " ")
    .replace(/[^\x20-\x7E\u0900-\u097F\n'’"“”.,;:!?()\-]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function PassagePageViewer({
  passage,
  onClose
}: {
  passage: ClassicalPassage & { english?: string };
  onClose: () => void;
}) {
  const [data, setData] = useState<PagePayload | null>(null);
  const [failed, setFailed] = useState<PageFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useModalA11y(true, onClose, panelRef);

  useEffect(() => {
    let cancelled = false;
    const sid = passage.sourceId;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the last page as this effect fetches the passage's page
    setData(null);
    setFailed(null);
    if (!sid) {
      setFailed("unavailable");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), PAGE_TIMEOUT_MS);
    const qs = new URLSearchParams({
      sourceId: sid,
      lineStart: String(passage.lineStart ?? 1),
      lineEnd: String(passage.lineEnd ?? passage.lineStart ?? 1),
      pad: "16"
    });
    void fetch(apiUrl(`/api/ayurveda/passage-page?${qs}`), { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PagePayload | null) => {
        if (cancelled) return;
        if (d?.ok && d.lines?.length) setData(d);
        else setFailed("unavailable");
      })
      .catch(() => {
        if (!cancelled) setFailed("error");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [passage, attempt]);

  const book = (data?.title || passage.sourceTitle || "Classical text").replace(/\s*\(.*$/, "");
  const quote = cleanScannedText(cleanQuote(passage.english ?? passage.quote));

  return (
    <div className="hj-page-modal" role="dialog" aria-modal="true" aria-labelledby="hj-page-title">
      <button type="button" className="hj-page-backdrop" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div className="hj-page-panel" ref={panelRef}>
        <button type="button" className="hj-page-x" onClick={onClose} aria-label="Close">
          <i className="ti ti-x" aria-hidden />
        </button>
        <header className="hj-page-head">
          <span className="hj-page-kicker">Matched lines</span>
          <h2 id="hj-page-title">{book}</h2>
          <p>
            {data?.author ? `${data.author} · ` : ""}
            {passageProvenance(passage) || "Highlighted passage"}
            {data ? ` · of ${data.totalLines.toLocaleString()} lines` : ""}
          </p>
        </header>

        {quote ? (
          <blockquote className="hj-page-summary">
            “{clipText(quote, 280)}”
          </blockquote>
        ) : null}

        <div className="hj-page-sheet" role="region" aria-label="Book page">
          {failed === "unavailable" ? (
            <p className="hj-page-note">
              The page text for this book is not available here. The quote above is the passage that
              matched.
            </p>
          ) : failed === "error" ? (
            <div className="hj-page-note" role="alert">
              <p>The page did not load. Check your connection and try again.</p>
              <JournalButton variant="outline" size="sm" icon="ti-refresh" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </JournalButton>
            </div>
          ) : data === null ? (
            <HjModuleLoader label="Opening the matched lines" />
          ) : (
            <pre className="hj-page-lines">
              {data.lines.map((ln) => (
                <span key={ln.n} className={`hj-page-line${ln.hit ? " hit" : ""}`}>
                  <span className="hj-page-ln">{ln.n}</span>
                  {ln.hit ? <span className="sr-only">Matched line: </span> : null}
                  <span className="hj-page-tx">{(ln.text && cleanScannedText(ln.text)) || " "}</span>
                </span>
              ))}
            </pre>
          )}
        </div>

        <footer className="hj-page-foot">
          <span>Only the matched lines and a few around them are shown, not the whole book.</span>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
