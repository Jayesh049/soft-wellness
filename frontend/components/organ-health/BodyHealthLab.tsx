"use client";

/**
 * Body Health Lab: the 3-column "anatomy lab" body-map (ported from the
 * MCPUI1 export, themed via tokens). Left: report + organ-systems list. Center:
 * body stage with glowing pins + 3D zoom. Right: organ detail with findings,
 * foods that may help (ElementFoods/NutritionCard), an assistant panel and how
 * many results are in range.
 * Driven entirely by the analyzed OrganReport (loadReportOrganSession()).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { OrganReport, OrganReportEntry, ElementStatus } from "../../lib/types";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { countNeedsAttention } from "../../lib/needs-attention";
import { apiUrl } from "../../lib/api-base";
import { sessionFetch } from "../../lib/session-fetch";
import { OrganIconLarge } from "./organIcons";
import { NutritionCard } from "../report/NutritionCard";
import { ElementFoods, reportNutritionContext } from "../report/ElementFoods";
import { entrySourceRefs, nutritionForOrgan } from "../../lib/nutrition-kb";
import type { NutritionContext } from "../../lib/nutrition-context";
import { PageHeader } from "../ds/PageHeader";
import { Button } from "../ds/Button";
import { EmptyState, Skeleton } from "../ds/States";
import { Icon } from "../ds/icons";
import { plainDashes } from "../care/plain-dashes";

/* status → badge tone + colour token */
type Tone = "good" | "high" | "low" | "nodata";
function toneFor(s: ElementStatus): Tone {
  if (s === "normal") return "good";
  if (s === "high") return "high";
  if (s === "low") return "low";
  return "nodata";
}
const TONE_LABEL: Record<Tone, string> = { good: "In range", high: "High", low: "Low", nodata: "No data" };
/** A body system's status in the journal's words: High and Low are for single tests. */
const ORGAN_LABEL: Record<Tone, string> = { good: "In range", high: "Needs attention", low: "Needs attention", nodata: "Not tested" };
const TONE_VAR: Record<Tone, string> = {
  good: "var(--ds-success-ink, var(--risk-low))",
  high: "var(--ds-danger-ink, var(--risk-high))",
  low: "var(--ds-warning-ink, var(--risk-med))",
  nodata: "var(--txt3)"
};

/* bodyRegion → human system name + sort order */
const REGION_META: Record<string, { name: string; order: number }> = {
  head: { name: "Nervous system", order: 1 },
  neck: { name: "Endocrine", order: 2 },
  chest: { name: "Heart and lungs", order: 3 },
  "upper-abdomen": { name: "Liver and metabolism", order: 4 },
  "mid-abdomen": { name: "Kidneys and abdomen", order: 5 },
  "lower-abdomen": { name: "Lower abdomen", order: 6 },
  skeleton: { name: "Bones and blood", order: 7 }
};

/* organ slug → pin position, as % of the figure box (.lb-bodywrap has the figure's 600 x 880 shape) */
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
  { px: 26, py: 55 }, // left hand: the end of the left arm (x 154, y 486 of 600 x 880)
  { px: 74, py: 55 } // right hand (also used for zoom card anchor)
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

/* The figure sits on the stage's own (theme) background: no dark panel of its own. */
const BODY_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 880'><defs><linearGradient id='m' x1='0' y1='0' x2='0' y2='1'><stop offset='0%' stop-color='#5f8f94' stop-opacity='.42'/><stop offset='100%' stop-color='#3d6a70' stop-opacity='.3'/></linearGradient></defs><g fill='url(#m)' stroke='#3d6a70' stroke-opacity='.28' stroke-width='1.4'><circle cx='300' cy='96' r='58'/><rect x='276' y='146' width='48' height='40' rx='18'/><circle cx='214' cy='236' r='44'/><circle cx='386' cy='236' r='44'/><path d='M214,240 Q210,206 252,202 L348,202 Q390,206 386,240 L374,470 Q368,556 318,562 L282,562 Q232,556 226,470 Z'/><rect x='150' y='238' width='48' height='250' rx='24' transform='rotate(9 174 363)'/><rect x='402' y='238' width='48' height='250' rx='24' transform='rotate(-9 426 363)'/><rect x='250' y='548' width='52' height='250' rx='26' transform='rotate(2 276 673)'/><rect x='298' y='548' width='52' height='250' rx='26' transform='rotate(-2 324 673)'/></g><g stroke='#3d6a70' stroke-opacity='.18' stroke-width='1.2' fill='none'><path d='M255,250 H345 M250,275 H350 M248,300 H352 M250,325 H350 M255,350 H345'/><path d='M300,205 V470'/></g></svg>`;
const BODY_URI = "data:image/svg+xml;utf8," + encodeURIComponent(BODY_SVG.trim());

