"use client";

/**
 * Plan — 7 / 14 / 21-day practice schedule.
 * Layout matches the selected timeline UI: progress + expandable day rows
 * (each part with practice photos), then a How-to section using existing
 * /yoga images from the protocol API.
 */
import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import type { ElementOrganAnalysis, ReportPatient } from "../../../lib/types";
import { PoseFigure } from "../../../lib/pose-figure";
import { BreathPacer, type BreathPattern } from "./BreathPacer";
import { HjModuleLoader } from "./HjModuleLoader";
import { childActivityGuide, type ChildActivityGuide } from "./child-activity";

type PracticeKind = "asana" | "pranayama" | "exercise";

type Practice = {
  id: string;
  name: string;
  english: string;
  kind: PracticeKind;
  organs: string[];
  purpose: string;
  howTo: string;
  durationText: string;
  minutes: number;
  frequency: string;
  level: "beginner" | "intermediate";
  cautions: string[];
  sources: string[];
  breath?: BreathPattern;
  videoQuery: string;
};

type ImageEntry = {
  file: string;
  licence: string;
  artist: string;
  sourcePage: string;
  fetchedAt?: string;
};

function yogaImgSrc(image?: ImageEntry): string | undefined {
  if (!image?.file) return undefined;
  const v = image.fetchedAt ? encodeURIComponent(image.fetchedAt.slice(0, 19)) : "studio";
  return `${image.file}?v=${v}`;
}

type ScheduledItem = {
  practiceId: string;
  name: string;
  english: string;
  kind: PracticeKind;
  durationText: string;
  minutes: number;
  forOrgan: string;
};

type ProtocolDay = {
  day: number;
  week: 1 | 2 | 3;
  phase: string;
  intensity: "build" | "recovery";
  focus: string;
  blocks: Array<{ slot: "morning" | "evening"; title: string; items: ScheduledItem[]; minutes: number }>;
  minutes: number;
};

type Protocol = {
  days: 7 | 14 | 21;
  organs: string[];
  excluded: Array<{ name: string; reason: string }>;
  phases: Array<{ week: number; name: string; goal: string }>;
  schedule: ProtocolDay[];
  practiceIds: string[];
  totalMinutes: number;
};

const KIND_ICON: Record<PracticeKind, string> = { asana: "🧘", pranayama: "🌬", exercise: "🏃" };
const KIND_LABEL: Record<PracticeKind, string> = {
  asana: "Asana",
  pranayama: "Pranayama",
  exercise: "Exercise"
};
const LENGTHS: Array<7 | 14 | 21> = [7, 14, 21];

function videoHref(q: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

function dayItems(day: ProtocolDay): ScheduledItem[] {
  return day.blocks.flatMap((b) => b.items);
}

function howToSteps(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) return parts.slice(0, 5);
  return text ? [text] : ["Start with a few deep breaths, then move slowly through each practice."];
}

