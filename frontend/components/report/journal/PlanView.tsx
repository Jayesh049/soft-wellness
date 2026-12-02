"use client";

/**
 * Plan: 7 / 14 / 21-day practice schedule.
 * Progress and today's focus, a calm note on what was left out for safety,
 * day rows that open one at a time (all closed at first), every practice's
 * how-to card, then one photo credits note at the end.
 */
import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import type { ElementOrganAnalysis, ReportPatient } from "../../../lib/types";
import { PoseFigure } from "../../../lib/pose-figure";
import { BreathPacer, type BreathPattern } from "./BreathPacer";
import { HjModuleLoader } from "./HjModuleLoader";
import { childActivityGuide, type ChildActivityGuide } from "./child-activity";
import { JournalErrorState, SegmentedControl } from "./shared";
import { plainDashes } from "./plain-text";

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

/** Tabler line icons, the set the journal nav uses. */
const KIND_ICON: Record<PracticeKind, string> = { asana: "ti-yoga", pranayama: "ti-wind", exercise: "ti-run" };
const KIND_LABEL: Record<PracticeKind, string> = {
  asana: "Asana",
  pranayama: "Pranayama",
  exercise: "Exercise"
};
const LENGTH_OPTIONS: ReadonlyArray<{ value: "7" | "14" | "21"; label: string }> = [
  { value: "7", label: "7 days" },
  { value: "14", label: "14 days" },
  { value: "21", label: "21 days" }
];

function videoHref(q: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

function dayItems(day: ProtocolDay): ScheduledItem[] {
  return day.blocks.flatMap((b) => b.items);
}

function howToSteps(text: string): string[] {
  const parts = plainDashes(text)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) return parts.slice(0, 5);
  return text ? [plainDashes(text)] : ["Start with a few deep breaths, then move slowly through each practice."];
}

/**
 * The protocol's reason reads 'Excluded because its caution conflicts with your
 * flagged panel: "Avoid with ..."'. The journal shows the caution itself.
 */
function exclusionCaution(reason: string): string {
  const quoted = reason.match(/"([^"]+)"/)?.[1];
  if (!quoted) return plainDashes(reason);
  const caution = plainDashes(quoted).replace(/\.$/, "");
  return `${caution.charAt(0).toUpperCase()}${caution.slice(1)}.`;
}