/** A system that needs attention has one colour, whichever way its tests are out of range. */
function organVar(tone: Tone): string {
  return TONE_VAR[tone === "low" ? "high" : tone];
}

function Badge({ tone }: { tone: Tone }) {
  return (
    <em className={`lb-badge t-${tone}`} style={{ ["--c" as string]: organVar(tone) }}>
      <span className="lb-bdot" aria-hidden /> {ORGAN_LABEL[tone]}
    </em>
  );
}

/* ── Assistant (wires to /api/chat/patient with graceful fallback) ── */
const AI_KINDS = [
  { k: "explain", label: "Explain simply" },
  { k: "compare", label: "Compare with the ranges" },
  { k: "notes", label: "Copy summary" },
  { k: "quiz", label: "Quiz me" }
] as const;

/** The chat API takes questions of at most 2,000 characters; findings are trimmed to fit. */
const MAX_FINDINGS_CHARS = 1200;

function AIAction({ organ }: { organ: OrganReportEntry }) {
  const [active, setActive] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [out, setOut] = useState("");
  // The caller keys this panel by organ, so a new organ starts with no answer and an
  // empty cache, and a reply still in flight for the previous organ cannot land here.
  const cache = useRef<Record<string, string>>({});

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
        const summary = `${organ.organName} (${ORGAN_LABEL[toneFor(organ.overallStatus)]})\n${findingsText || "No measured values."}`;
        let copied = false;
        try {
          await navigator.clipboard.writeText(summary);
          copied = true;
        } catch {
          /* clipboard blocked */
        }
        setOut(copied ? "Copied this organ's summary and results to your clipboard." : summary);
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
      <h3 className="lb-ai-h">
        <Icon name="sparkles" size={15} /> Ask the assistant
      </h3>
      <div className="lb-ai-grid">
        {AI_KINDS.map((m) => (
          <button key={m.k} type="button" className={`lb-ai-btn${active === m.k ? " on" : ""}`} aria-pressed={active === m.k} onClick={() => run(m.k)}>
            {m.label}
          </button>
        ))}
      </div>
      {(loading || out) && (
        <div className="lb-ai-out" aria-live="polite">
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
            <p>{plainDashes(out)}</p>
          )}
        </div>
      )}
    </div>
  );
}