function PracticeMedia({
  practice,
  image,
  size = 96,
  className = ""
}: {
  practice: Practice;
  image?: ImageEntry;
  size?: number;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const src = yogaImgSrc(image);
  if (src && !broken) {
    return (
      <figure className={`hj-plan-media ${className}`.trim()} style={{ width: size, height: size }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`${practice.name} — ${practice.english}`} onError={() => setBroken(true)} loading="lazy" />
      </figure>
    );
  }
  return (
    <figure className={`hj-plan-media svg ${className}`.trim()} style={{ width: size, height: size }}>
      <PoseFigure practiceId={practice.id} kind={practice.kind} size={size - 16} />
    </figure>
  );
}

function PracticeCard({
  practice,
  image,
  idPrefix = "practice"
}: {
  practice: Practice;
  image?: ImageEntry;
  idPrefix?: string;
}) {
  return (
    <article className="hj-plan-practice" id={`${idPrefix}-${practice.id}`}>
      <div className="hj-plan-practice-head">
        <PracticeMedia practice={practice} image={image} size={112} />
        <div>
          <h4>
            {practice.name} <span className="hj-plan-en">{practice.english}</span>
          </h4>
          <p className="hj-plan-purpose">{practice.purpose}</p>
          <p className="hj-plan-dose">
            <span aria-hidden>{KIND_ICON[practice.kind]}</span> {KIND_LABEL[practice.kind]} ·{" "}
            <strong>{practice.durationText}</strong> · {practice.frequency}
            {practice.level === "intermediate" ? <em className="hj-plan-lvl">week 2+</em> : null}
          </p>
        </div>
      </div>

      <p className="hj-plan-howto">
        <strong>How to do:</strong> {practice.howTo}
      </p>

      {practice.breath ? <BreathPacer pattern={practice.breath} name={practice.name} /> : null}

      {practice.cautions.length ? (
        <ul className="hj-plan-cautions">
          {practice.cautions.map((c) => (
            <li key={c}>⚠ {c}</li>
          ))}
        </ul>
      ) : null}

      <footer className="hj-plan-practice-foot">
        <span className="hj-plan-src">📖 {practice.sources.join(" · ")}</span>
        <a href={videoHref(practice.videoQuery)} target="_blank" rel="noopener noreferrer">
          Watch demo ↗
        </a>
        {image?.sourcePage ? (
          <a href={image.sourcePage} target="_blank" rel="noopener noreferrer" className="hj-plan-credit">
            photo: {image.artist} · {image.licence} ↗
          </a>
        ) : image ? (
          <span className="hj-plan-credit">
            photo: {image.artist || "Studio model"} · {image.licence || "Generated for Health Journal"}
          </span>
        ) : (
          <span className="hj-plan-credit">figure: illustration</span>
        )}
      </footer>
    </article>
  );
}

function DayTimelineRow({
  day,
  byId,
  images,
  done,
  open,
  onOpen,
  onToggle
}: {
  day: ProtocolDay;
  byId: Map<string, Practice>;
  images: Record<string, ImageEntry>;
  done: boolean;
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const items = dayItems(day);
  const firstId = items[0]?.practiceId ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(firstId);

  // Keep selection valid when day contents change / day re-opens.
  const activeId =
    selectedId && items.some((it) => it.practiceId === selectedId) ? selectedId : firstId;
  const featured = activeId ? byId.get(activeId) : null;
  const featuredImage = featured ? images[featured.id] : undefined;
  const steps = howToSteps(featured?.howTo ?? day.focus);

  const selectPractice = (id: string) => {
    setSelectedId(id);
    // Reveal the full how-to card under the gallery (same cards as “All practices”).
    requestAnimationFrame(() => {
      const el = document.getElementById(`day-${day.day}-practice-${id}`);
      el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  return (
    <div className={`hj-pv2-day${done ? " done" : ""}${open ? " open" : ""}${day.intensity === "recovery" ? " recovery" : ""}`}>
      <div className="hj-pv2-day-rail" aria-hidden>
        <button
          type="button"
          className={`hj-pv2-check${done ? " on" : ""}`}
          onClick={onToggle}
          aria-pressed={done}
          aria-label={`Mark day ${day.day} ${done ? "not done" : "done"}`}
        >
          {done ? "✓" : day.day}
        </button>
        <i />
      </div>

      <div className="hj-pv2-day-main">
        <button type="button" className="hj-pv2-day-summary" onClick={onOpen} aria-expanded={open}>
          <div>
            <strong>Day {day.day}</strong>
            <span className="hj-pv2-phase">{day.phase}</span>
          </div>
          <em>{day.minutes} min</em>
        </button>

        {open ? (
          <div className="hj-pv2-day-body">
            <header className="hj-pv2-day-body-head">
              <div>
                <span className="hj-pv2-phase">{day.phase}</span>
                <p>{day.focus}</p>
              </div>
              <div className="hj-pv2-day-actions">
                <strong>Estimated time: {day.minutes} min</strong>
                <button
                  type="button"
                  className={`hj-pv2-complete-btn${done ? " done" : ""}`}
                  onClick={onToggle}
                >
                  {done ? `Day ${day.day} complete ✓` : `Mark Day ${day.day} complete`}
                </button>
              </div>
            </header>

            <div className="hj-pv2-parts">
              <h5>Each practice in this day</h5>
              <div className="hj-pv2-gallery">
                {items.map((item) => {
                  const practice = byId.get(item.practiceId);
                  if (!practice) return null;
                  const on = practice.id === activeId;
                  const tip = howToSteps(practice.howTo).slice(0, 2);
                  return (
                    <button
                      type="button"
                      key={`${day.day}-${item.practiceId}-${item.durationText}`}
                      className={`hj-pv2-thumb${on ? " on" : ""}`}
                      onClick={() => selectPractice(practice.id)}
                      aria-pressed={on}
                    >
                      <PracticeMedia practice={practice} image={images[practice.id]} size={72} />
                      <strong>{practice.name}</strong>
                      <small>{item.durationText}</small>
                      {tip.length ? (
                        <div className="hj-pv2-thumb-howto">
                          <span>How to do</span>
                          <ol>
                            {tip.map((step, idx) => (
                              <li key={`${practice.id}-tip-${idx}`}>{step}</li>
                            ))}
                          </ol>
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {featured ? (
              <div className="hj-pv2-selected">
                <div className="hj-pv2-day-split">
                  <div>
                    <h5>How to practice · {featured.name}</h5>
                    <ol className="hj-pv2-steps">
                      {steps.map((step, idx) => (
                        <li key={`${day.day}-step-${idx}`}>{step}</li>
                      ))}
                    </ol>
                  </div>
                  <figure className="hj-pv2-hero">
                    <PracticeMedia practice={featured} image={featuredImage} size={220} className="hero" />
                    <figcaption>
                      <strong>{featured.name}</strong>
                      <span>{featured.durationText}</span>
                    </figcaption>
                  </figure>
                </div>

                <h5 className="hj-pv2-detail-title">Full practice card</h5>
                <PracticeCard
                  practice={featured}
                  image={featuredImage}
                  idPrefix={`day-${day.day}-practice`}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A child's plan: the WHO daily activity for the age. The adult protocol
 * (asanas, pranayama with breath pacing) is never built for a child.
 */
function ChildPlan({ guide }: { guide: ChildActivityGuide }) {
  return (
    <section className="hj-view hj-plan-v2">
      <div className="hj-plan-head">
        <p className="hj-view-lead">
          This report is for a child, so the plan is the daily activity the WHO advises for the child&apos;s age. It is
          the same every day: there is no day-by-day training plan for a child.
        </p>
      </div>
      <h3 className="hj-pv2-section-title">{guide.title}: every day</h3>
      <ul className="hj-lv2-child-acts">
        {guide.items.map((act) => (
          <li key={act.name}>
            <strong>{act.name}</strong>
            <span>{act.detail}</span>
          </li>
        ))}
      </ul>
      <p className="hj-lv2-child-src">
        {guide.caution} Source:{" "}
        <a href={guide.sourceUrl} target="_blank" rel="noopener noreferrer">
          {guide.source}
        </a>
      </p>
    </section>
  );
}

export function PlanView({ needs, patient }: { needs: ElementOrganAnalysis[]; patient?: ReportPatient | null }) {
  const childGuide = childActivityGuide(patient);
  const [days, setDays] = useState<7 | 14 | 21>(7);
  const [data, setData] = useState<{
    protocol: Protocol;
    practices: Practice[];
    images: Record<string, ImageEntry>;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [openDay, setOpenDay] = useState(1);

  const organs = useMemo(() => {
    const out: string[] = [];
    for (const a of needs) {
      const s = a.organSlug;
      if (s && !out.includes(s)) out.push(s);
    }
    return out;
  }, [needs]);

  const organNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of needs) if (a.organSlug) map.set(a.organSlug, a.organName || a.organSlug);
    return map;
  }, [needs]);

  useEffect(() => {
    if (childGuide) return; // a child gets the activity for the age, never the adult protocol
    let cancelled = false;
    setData(null);
    setFailed(false);
    setOpenDay(1);
    const qs = `organs=${encodeURIComponent(organs.join(","))}&days=${days}`;
    void fetch(apiUrl(`/api/lifestyle/protocol?${qs}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d?.ok && d.protocol) {
          const apiImages = (d.images ?? {}) as Record<string, ImageEntry>;
          const apply = (images: Record<string, ImageEntry>) =>
            setData({ protocol: d.protocol, practices: d.practices ?? [], images });
          if (Object.keys(apiImages).length) apply(apiImages);
          else {
            void fetch("/yoga/manifest.json")
              .then((r) => (r.ok ? r.json() : {}))
              .then((local) =>
                apply((local && typeof local === "object" ? local : {}) as Record<string, ImageEntry>)
              )
              .catch(() => apply({}));
          }
        }
        else setFailed(true);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [organs, days, childGuide]);

  const byId = useMemo(() => new Map((data?.practices ?? []).map((p) => [p.id, p])), [data]);

  const todayDay = useMemo(() => {
    if (!data) return 1;
    const next = data.protocol.schedule.find((d) => !done.has(d.day));
    return next?.day ?? data.protocol.schedule[0]?.day ?? 1;
  }, [data, done]);

  const todayMeta = data?.protocol.schedule.find((d) => d.day === todayDay) ?? data?.protocol.schedule[0];
  const phaseToday = data?.protocol.phases.find((p) => p.week === todayMeta?.week);

  const progressPct = data ? Math.round((done.size / Math.max(data.protocol.days, 1)) * 100) : 0;

  const toggleDay = (n: number) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });

  if (childGuide) return <ChildPlan guide={childGuide} />;

  return (
    <section className="hj-view hj-plan-v2">
      <div className="hj-plan-head">
        <p className="hj-view-lead">
          Day-by-day asana, pranayama and movement for your flagged organs. Load builds each week, with
          recovery on every 7th day.
        </p>
        <div className="hj-plan-switch" role="tablist" aria-label="Plan length">
          {LENGTHS.map((n) => (
            <button
              key={n}
              type="button"
              role="tab"
              aria-selected={days === n}
              className={days === n ? "on" : ""}
              onClick={() => setDays(n)}
            >
              {n} Days
            </button>
          ))}
        </div>
      </div>

      {organs.length ? (
        <p className="hj-plan-for">
          Plan focus: <strong>{organs.map((o) => organNames.get(o) ?? o).join(" · ")}</strong>
        </p>
      ) : (
        <p className="hj-plan-for">No flagged markers — showing a general whole-body plan.</p>
      )}

      {data === null && !failed ? <HjModuleLoader label="Building your plan…" /> : null}
      {failed ? <p className="hj-empty">Could not load the plan. Check that the backend is running.</p> : null}

      {data ? (
        <>
          <div className="hj-pv2-top">
            <article className="hj-pv2-card progress">
              <div
                className="hj-pv2-ring"
                style={{ ["--p" as string]: `${progressPct}` }}
                aria-label={`${done.size} of ${data.protocol.days} days complete`}
              >
                <div>
                  <strong>
                    {done.size} of {data.protocol.days}
                  </strong>
                  <span>days done</span>
                </div>
              </div>
              <div className="hj-pv2-progress-copy">
                <h3>Your {data.protocol.days}-Day Progress</h3>
                <div className="hj-pv2-dots" aria-hidden>
                  {data.protocol.schedule.map((d) => (
                    <i key={d.day} className={done.has(d.day) ? "done" : d.day === todayDay ? "today" : ""}>
                      {d.day}
                    </i>
                  ))}
                </div>
                <p>
                  {done.size === 0
                    ? "Great start — open Day 1 and begin with the first practice."
                    : done.size >= data.protocol.days
                      ? "Plan complete. Keep the habits that felt best for your body."
                      : `Nice work. You’ve completed ${done.size} day${done.size === 1 ? "" : "s"} — keep showing up.`}
                </p>
              </div>
            </article>

            <article className="hj-pv2-card focus">
              <span className="hj-pv2-focus-kicker">Today’s focus</span>
              <h3>
                Day {todayDay} · {phaseToday?.name ?? todayMeta?.phase ?? "Foundation"}
              </h3>
              <p>{phaseToday?.goal ?? todayMeta?.focus ?? "Build the habit with gentle, steady practice."}</p>
              <button
                type="button"
                className={`hj-pv2-complete-btn primary${done.has(todayDay) ? " done" : ""}`}
                onClick={() => {
                  setOpenDay(todayDay);
                  toggleDay(todayDay);
                }}
              >
                {done.has(todayDay) ? `Day ${todayDay} complete ✓` : `Mark Day ${todayDay} complete`}
              </button>
              <div className="hj-pv2-tip">
                <span aria-hidden>✦</span>
                Tip: Listen to your body. Move slowly. Rest when needed.
              </div>
            </article>
          </div>

          {data.protocol.excluded.length ? (
            <div className="hj-plan-excluded">
              <strong>Removed for safety:</strong>
              <ul>
                {data.protocol.excluded.map((e) => (
                  <li key={e.name}>
                    <b>{e.name}</b> — {e.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <h3 className="hj-pv2-section-title">Day-by-day schedule</h3>
          <div className="hj-pv2-timeline">
            {data.protocol.schedule.map((d) => (
              <DayTimelineRow
                key={d.day}
                day={d}
                byId={byId}
                images={data.images}
                done={done.has(d.day)}
                open={openDay === d.day}
                onOpen={() => setOpenDay((cur) => (cur === d.day ? -1 : d.day))}
                onToggle={() => toggleDay(d.day)}
              />
            ))}
          </div>

          <h3 className="hj-pv2-section-title" id="hj-plan-howto">
            All practices — how to do
          </h3>
          <p className="hj-pv2-howto-lead">Same yoga images already in your plan — open any card for steps, cautions and sources.</p>
          <div className="hj-plan-practices">
            {data.practices.map((p) => (
              <PracticeCard key={p.id} practice={p} image={data.images[p.id]} />
            ))}
          </div>
        </>
      ) : null}

      <p className="hj-nut-disclaimer">
        Practices and descriptions come from classical texts (Hatha Yoga Pradipika, Gheranda Samhita, Ashtanga
        Hridaya and related sources). <strong>The day-by-day schedule and durations are a structured training
        plan, not a direct scripture quotation.</strong> Photos are from Wikimedia Commons under free licences
        (credit on each card). Educational support only — check with a doctor or qualified teacher before
        starting new practices.
      </p>
    </section>
  );
}
