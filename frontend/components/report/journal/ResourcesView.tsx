"use client";

/**
 * Resources: the books and guidelines behind the journal's suggestions, and
 * whether each classical text can be searched for passages yet. The list
 * refreshes every 10 seconds while the section is open.
 */
import { useEffect, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { SOURCE_LABELS } from "../../../lib/nutrition-kb";
import { HjModuleLoader } from "./HjModuleLoader";
import { noDashes } from "./plain-copy";
import { JournalBadge, JournalEmptyState, JournalErrorState } from "./shared";

type LiveState = "trained" | "training" | "queued" | "failed" | "pending";

type CatalogSource = {
  id: string;
  title: string;
  author: string | null;
  tag: string | null;
  url: string | null;
  ingestedChunks: number;
  downloaded: boolean;
  live: LiveState;
};

type CatalogResponse = {
  ok: boolean;
  trainingActive: boolean;
  currentId: string | null;
  sources: CatalogSource[];
};

const TAG_LABEL: Record<string, string> = {
  veda: "Vedas",
  upanishad: "Upanishads",
  samhita: "Samhitas and classical medicine",
  nutrition: "Nighantus and materia medica (foods)",
  yoga: "Yoga texts",
  other: "More classical texts"
};

const MODERN = ["WHO", "ICMR-NIN", "ADA", "HARVARD", "NIH", "MAYO"];

/**
 * How long one load may take before the page says so and offers a retry.
 * The library list takes about 12 seconds to build on the server today.
 */
const LOAD_TIMEOUT_MS = 30_000;
const REFRESH_MS = 10_000;

/** A plain status for each text: can it be searched for passages yet? */
function StatusPill({ s }: { s: CatalogSource }) {
  if (s.live === "trained")
    return (
      <JournalBadge tone="good" icon="ti-circle-check">
        Ready
      </JournalBadge>
    );
  if (s.live === "training") return <JournalBadge tone="info">Being added</JournalBadge>;
  if (s.live === "queued") return <JournalBadge>Waiting to be added</JournalBadge>;
  if (s.live === "failed") return <JournalBadge tone="warn">Not available right now</JournalBadge>;
  return <JournalBadge>Not added yet</JournalBadge>;
}

/** Citation titles arrive as "Reference: Org \u2014 Guideline"; show "Org, Guideline". */
function citeLabel(title: string): string {
  return noDashes(title.replace(/^\s*reference:\s*/i, ""));
}

function ExternalMark() {
  return (
    <>
      <i className="ti ti-external-link" aria-hidden />
      <span className="sr-only"> (opens in a new tab)</span>
    </>
  );
}

export function ResourcesView({
  citations
}: {
  citations: Array<{ sourceTitle: string; url?: string }>;
}) {
  const [data, setData] = useState<CatalogResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let inFlight: AbortController | null = null;
    async function load() {
      if (inFlight) return;
      const ctrl = new AbortController();
      inFlight = ctrl;
      const timer = setTimeout(() => ctrl.abort(), LOAD_TIMEOUT_MS);
      try {
        const res = await fetch(apiUrl("/api/ayurveda/catalog"), { signal: ctrl.signal });
        const d = res.ok ? ((await res.json()) as CatalogResponse) : null;
        if (cancelled) return;
        if (d?.ok) {
          setData(d);
          setFailed(false);
        } else {
          setFailed(true);
        }
      } catch {
        // Offline or too slow: a list already shown stays; otherwise the page offers a retry.
        if (!cancelled) setFailed(true);
      } finally {
        clearTimeout(timer);
        inFlight = null;
      }
    }
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
      inFlight?.abort();
    };
  }, [attempt]);

  function retry() {
    setFailed(false);
    setAttempt((n) => n + 1);
  }

  const sources = data?.sources ?? null;
  const grouped = new Map<string, CatalogSource[]>();
  for (const s of sources ?? []) {
    const tag = s.tag && TAG_LABEL[s.tag] ? s.tag : "other";
    grouped.set(tag, [...(grouped.get(tag) ?? []), s]);
  }
  const order = ["veda", "upanishad", "nutrition", "samhita", "yoga", "other"];
  const ready = (sources ?? []).filter((s) => s.live === "trained").length;

  const uniqueCites = citations.filter(
    (c, i, arr) => c.sourceTitle && arr.findIndex((x) => x.sourceTitle === c.sourceTitle) === i
  );

  return (
    <section className="hj-view hj-res-view">
      {sources !== null && sources.length > 0 ? (
        <p className="hj-res-line">
          {ready === sources.length ? `All ${sources.length}` : `${ready} of ${sources.length}`} classical texts can be
          searched for passages. Matching passages appear in Evidence and Lifestyle.
        </p>
      ) : null}

      {uniqueCites.length ? (
        <div className="hj-res-block">
          <h2>Cited in this report</h2>
          <ul className="hj-res-list">
            {uniqueCites.slice(0, 6).map((c) => (
              <li className="hj-res-item" key={c.sourceTitle}>
                {c.url ? (
                  <a href={c.url} target="_blank" rel="noopener noreferrer">
                    {citeLabel(c.sourceTitle)}
                    <ExternalMark />
                  </a>
                ) : (
                  citeLabel(c.sourceTitle)
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="hj-res-block">
        <h2>Modern guidelines</h2>
        <p className="hj-res-modern">{MODERN.map((id) => noDashes(SOURCE_LABELS[id] ?? id)).join(" · ")}</p>
      </div>

      <div className="hj-res-block">
        <h2>
          Classical Sanskrit library
          {sources !== null && sources.length > 0 ? (
            <span className="hj-res-count">
              {ready} of {sources.length} ready
            </span>
          ) : null}
        </h2>
        {sources === null ? (
          failed ? (
            <JournalErrorState title="The library did not load" onRetry={retry} />
          ) : (
            <HjModuleLoader label="Opening the library" />
          )
        ) : sources.length === 0 ? (
          <JournalEmptyState title="No classical texts are listed yet." icon="ti-books" />
        ) : (
          order
            .filter((tag) => grouped.get(tag)?.length)
            .map((tag) => (
              <details className="hj-res-group" key={tag} open={tag === "veda" || tag === "nutrition"}>
                <summary>
                  <i className="ti ti-chevron-right hj-res-chev" aria-hidden />
                  {TAG_LABEL[tag]} <span className="hj-res-count">{grouped.get(tag)!.length}</span>
                </summary>
                <ul className="hj-res-list">
                  {grouped.get(tag)!.map((s) => (
                    <li className="hj-res-item" key={s.id}>
                      {s.url ? (
                        <a
                          href={s.url.replace(
                            /\/download\/.*$/,
                            `/details/${s.url.split("/download/")[1]?.split("/")[0] ?? ""}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {noDashes(s.title)}
                          <ExternalMark />
                        </a>
                      ) : (
                        <span>{noDashes(s.title)}</span>
                      )}
                      <StatusPill s={s} />
                    </li>
                  ))}
                </ul>
              </details>
            ))
        )}
      </div>
    </section>
  );
}
