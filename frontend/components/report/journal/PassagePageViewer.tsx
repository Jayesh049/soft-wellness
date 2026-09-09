"use client";

/**
 * Passage page viewer — shows only the cited lines (highlighted) plus a short
 * surrounding window. Never opens the whole book / local file path.
 */
import { useEffect, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { passageProvenance, type ClassicalPassage } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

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
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const sid = passage.sourceId;
    if (!sid) {
      setFailed(true);
      return;
    }
    const qs = new URLSearchParams({
      sourceId: sid,
      lineStart: String(passage.lineStart ?? 1),
      lineEnd: String(passage.lineEnd ?? passage.lineStart ?? 1),
      pad: "16"
    });
    void fetch(apiUrl(`/api/ayurveda/passage-page?${qs}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: PagePayload | null) => {
        if (cancelled) return;
        if (d?.ok && d.lines?.length) setData(d);
        else setFailed(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [passage]);

  const book = (data?.title || passage.sourceTitle || "Classical text").replace(/\s*\(.*$/, "");
  const quote = cleanQuote(passage.english ?? passage.quote);

  return (
    <div className="hj-page-modal" role="dialog" aria-modal="true" aria-labelledby="hj-page-title">
      <button type="button" className="hj-page-backdrop" aria-label="Close" onClick={onClose} />
      <div className="hj-page-panel">
        <button type="button" className="hj-page-x" onClick={onClose} aria-label="Close">
          ×
        </button>
        <header className="hj-page-head">
          <span className="hj-page-kicker">Cited page</span>
          <h3 id="hj-page-title">{book}</h3>
          <p>
            {data?.author ? `${data.author} · ` : ""}
            {passageProvenance(passage) || "Highlighted passage"}
            {data ? ` · of ${data.totalLines.toLocaleString()} lines` : ""}
          </p>
        </header>

        {quote ? (
          <blockquote className="hj-page-summary">
            “{quote.length > 280 ? `${quote.slice(0, 277)}…` : quote}”
          </blockquote>
        ) : null}

        <div className="hj-page-sheet">
          {failed ? (
            <p className="hj-empty">
              Local page text isn’t available for this source yet. The quote above is still the matched
              evidence — full book download isn’t opened here on purpose.
            </p>
          ) : data === null ? (
            <HjModuleLoader label="Opening cited lines…" />
          ) : (
            <pre className="hj-page-lines">
              {data.lines.map((ln) => (
                <span key={ln.n} className={`hj-page-line${ln.hit ? " hit" : ""}`}>
                  <span className="hj-page-ln">{ln.n}</span>
                  <span className="hj-page-tx">{ln.text || " "}</span>
                </span>
              ))}
            </pre>
          )}
        </div>

        <footer className="hj-page-foot">
          <span>Only the cited window — not the whole book.</span>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
