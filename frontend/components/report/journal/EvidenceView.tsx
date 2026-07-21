"use client";

/**
 * Evidence — the audit trail: for every marker that needs care (and each
 * detected disease), the exact classical passages the guidance draws on —
 * which book, which lines, how strong the match. One batched request.
 */
import { useEffect, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { nutritionForElement } from "../../../lib/nutrition-elements";
import type { ElementOrganAnalysis, DiseaseHit } from "../../../lib/types";
import { passageProvenance, type ClassicalPassage } from "./shared";

type EvidenceGroup = {
  key: string;
  kind: "element" | "disease";
  label: string;
  passages: ClassicalPassage[];
};

export function EvidenceView({
  needs,
  diseases
}: {
  needs: ElementOrganAnalysis[];
  diseases: DiseaseHit[];
}) {
  const [groups, setGroups] = useState<EvidenceGroup[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const els = needs.slice(0, 12).map((a) => {
        const foods = (nutritionForElement(a.elementKey, a.status)?.eat ?? [])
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
  }, [needs, diseases]);

  const labelFor = (g: EvidenceGroup) =>
    g.kind === "element"
      ? needs.find((a) => a.elementKey === g.key)?.elementName ?? g.label
      : diseases.find((d) => d.slug === g.key)?.name ?? g.label;

  return (
    <section className="hj-view">
      <p className="hj-view-lead">
        Har recommendation ka source — kaun sa granth, kaun si line, kitna semantic match. Line numbers{" "}
        <code>data/ayurveda-books/&lt;book&gt;.txt</code> file ke hain — kholkar khud cross-check kar sakte ho.
      </p>

      {failed ? (
        <p className="hj-empty">Evidence needs the backend running (port 3333).</p>
      ) : groups === null ? (
        <p className="hj-empty">Searching the shastras for every marker…</p>
      ) : groups.length === 0 ? (
        <p className="hj-empty">Nothing flagged in this report — no evidence lookup needed. 🌿</p>
      ) : (
        groups.map((g) => (
          <div className="hj-evi-group" key={`${g.kind}-${g.key}`}>
            <h3>
              {g.kind === "disease" ? "🩺" : "🧪"} {labelFor(g)}
              <span className="hj-evi-kind">{g.kind === "disease" ? "disease" : "lab marker"}</span>
            </h3>
            {g.passages.length === 0 ? (
              <p className="hj-classical-empty">No indexed passages matched yet — corpus is still growing.</p>
            ) : (
              g.passages.map((p, i) => (
                <div className="hj-evi-row" key={`${p.sourceId}-${i}`}>
                  <div className="hj-evi-meta">
                    <strong>{p.sourceTitle}</strong>
                    <span>{passageProvenance(p) || "position unknown"}</span>
                    {p.url ? (
                      <a
                        href={p.url.replace(/\/download\/([^/]+).*$/, "/details/$1")}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        archive ↗
                      </a>
                    ) : null}
                  </div>
                  <blockquote>“{p.quote}”</blockquote>
                  {p.localPath ? <code className="hj-evi-path">{p.localPath}</code> : null}
                </div>
              ))
            )}
          </div>
        ))
      )}
    </section>
  );
}
