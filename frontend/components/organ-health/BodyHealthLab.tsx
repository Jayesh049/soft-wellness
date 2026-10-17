"use client";

/**
 * Body Health Lab — the 3-column "anatomy lab" body-map (ported from the
 * MCPUI1 export, themed via tokens). Left: report + organ-systems list. Center:
 * body stage with glowing pins + 3D zoom. Right: organ detail with findings,
 * healing foods (ElementFoods/NutritionCard), an AI Action panel + score donut.
 * Driven entirely by the analyzed OrganReport (loadReportOrganSession()).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { OrganReport, OrganReportEntry, ElementStatus } from "../../lib/types";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { apiUrl } from "../../lib/api-base";
import { sessionFetch } from "../../lib/session-fetch";
import { OrganIconLarge } from "./organIcons";
import { NutritionCard } from "../report/NutritionCard";
import { ElementFoods } from "../report/ElementFoods";
import { nutritionForOrgan } from "../../lib/nutrition-kb";

/* status → badge tone + colour token */
type Tone = "good" | "high" | "low" | "nodata";
function toneFor(s: ElementStatus): Tone {
  if (s === "normal") return "good";
  if (s === "high") return "high";
  if (s === "low") return "low";
  return "nodata";
}
const TONE_LABEL: Record<Tone, string> = { good: "Healthy", high: "High", low: "Low", nodata: "No data" };
const TONE_VAR: Record<Tone, string> = {
  good: "var(--risk-low)",
  high: "var(--risk-high)",
  low: "var(--risk-med)",
  nodata: "var(--txt3)"
};

/* bodyRegion → human system name + sort order */
const REGION_META: Record<string, { name: string; order: number }> = {
  head: { name: "Nervous System", order: 1 },
  neck: { name: "Endocrine", order: 2 },
  chest: { name: "Cardio-Respiratory", order: 3 },
  "upper-abdomen": { name: "Hepatic & Metabolic", order: 4 },
  "mid-abdomen": { name: "Renal & Abdominal", order: 5 },
  "lower-abdomen": { name: "Lower Abdomen", order: 6 },
  skeleton: { name: "Skeletal & Blood", order: 7 }
};

/* organ slug → pin position (% of the body stage) */
const PIN_POS: Record<string, { px: number; py: number }> = {
  brain: { px: 50, py: 9 },
  thyroid: { px: 50, py: 19 },
  lungs: { px: 39, py: 30 },
  heart: { px: 55, py: 31 },
  liver: { px: 41, py: 42 },
  pancreas: { px: 57, py: 44 },
  kidney: { px: 39, py: 49 },
  immune: { px: 61, py: 48 },
  blood: { px: 50, py: 37 }
};

/** Bones pins only on both hands (viewer left / right). */
const BONES_HAND_PINS = [
  { px: 22, py: 52 }, // left hand
  { px: 78, py: 52 } // right hand (also used for zoom card anchor)
] as const;
const BONE_PRIMARY = BONES_HAND_PINS[1];

const REGION_PIN: Record<string, { px: number; py: number }> = {
  head: { px: 50, py: 10 },
  neck: { px: 50, py: 19 },
  chest: { px: 50, py: 30 },
  "upper-abdomen": { px: 46, py: 43 },
  "mid-abdomen": { px: 54, py: 49 },
  "lower-abdomen": { px: 50, py: 58 }
};
function pinFor(o: OrganReportEntry): { px: number; py: number } {
  if (o.organSlug === "bone") return BONE_PRIMARY;
  return PIN_POS[o.organSlug] ?? REGION_PIN[o.bodyRegion] ?? { px: 50, py: 50 };
}

/* organ slug → 3D model file under /organs-3d (graceful fallback otherwise) */
const MODEL_FILE: Record<string, string> = {
  heart: "heart-realistic.html",
  kidney: "kidney-realistic.html",
  stomach: "stomach-realistic.html",
  intestines: "intestines-realistic.html"
};

