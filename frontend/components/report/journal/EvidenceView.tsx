"use client";

/**
 * Evidence: the book passages that matched this report, one card per passage.
 * Filter by book; "Read the matched lines" opens the cited-lines viewer (never
 * the whole book). The page title and subtitle come from the journal header.
 */
import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { nutritionForElement } from "../../../lib/nutrition-elements";
import { diseaseDisplayName } from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis, DiseaseHit, ReportPatient } from "../../../lib/types";
import {
  JournalEmptyState,
  JournalErrorState,
  passageProvenance,
  type ClassicalPassage
} from "./shared";
import { PassagePageViewer } from "./PassagePageViewer";
import { HjModuleLoader } from "./HjModuleLoader";
import { cleanScannedText, clipText } from "./plain-text";

type EvidenceGroup = {
  key: string;
  kind: "element" | "disease";
  label: string;
  passages: ClassicalPassage[];
};

type ShelfItem = {
  id: string;
  passage: ClassicalPassage;
  book: string;
  /** The title as it fits on the book's cover (the full title is in the filter and the tooltip). */
  shortBook: string;
  authorHint: string;
  matchPct: number | null;
  quote: string;
  markerLabel: string;
  lines: string;
  spine: number;
};

type LoadFailure = "timeout" | "error";

const SPINE_COUNT = 5;
/** The first lookup can take tens of seconds; past this the reader gets a retry instead of an endless loader. */
const EVIDENCE_TIMEOUT_MS = 60_000;
/** After this the loader says the wait is normal. */
const EVIDENCE_SLOW_MS = 10_000;

function shortBookTitle(title: string): string {
  return title
    .replace(/\s*\(.*$/, "")
    .replace(/\s*,\s*\d{4}.*$/, "")
    .replace(/\s*—.*$/, "")
    .trim();
}

function authorHint(title: string): string {
  const m = title.match(/\(([^)]+)\)/);
  if (m) return m[1]!.split(",")[0]!.trim();
  if (/charaka/i.test(title)) return "Charaka";
  if (/sushruta|susruta/i.test(title)) return "Sushruta";
  if (/vagbhata|ashtanga/i.test(title)) return "Vagbhata";
  if (/patanjali/i.test(title)) return "Patanjali";
  if (/ramacharaka/i.test(title)) return "Ramacharaka";
  return "Classical text";
}

