"use client";

/**
 * Evidence — Book Shelf UI.
 * Filter by book, shelf cards with colored spines + match bar + quote.
 * "Open Highlighted Page" opens the cited-lines viewer (never the whole book).
 */
import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { nutritionForElement } from "../../../lib/nutrition-elements";
import { diseaseDisplayName } from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis, DiseaseHit, ReportPatient } from "../../../lib/types";
import { passageProvenance, type ClassicalPassage } from "./shared";
import { PassagePageViewer } from "./PassagePageViewer";
import { HjModuleLoader } from "./HjModuleLoader";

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
  shortBook: string;
  authorHint: string;
  matchPct: number | null;
  quote: string;
  markerLabel: string;
  spine: number;
};

const SPINE_COUNT = 5;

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
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<ClassicalPassage | null>(null);
  const [bookFilter, setBookFilter] = useState<string>("all");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const els = needs.slice(0, 8).map((a) => {
        const foods = (nutritionForElement(a.elementKey, a.status, patient)?.eat ?? [])
          .slice(0, 4)
          .map((f) => f.name.split(/[/(]/)[0]!.trim())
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
        const res = await fetch(apiUrl(`/api/ayurveda/evidence?${params.toString()}`));
        const d = res.ok ? ((await res.json()) as { evidence?: EvidenceGroup[] }) : null;
        if (!cancelled) {
          if (d?.evidence) setGroups(d.evidence);
          else setFailed(true);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [needs, diseases, patient]);

  // A risk range (ADA prediabetes) is labelled as one, never as the disease.
  const labelFor = (g: EvidenceGroup) => {
    if (g.kind === "element") return needs.find((a) => a.elementKey === g.key)?.elementName ?? g.label;
    const hit = diseases.find((d) => d.slug === g.key);
    return hit ? diseaseDisplayName(hit) : g.label;
  };

  const shelfItems = useMemo(() => {
    if (!groups) return [] as ShelfItem[];
    const out: ShelfItem[] = [];
    const seen = new Set<string>();
    for (const g of groups) {
      g.passages.forEach((p, i) => {
        const book = shortBookTitle(p.sourceTitle || "Unknown text");
        const quote = cleanQuote(p.quote || "");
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
          quote: quote.length > 220 ? `${quote.slice(0, 217)}…` : quote,
          markerLabel: labelFor(g),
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
      <header className="hj-evi-shelf-head">
        <div>
          <p className="hj-view-lead" style={{ marginTop: 0 }}>
            Explore recommendations by source. Tap a book to see the{" "}
            <strong>highlighted lines</strong> that matched your health — not the whole volume.
          </p>
          {diseases.length > 0 ? (
            <p className="hj-evi-conditions">
              Conditions looked up: {diseases.slice(0, 3).map((d) => diseaseDisplayName(d)).join(", ")}
            </p>
          ) : null}
        </div>
      </header>

      {failed ? (
        <p className="hj-empty">
          Could not load book passages right now. Check that the API is reachable, then refresh.
        </p>
      ) : groups === null ? (
        <HjModuleLoader label="Searching the shastras…" />
      ) : shelfItems.length === 0 ? (
        <p className="hj-empty">Nothing flagged in this report — no evidence lookup needed. 🌿</p>
      ) : (
        <>
          <div className="hj-evi-filters">
            <span className="hj-evi-filters-label">Filter by Book</span>
            <div className="hj-evi-chips" role="tablist" aria-label="Filter by book">
              <button
                type="button"
                role="tab"
                aria-selected={bookFilter === "all"}
                className={bookFilter === "all" ? "on" : ""}
                onClick={() => setBookFilter("all")}
              >
                All Books
              </button>
              {books.map((b) => (
                <button
                  key={b}
                  type="button"
                  role="tab"
                  aria-selected={bookFilter === b}
                  className={bookFilter === b ? "on" : ""}
                  onClick={() => setBookFilter(b)}
                  title={b}
                >
                  {b.length > 28 ? `${b.slice(0, 26)}…` : b}
                </button>
              ))}
            </div>
          </div>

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
                    <h4>{it.shortBook}</h4>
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
                          {it.matchPct != null ? `Match ${it.matchPct}%` : "Matched passage"}
                        </span>
                        <span className="hj-evi-match-bar" aria-hidden>
                          <i style={{ width: `${Math.max(8, it.matchPct ?? 40)}%` }} />
                        </span>
                      </div>
                      <p className="hj-evi-quote">
                        “{it.quote || "Passage matched from the classical corpus."}”
                      </p>
                      <p className="hj-evi-cite-line">
                        — {it.markerLabel}
                        {passageProvenance(it.passage) ? ` · ${passageProvenance(it.passage)}` : ""}
                      </p>
                      <div className="hj-evi-card-foot">
                        <button
                          type="button"
                          className="hj-evi-open-btn"
                          onClick={() => setOpen(it.passage)}
                        >
                          Open Highlighted Page →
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
              <span aria-hidden>💡</span> Matches are calculated using semantic similarity between your
              health context and classical Ayurvedic texts.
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