const BODY_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 880'><defs><radialGradient id='g' cx='50%' cy='34%' r='70%'><stop offset='0%' stop-color='#163a3f'/><stop offset='55%' stop-color='#0e2429'/><stop offset='100%' stop-color='#081417'/></radialGradient><linearGradient id='m' x1='0' y1='0' x2='0' y2='1'><stop offset='0%' stop-color='#3b6e72' stop-opacity='.55'/><stop offset='100%' stop-color='#1c4044' stop-opacity='.35'/></linearGradient></defs><rect width='600' height='880' fill='url(#g)'/><g fill='url(#m)' stroke='#5fd8d2' stroke-opacity='.14' stroke-width='1.4'><circle cx='300' cy='96' r='58'/><rect x='276' y='146' width='48' height='40' rx='18'/><circle cx='214' cy='236' r='44'/><circle cx='386' cy='236' r='44'/><path d='M214,240 Q210,206 252,202 L348,202 Q390,206 386,240 L374,470 Q368,556 318,562 L282,562 Q232,556 226,470 Z'/><rect x='150' y='238' width='48' height='250' rx='24' transform='rotate(9 174 363)'/><rect x='402' y='238' width='48' height='250' rx='24' transform='rotate(-9 426 363)'/><rect x='250' y='548' width='52' height='250' rx='26' transform='rotate(2 276 673)'/><rect x='298' y='548' width='52' height='250' rx='26' transform='rotate(-2 324 673)'/></g><g stroke='#5fd8d2' stroke-opacity='.12' stroke-width='1.2' fill='none'><path d='M255,250 H345 M250,275 H350 M248,300 H352 M250,325 H350 M255,350 H345'/><path d='M300,205 V470'/></g></svg>`;
const BODY_URI = "data:image/svg+xml;utf8," + encodeURIComponent(BODY_SVG.trim());

function Badge({ tone }: { tone: Tone }) {
  return (
    <em className={`lb-badge t-${tone}`} style={{ ["--c" as string]: TONE_VAR[tone] }}>
      <span className="lb-bdot" /> {TONE_LABEL[tone]}
    </em>
  );
}

/* ── AI Action (wires to /api/chat/patient with graceful fallback) ── */
const AI_KINDS = [
  { k: "explain", label: "Explain simply" },
  { k: "compare", label: "Compare to normal" },
  { k: "notes", label: "Copy summary" },
  { k: "quiz", label: "Quiz me" }
] as const;

/** The chat API takes questions of at most 2,000 characters; findings are trimmed to fit. */
const MAX_FINDINGS_CHARS = 1200;

