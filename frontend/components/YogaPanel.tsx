"use client";

import type { YogaRecommendation } from "../lib/types";
import { YogaPoseIllustration } from "./YogaPoseIllustration";

type Props = {
  yoga: YogaRecommendation | null | undefined;
  note?: string | null;
  diseaseSlug?: string;
};

function PracticeCard({ item }: { item: YogaRecommendation["asanas"][number] }) {
  return (
    <div
      style={{
        background: "var(--surface2)",
        border: "1px solid var(--bdr)",
        borderRadius: 8,
        padding: "10px 12px",
        marginBottom: 8
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ flexShrink: 0 }}>
          <YogaPoseIllustration name={item.name} />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>{item.name}</div>
          {item.purpose && (
            <div style={{ fontSize: 11, color: "var(--txt3, #888)", marginBottom: 3 }}>
              {item.purpose}
            </div>
          )}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 4 }}>
            {item.howTo && (
              <span style={{ fontSize: 11, color: "var(--txt2, #aaa)" }}>
                <strong>How:</strong> {item.howTo}
              </span>
            )}
            {item.duration && (
              <span style={{ fontSize: 11, color: "var(--txt2, #aaa)" }}>
                <strong>Duration:</strong> {item.duration}
              </span>
            )}
            {item.frequency && (
              <span style={{ fontSize: 11, color: "var(--txt2, #aaa)" }}>
                <strong>Frequency:</strong> {item.frequency}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function YogaPanel({ yoga, note, diseaseSlug: _slug }: Props) {
  if (!yoga) {
    if (!note) return null;
    return (
      <div
        style={{
          fontSize: 11,
          color: "var(--txt3, #888)",
          padding: "8px 12px",
          background: "var(--surface2)",
          border: "1px solid var(--bdr)",
          borderRadius: 8,
          marginTop: 14
        }}
      >
        🧘 {note}
      </div>
    );
  }

  return (
    <div style={{ marginTop: 20 }}>
      <div
        style={{
          fontSize: "9.5px",
          fontWeight: 600,
          letterSpacing: ".1em",
          textTransform: "uppercase",
          color: "var(--txt3, #888)",
          marginBottom: 10
        }}
      >
        Yoga &amp; Pranayama — {yoga.diseaseName}
        <span
          style={{
            marginLeft: 8,
            fontSize: 9,
            background: "color-mix(in srgb, var(--risk-low) 15%, transparent)",
            color: "var(--risk-low)",
            border: "1px solid color-mix(in srgb, var(--risk-low) 30%, transparent)",
            borderRadius: 4,
            padding: "1px 5px",
            verticalAlign: "middle"
          }}
        >
          {yoga.meta.llmProvider} · {yoga.citations.length} Vedic sources
        </span>
      </div>

      {yoga.intent && (
        <p style={{ fontSize: 12, color: "var(--txt2, #aaa)", marginBottom: 12, lineHeight: 1.5 }}>
          {yoga.intent}
        </p>
      )}

      {yoga.asanas.length > 0 && (
        <>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "var(--txt2, #aaa)",
              marginBottom: 6,
              textTransform: "uppercase",
              letterSpacing: ".06em"
            }}
          >
            Asanas ({yoga.asanas.length})
          </div>
          {yoga.asanas.map((a, i) => (
            <PracticeCard key={i} item={a} />
          ))}
        </>
      )}

      {yoga.pranayama.length > 0 && (
        <>
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "var(--txt2, #aaa)",
              margin: "14px 0 6px",
              textTransform: "uppercase",
              letterSpacing: ".06em"
            }}
          >
            Pranayama ({yoga.pranayama.length})
          </div>
          {yoga.pranayama.map((p, i) => (
            <PracticeCard key={i} item={p} />
          ))}
        </>
      )}

      {yoga.contraindications.length > 0 && (
        <div
          style={{
            marginTop: 14,
            padding: "8px 12px",
            background: "color-mix(in srgb, var(--risk-high) 8%, transparent)",
            border: "1px solid color-mix(in srgb, var(--risk-high) 20%, transparent)",
            borderRadius: 8,
            fontSize: 11
          }}
        >
          <strong style={{ color: "var(--risk-high)" }}>Contraindications:</strong>{" "}
          {yoga.contraindications.join(" · ")}
        </div>
      )}

      {yoga.citations.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div
            style={{
              fontSize: 9,
              fontWeight: 600,
              letterSpacing: ".08em",
              textTransform: "uppercase",
              color: "var(--txt3, #888)",
              marginBottom: 4
            }}
          >
            Sources
          </div>
          {yoga.citations.map((c, i) => (
            <div key={i} style={{ fontSize: 10, color: "var(--txt3, #888)", marginBottom: 3 }}>
              [{i + 1}]{" "}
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
              {c.quote ? <em> — "{c.quote.slice(0, 120)}{c.quote.length > 120 ? "…" : ""}"</em> : null}
            </div>
          ))}
        </div>
      )}

      <div
        style={{
          marginTop: 10,
          fontSize: 9,
          color: "var(--txt3, #888)",
          fontStyle: "italic"
        }}
      >
        Educational only — not medical advice. Practice under qualified guidance.
      </div>
    </div>
  );
}
