"use client";

import { useState } from "react";
import {
  type NutritionEntry,
  type FoodItem,
  entrySourceRefs,
  sourceLabel,
  ORGAN_SYSTEM_NAME
} from "../../lib/nutrition-kb";
import { Icon } from "../ds/icons";
import { plainDashes } from "../care/plain-dashes";
import { DietMark, HelpChip } from "./ElementFoods";

type ClassicPassage = { sourceTitle: string; sourceId: string; url?: string; quote: string };

/** A search of the texts that has not answered by then is treated as no passages. */
const CLASSICS_TIMEOUT_MS = 15_000;

function Chip({ f, easy }: { f: FoodItem; easy?: boolean }) {
  return (
    <span className={`nutri-chip${easy ? " easy" : ""}`} title={plainDashes(f.why)}>
      <span className="nutri-emoji" aria-hidden>{f.emoji}</span>
      {plainDashes(f.name)}
      {easy ? null : <DietMark f={f} />}
    </span>
  );
}

/**
 * Curated "foods that may help" card for one organ (buildOrganPlan, the same plan every page
 * shows). Lists how much diet can help each result behind it, then the foods; when diet has
 * little effect on every result, the list is titled as everyday foods for the body system.
 * Always renders from the offline knowledge base; lazily fetches passages from the indexed
 * Ayurveda texts on demand.
 */
export function NutritionCard({
  title,
  entry,
  organSlug,
  diseaseSlug
}: {
  title: string;
  entry: NutritionEntry;
  organSlug?: string;
  diseaseSlug?: string;
}) {
  const [classics, setClassics] = useState<ClassicPassage[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState(false);
  const sources = entrySourceRefs(entry);
  const results = entry.results ?? [];
  const system = (organSlug && ORGAN_SYSTEM_NAME[organSlug]) || null;
  // Diet has little effect on every result: say so, never "foods that may help" it.
  const support = Boolean(entry.supportOnly && system);
  const heading = support ? `Everyday foods for your ${system}` : title;

  async function loadClassics() {
    if (loading || classics) return;
    setLoading(true);
    setTried(true);
    setFailed(false);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CLASSICS_TIMEOUT_MS);
    try {
      const qs = new URLSearchParams();
      if (organSlug) qs.set("organ", organSlug);
      if (diseaseSlug) qs.set("disease", diseaseSlug);
      const r = await fetch(`/api/nutrition/sources?${qs.toString()}`, { signal: controller.signal });
      const data = (await r.json().catch(() => ({}))) as { ok?: boolean; passages?: ClassicPassage[] };
      setClassics(data.passages ?? []);
    } catch {
      setFailed(true);
      setClassics([]);
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }

  return (
    <div className="nutri-card">
      <div className="nutri-head">
        <Icon name="salad" size={16} /> {plainDashes(heading)}
      </div>

      {results.length > 0 && (
        <>
          <div className="nutri-sub">How much diet can help</div>
          <ul className="nutri-results">
            {results.map((r) => (
              <li key={r.key}>
                <span className="nutri-result-name">
                  <b>{plainDashes(r.name)}</b> <span className={`nutri-dir is-${r.direction}`}>{r.direction === "low" ? "Low" : "High"}</span>
                </span>
                <HelpChip help={r.help} />
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="nutri-sub">{support ? "Foods" : "Eat more"}</div>
      <div className="nutri-chiprow">
        {entry.eat.map((f) => (
          <Chip key={f.id} f={f} />
        ))}
      </div>
      {support && results.length > 0 && (
        <div className="nutri-note">
          They support your {system}; they do not treat {results.length === 1 ? "this result" : "these results"}.
        </div>
      )}

      {entry.goEasy.length > 0 && (
        <>
          <div className="nutri-sub">Go easy on</div>
          <div className="nutri-chiprow">
            {entry.goEasy.map((f) => (
              <Chip key={f.id} f={f} easy />
            ))}
          </div>
        </>
      )}

      {entry.note && (
        <div className="nutri-note">
          <Icon name="leaf" size={13} /> {plainDashes(entry.note)}
        </div>
      )}

      {sources.length > 0 && (
        <div className="nutri-srcs">
          <span className="nutri-srcs-lbl">Sources</span>
          {sources.map((s) => (
            <span className="nutri-src" key={s}>{plainDashes(sourceLabel(s))}</span>
          ))}
        </div>
      )}

      <div className="nutri-classics">
        {!tried ? (
          <button type="button" className="nutri-classics-btn" onClick={loadClassics}>
            <Icon name="book-open-text" size={14} /> Read what the Ayurveda texts say <Icon name="arrow-right" size={13} />
          </button>
        ) : loading ? (
          <span className="nutri-note" role="status">Searching the texts…</span>
        ) : classics && classics.length > 0 ? (
          classics.map((p, i) => (
            <div className="nutri-quote" key={i}>
              “{p.quote}”
              <span className="nutri-quote-src">{plainDashes(p.sourceTitle)}</span>
            </div>
          ))
        ) : (
          <span className="nutri-note">
            {failed
              ? "The texts could not be searched just now. Try again later."
              : "No passages from the texts are available for this yet."}
          </span>
        )}
      </div>

      <div className="nutri-disclaimer">Educational guidance. Check changes to what you eat with your doctor or dietitian.</div>
    </div>
  );
}
