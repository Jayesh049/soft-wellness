"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "../ds/icons";
import { CountUp } from "../ds/Metric";
import { organArtUrl, type OrganArt } from "../../lib/ds/disease-visuals";
import { timeAgo } from "../ds/format";
import type { ActivityItem } from "../shell/hooks";

export type HeroStats = {
  modelCount: number;
  imagingCount: number;
  clinicalCount: number;
  signalCount: number;
  sampleCount: number;
  avgImagingAccuracy: number | null;
  measuredImaging: number;
  imagingAccuracies: { name: string; acc: number }[];
  topAccuracy: number | null;
};

const i = (n: number): CSSProperties => ({ ["--ds-i" as string]: n });

/* ---- Brain / organ lens ------------------------------------------------------ */
export function OrganLens({ organ = "brain", stats, variant = "orb" }: { organ?: OrganArt; stats: HeroStats; variant?: "orb" | "specimen" }) {
  const chips =
    variant === "orb"
      ? [
          { k: "Disease models", v: `${stats.modelCount}`, pos: "tl", icon: "layout-grid" as const },
          { k: "Imaging · Clinical · Signal", v: `${stats.imagingCount} · ${stats.clinicalCount} · ${stats.signalCount}`, pos: "br", icon: "scan-line" as const },
          ...(stats.topAccuracy != null
            ? [{ k: "Best held-out accuracy", v: `${Math.round(stats.topAccuracy * 100)}%`, pos: "bl", icon: "target" as const }]
            : [])
        ]
      : [{ k: "Luminous anatomy", v: organ.charAt(0).toUpperCase() + organ.slice(1), pos: "br", icon: "sparkles" as const }];
  return (
    <div className={`ds-hv-lens ds-hv-lens--${variant}`} aria-hidden>
      <div className="ds-hv-lens__halo" />
      <svg className="ds-hv-lens__rings" viewBox="0 0 400 400">
        <circle cx="200" cy="200" r="190" pathLength="1" style={i(0)} />
        <circle cx="200" cy="200" r="164" pathLength="1" style={i(1)} strokeDasharray="0.012 0.018" />
        <circle cx="200" cy="200" r="138" pathLength="1" style={i(2)} />
      </svg>
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <span key={n} className="ds-hv-lens__node" style={{ ...i(n), ["--a" as string]: `${n * 60 + 18}deg` }} />
      ))}
      <div className="ds-hv-lens__core">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={organArtUrl(organ)} alt="" width={360} height={360} decoding="async" fetchPriority="high" />
      </div>
      {chips.map((c, n) => (
        <div key={c.k} className={`ds-hv-chip ds-hv-chip--${c.pos}`} style={i(n)}>
          <span className="ds-hv-chip__ico">
            <Icon name={c.icon} size={14} />
          </span>
          <span>
            <span className="ds-hv-chip__v">{c.v}</span>
            <span className="ds-hv-chip__k">{c.k}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---- Botanical ---------------------------------------------------------------- */
export function Botanical({ compact }: { compact?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - (r.left + r.width / 2)) / r.width;
      const y = (e.clientY - (r.top + r.height / 2)) / r.height;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--px", x.toFixed(3));
        el.style.setProperty("--py", y.toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <div ref={ref} className={`ds-hv-botanical${compact ? " ds-hv-botanical--compact" : ""}`} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-hv-botanical__vine" src="/ds/botany/vine-tr.webp" alt="" width={1400} height={933} decoding="async" />
      <div className="ds-hv-botanical__sun" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-hv-botanical__leaf" src="/ds/botany/leaf.webp" alt="" width={560} height={560} decoding="async" />
      <svg className="ds-hv-botanical__sprigs" viewBox="0 0 300 300">
        <path className="ds-hv-sprig" style={i(0)} d="M60 250 C 90 190, 130 150, 190 120" />
        <path className="ds-hv-sprig" style={i(1)} d="M120 180 C 112 160, 118 142, 136 132 C 146 150, 140 168, 120 180 Z" />
        <path className="ds-hv-sprig" style={i(2)} d="M158 140 C 160 118, 172 104, 192 100 C 194 122, 182 136, 158 140 Z" />
        <path className="ds-hv-sprig" style={i(3)} d="M92 214 C 78 200, 76 182, 88 168 C 102 182, 104 200, 92 214 Z" />
      </svg>
    </div>
  );
}

/* ---- Neural constellation: the platform's real modules, connected ---------- */
const NODES: Array<{ x: number; y: number; r: number }> = [
  { x: 260, y: 190, r: 15 },
  { x: 110, y: 92, r: 6 },
  { x: 420, y: 80, r: 6 },
  { x: 455, y: 250, r: 6 },
  { x: 92, y: 290, r: 6 },
  { x: 270, y: 340, r: 5 },
  { x: 190, y: 60, r: 3.5 },
  { x: 350, y: 140, r: 3.5 },
  { x: 175, y: 210, r: 3.5 },
  { x: 360, y: 300, r: 3.5 },
  { x: 40, y: 180, r: 3 },
  { x: 500, y: 160, r: 3 },
  { x: 220, y: 120, r: 2.5 },
  { x: 320, y: 230, r: 2.5 }
];
const EDGES: Array<[number, number]> = [
  [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 6], [6, 12], [12, 0], [2, 7], [7, 0], [3, 13], [13, 0],
  [4, 8], [8, 0], [5, 9], [9, 3], [1, 10], [10, 4], [2, 11], [11, 3], [7, 13], [8, 12]
];

export function Constellation({ stats }: { stats: HeroStats }) {
  const labels = [
    { n: 1, t: "Imaging", v: stats.imagingCount, icon: "scan-line" as const },
    { n: 2, t: "Clinical", v: stats.clinicalCount, icon: "stethoscope" as const },
    { n: 3, t: "Signal", v: stats.signalCount, icon: "activity" as const },
    { n: 4, t: "Reports", v: null, icon: "file-search" as const },
    { n: 5, t: "Chat", v: null, icon: "message-circle" as const }
  ];
  return (
    <div className="ds-hv-net" aria-hidden>
      <svg viewBox="0 0 540 400" preserveAspectRatio="xMidYMid meet">
        <defs>
          <radialGradient id="ds-net-core" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--ds-ai)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--ds-ai)" stopOpacity="0" />
          </radialGradient>
        </defs>
        {EDGES.map(([a, b], k) => {
          const A = NODES[a]!;
          const B = NODES[b]!;
          return <line key={k} className="ds-hv-net__edge" style={i(k)} x1={A.x} y1={A.y} x2={B.x} y2={B.y} pathLength={1} />;
        })}
        <circle className="ds-hv-net__glow" cx={NODES[0]!.x} cy={NODES[0]!.y} r="70" fill="url(#ds-net-core)" />
        {NODES.map((p, k) => (
          <circle key={k} className={`ds-hv-net__node${k === 0 ? " ds-hv-net__node--core" : ""}`} style={i(k)} cx={p.x} cy={p.y} r={p.r} />
        ))}
      </svg>
      {labels.map((l, k) => {
        const p = NODES[l.n]!;
        return (
          <div key={l.t} className="ds-hv-net__label" style={{ ...i(k), left: `${(p.x / 540) * 100}%`, top: `${(p.y / 400) * 100}%` }}>
            <Icon name={l.icon} size={13} />
            {l.t}
            {l.v != null ? <b>{l.v}</b> : null}
          </div>
        );
      })}
      <div className="ds-hv-net__core-label" style={{ left: `${(NODES[0]!.x / 540) * 100}%`, top: `${(NODES[0]!.y / 400) * 100}%` }}>
        <Icon name="brain-circuit" size={20} />
      </div>
    </div>
  );
}

/* ---- Scan: one validation sample, read once -------------------------------- */
export function ScanFrame({ image, accuracy, label }: { image: string; accuracy: number | null | undefined; label: string }) {
  return (
    <figure className="ds-hv-scan" aria-label={`${label} validation sample`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image} alt={`${label} — validation sample used in the Test Lab`} decoding="async" />
      <div className="ds-hv-scan__grid" aria-hidden />
      <div className="ds-hv-scan__line" aria-hidden />
      {(["tl", "tr", "bl", "br"] as const).map((c) => (
        <span key={c} className={`ds-hv-scan__corner ds-hv-scan__corner--${c}`} aria-hidden />
      ))}
      <div className="ds-hv-scan__tag ds-hv-scan__tag--1" style={i(0)}>
        <span className="ds-hv-scan__dot" /> Input normalized
      </div>
      <div className="ds-hv-scan__tag ds-hv-scan__tag--2" style={i(1)}>
        <span className="ds-hv-scan__dot" /> Features extracted
      </div>
      <div className="ds-hv-scan__tag ds-hv-scan__tag--3" style={i(2)}>
        <span className="ds-hv-scan__dot ds-hv-scan__dot--ai" />
        {accuracy != null ? `Held-out accuracy ${Math.round(accuracy * 100)}%` : "Scored by the model"}
      </div>
      <figcaption className="ds-hv-scan__cap">{label} · validation sample</figcaption>
    </figure>
  );
}

/* ---- Metrics: real held-out accuracy ---------------------------------------- */
export function AccuracyChart({ stats, focus = "imaging" }: { stats: HeroStats; focus?: "imaging" | "clinical" }) {
  const rows = stats.imagingAccuracies.slice(0, 5);
  if (focus === "clinical") {
    return (
      <div className="ds-hv-metric">
        <div className="ds-hv-metric__big">
          <CountUp value={stats.clinicalCount} />
        </div>
        <div className="ds-hv-metric__label">Clinical risk models scoring the fields you enter</div>
        <ul className="ds-hv-metric__list">
          {["Framingham-style heart risk", "CKD-EPI kidney staging", "NAFLD liver scoring", "CHA₂DS₂-VASc stroke risk", "ACC/AHA blood pressure"].map((t, k) => (
            <li key={t} style={i(k)}>
              <Icon name="circle-check" size={15} /> {t}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="ds-hv-metric">
      <div className="ds-hv-metric__big">
        {stats.avgImagingAccuracy != null ? <CountUp value={Math.round(stats.avgImagingAccuracy * 100)} suffix="%" /> : "—"}
      </div>
      <div className="ds-hv-metric__label">
        Mean held-out accuracy across {stats.measuredImaging} trained imaging model{stats.measuredImaging === 1 ? "" : "s"}
      </div>
      <div className="ds-hv-bars">
        {rows.map((r, k) => (
          <div key={r.name} className="ds-hv-bar" style={i(k)}>
            <span className="ds-hv-bar__name">{r.name}</span>
            <span className="ds-hv-bar__track">
              <span className="ds-hv-bar__fill" style={{ ["--v" as string]: r.acc }} />
            </span>
            <span className="ds-hv-bar__v">{Math.round(r.acc * 100)}%</span>
          </div>
        ))}
      </div>
      <p className="ds-hv-metric__note">Not clinical validation — measured on held-out public/synthetic test sets.</p>
    </div>
  );
}

/* ---- Timeline: recent real activity, or where to begin ---------------------- */
export function TimelineVisual({ items }: { items: ActivityItem[] }) {
  const rows =
    items.length > 0
      ? items.slice(0, 4).map((a) => ({ k: a.id, t: a.title, m: `${a.meta} · ${timeAgo(a.at)}`, icon: a.kind === "chat" ? "message-circle" : a.kind === "report" ? "file-text" : a.kind === "imaging" ? "scan-line" : "stethoscope" }))
      : [
          { k: "s1", t: "Upload a de-identified lab report", m: "Report Analyzer", icon: "file-up" },
          { k: "s2", t: "Run a detector on a validation sample", m: "Test Lab", icon: "scan-search" },
          { k: "s3", t: "Ask the care assistant a question", m: "Patient Chat", icon: "message-circle" },
          { k: "s4", t: "Revisit everything in one timeline", m: "History", icon: "history" }
        ];
  return (
    <div className="ds-hv-timeline">
      <div className="ds-hv-timeline__head">
        <span className="ds-eyebrow">{items.length ? "Recently" : "Start here"}</span>
      </div>
      <ol>
        {rows.map((r, k) => (
          <li key={r.k} style={i(k)}>
            <span className="ds-hv-timeline__ico">
              <Icon name={r.icon as Parameters<typeof Icon>[0]["name"]} size={15} />
            </span>
            <span className="ds-hv-timeline__text">
              <span className="ds-hv-timeline__t">{r.t}</span>
              <span className="ds-hv-timeline__m">{r.m}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---- Breath: one guided cycle (4s in · 6s out) -------------------------------- */
export function BreathCircle() {
  return (
    <div className="ds-hv-breath" aria-hidden>
      <span className="ds-hv-breath__ring ds-hv-breath__ring--3" />
      <span className="ds-hv-breath__ring ds-hv-breath__ring--2" />
      <span className="ds-hv-breath__ring ds-hv-breath__ring--1" />
      <span className="ds-hv-breath__core">
        <span className="ds-hv-breath__in">Breathe in</span>
        <span className="ds-hv-breath__out">Breathe out</span>
      </span>
    </div>
  );
}

/* ---- Story --------------------------------------------------------------------- */
export function StoryArt() {
  return (
    <div className="ds-hv-story" aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-hv-story__vine" src="/ds/botany/vine.webp" alt="" width={1400} height={933} decoding="async" />
      <span className="ds-hv-story__quote">“</span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-hv-story__leaf" src="/ds/botany/sprig-three.webp" alt="" width={560} height={560} decoding="async" />
    </div>
  );
}

/* ---- Conversation: the assistant's real welcome + suggested prompts --------- */
const WELCOME =
  "Hello — I'm your care assistant. Ask me anything about your health, symptoms or medications. This is educational support, not a clinical diagnosis.";
const PROMPTS = ["Start with vitamin D", "Start with cholesterol", "Share tips"];

export function ConversationPreview() {
  const [typing, setTyping] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setTyping(false), 1500);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="ds-hv-convo" aria-hidden>
      <div className="ds-hv-convo__head">
        <span className="ds-avatar ds-avatar--soft" style={{ ["--av" as string]: "30px" }}>
          <Icon name="leaf" size={15} />
        </span>
        <span>
          <b>Care Assistant</b>
          <span className="ds-hv-convo__online">
            <span className="ds-live-dot" /> Online
          </span>
        </span>
      </div>
      {typing ? (
        <div className="ds-hv-convo__bubble ds-hv-convo__typing">
          <span />
          <span />
          <span />
        </div>
      ) : (
        <div className="ds-hv-convo__bubble">{WELCOME}</div>
      )}
      <div className="ds-hv-convo__chips">
        {PROMPTS.map((p, k) => (
          <span key={p} className="ds-hv-convo__chip" style={i(k)}>
            {p}
          </span>
        ))}
      </div>
    </div>
  );
}
