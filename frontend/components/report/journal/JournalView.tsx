"use client";

/** Journal — history of analyzed reports (Postgres when signed in, else local). */
import { useEffect, useState } from "react";
import { listEntries, isJournalSynced, type JournalEntry } from "../../../lib/journal-store";
import { formatCardDate } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

export function JournalView({ currentAnalyzedAt }: { currentAnalyzedAt: number }) {
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void listEntries().then((rows) => {
      if (!cancelled) setEntries(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentIso = new Date(currentAnalyzedAt).toISOString();

  return (
    <section className="hj-view">
      <p className="hj-view-lead">
        Every report you analyze is saved here
        {isJournalSynced() ? " — synced to your Platform account." : " — stored in this browser (sign in on Platform to sync)."}
      </p>

      {entries === null ? (
        <HjModuleLoader label="Opening your journal…" />
      ) : entries.length === 0 ? (
        <p className="hj-empty">No saved reports yet — this one will appear after it saves.</p>
      ) : (
        <div className="hj-entry-list">
          {entries.map((e) => {
            const isCurrent = e.analyzedAt === currentIso;
            const flagged = e.markers.filter((m) => m.status !== "normal");
            return (
              <article className={`hj-entry${isCurrent ? " current" : ""}`} key={e.id}>
                <header>
                  <strong>{formatCardDate(e.analyzedAt)}</strong>
                  {isCurrent ? <span className="hj-entry-badge">This report</span> : null}
                  <span className={`hj-entry-count${e.needsCare ? " alert" : ""}`}>
                    {e.needsCare ? `${e.needsCare} need care` : "all in range"}
                  </span>
                </header>
                {e.filename ? <p className="hj-entry-file">{e.filename}</p> : null}
                {flagged.length ? (
                  <p className="hj-entry-markers">
                    {flagged.slice(0, 5).map((m) => `${m.elementName} (${m.status})`).join(" · ")}
                    {flagged.length > 5 ? ` · +${flagged.length - 5} more` : ""}
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
