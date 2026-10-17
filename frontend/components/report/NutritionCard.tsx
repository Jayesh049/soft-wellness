"use client";

import { useState } from "react";
import {
  type NutritionEntry,
  type FoodItem,
  entrySourceRefs,
  sourceLabel
} from "../../lib/nutrition-kb";
import { Icon } from "../ds/icons";
import { plainDashes } from "../care/plain-dashes";

type ClassicPassage = { sourceTitle: string; sourceId: string; url?: string; quote: string };

/** A search of the texts that has not answered by then is treated as no passages. */
const CLASSICS_TIMEOUT_MS = 15_000;

function Chip({ f, easy }: { f: FoodItem; easy?: boolean }) {
  return (
    <span className={`nutri-chip${easy ? " easy" : ""}`} title={plainDashes(f.why)}>
      <span className="nutri-emoji" aria-hidden>{f.emoji}</span>
      {plainDashes(f.name)}
    </span>
  );
}

/**
 * Curated "foods that may help" card. Always renders from the offline KB; lazily
 * fetches grounded passages from the indexed Ayurveda corpus on demand.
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
        <Icon name="salad" size={16} /> {title}
      </div>

      <div className="nutri-sub">Eat more</div>
      <div className="nutri-chiprow">
        {entry.eat.map((f) => (
          <Chip key={f.name} f={f} />
        ))}
      </div>

      {entry.goEasy.length > 0 && (
        <>
          <div className="nutri-sub">Go easy on</div>
          <div className="nutri-chiprow">
            {entry.goEasy.map((f) => (
              <Chip key={f.name} f={f} easy />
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
