"use client";

/**
 * Resources — the source library behind the recommendations, with LIVE
 * pipeline status: downloaded → queued → training now → trained / failed.
 * Polls /api/ayurveda/catalog every 10s while the section is open.
 */
import { useEffect, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { SOURCE_LABELS } from "../../../lib/nutrition-kb";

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
  samhita: "Samhitas & classical medicine",
  nutrition: "Nighantus & materia medica (foods)",
  yoga: "Yoga texts",
  other: "More classical texts"
};

const MODERN = ["WHO", "ICMR-NIN", "ADA", "HARVARD", "NIH", "MAYO"];

function StatusPill({ s }: { s: CatalogSource }) {
  if (s.live === "trained")
    return <span className="hj-res-trained">✓ trained ({s.ingestedChunks})</span>;
  if (s.live === "training") return <span className="hj-res-live">🔄 training now…</span>;
  if (s.live === "queued") return <span className="hj-res-queued">⏳ downloaded — waiting to train</span>;
  if (s.live === "failed") return <span className="hj-res-failed">✗ download failed (will retry)</span>;
  return <span className="hj-res-pending">not downloaded yet</span>;
}

export function ResourcesView({
  citations
}: {
  citations: Array<{ sourceTitle: string; url?: string }>;
}) {
  const [data, setData] = useState<CatalogResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(apiUrl("/api/ayurveda/catalog"));
        const d = res.ok ? ((await res.json()) as CatalogResponse) : null;
        if (!cancelled && d?.ok) setData(d);
      } catch {
        /* backend off — keep last state */
      }
    }
    void load();
    const t = setInterval(load, 10_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  const sources = data?.sources ?? null;
  const grouped = new Map<string, CatalogSource[]>();
  for (const s of sources ?? []) {
    const tag = s.tag && TAG_LABEL[s.tag] ? s.tag : "other";
    grouped.set(tag, [...(grouped.get(tag) ?? []), s]);
  }
  const order = ["veda", "upanishad", "nutrition", "samhita", "yoga", "other"];
  const trained = (sources ?? []).filter((s) => s.live === "trained").length;
  const downloaded = (sources ?? []).filter((s) => s.downloaded || s.live === "trained").length;
  const current = (sources ?? []).find((s) => s.live === "training");
  const totalChunks = (sources ?? []).reduce((n, s) => n + s.ingestedChunks, 0);

  const uniqueCites = citations.filter(
    (c, i, arr) => c.sourceTitle && arr.findIndex((x) => x.sourceTitle === c.sourceTitle) === i
  );

  return (
    <section className="hj-view">
      {sources !== null ? (
        <div className={`hj-res-progress${data?.trainingActive ? " live" : ""}`}>
          <div className="hj-res-progress-row">
            <strong>
              {data?.trainingActive ? "🔄 Training chal rahi hai" : "Training paused / idle"}
            </strong>
            <span>
              {trained}/{sources.length} trained · {downloaded}/{sources.length} downloaded ·{" "}
              {totalChunks.toLocaleString()} passages indexed
            </span>
          </div>
          <div className="hj-res-bar" aria-hidden>
            <i style={{ width: `${sources.length ? Math.round((trained / sources.length) * 100) : 0}%` }} />
          </div>
          {current ? (
            <p className="hj-res-current">
              Abhi train ho rahi hai: <strong>{current.title}</strong>
            </p>
          ) : null}
        </div>
      ) : null}

      <details className="hj-res-group hj-res-how">
        <summary>❓ How this works — download se training tak</summary>
        <ol className="hj-res-steps">
          <li>
            <strong>1 · Download</strong> — har granth Internet Archive se plain-text me{" "}
            <code>data/ayurveda-books/</code> folder me aata hai (sab pre-1928 public domain).
          </li>
          <li>
            <strong>2 · Chunking</strong> — book ka text ~1400-akshar ke chhote tukdo (passages) me kata
            jaata hai, taaki ek sawaal ka jawab ek passage me mil sake.
          </li>
          <li>
            <strong>3 · Embedding</strong> — har passage ka number-vector banta hai{" "}
            <em>aapke apne computer par</em> (koi data bahar nahi jaata, koi API cost nahi).
          </li>
          <li>
            <strong>4 · Store</strong> — vectors database me save hote hain. Isi ko “training” kehte
            hain — jitne zyada passages, utna behtar.
          </li>
          <li>
            <strong>5 · Answer</strong> — jab aapka lab marker (jaise LDL High) aata hai, system
            “cholesterol + foods” jaisa sawaal banakar sabse milte-julte passages nikaalta hai — wahi
            quotes “🕉 From the classical texts” me source ke naam ke saath dikhte hain.
          </li>
        </ol>
        <p className="hj-res-note">
          Yeh page har 10 second khud refresh hota hai — status live badalta dikhega. “download failed”
          waali books archive.org ke rate-limit ki wajah se hain; downloader dobara chalane par aa jaati
          hain aur training unhe khud utha leti hai.
        </p>
      </details>

      {uniqueCites.length ? (
        <div className="hj-res-block">
          <h3>Cited in this report</h3>
          {uniqueCites.slice(0, 6).map((c) => (
            <p className="hj-res-item" key={c.sourceTitle}>
              {c.url ? (
                <a href={c.url} target="_blank" rel="noopener noreferrer">
                  {c.sourceTitle} ↗
                </a>
              ) : (
                c.sourceTitle
              )}
            </p>
          ))}
        </div>
      ) : null}

      <div className="hj-res-block">
        <h3>Modern guidelines</h3>
        <p className="hj-res-modern">{MODERN.map((id) => SOURCE_LABELS[id] ?? id).join(" · ")}</p>
      </div>

      <div className="hj-res-block">
        <h3>
          Classical Sanskrit library
          {sources !== null ? (
            <span className="hj-res-count">
              {trained}/{sources.length} texts trained
            </span>
          ) : null}
        </h3>
        {sources === null ? (
          <p className="hj-empty">Opening the library…</p>
        ) : sources.length === 0 ? (
          <p className="hj-empty">The library needs the backend running to list its texts.</p>
        ) : (
          order
            .filter((tag) => grouped.get(tag)?.length)
            .map((tag) => (
              <details className="hj-res-group" key={tag} open={tag === "veda" || tag === "nutrition"}>
                <summary>
                  {TAG_LABEL[tag]} <span className="hj-res-count">{grouped.get(tag)!.length}</span>
                </summary>
                {grouped.get(tag)!.map((s) => (
                  <p className={`hj-res-item${s.live === "training" ? " live" : ""}`} key={s.id}>
                    {s.url ? (
                      <a
                        href={s.url.replace(
                          /\/download\/.*$/,
                          `/details/${s.url.split("/download/")[1]?.split("/")[0] ?? ""}`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {s.title} ↗
                      </a>
                    ) : (
                      s.title
                    )}
                    <StatusPill s={s} />
                    {s.downloaded ? (
                      <code className="hj-res-path" title="Local file — open at the cited line to cross-check">
                        data/ayurveda-books/{s.id}.txt
                      </code>
                    ) : null}
                  </p>
                ))}
              </details>
            ))
        )}
      </div>
    </section>
  );
}
