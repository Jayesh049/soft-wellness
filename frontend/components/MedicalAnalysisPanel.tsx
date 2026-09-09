"use client";

import type { ElementOrganAnalysis } from "../lib/types";

const URGENCY_COLORS = {
  routine: {
    bg: "color-mix(in srgb, var(--risk-low) 10%, transparent)",
    border: "color-mix(in srgb, var(--risk-low) 30%, transparent)",
    text: "var(--risk-low)",
    label: "Routine"
  },
  soon: {
    bg: "color-mix(in srgb, var(--risk-med) 10%, transparent)",
    border: "color-mix(in srgb, var(--risk-med) 30%, transparent)",
    text: "var(--risk-med)",
    label: "See doctor soon"
  },
  urgent: {
    bg: "color-mix(in srgb, var(--risk-high) 10%, transparent)",
    border: "color-mix(in srgb, var(--risk-high) 30%, transparent)",
    text: "var(--risk-high)",
    label: "Urgent"
  }
};

const STATUS_COLORS: Record<ElementOrganAnalysis["status"], { text: string; label: string }> = {
  low: { text: "var(--acc)", label: "LOW" },
  normal: { text: "var(--risk-low)", label: "NORMAL" },
  high: { text: "var(--risk-high)", label: "HIGH" },
  abnormal: { text: "var(--risk-med)", label: "ABNORMAL" },
  // Reported for completeness, no reference range — neutral, never an alert.
  informational: { text: "var(--muted)", label: "REFERENCE ONLY" }
};