function AIAction({ organ }: { organ: OrganReportEntry }) {
  const [active, setActive] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [out, setOut] = useState("");
  const cache = useRef<Record<string, string>>({});

  useEffect(() => {
    setActive(null);
    setOut("");
    setLoading(false);
    cache.current = {};
  }, [organ.organSlug]);

  const findingsText = organ.elements
    .filter((e) => e.measuredValue !== undefined)
    .map((e) => `${e.name}: ${e.measuredValue} ${e.measuredUnit ?? e.unit} (${e.status})`)
    .join("; ")
    .slice(0, MAX_FINDINGS_CHARS);

  const run = useCallback(
    async (kind: string) => {
      setActive(kind);
      if (kind === "notes") {
        // Nothing is stored anywhere: the summary goes to the clipboard, and the reply says exactly that.
        const summary = `${organ.organName} (${TONE_LABEL[toneFor(organ.overallStatus)]})\n${findingsText || "No measured values."}`;
        let copied = false;
        try {
          await navigator.clipboard.writeText(summary);
          copied = true;
        } catch {
          /* clipboard blocked */
        }
        setOut(copied ? "Copied this organ's summary and findings to your clipboard." : summary);
        return;
      }
      if (cache.current[kind]) {
        setOut(cache.current[kind]);
        setLoading(false);
        return;
      }
      setOut("");
      setLoading(true);
      const base = `Organ: ${organ.organName} (${REGION_META[organ.bodyRegion]?.name ?? organ.bodyRegion}). Findings: ${findingsText || "no abnormal values"}.`;
      const prompt =
        kind === "compare"
          ? `${base} In 3-4 plain sentences, compare these values to normal reference ranges and the clinical significance.`
          : kind === "quiz"
            ? `${base} Write ONE short multiple-choice question (A,B,C) testing understanding of this organ's status, then the correct option and a one-line rationale.`
            : `${base} In 3-4 plain sentences, explain what results like these generally mean for this organ and which questions to ask a doctor. Education only, not a diagnosis. Plain prose, no headings.`;
      let text = "";
      let why = "Live answers are unavailable";
      try {
        const res = await sessionFetch(apiUrl("/api/chat/patient"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: prompt })
        });
        if (res.ok) {
          // /api/chat/patient answers with patientText (the other names were never sent).
          const data = (await res.json()) as { patientText?: string };
          text = data.patientText ?? "";
        } else if (res.status === 429) {
          why = "Too many questions in a short time; try again in a minute";
        } else if (res.status === 503) {
          why = "Live answers are switched off right now";
        }
      } catch {
        why = "The assistant could not be reached";
      }
      if (!text.trim()) {
        const el = organ.elements.find((e) => e.status === "high" || e.status === "low") ?? organ.elements[0];
        text = `${organ.summary}${el ? `\n\n${el.name}: ${el.whyNormalMatters}` : ""}\n\n(${why}. Showing the saved note instead.)`;
      }
      cache.current[kind] = text.trim();
      setLoading(false);
      setOut(text.trim());
    },
    [organ, findingsText]
  );

  return (
    <div className="lb-ai">
      <div className="lb-ai-h">✨ AI Action</div>
      <div className="lb-ai-grid">
        {AI_KINDS.map((m) => (
          <button key={m.k} type="button" className={`lb-ai-btn${active === m.k ? " on" : ""}`} onClick={() => run(m.k)}>
            {m.label}
          </button>
        ))}
      </div>
      {(loading || out) && (
        <div className="lb-ai-out">
          <div className="lb-ai-out-h">
            {active && AI_KINDS.find((x) => x.k === active)?.label}
            {loading && " · thinking…"}
          </div>
          {loading ? (
            <div className="lb-ai-skel">
              <span />
              <span />
              <span />
            </div>
          ) : (
            <p>{out}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function BodyHealthLab({ filename }: { filename?: string }) {
  const router = useRouter();
  const [report, setReport] = useState<OrganReport | null>(null);
  const [ready, setReady] = useState(false);
  const [selSlug, setSelSlug] = useState<string | null>(null);
  const [openSystems, setOpenSystems] = useState<Record<string, boolean>>({});
  const [showPins, setShowPins] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [name, setName] = useState<string | undefined>(filename);

  useEffect(() => {
    const session = loadReportOrganSession();
    if (session?.organReport?.organs?.length) {
      setReport(session.organReport);
      setName(session.filename ?? filename);
      const withData = session.organReport.organs.filter((o) => o.hasData);
      const first = (withData[0] ?? session.organReport.organs[0])?.organSlug ?? null;
      setSelSlug(first);
    }
    setReady(true);
  }, [filename]);

  const systems = useMemo(() => {
    if (!report) return [];
    const byRegion = new Map<string, OrganReportEntry[]>();
    for (const o of report.organs) {
      const arr = byRegion.get(o.bodyRegion) ?? [];
      arr.push(o);
      byRegion.set(o.bodyRegion, arr);
    }
    return [...byRegion.entries()]
      .map(([region, organs]) => ({ region, name: REGION_META[region]?.name ?? region, order: REGION_META[region]?.order ?? 99, organs }))
      .sort((a, b) => a.order - b.order);
  }, [report]);

  useEffect(() => {
    // open the system containing the current selection
    const sys = systems.find((s) => s.organs.some((o) => o.organSlug === selSlug));
    if (sys) setOpenSystems((p) => ({ ...p, [sys.region]: true }));
  }, [systems, selSlug]);

  const organ = report?.organs.find((o) => o.organSlug === selSlug) ?? null;

  const score = useMemo(() => {
    if (!report) return { pct: 0, good: 0, total: 0 };
    const withData = report.organs.filter((o) => o.hasData);
    const good = withData.filter((o) => o.overallStatus === "normal").length;
    const total = withData.length || report.organs.length;
    return { pct: total ? Math.round((good / total) * 100) : 0, good, total };
  }, [report]);

  if (!ready) {
    return <div className="lb-empty">Loading body map…</div>;
  }
  if (!report) {
    return (
      <div className="lb-empty">
        <div className="lb-empty-card">
          <div className="lb-empty-emoji">🧬</div>
          <h2>No analyzed report yet</h2>
          <p>Analyze a lab report first — then your Body Health Lab map appears here.</p>
          <a className="lb-continue" href="/report" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", maxWidth: 240 }}>
            Open Report Analyzer →
          </a>
        </div>
      </div>
    );
  }

  const reviewed = report.organs.filter((o) => o.hasData).length;
  const pct = Math.round((reviewed / report.organs.length) * 100);
  const next = report.organs.find((o) => o.overallStatus === "high" || o.overallStatus === "low");
  const model = organ ? MODEL_FILE[organ.organSlug] : undefined;
  // Foods follow the report's patient: the age rules, and the fertility plan that fits.
  const patient = report.patient ?? null;
  const foodsEntry = organ ? nutritionForOrgan(organ, patient) : null;

  return (
    <div className="body-lab">
      <div className="lb-crumb">
        <span>Report Analyzer</span> <span className="lb-crumb-sep">›</span> <b>Body Health Lab</b>
        <a href="/report/organs?view=classic" className="lb-classic">Classic view</a>
      </div>

      <div className="lb-grid">
        {/* ── LEFT ── */}
        <aside className="lb-left">
          <div className="lb-card lb-report">
            <div className="lb-report-top">
              <div className="lb-report-ico">🧪</div>
            </div>
            <h2>Body Health Map</h2>
            <p className="lb-report-by">{name ? `Report · ${name}` : "Your analyzed report"}</p>
            <div className="lb-prog">
              <div className="lb-prog-h">
                <span>ANALYSIS</span>
                <span>{reviewed}/{report.organs.length} ORGANS ({pct}%)</span>
              </div>
              <div className="lb-prog-bar"><i style={{ width: pct + "%" }} /></div>
            </div>
            <div className="lb-report-rows">
              <div className="lb-report-row"><span>Organ systems</span><b>{systems.length}</b></div>
              <div className="lb-report-row"><span>Values measured</span><b>{report.totalMeasured}</b></div>
              <div className="lb-report-row"><span>In healthy range</span><b style={{ color: "var(--risk-low)" }}>{score.good}/{score.total}</b></div>
            </div>
          </div>

          <div className="lb-card lb-systems">
            <div className="lb-systems-h">🫀 {systems.length} Organ Systems</div>
            {systems.map((sys) => {
              const isOpen = openSystems[sys.region] ?? false;
              const hasSel = sys.organs.some((o) => o.organSlug === selSlug);
              return (
                <div className={`lb-sys${hasSel ? " has-sel" : ""}`} key={sys.region}>
                  <button className="lb-sys-head" onClick={() => setOpenSystems((p) => ({ ...p, [sys.region]: !isOpen }))}>
                    <span className="lb-sys-name">{sys.name}</span>
                    <span className="lb-sys-count">{sys.organs.length}</span>
                    <span className="lb-sys-caret">{isOpen ? "▾" : "▸"}</span>
                  </button>
                  {isOpen && (
                    <div className="lb-sys-body">
                      {sys.organs.map((o) => {
                        const tone = toneFor(o.overallStatus);
                        const sel = o.organSlug === selSlug;
                        return (
                          <button key={o.organSlug} className={`lb-orow${sel ? " on" : ""}`} onClick={() => setSelSlug(o.organSlug)}>
                            <span className={`lb-orow-mark${sel ? " play" : ""}`}>
                              {sel ? "▸" : <span className="lb-orow-dot" style={{ background: TONE_VAR[tone] }} />}
                            </span>
                            <span className="lb-orow-name">{o.organName}</span>
                            <Badge tone={tone} />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* ── CENTER ── */}
        <section className="lb-center">
          <div className="lb-stage">
            <div className="lb-bodywrap" style={{ transform: `scale(${zoom / 100})` }}>
              <img src={BODY_URI} alt="Anatomy body" className="lb-body-img" />
              {showPins &&
                report.organs.map((o) => {
                  const p = pinFor(o);
                  const sel = o.organSlug === selSlug;
                  const tone = toneFor(o.overallStatus);
                  if (o.organSlug === "bone") {
                    return (
                      <span key="bone-hands">
                        {BONES_HAND_PINS.map((a, idx) => (
                          <button
                            key={`bone-hand-${idx}`}
                            className={`lb-pin bone-hand${sel ? " on" : ""}`}
                            style={{ left: a.px + "%", top: a.py + "%", ["--c" as string]: TONE_VAR[tone] }}
                            onClick={() => setSelSlug("bone")}
                            title="Bones"
                          >
                            <span className="lb-pin-dot" />
                            {sel && <span className="lb-pin-ring" />}
                          </button>
                        ))}
                      </span>
                    );
                  }
                  return (
                    <button
                      key={o.organSlug}
                      className={`lb-pin${sel ? " on" : ""}`}
                      style={{ left: p.px + "%", top: p.py + "%", ["--c" as string]: TONE_VAR[tone] }}
                      onClick={() => setSelSlug(o.organSlug)}
                      title={o.organName}
                    >
                      <span className="lb-pin-dot" />
                      {sel && <span className="lb-pin-ring" />}
                    </button>
                  );
                })}

              {organ && (
                <div
                  className="lb-zoom"
                  style={{
                    // Clamp zoom preview inside the stage for edge organs.
                    left: `clamp(12px, calc(${pinFor(organ).px}% + ${pinFor(organ).px < 50 ? 64 : -246}px), calc(100% - 194px))`,
                    top: `clamp(12px, calc(${pinFor(organ).py}% - 70px), calc(100% - 218px))`
                  }}
                >
                  <div className="lb-zoom-box">
                    {model ? (
                      <iframe src={`/organs-3d/${model}`} title={`${organ.organName} 3D`} className="lb-zoom-iframe" />
                    ) : (
                      <div className="lb-zoom-empty">
                        <OrganIconLarge organSlug={organ.organSlug} size={64} />
                      </div>
                    )}
                  </div>
                  <div className="lb-zoom-label">{organ.organName}</div>
                </div>
              )}
            </div>
          </div>

          <div className="lb-tools">
            <div className="lb-tools-l">
              <button className={`lb-tool${showPins ? " on" : ""}`} onClick={() => setShowPins((v) => !v)} title="Toggle markers">👁</button>
              <button className="lb-tool" onClick={() => setZoom(100)} title="Reset">⟲</button>
            </div>
            <div className="lb-zoomctl">
              <button onClick={() => setZoom((z) => Math.max(70, z - 10))}>−</button>
              <span>{zoom}%</span>
              <button onClick={() => setZoom((z) => Math.min(150, z + 10))}>+</button>
            </div>
          </div>
        </section>

        {/* ── RIGHT ── */}
        <aside className="lb-right">
          {organ ? (
            <>
              <div className="lb-card lb-detail">
                <h1>{organ.organName}</h1>
                <span className="lb-detail-sys">{REGION_META[organ.bodyRegion]?.name ?? organ.bodyRegion}</span>
                <div className="lb-detail-badges">
                  <Badge tone={toneFor(organ.overallStatus)} />
                  <em className="lb-detail-score">{organ.elements.filter((e) => e.measuredValue !== undefined).length} measured</em>
                </div>
                <p className="lb-detail-desc">{organ.summary}</p>

                {organ.elements.some((e) => e.measuredValue !== undefined) && (
                  <div className="lb-findings">
                    {organ.elements
                      .filter((e) => e.measuredValue !== undefined)
                      .map((e) => (
                        <div className="lb-finding" key={e.key}>
                          <span>{e.name}</span>
                          <b style={{ color: TONE_VAR[toneFor(e.status)] }}>
                            {e.measuredValue} {e.measuredUnit ?? e.unit}
                          </b>
                        </div>
                      ))}
                  </div>
                )}

                {foodsEntry && (
                  <NutritionCard title={`Foods that heal your ${organ.organName}`} entry={foodsEntry} organSlug={organ.organSlug} />
                )}
                {organ.elements
                  .filter((e) => e.status === "high" || e.status === "low")
                  .slice(0, 3)
                  .map((e) => (
                    <ElementFoods key={e.key} elementKey={e.key} status={e.status} patient={patient} />
                  ))}

                <AIAction organ={organ} />

                <button className="lb-continue" onClick={() => router.push("/care/elements")}>
                  Continue to elements →
                </button>
              </div>

              <div className="lb-card lb-score">
                <div className="lb-score-h">🛡 Body Health Score</div>
                <div className="lb-score-row">
                  <div className="lb-donut" style={{ ["--p" as string]: score.pct }}>
                    <div className="lb-donut-in"><b>{score.pct}%</b></div>
                  </div>
                  <div className="lb-score-tx">
                    <em className="lb-score-chip">{score.pct >= 80 ? "LOOKING GOOD!" : score.pct >= 60 ? "NEEDS ATTENTION" : "ACTION NEEDED"}</em>
                    <div className="lb-score-big">{score.good} <span>/ {score.total}</span></div>
                    <span className="lb-score-sub">organs in healthy range</span>
                  </div>
                </div>
              </div>

              {next && (
                <div className="lb-card lb-next">
                  <div className="lb-next-h">▸ Next: review</div>
                  <button className="lb-next-row" onClick={() => setSelSlug(next.organSlug)}>
                    <span>{next.organName}</span>
                    <Badge tone={toneFor(next.overallStatus)} />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="lb-card lb-detail">
              <p className="lb-detail-desc">Select an organ from the list or the body map.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
