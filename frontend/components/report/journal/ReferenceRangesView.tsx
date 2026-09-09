"use client";

/**
 * Reference-ranges library — the trained "correct measurement" for every lab
 * element, its graded bands, and the source it was trained from. This is the
 * cross-check surface: where each range comes from.
 */
import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { HjModuleLoader } from "./HjModuleLoader";

type Band = { min?: number; max?: number; label: string; status: string };
type Source = { org: string; guideline?: string; year?: number; url?: string };
type RefElement = {
  key: string;
  name: string;
  unit: string;
  panel: string;
  normal: string;
  bands: Band[];
  source: Source;
  note?: string | null;
};

function bandText(b: Band, unit: string): string {
  const u = unit ? ` ${unit}` : "";
  if (b.min !== undefined && b.max !== undefined) return `${b.min}–${b.max}${u}`;
  if (b.max !== undefined) return `< ${b.max}${u}`;
  if (b.min !== undefined) return `≥ ${b.min}${u}`;
  return "—";
}

export function ReferenceRangesView() {
  const [elements, setElements] = useState<RefElement[] | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch(apiUrl("/api/report/reference/catalog"))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { elements?: RefElement[] } | null) => {
        if (!cancelled && d?.elements) setElements(d.elements);
      })
      .catch(() => {
        if (!cancelled) setElements([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<string, RefElement[]>();
    const needle = q.trim().toLowerCase();
    for (const e of elements ?? []) {
      if (needle && !e.name.toLowerCase().includes(needle) && !e.panel.toLowerCase().includes(needle)) continue;
      map.set(e.panel, [...(map.get(e.panel) ?? []), e]);
    }
    return map;
  }, [elements, q]);

  const sources = useMemo(() => {
    const s = new Set<string>();
    for (const e of elements ?? []) s.add(e.source.org);
    return [...s];
  }, [elements]);

  return (
    <section className="hj-view">
      <p className="hj-view-lead">
        Every element’s <strong>correct measurement</strong> (reference range), its graded bands, and{" "}
        <strong>where the reference came from</strong> — cross-check it all here. These trained ranges
        drive the verdict when a report is analyzed.
      </p>

      <input
        className="hj-ref-search"
        type="text"
        placeholder="Search element or panel… (e.g. LDL, thyroid)"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      {elements === null ? (
        <HjModuleLoader label="Loading reference library…" />
      ) : elements.length === 0 ? (
        <p className="hj-empty">The library needs the backend running to appear.</p>
      ) : (
        <>
          <div className="hj-res-progress">
            <div className="hj-res-progress-row">
              <strong>{elements.length} elements trained</strong>
              <span>{sources.length} sources · {grouped.size} panels</span>
            </div>
          </div>

          {[...grouped.entries()].map(([panel, els]) => (
            <div className="hj-res-block" key={panel}>
              <h3>
                {panel} <span className="hj-res-count">{els.length}</span>
              </h3>
              {els.map((e) => (
                <div className="hj-ref-row" key={e.key}>
                  <div className="hj-ref-main">
                    <strong>{e.name}</strong>
                    <span className="hj-ref-normal">
                      Normal: {e.normal || "—"}
                    </span>
                  </div>
                  <div className="hj-ref-bands">
                    {e.bands.map((b, i) => (
                      <span key={i} className={`hj-ref-band s-${b.status}`}>
                        {b.label}: {bandText(b, e.unit)}
                      </span>
                    ))}
                  </div>
                  <div className="hj-ref-source">
                    source:{" "}
                    {e.source.url ? (
                      <a href={e.source.url} target="_blank" rel="noopener noreferrer">
                        {e.source.org} ↗
                      </a>
                    ) : (
                      e.source.org
                    )}
                    {e.source.guideline ? ` — ${e.source.guideline}` : ""}
                    {e.source.year ? ` (${e.source.year})` : ""}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