function ElementCard({ item }: { item: ElementOrganAnalysis }) {
  const urg = URGENCY_COLORS[item.urgency];
  const st = STATUS_COLORS[item.status];
  const isNormal = item.status === "normal";

  return (
    <div
      style={{
        background: "var(--surface2)",
        border: `1px solid ${isNormal ? "var(--bdr)" : urg.border}`,
        borderRadius: 10,
        padding: "12px 14px",
        marginBottom: 10
      }}
    >
      {/* Header row */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 700, fontSize: 13 }}>{item.elementName}</span>
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: ".05em",
            color: st.text,
            background: `${st.text}22`,
            border: `1px solid ${st.text}44`,
            borderRadius: 4,
            padding: "1px 6px"
          }}
        >
          {st.label}
        </span>
        {!isNormal && (
          <span
            style={{
              fontSize: 10,
              background: urg.bg,
              border: `1px solid ${urg.border}`,
              color: urg.text,
              borderRadius: 4,
              padding: "1px 6px",
              fontWeight: 600
            }}
          >
            {urg.label}
          </span>
        )}
        <span style={{ fontSize: 11, color: "var(--txt3, #888)", marginLeft: "auto" }}>
          {item.organName}
        </span>
      </div>

      {/* Measured value */}
      {item.measuredValue !== undefined && (
        <div style={{ fontSize: 11, color: "var(--txt2, #aaa)", marginBottom: 4 }}>
          Your value: <strong style={{ color: isNormal ? "#52c46a" : st.text }}>{item.measuredValue} {item.measuredUnit ?? ""}</strong>
        </div>
      )}

      {/* Organ mechanism */}
      {item.organMechanism && (
        <div style={{ fontSize: 11, color: "var(--txt3, #888)", fontStyle: "italic", marginBottom: 6 }}>
          {item.organMechanism}
        </div>
      )}

      {/* What it means */}
      {item.whatItMeans && (
        <div style={{ fontSize: 12, color: "var(--txt2, #aaa)", lineHeight: 1.5, marginBottom: 8 }}>
          {item.whatItMeans}
        </div>
      )}

      {/* How to fix */}
      {item.howToFix.length > 0 && (
        <div>
          <div
            style={{
              fontSize: 9.5,
              fontWeight: 700,
              letterSpacing: ".07em",
              textTransform: "uppercase",
              color: "var(--txt3, #888)",
              marginBottom: 4
            }}
          >
            Guidance
          </div>
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            {item.howToFix.map((step, i) => (
              <li key={i} style={{ fontSize: 11, color: "var(--txt2, #aaa)", marginBottom: 3, lineHeight: 1.5 }}>
                {step}
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Citations */}
      {item.citations.length > 0 && (
        <div style={{ marginTop: 8, borderTop: "1px solid rgba(255,255,255,.05)", paddingTop: 6 }}>
          {item.citations.map((c, i) => (
            <div key={i} style={{ fontSize: 9.5, color: "var(--txt3, #888)" }}>
              {c.url ? (
                <a
                  href={c.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: "var(--accent, #60a5fa)", textDecoration: "none" }}
                >
                  {c.sourceTitle || c.sourceId}
                </a>
              ) : (
                <span>{c.sourceTitle || c.sourceId}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type Props = {
  analyses: ElementOrganAnalysis[];
  note?: string;
};

export function MedicalAnalysisPanel({ analyses, note }: Props) {
  if (!analyses.length && !note) return null;

  if (!analyses.length && note) {
    return (
      <div
        style={{
          fontSize: 11,
          color: "var(--txt3, #888)",
          padding: "10px 14px",
          background: "rgba(0,0,0,.2)",
          border: "1px solid var(--bdr, #2a2a2a)",
          borderRadius: 10,
          marginTop: 16
        }}
      >
        🔬 {note}
      </div>
    );
  }

  const abnormal = analyses.filter((a) => a.status !== "normal");
  const normal = analyses.filter((a) => a.status === "normal");

  return (
    <div style={{ marginTop: 20 }}>
      <div
        style={{
          fontSize: "9.5px",
          fontWeight: 600,
          letterSpacing: ".1em",
          textTransform: "uppercase",
          color: "var(--txt3, #888)",
          marginBottom: 4
        }}
      >
        MBBS Medical Analysis — Lab Elements & Organs
        <span
          style={{
            marginLeft: 8,
            fontSize: 9,
            background: "rgba(96,165,250,.15)",
            color: "#60a5fa",
            border: "1px solid rgba(96,165,250,.3)",
            borderRadius: 4,
            padding: "1px 5px",
            verticalAlign: "middle"
          }}
        >
          {analyses.length} elements · medical corpus
        </span>
      </div>
      <p
        style={{ fontSize: 11, color: "var(--txt3, #888)", marginBottom: 14, lineHeight: 1.5 }}
      >
        Each lab element mapped to its responsible organ, with plain-language interpretation and guidance.
        Sources: Gray's Anatomy, Osler's Medicine, Howell's Physiology, Todd's Clinical Diagnosis, and more.
      </p>

      {abnormal.length > 0 && (
        <>
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "#e05555",
              textTransform: "uppercase",
              letterSpacing: ".06em",
              marginBottom: 8
            }}
          >
            Abnormal / Flagged ({abnormal.length})
          </div>
          {abnormal.map((a) => (
            <ElementCard key={a.elementKey} item={a} />
          ))}
        </>
      )}

      {normal.length > 0 && (
        <details style={{ marginTop: abnormal.length ? 14 : 0 }}>
          <summary
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "#52c46a",
              textTransform: "uppercase",
              letterSpacing: ".06em",
              cursor: "pointer",
              marginBottom: 8,
              userSelect: "none"
            }}
          >
            Normal Values ({normal.length}) — click to expand
          </summary>
          {normal.map((a) => (
            <ElementCard key={a.elementKey} item={a} />
          ))}
        </details>
      )}

      <div
        style={{
          marginTop: 12,
          fontSize: 9.5,
          color: "var(--txt3, #888)",
          fontStyle: "italic"
        }}
      >
        Educational only — not medical advice. Based on public-domain pre-1928 medical literature. Consult your doctor for diagnosis and treatment.
      </div>
    </div>
  );
}