function cleanQuote(s: string): string {
  return s
    .replace(/[^\S\n]+/g, " ")
    .replace(/[^\x20-\x7E\u0900-\u097F\n'’"“”.,;:!?()\-–—]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** "Diabetes risk (clinical) (risk range, not a diagnosis)" reads as one bracket: "(clinical; risk range, ...)". */
function oneBracket(label: string): string {
  return label.replace(/\)\s*\(/g, "; ");
}

function spineIndex(book: string): number {
  let h = 0;
  for (let i = 0; i < book.length; i++) h = (h * 31 + book.charCodeAt(i)) >>> 0;
  return h % SPINE_COUNT;
}

export function EvidenceView({
  needs,
  diseases,
  patient
}: {
  needs: ElementOrganAnalysis[];
  diseases: DiseaseHit[];
  /** The report's patient: the food terms looked up follow the age. */
  patient?: ReportPatient | null;
}) {
  const [groups, setGroups] = useState<EvidenceGroup[] | null>(null);
  const [failed, setFailed] = useState<LoadFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const [open, setOpen] = useState<ClassicalPassage | null>(null);
  const [bookFilter, setBookFilter] = useState<string>("all");

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, EVIDENCE_TIMEOUT_MS);
    const slowTimer = window.setTimeout(() => setSlow(true), EVIDENCE_SLOW_MS);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the last answer as this effect starts a new evidence request
    setFailed(null);
    setSlow(false);
    setGroups(null);

    async function load() {
      const els = needs.slice(0, 8).map((a) => {
        const foods = (nutritionForElement(a.elementKey, a.status, patient)?.eat ?? [])
          .slice(0, 4)
          .flatMap((f) => f.searchTerms ?? [])
          .join(";");
        return `${a.elementKey}|${a.elementName}|${foods}`.replaceAll(",", ";");
      });
      const dzs = diseases.slice(0, 3).map((d) => d.slug);
      if (!els.length && !dzs.length) {
        setGroups([]);
        return;
      }
      try {
        const params = new URLSearchParams();
        if (els.length) params.set("elements", els.join(","));
        if (dzs.length) params.set("diseases", dzs.join(","));
        const res = await fetch(apiUrl(`/api/ayurveda/evidence?${params.toString()}`), {
          signal: controller.signal
        });
        const d = res.ok ? ((await res.json()) as { evidence?: EvidenceGroup[] }) : null;
        if (!cancelled) {
          if (d?.evidence) setGroups(d.evidence);
          else setFailed("error");
        }
      } catch {
        if (!cancelled) setFailed(timedOut ? "timeout" : "error");
      } finally {
        window.clearTimeout(timer);
        window.clearTimeout(slowTimer);
      }
    }
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(slowTimer);
      controller.abort();
    };
  }, [needs, diseases, patient, attempt]);

  // A risk range (ADA prediabetes) is labelled as one, never as the disease.
  const labelFor = (g: EvidenceGroup) => {
    if (g.kind === "element") return needs.find((a) => a.elementKey === g.key)?.elementName ?? g.label;
    const hit = diseases.find((d) => d.slug === g.key);
    return oneBracket(hit ? diseaseDisplayName(hit) : g.label);
  };

  const shelfItems = useMemo(() => {
    if (!groups) return [] as ShelfItem[];
    const out: ShelfItem[] = [];
    const seen = new Set<string>();
    for (const g of groups) {
      g.passages.forEach((p, i) => {
        const book = shortBookTitle(p.sourceTitle || "Unknown text");
        // Scanned book text: dashes, scan marks and running heads cleaned at render, as on Lifestyle.
        const quote = cleanScannedText(cleanQuote(p.quote || ""));
        // A passage that is only a running head cleans to nothing: it has no words to show, so no card.
        if (!quote.trim()) return;
        const key = `${p.sourceId ?? book}:${p.lineStart ?? i}:${quote.slice(0, 48)}`;
        if (seen.has(key)) return;
        seen.add(key);
        const matchPct =
          typeof p.score === "number" && Number.isFinite(p.score)
            ? Math.round(p.score <= 1 ? p.score * 100 : p.score)
            : null;
        out.push({
          id: key,
          passage: p,
          book,
          shortBook: book.length > 42 ? `${book.slice(0, 40)}…` : book,
          authorHint: authorHint(p.sourceTitle || book),
          matchPct,
          quote: clipText(quote, 220),
          markerLabel: labelFor(g),
          // The match already shows above the quote, so the line range stands alone here.
          lines: passageProvenance({ ...p, score: undefined }),
          spine: spineIndex(book)
        });
      });
    }
    out.sort((a, b) => (b.matchPct ?? 0) - (a.matchPct ?? 0));
    return out;
    // labelFor depends on needs/diseases already in groups
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groups, needs, diseases]);

  const books = useMemo(() => {
    const names: string[] = [];
    for (const it of shelfItems) {
      if (!names.includes(it.book)) names.push(it.book);
    }
    return names;
  }, [shelfItems]);

  const visible = useMemo(() => {
    if (bookFilter === "all") return shelfItems;
    return shelfItems.filter((it) => it.book === bookFilter);
  }, [shelfItems, bookFilter]);

  return (
    <section className="hj-view hj-evi-shelf">
      {diseases.length > 0 ? (
        <p className="hj-evi-conditions">
          Conditions looked up:{" "}
          {diseases
            .slice(0, 3)
            .map((d) => oneBracket(diseaseDisplayName(d)))
            .join(", ")}
        </p>
      ) : null}

      {failed ? (
        <JournalErrorState
          title={
            failed === "timeout"
              ? "The book passages are taking longer than usual"
              : "The book passages did not load"
          }
          message={
            failed === "timeout"
              ? "This can happen the first time they load. Try again in a moment."
              : "Check your connection and try again."
          }
          onRetry={() => setAttempt((n) => n + 1)}
        />
      ) : groups === null ? (
        <HjModuleLoader
          label={
            slow
              ? "Still looking through the books. The first time can take up to a minute."
              : "Finding the passages that match your report"
          }
        />
      ) : shelfItems.length === 0 ? (
        <JournalEmptyState title="No passages to show" icon="ti-book">
          {needs.length || diseases.length
            ? "The books had no lines that match this report's results."
            : "Passages are looked up for results out of range, and this report has none to look up."}
        </JournalEmptyState>
      ) : (
        <>
          <div className="hj-evi-filters">
            <span className="hj-evi-filters-label" id="hj-evi-filter-label">
              Filter by book
            </span>
            <div className="hj-evi-chips" role="group" aria-labelledby="hj-evi-filter-label">
              <button
                type="button"
                aria-pressed={bookFilter === "all"}
                className={bookFilter === "all" ? "on" : ""}
                onClick={() => setBookFilter("all")}
              >
                All books
              </button>
              {books.map((b) => (
                <button
                  key={b}
                  type="button"
                  aria-pressed={bookFilter === b}
                  className={bookFilter === b ? "on" : ""}
                  onClick={() => setBookFilter(b)}
                >
                  {b}
                </button>
              ))}
            </div>
          </div>

          {/* The original book-shelf look (leather cover, gold bands, ribbon, wooden shelf), kept by the user's choice. */}
          <div className="hj-evi-shelves">
            {visible.map((it) => (
              <article key={it.id} className={`hj-evi-book spine-${it.spine}`}>
                <div className="hj-evi-card">
                  <aside className="hj-evi-spine">
                    <span className="hj-evi-gold-band" aria-hidden />
                    <span className="hj-evi-mandala" aria-hidden>
                      <svg viewBox="0 0 64 64" width="34" height="34" fill="none">
                        <circle cx="32" cy="32" r="14" stroke="currentColor" strokeWidth="1.2" />
                        <circle cx="32" cy="32" r="7" stroke="currentColor" strokeWidth="1" />
                        <path
                          d="M32 6v10M32 48v10M6 32h10M48 32h10M14 14l7 7M43 43l7 7M50 14l-7 7M21 43l-7 7"
                          stroke="currentColor"
                          strokeWidth="1.1"
                          strokeLinecap="round"
                        />
                        <circle cx="32" cy="32" r="2.2" fill="currentColor" />
                      </svg>
                    </span>
                    <h2 title={it.book}>
                      {it.shortBook}
                      <span className="sr-only">, for {it.markerLabel}</span>
                    </h2>
                    <em>{it.authorHint}</em>
                    <span className="hj-evi-mandala small" aria-hidden>
                      ❦
                    </span>
                    <span className="hj-evi-gold-band bottom" aria-hidden />
                  </aside>
                  <div className="hj-evi-pages">
                    <span className="hj-evi-page-edge" aria-hidden />
                    <span className="hj-evi-bookmark" aria-hidden />
                    <div className="hj-evi-body">
                      <div className="hj-evi-match-row">
                        <span className="hj-evi-match-label">
                          {/* Words in common, not proof: the footer says it does not measure how well anything works. */}
                          {it.matchPct != null ? `Word match ${it.matchPct}%` : "Matched passage"}
                        </span>
                        <span className="hj-evi-match-bar" aria-hidden>
                          <i style={{ width: `${Math.max(8, it.matchPct ?? 40)}%` }} />
                        </span>
                      </div>
                      <p className="hj-evi-quote">
                        “{it.quote || "No quote text is available for this passage."}”
                      </p>
                      <p className="hj-evi-cite-line">
                        For {it.markerLabel}
                        {it.lines ? ` · ${it.lines}` : ""}
                      </p>
                      <div className="hj-evi-card-foot">
                        <button
                          type="button"
                          className="hj-evi-open-btn"
                          onClick={() => setOpen(it.passage)}
                        >
                          Read the matched lines <span aria-hidden>→</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="hj-evi-wood" aria-hidden>
                  <span />
                  <span />
                  <span />
                </div>
              </article>
            ))}
          </div>

          <footer className="hj-evi-shelf-foot">
            <p>
              <i className="ti ti-info-circle" aria-hidden />
              The match shows how closely the words of a passage match your results and the foods
              suggested for them. It does not measure how well anything works.
            </p>
            <span className="hj-evi-shelf-count">
              {visible.length} of {shelfItems.length} passages
            </span>
          </footer>
        </>
      )}

      {open ? <PassagePageViewer passage={open} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}
