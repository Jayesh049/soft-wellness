"use client";

import { useEffect, useState } from "react";

type ModelStatus = {
  id: string;
  label: string;
  category: string;
  trained: boolean;
  path: string;
  trainCmd: string;
  notes: string;
};

type StatusResponse = {
  models: ModelStatus[];
  checkedAt: string;
};

const BADGE_STYLES = {
  ready: { bg: "rgba(34,197,94,.12)", border: "rgba(34,197,94,.3)", color: "var(--risk-low)", label: "Ready" },
  missing: { bg: "rgba(239,68,68,.12)", border: "rgba(239,68,68,.3)", color: "var(--risk-high)", label: "Not trained" },
  optional: { bg: "rgba(234,179,8,.12)", border: "rgba(234,179,8,.3)", color: "var(--risk-med)", label: "Optional" },
};

const CAT_ICONS: Record<string, string> = {
  clinical: "🩺",
  imaging: "🔬",
  signal: "📡",
  corpus: "📚",
};

function Badge({ state }: { state: "ready" | "missing" | "optional" }) {
  const s = BADGE_STYLES[state];
  return (
    <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".05em", padding: "2px 8px", borderRadius: 4, background: s.bg, border: `1px solid ${s.border}`, color: s.color }}>
      {s.label}
    </span>
  );
}

function ModelCard({ m }: { m: ModelStatus }) {
  const state: "ready" | "missing" | "optional" = m.trained ? "ready" : m.category === "corpus" ? "optional" : "missing";
  return (
    <div style={{ background: "color-mix(in srgb, var(--txt) 3%, transparent)", border: "1px solid var(--bdr,var(--surface2))", borderRadius: 10, padding: "14px 16px", marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 700, fontSize: 13 }}>{m.label}</span>
        <Badge state={state} />
        <span style={{ fontSize: 10, color: "var(--txt3,#666)", marginLeft: "auto" }}>
          {CAT_ICONS[m.category] ?? "🤖"} {m.category}
        </span>
      </div>
      <div style={{ fontSize: 10, color: "var(--txt3,#666)", fontFamily: "monospace", background: "rgba(0,0,0,.3)", borderRadius: 6, padding: "5px 10px", marginBottom: m.trained ? 0 : 8 }}>
        {m.path}
      </div>
      {!m.trained && (
        <>
          <div style={{ fontSize: 11, color: "var(--txt2,#aaa)", marginBottom: 6 }}>{m.notes}</div>
          <div style={{ fontSize: 10, fontFamily: "monospace", background: "rgba(96,165,250,.07)", border: "1px solid rgba(96,165,250,.2)", borderRadius: 6, padding: "5px 10px", color: "#60a5fa" }}>
            $ {m.trainCmd}
          </div>
        </>
      )}
      {m.trained && (
        <div style={{ fontSize: 11, color: "var(--risk-low)", marginTop: 4 }}>✓ {m.notes}</div>
      )}
    </div>
  );
}

export function MlTrainingStatus() {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/ml/status")
      .then((r) => r.json())
      .then((d: StatusResponse) => { setData(d); setLoading(false); })
      .catch(() => { setErr("Could not reach backend — is the server running?"); setLoading(false); });
  }, []);

  const ready = data?.models.filter((m) => m.trained).length ?? 0;
  const total = data?.models.length ?? 0;

  return (
    <div style={{ maxWidth: 720 }}>
      {/* Header */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: "var(--txt,#eee)", marginBottom: 6 }}>
          🤖 ML Training Status
        </div>
        <div style={{ fontSize: 13, color: "var(--txt3,#888)", lineHeight: 1.6 }}>
          All models run locally — no paid API needed. Training uses your own data.
          {data && (
            <span style={{ marginLeft: 10, fontSize: 11, background: "rgba(34,197,94,.1)", border: "1px solid rgba(34,197,94,.3)", color: "var(--risk-low)", padding: "2px 8px", borderRadius: 4 }}>
              {ready} / {total} models ready
            </span>
          )}
        </div>
      </div>

      {loading && (
        <div style={{ color: "var(--txt3,#888)", fontSize: 13, padding: 20 }}>
          <span style={{ display: "inline-block", width: 14, height: 14, border: "2px solid var(--acc,#60a5fa)", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.8s linear infinite", marginRight: 8, verticalAlign: "middle" }} />
          Checking model files…
        </div>
      )}
      {err && <div style={{ color: "var(--risk-high)", fontSize: 13, padding: "12px 16px", background: "rgba(239,68,68,.08)", border: "1px solid rgba(239,68,68,.2)", borderRadius: 8 }}>{err}</div>}

      {data && (
        <>
          {(["clinical", "signal", "imaging", "corpus"] as const).map((cat) => {
            const cats = data.models.filter((m) => m.category === cat);
            if (!cats.length) return null;
            return (
              <div key={cat} style={{ marginBottom: 28 }}>
                <div style={{ fontSize: "9.5px", fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "var(--txt3,#666)", marginBottom: 10 }}>
                  {CAT_ICONS[cat]} {cat} models
                </div>
                {cats.map((m) => <ModelCard key={m.id} m={m} />)}
              </div>
            );
          })}
          <div style={{ fontSize: 10, color: "var(--txt3,#666)", marginTop: 8 }}>
            Last checked: {new Date(data.checkedAt).toLocaleTimeString()}
            &nbsp;·&nbsp;
            <button type="button" onClick={() => { setLoading(true); setData(null); fetch("/api/ml/status").then(r => r.json()).then(d => { setData(d); setLoading(false); }); }}
              style={{ background: "none", border: "none", color: "var(--acc,#60a5fa)", cursor: "pointer", fontSize: 10, padding: 0 }}>
              Refresh
            </button>
          </div>
        </>
      )}
    </div>
  );
}
