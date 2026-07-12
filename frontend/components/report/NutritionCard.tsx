"use client";

import { useState } from "react";
import {
  type NutritionEntry,
  type FoodItem,
  entrySourceRefs,
  sourceLabel
} from "../../lib/nutrition-kb";

type ClassicPassage = { sourceTitle: string; sourceId: string; url?: string; quote: string };

function Chip({ f, easy }: { f: FoodItem; easy?: boolean }) {
  return (
    <span className={`nutri-chip${easy ? " easy" : ""}`} title={f.why}>
      <span className="nutri-emoji" aria-hidden>{f.emoji}</span>
      {f.name}
    </span>
  );
}

/**
 * Curated "foods that heal" card. Always renders from the offline KB; lazily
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
  const sources = entrySourceRefs(entry);

  async function loadClassics() {
    if (loading || classics) return;
    setLoading(true);
    setTried(true);
    try {
      const qs = new URLSearchParams();
      if (organSlug) qs.set("organ", organSlug);
      if (diseaseSlug) qs.set("disease", diseaseSlug);
      const r = await fetch(`/api/nutrition/sources?${qs.toString()}`);
      const data = (await r.json().catch(() => ({}))) as { ok?: boolean; passages?: ClassicPassage[] };
      setClassics(data.passages ?? []);
    } catch {
      setClassics([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="nutri-card">
      <div className="nutri-head">🍎 {title}</div>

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

      {entry.note && <div className="nutri-note">🌿 {entry.note}</div>}

      {sources.length > 0 && (
        <div className="nutri-srcs">
          <span className="nutri-srcs-lbl">Sources</span>
          {sources.map((s) => (
            <span className="nutri-src" key={s}>{sourceLabel(s)}</span>
          ))}
        </div>
      )}

      <div className="nutri-classics">
        {!tried ? (
          <button type="button" className="nutri-classics-btn" onClick={loadClassics}>
            📖 From the classics (Ayurveda) →
          </button>
        ) : loading ? (
          <span className="nutri-note">Searching the texts…</span>
        ) : classics && classics.length > 0 ? (
          classics.map((p, i) => (
            <div className="nutri-quote" key={i}>
              “{p.quote}”
              <span className="nutri-quote-src">— {p.sourceTitle}</span>
            </div>
          ))
        ) : (
          <span className="nutri-note">
            No indexed passages yet — run <code>npm run db:train-ayurveda</code> to ground these with quotes.
          </span>
        )}
      </div>

      <div className="nutri-disclaimer">Educational guidance — personalise with your doctor or dietitian.</div>
    </div>
  );
}
