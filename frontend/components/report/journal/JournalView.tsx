"use client";

/** Past reports: every analyzed report (Postgres when signed in, else this browser). */
import { useEffect, useState } from "react";
import { listEntries, isJournalSynced, type JournalEntry, type JournalMarker } from "../../../lib/journal-store";
import { JournalBadge, JournalCard, JournalEmptyState, formatJournalDate } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

/** At most this many results that need attention are named per report; the rest are counted. */
const MAX_NAMED = 5;

/** A saved result's status in the journal's words; null when it does not need attention. */
function attentionWord(m: JournalMarker): string | null {
  if (m.status === "high") return "High";
  if (m.status === "low") return "Low";
  if (m.status === "abnormal") return "Out of range";
  return null;
}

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
    <section className="hj-view hj-entries-view">
      <p className="hj-view-lead hj-entries-where">
        <i className="ti ti-device-floppy" aria-hidden />
        {isJournalSynced()
          ? "Saved to your account."
          : "Saved in this browser only. Sign in to keep them with your account."}
      </p>

      {entries === null ? (
        <HjModuleLoader label="Opening past reports" />
      ) : entries.length === 0 ? (
        <JournalEmptyState title="No saved reports yet" icon="ti-book">
          This report appears here once it is saved.
        </JournalEmptyState>
      ) : (
        <div className="hj-entry-list">
          {entries.map((e) => {
            const isCurrent = e.analyzedAt === currentIso;
            const flagged = e.markers
              .map((m) => ({ name: m.elementName, word: attentionWord(m) }))
              .filter((m): m is { name: string; word: string } => m.word !== null);
            return (
              <JournalCard as="article" padding="compact" reveal className={`hj-entry${isCurrent ? " current" : ""}`} key={e.id}>
                <header>
                  <time dateTime={e.analyzedAt}>{formatJournalDate(e.analyzedAt, { time: true })}</time>
                  {isCurrent ? (
                    <JournalBadge tone="info" className="hj-entry-badge">
                      This report
                    </JournalBadge>
                  ) : null}
                  <JournalBadge
                    tone={e.needsCare ? "crit" : "good"}
                    icon={e.needsCare ? "ti-alert-circle" : "ti-circle-check"}
                    className="hj-entry-count"
                  >
                    {e.needsCare ? `${e.needsCare} need${e.needsCare === 1 ? "s" : ""} attention` : "All in range"}
                  </JournalBadge>
                </header>
                {e.filename ? (
                  <p className="hj-entry-file">
                    <i className="ti ti-file-text" aria-hidden />
                    {e.filename}
                  </p>
                ) : null}
                {flagged.length ? (
                  <ul className="hj-entry-markers" aria-label="Results that need attention">
                    {flagged.slice(0, MAX_NAMED).map((m, i) => (
                      <li key={`${m.name}-${i}`}>
                        {m.name}: <strong>{m.word}</strong>
                      </li>
                    ))}
                    {flagged.length > MAX_NAMED ? (
                      <li className="hj-entry-more">and {flagged.length - MAX_NAMED} more</li>
                    ) : null}
                  </ul>
                ) : null}
              </JournalCard>
            );
          })}
        </div>
      )}
    </section>
  );
}