function LabHeader({ name }: { name?: string }) {
  return (
    <PageHeader
      eyebrow="Report Analyzer"
      title="Body Health Lab"
      description={name ? `Your results organ by organ, from ${name}.` : "Your results organ by organ."}
      aside={
        <Button variant="secondary" size="sm" href="/report/organs?view=classic" iconLeft="list">
          Step-by-step view
        </Button>
      }
    />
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
  // The report's food context, built once from the same rows the Health Journal reads.
  const [foodCtx, setFoodCtx] = useState<NutritionContext | undefined>(undefined);
  // The organ whose every per-result food strip is open ("Show N more").
  const [allStripsFor, setAllStripsFor] = useState<string | null>(null);

  useEffect(() => {
    const session = loadReportOrganSession();
    if (session?.organReport?.organs?.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved report from sessionStorage after mount; the server render has none
      setReport(session.organReport);
      setFoodCtx(reportNutritionContext(session));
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- expands the group holding the selection whichever way it was picked; the reader can still fold groups by hand
    if (sys) setOpenSystems((p) => ({ ...p, [sys.region]: true }));
  }, [systems, selSlug]);

  const organ = report?.organs.find((o) => o.organSlug === selSlug) ?? null;

  // Each test once; the same count as Overview and Body map (lib/needs-attention.ts).
  const counts = useMemo(() => countNeedsAttention(report?.organs), [report]);

  if (!ready) {
    return (
      <div className="body-lab ds-stack" aria-label="Loading the Body Health Lab">
        <Skeleton h={40} w="40%" />
        <Skeleton h={420} r={20} />
      </div>
    );
  }
  if (!report) {
    return (
      <div className="body-lab">
        <LabHeader />
        <EmptyState
          icon="scan-search"
          title="No analyzed report yet"
          description="Analyze a lab report first. Your Body Health Lab then appears here."
          action={
            <Button variant="primary" href="/report" iconRight="arrow-right">
              Open Report Analyzer
            </Button>
          }
        />
      </div>
    );
  }

  const reviewed = report.organs.filter((o) => o.hasData).length;
  const pct = Math.round((reviewed / report.organs.length) * 100);
  // The next system to review is never the one already open.
  const next = report.organs.find(
    (o) => o.organSlug !== organ?.organSlug && (o.overallStatus === "high" || o.overallStatus === "low")
  );
  const model = organ ? MODEL_FILE[organ.organSlug] : undefined;
  // Foods follow the report's patient: the age rules, and the fertility plan that fits.
  const patient = report.patient ?? null;
  const foodsEntry = organ ? nutritionForOrgan(organ, patient, { ctx: foodCtx }) : null;
  // Foods already in the organ's list are not repeated under each test (each side on its own, by id).
  const organFoods = {
    eat: foodsEntry ? foodsEntry.eat.map((f) => f.id) : [],
    goEasy: foodsEntry ? foodsEntry.goEasy.map((f) => f.id) : []
  };
  // ...and the sources the organ's list already names are not listed again under each test.
  const organCited = foodsEntry ? entrySourceRefs(foodsEntry) : [];
  // Every result that needs attention gets its strip: the first 3, then "Show N more".
  const flaggedEls = organ ? organ.elements.filter((e) => e.status === "high" || e.status === "low") : [];
  const showAllStrips = organ !== null && allStripsFor === organ.organSlug;
  const strips = showAllStrips ? flaggedEls : flaggedEls.slice(0, 3);
  const attention = counts.results;
  const inRangePct = counts.judged ? Math.round((counts.inRange / counts.judged) * 100) : 0;

  return (
    <div className="body-lab">
      <LabHeader name={name} />

      <div className="lb-grid">
        {/* ── LEFT ── */}
        <aside className="lb-left" aria-label="Your report and organ systems">
          <section className="lb-card lb-report" aria-labelledby="lb-report-h">
            <div className="lb-report-top">
              <div className="lb-report-ico" aria-hidden>
                <Icon name="test-tubes" size={20} />
              </div>
            </div>
            <h2 id="lb-report-h">Your report</h2>
            <p className="lb-report-by">{name ?? "Your analyzed report"}</p>
            <div className="lb-prog">
              <div className="lb-prog-h">
                <span>Organs with results</span>
                <span>
                  {reviewed} of {report.organs.length}
                </span>
              </div>
              <div className="lb-prog-bar" role="presentation"><i style={{ width: pct + "%" }} /></div>
            </div>
            <div className="lb-report-rows">
              <div className="lb-report-row"><span>Organ systems</span><b>{systems.length}</b></div>
              <div className="lb-report-row"><span>Results read</span><b>{counts.read}</b></div>
            </div>
          </section>

          {/* The whole report's summary sits with "Your report", near the top, not under the long organ detail. */}
          <section className="lb-card lb-score" aria-labelledby="lb-score-h">
            <h2 className="lb-score-h" id="lb-score-h">
              <Icon name="clipboard-check" size={16} /> Results in range
            </h2>
            {counts.judged > 0 ? (
              <div className="lb-score-row">
                <div className="lb-donut" style={{ ["--p" as string]: inRangePct }} aria-hidden>
                  <div className="lb-donut-in"><b>{counts.inRange}</b></div>
                </div>
                <div className="lb-score-tx">
                  <div className="lb-score-big">
                    {counts.inRange} of {counts.judged} results in range
                  </div>
                  <span className="lb-score-sub">
                    {attention > 0
                      ? `${attention} ${attention === 1 ? "needs" : "need"} attention. Open an organ to see which.`
                      : "None of the results we could judge is out of range."}
                    {counts.read > counts.judged ? ` ${counts.read - counts.judged} could not be judged against a range.` : ""}
                  </span>
                </div>
              </div>
            ) : (
              <p className="lb-score-sub">No result on this report could be judged against a range.</p>
            )}
          </section>

          <section className="lb-card lb-systems" aria-labelledby="lb-systems-h">
            <h2 className="lb-systems-h" id="lb-systems-h">
              <Icon name="layers" size={16} /> Organ systems ({systems.length})
            </h2>
            {systems.map((sys) => {
              const isOpen = openSystems[sys.region] ?? false;
              const hasSel = sys.organs.some((o) => o.organSlug === selSlug);
              return (
                <div className={`lb-sys${hasSel ? " has-sel" : ""}`} key={sys.region}>
                  <button
                    type="button"
                    className="lb-sys-head"
                    aria-expanded={isOpen}
                    onClick={() => setOpenSystems((p) => ({ ...p, [sys.region]: !isOpen }))}
                  >
                    <span className="lb-sys-name">{sys.name}</span>
                    <span className="lb-sys-count" aria-label={`${sys.organs.length} ${sys.organs.length === 1 ? "organ" : "organs"}`}>
                      {sys.organs.length}
                    </span>
                    <span className="lb-sys-caret" aria-hidden>
                      <Icon name={isOpen ? "chevron-down" : "chevron-right"} size={14} />
                    </span>
                  </button>
                  {isOpen && (
                    <div className="lb-sys-body">
                      {sys.organs.map((o) => {
                        const tone = toneFor(o.overallStatus);
                        const sel = o.organSlug === selSlug;
                        return (
                          <button
                            key={o.organSlug}
                            type="button"
                            className={`lb-orow${sel ? " on" : ""}`}
                            aria-pressed={sel}
                            onClick={() => setSelSlug(o.organSlug)}
                          >
                            <span className={`lb-orow-mark${sel ? " play" : ""}`} aria-hidden>
                              {sel ? <Icon name="chevron-right" size={12} strokeWidth={2.5} /> : <span className="lb-orow-dot" style={{ background: organVar(tone) }} />}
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
          </section>
        </aside>

        {/* ── CENTER ── */}
        <section className="lb-center" aria-label="Body map">
          <div className="lb-stage">
            <div className="lb-bodywrap" style={{ transform: `scale(${zoom / 100})` }}>
              <img src={BODY_URI} alt="Outline of a human body with a marker on each organ" className="lb-body-img" />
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
                            type="button"
                            className={`lb-pin bone-hand${sel ? " on" : ""}`}
                            style={{ left: a.px + "%", top: a.py + "%", ["--c" as string]: organVar(tone) }}
                            onClick={() => setSelSlug("bone")}
                            title="Bones"
                            aria-label={`Bones: ${ORGAN_LABEL[tone]}`}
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
                      type="button"
                      className={`lb-pin${sel ? " on" : ""}`}
                      style={{ left: p.px + "%", top: p.py + "%", ["--c" as string]: organVar(tone) }}
                      onClick={() => setSelSlug(o.organSlug)}
                      title={o.organName}
                      aria-label={`${o.organName}: ${ORGAN_LABEL[tone]}`}
                    >
                      <span className="lb-pin-dot" />
                      {sel && <span className="lb-pin-ring" />}
                    </button>
                  );
                })}
            </div>
            {organ && (
              <div
                className="lb-zoom"
                // The side lets a long organ name run inward under the box (body-lab.css).
                data-side={pinFor(organ).px < 50 ? "right" : "left"}
                style={{
                  // The preview sits in a bottom corner on the far side from the
                  // organ: below the hands and beside the legs, the figure leaves
                  // that corner empty, so the card covers neither the body nor a pin.
                  ...(pinFor(organ).px < 50 ? { right: "12px" } : { left: "12px" }),
                  bottom: "12px"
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

          <div className="lb-tools">
            <div className="lb-tools-l">
              <button
                type="button"
                className={`lb-tool${showPins ? " on" : ""}`}
                onClick={() => setShowPins((v) => !v)}
                aria-pressed={showPins}
                aria-label="Show organ markers"
                title="Show organ markers"
              >
                <Icon name={showPins ? "eye" : "eye-off"} size={18} />
              </button>
              <button type="button" className="lb-tool" onClick={() => setZoom(100)} aria-label="Reset zoom" title="Reset zoom">
                <Icon name="rotate-ccw" size={18} />
              </button>
            </div>
            <div className="lb-zoomctl">
              <button type="button" onClick={() => setZoom((z) => Math.max(70, z - 10))} aria-label="Zoom out">−</button>
              <span aria-live="polite">{zoom}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(150, z + 10))} aria-label="Zoom in">+</button>
            </div>
          </div>
        </section>

        {/* ── RIGHT ── */}
        <aside className="lb-right" aria-label="Organ details">
          {organ ? (
            <>
              <section className="lb-card lb-detail" aria-labelledby="lb-organ-h">
                <h2 id="lb-organ-h">{organ.organName}</h2>
                <span className="lb-detail-sys">{REGION_META[organ.bodyRegion]?.name ?? organ.bodyRegion}</span>
                <div className="lb-detail-badges">
                  <Badge tone={toneFor(organ.overallStatus)} />
                  {(() => {
                    const n = organ.elements.filter((e) => e.measuredValue !== undefined).length;
                    return <em className="lb-detail-score">{n === 1 ? "1 result" : `${n} results`}</em>;
                  })()}
                </div>
                <p className="lb-detail-desc">{plainDashes(organ.summary)}</p>

                {organ.elements.some((e) => e.measuredValue !== undefined) && (
                  <div className="lb-findings">
                    {organ.elements
                      .filter((e) => e.measuredValue !== undefined)
                      .map((e) => (
                        <div className="lb-finding" key={e.key}>
                          <span>{plainDashes(e.name)}</span>
                          <b style={{ color: TONE_VAR[toneFor(e.status)] }}>
                            {e.measuredValue} {e.measuredUnit ?? e.unit}
                            {e.status === "high" || e.status === "low" ? <span className="lb-finding-tag"> {TONE_LABEL[toneFor(e.status)]}</span> : null}
                          </b>
                        </div>
                      ))}
                  </div>
                )}

                {foodsEntry && (
                  <NutritionCard title={`Foods that may help your ${organ.organName.toLowerCase()}`} entry={foodsEntry} organSlug={organ.organSlug} />
                )}
                {strips.map((e) => (
                  <ElementFoods
                    key={e.key}
                    elementKey={e.key}
                    status={e.status}
                    patient={patient}
                    ctx={foodCtx}
                    alreadyShown={organFoods}
                    alreadyCited={organCited}
                    alreadyNoted={foodsEntry?.note}
                  />
                ))}
                {flaggedEls.length > strips.length && (
                  <button type="button" className="nutri-more" onClick={() => setAllStripsFor(organ.organSlug)}>
                    Show {flaggedEls.length - strips.length} more {flaggedEls.length - strips.length === 1 ? "result" : "results"}
                    <Icon name="chevron-down" size={14} />
                  </button>
                )}

                <AIAction key={organ.organSlug} organ={organ} />

                <button type="button" className="lb-continue" onClick={() => router.push("/care/elements")}>
                  See all test details <Icon name="arrow-right" size={16} />
                </button>
              </section>

              {next && (
                <section className="lb-card lb-next" aria-labelledby="lb-next-h">
                  <h2 className="lb-next-h" id="lb-next-h">
                    <Icon name="arrow-right" size={14} /> Next to review
                  </h2>
                  <button type="button" className="lb-next-row" onClick={() => setSelSlug(next.organSlug)}>
                    <span>{next.organName}</span>
                    <Badge tone={toneFor(next.overallStatus)} />
                  </button>
                </section>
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