/** Poses done lying down or low to the floor: their photos keep the person, not the wall above. */
const LOW_POSES = new Set([
  "bhujangasana",
  "dhanurasana",
  "setu-bandhasana",
  "sarvangasana",
  "matsyasana",
  "viparita-karani",
  "supta-baddha-konasana",
  "pawanmuktasana",
  "makarasana",
  "balasana",
  "shavasana",
  "yoga-nidra",
  "mandukasana"
]);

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
      <figure
        className={`hj-plan-media${LOW_POSES.has(practice.id) ? " is-low" : ""} ${className}`.trim()}
        style={{ width: size, height: size }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={`${practice.name} (${practice.english})`} onError={() => setBroken(true)} loading="lazy" />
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
          <h3>
            {practice.name} <span className="hj-plan-en">{practice.english}</span>
          </h3>
          <p className="hj-plan-purpose">{plainDashes(practice.purpose)}</p>
          <p className="hj-plan-dose">
            <i className={`ti ${KIND_ICON[practice.kind]}`} aria-hidden /> {KIND_LABEL[practice.kind]} ·{" "}
            <strong>{plainDashes(practice.durationText)}</strong> · {plainDashes(practice.frequency)}
            {practice.level === "intermediate" ? <em className="hj-plan-lvl">From week 2</em> : null}
          </p>
        </div>
      </div>

      <p className="hj-plan-howto">
        <strong>How to do it:</strong> {plainDashes(practice.howTo)}
      </p>

      {practice.breath ? <BreathPacer pattern={practice.breath} name={practice.name} /> : null}

      {practice.cautions.length ? (
        <ul className="hj-plan-cautions">
          {practice.cautions.map((c) => (
            <li key={c}>
              <i className="ti ti-alert-triangle" aria-hidden />
              {plainDashes(c)}
            </li>
          ))}
        </ul>
      ) : null}

      <footer className="hj-plan-practice-foot">
        <span className="hj-plan-src">
          <i className="ti ti-book" aria-hidden />
          {practice.sources.join(" · ")}
        </span>
        <a href={videoHref(practice.videoQuery)} target="_blank" rel="noopener noreferrer">
          Find videos on YouTube
          <i className="ti ti-external-link" aria-hidden />
        </a>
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
  isToday = false,
  onOpen,
  onToggle
}: {
  day: ProtocolDay;
  byId: Map<string, Practice>;
  images: Record<string, ImageEntry>;
  done: boolean;
  open: boolean;
  /** Today's day: "Today's focus" above already has its complete button. */
  isToday?: boolean;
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
  const bodyId = `hj-pv2-day-${day.day}-body`;

  const selectPractice = (id: string) => {
    setSelectedId(id);
    // Reveal the full how-to card under the gallery (same cards as "All practices").
    requestAnimationFrame(() => {
      const el = document.getElementById(`day-${day.day}-practice-${id}`);
      const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "nearest" });
    });
  };

  return (
    <div className={`hj-pv2-day${done ? " done" : ""}${open ? " open" : ""}${day.intensity === "recovery" ? " recovery" : ""}`}>
      <div className="hj-pv2-day-rail">
        <button
          type="button"
          className={`hj-pv2-check${done ? " on" : ""}`}
          onClick={onToggle}
          aria-pressed={done}
          // One label for both states: the pressed state says whether the day is done.
          aria-label={`Mark day ${day.day} done`}
        >
          {done ? <i className="ti ti-check" aria-hidden /> : day.day}
        </button>
        <i aria-hidden />
      </div>

      <div className="hj-pv2-day-main">
        <button
          type="button"
          className="hj-pv2-day-summary"
          onClick={onOpen}
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
        >
          <div>
            <strong>Day {day.day}</strong>
            {/* The week's name shows once, on its first day; a recovery day says so. */}
            {day.intensity === "recovery" ? (
              <span className="hj-pv2-phase">Recovery day</span>
            ) : (day.day - 1) % 7 === 0 ? (
              <span className="hj-pv2-phase">
                Week {day.week}: {day.phase}
              </span>
            ) : null}
          </div>
          <em>{day.minutes} min</em>
          <i className={`ti ti-chevron-down hj-pv2-day-chev`} aria-hidden />
        </button>

        {open ? (
          <div className="hj-pv2-day-body" id={bodyId}>
            <header className="hj-pv2-day-body-head">
              <p>{plainDashes(day.focus)}</p>
              {isToday ? null : (
                <div className="hj-pv2-day-actions">
                  <button
                    type="button"
                    className={`hj-pv2-complete-btn${done ? " done" : ""}`}
                    onClick={onToggle}
                    aria-pressed={done}
                    aria-label={`Mark Day ${day.day} complete`}
                  >
                    {done ? (
                      <>
                        <i className="ti ti-check" aria-hidden /> Day {day.day} complete
                      </>
                    ) : (
                      `Mark Day ${day.day} complete`
                    )}
                  </button>
                </div>
              )}
            </header>

            <div className="hj-pv2-parts">
              <h3>Practices for this day</h3>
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
                      <strong title={practice.name}>{practice.name}</strong>
                      <small>{plainDashes(item.durationText)}</small>
                      {tip.length ? (
                        <span className="hj-pv2-thumb-howto">
                          <span>How to do it</span>
                          {tip.map((step, idx) => (
                            <span className="hj-pv2-thumb-step" key={`${practice.id}-tip-${idx}`}>
                              {idx + 1}. {step}
                            </span>
                          ))}
                        </span>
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
                    <h3>How to practice {featured.name}</h3>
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
                      <span>{plainDashes(featured.durationText)}</span>
                    </figcaption>
                  </figure>
                </div>

                <p className="hj-pv2-detail-title">Full practice card</p>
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
 * One credits note for every photo in the plan. A photo from Wikimedia
 * Commons keeps its licence attribution (author, license, link to its page).
 */
function PhotoCredits({ practices, images }: { practices: Practice[]; images: Record<string, ImageEntry> }) {
  const commons = practices.filter((p) => images[p.id]?.sourcePage);
  const studio = practices.filter((p) => images[p.id] && !images[p.id]!.sourcePage);
  const drawn = practices.filter((p) => !images[p.id]);
  if (!practices.length) return null;
  return (
    <details className="hj-pv2-credits">
      <summary>
        <i className="ti ti-photo" aria-hidden />
        Photo credits
        <i className="ti ti-chevron-down hj-pv2-credits-chev" aria-hidden />
      </summary>
      {commons.length ? (
        <ul>
          {commons.map((p) => {
            const image = images[p.id]!;
            return (
              <li key={p.id}>
                {p.name}:{" "}
                <a href={image.sourcePage} target="_blank" rel="noopener noreferrer">
                  photo by {image.artist || "an unnamed author"}, {image.licence || "license on its page"}
                </a>
                , from Wikimedia Commons.
              </li>
            );
          })}
        </ul>
      ) : null}
      {studio.length ? (
        <p>
          {studio.length === practices.length
            ? "Every practice photo in this plan is a studio image made for the Health Journal."
            : studio.length === 1
              ? "1 practice photo in this plan is a studio image made for the Health Journal."
              : `${studio.length} practice photos in this plan are studio images made for the Health Journal.`}
        </p>
      ) : null}
      {drawn.length ? <p>Practices without a photo show a drawn figure.</p> : null}
    </details>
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
      <h2 className="hj-pv2-section-title">{guide.title}: every day</h2>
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
  // Bumped by "Try again" to fetch the plan once more.
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState<Set<number>>(new Set());
  // Every day starts closed; -1 means no day is open.
  const [openDay, setOpenDay] = useState(-1);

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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the last plan as this effect fetches the plan for the new organs and days
    setData(null);
    setFailed(false);
    setOpenDay(-1);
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
  }, [organs, days, childGuide, attempt]);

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
        {organs.length ? (
          <p className="hj-plan-for">
            Plan focus: <strong>{organs.map((o) => organNames.get(o) ?? o).join(" · ")}</strong>
          </p>
        ) : (
          <p className="hj-plan-for">No results need attention, so this is a general whole-body plan.</p>
        )}
        <SegmentedControl
          className="hj-plan-switch"
          options={LENGTH_OPTIONS}
          value={String(days) as "7" | "14" | "21"}
          onChange={(v) => setDays(Number(v) as 7 | 14 | 21)}
          label="Plan length"
        />
      </div>

      {data === null && !failed ? <HjModuleLoader label="Building your plan…" /> : null}
      {failed ? (
        <JournalErrorState title="The plan did not load" onRetry={() => setAttempt((n) => n + 1)} />
      ) : null}

      {data ? (
        <>
          <div className="hj-pv2-top">
            <article className="hj-pv2-card progress">
              <div
                className="hj-pv2-ring"
                style={{ ["--p" as string]: `${progressPct}` }}
                role="img"
                aria-label={`${done.size} of ${data.protocol.days} days complete`}
              >
                <div aria-hidden>
                  <strong>
                    {done.size} of {data.protocol.days}
                  </strong>
                  <span>days done</span>
                </div>
              </div>
              <div className="hj-pv2-progress-copy">
                <h2>Your {data.protocol.days}-day progress</h2>
                <div className="hj-pv2-dots" aria-hidden>
                  {data.protocol.schedule.map((d) => (
                    <i key={d.day} className={done.has(d.day) ? "done" : d.day === todayDay ? "today" : ""}>
                      {d.day}
                    </i>
                  ))}
                </div>
                <p>
                  {done.size === 0
                    ? "Open Day 1 when you are ready and begin with the first practice."
                    : done.size >= data.protocol.days
                      ? "Plan complete. Keep the habits that felt best for your body."
                      : `You have completed ${done.size} day${done.size === 1 ? "" : "s"}. Keep going at your own pace.`}
                </p>
              </div>
            </article>

            <article className="hj-pv2-card focus">
              <span className="hj-pv2-focus-kicker">Today&apos;s focus</span>
              {/* The week's name ("Foundation") is on the day rows; it is not repeated here. */}
              <h2>Day {todayDay}</h2>
              <p>{plainDashes(phaseToday?.goal ?? todayMeta?.focus ?? "Build the habit with gentle, steady practice.")}</p>
              <button
                type="button"
                className={`hj-pv2-complete-btn primary${done.has(todayDay) ? " done" : ""}`}
                aria-pressed={done.has(todayDay)}
                aria-label={`Mark Day ${todayDay} complete`}
                onClick={() => {
                  setOpenDay(todayDay);
                  toggleDay(todayDay);
                }}
              >
                {done.has(todayDay) ? (
                  <>
                    <i className="ti ti-check" aria-hidden /> Day {todayDay} complete
                  </>
                ) : (
                  `Mark Day ${todayDay} complete`
                )}
              </button>
              <p className="hj-pv2-tip">
                <i className="ti ti-leaf" aria-hidden />
                Listen to your body. Move slowly, and rest when you need to.
              </p>
            </article>
          </div>

          {data.protocol.excluded.length ? (
            <details className="hj-plan-excluded">
              <summary>
                <i className="ti ti-shield-check" aria-hidden />
                Left out for your safety ({data.protocol.excluded.length})
                <i className="ti ti-chevron-down hj-plan-excluded-chev" aria-hidden />
              </summary>
              <p>
                These practices are not in your plan, because their own cautions mention a condition related to the
                results that need attention.
              </p>
              <ul>
                {data.protocol.excluded.map((e) => (
                  <li key={e.name}>
                    <b>{e.name}</b>: {exclusionCaution(e.reason)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <h2 className="hj-pv2-section-title">Day-by-day schedule</h2>
          <div className="hj-pv2-timeline">
            {data.protocol.schedule.map((d) => (
              <DayTimelineRow
                key={d.day}
                day={d}
                byId={byId}
                images={data.images}
                done={done.has(d.day)}
                open={openDay === d.day}
                isToday={d.day === todayDay}
                onOpen={() => setOpenDay((cur) => (cur === d.day ? -1 : d.day))}
                onToggle={() => toggleDay(d.day)}
              />
            ))}
          </div>

          <h2 className="hj-pv2-section-title" id="hj-plan-howto">
            How to do each practice
          </h2>
          <p className="hj-pv2-howto-lead">Steps, cautions and sources for every practice in this plan.</p>
          <div className="hj-plan-practices">
            {data.practices.map((p) => (
              <PracticeCard key={p.id} practice={p} image={data.images[p.id]} />
            ))}
          </div>

          <PhotoCredits practices={data.practices} images={data.images} />
        </>
      ) : null}

      <p className="hj-nut-disclaimer">
        The practices come from classical texts (Hatha Yoga Pradipika, Gheranda Samhita, Ashtanga Hridaya and
        related sources); what each one is said to do is a modern summary. <strong>The day-by-day schedule and durations are a structured training
        plan, not a direct scripture quotation.</strong> Any photo from Wikimedia Commons is credited with its author
        and license under Photo credits. Educational support only: check with a doctor or qualified teacher before
        starting new practices.
      </p>
    </section>
  );
}
