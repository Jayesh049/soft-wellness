"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "../ds/Button";
import { Badge } from "../ds/Badge";
import { Icon } from "../ds/icons";
import { Skeleton } from "../ds/States";
import { firstName, greeting } from "../ds/format";
import {
  HERO_EXPERIENCES,
  dateForDay,
  experienceForDay,
  experienceIndexForDay,
  localDayNumber,
  type HeroExperience
} from "../../lib/ds/daily-hero";
import type { ActivityItem } from "../shell/hooks";
import {
  AccuracyChart,
  BreathCircle,
  Botanical,
  Constellation,
  ConversationPreview,
  OrganLens,
  ScanFrame,
  StoryArt,
  TimelineVisual,
  type HeroStats
} from "./HeroVisuals";

const lineStyle = (n: number): CSSProperties => ({ ["--ds-i" as string]: n });

function HeroVisual({ exp, stats, activity, scanAccuracy }: { exp: HeroExperience; stats: HeroStats; activity: ActivityItem[]; scanAccuracy?: number | null }) {
  const v = exp.visual;
  switch (v.kind) {
    case "brain-orb":
      return <OrganLens organ="brain" stats={stats} variant="orb" />;
    case "organ":
      return <OrganLens organ={v.organ} stats={stats} variant="specimen" />;
    case "botanical":
      return <Botanical />;
    case "constellation":
      return <Constellation stats={stats} />;
    case "scan":
      return <ScanFrame image={v.image} accuracy={scanAccuracy} label={v.slug === "pneumonia" ? "Chest X-ray" : v.slug === "diabetic-retinopathy" ? "Retina image" : "Scan"} />;
    case "chart":
      return <AccuracyChart stats={stats} />;
    case "timeline":
      return <TimelineVisual items={activity} />;
    case "breath":
      return <BreathCircle />;
    case "story":
      return <StoryArt />;
    case "conversation":
      return <ConversationPreview />;
  }
}

function metricLine(exp: HeroExperience, stats: HeroStats): string | null {
  switch (exp.metric) {
    case "modelCount":
      return `${stats.modelCount} disease models live`;
    case "imagingCount":
      return `${stats.imagingCount} imaging models · ${stats.sampleCount} validation samples`;
    case "clinicalCount":
      return `${stats.clinicalCount} clinical scoring models`;
    case "sampleCount":
      return `${stats.sampleCount} validation samples in the Test Lab`;
    case "avgImagingAccuracy":
      return stats.avgImagingAccuracy != null ? `${Math.round(stats.avgImagingAccuracy * 100)}% mean held-out imaging accuracy` : null;
    default:
      return null;
  }
}

/** Renders one experience. Keyed by id + day so its entrance replays when it changes. */
export function DailyHero({
  exp,
  day,
  userName,
  stats,
  activity,
  scanAccuracy
}: {
  exp: HeroExperience;
  day: number;
  userName?: string | null;
  stats: HeroStats;
  activity: ActivityItem[];
  scanAccuracy?: number | null;
}) {
  const date = dateForDay(day);
  const name = firstName(userName ?? "");
  const dateText = date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const metric = metricLine(exp, stats);
  const dark = exp.layout === "story";

  return (
    <section
      className={`ds-hero ds-hero--${exp.layout} ds-hero--${exp.accent} ds-hero--motion-${exp.motion}`}
      aria-labelledby="ds-hero-title"
      data-hero={exp.id}
    >
      <div className="ds-hero__bg" aria-hidden />
      <div className="ds-hero__copy">
        <div className="ds-hero__meta">
          <span className="ds-hero__greet">
            <Icon name={new Date().getHours() < 17 ? "sunrise" : "moon-star"} size={15} />
            {greeting()}
            {name ? `, ${name}` : ""}
          </span>
          <span className="ds-hero__dot" aria-hidden />
          <span className="ds-hero__date">{dateText}</span>
        </div>
        <span className="ds-hero__eyebrow">{exp.eyebrow}</span>
        <h1 id="ds-hero-title" className="ds-hero__title">
          {exp.headline.map((line, n) => (
            <span key={n} className="ds-line-mask">
              <span style={lineStyle(n)}>{line}</span>
            </span>
          ))}
        </h1>
        <p className="ds-hero__subtitle">{exp.subtitle}</p>
        <div className="ds-hero__ctas">
          <Button href={exp.primary.href} variant={dark ? "subtle" : "primary"} size="lg" pill iconRight="arrow-right">
            {exp.primary.label}
          </Button>
          <Button href={exp.secondary.href} variant={dark ? "ghost" : "secondary"} size="lg" pill className={dark ? "ds-hero__ghost-dark" : undefined}>
            {exp.secondary.label}
          </Button>
        </div>
        <div className="ds-hero__foot">
          <div className="ds-hero__insight">
            <span className="ds-hero__insight-ico" aria-hidden>
              <Icon name="leaf" size={16} />
            </span>
            <span style={{ minWidth: 0 }}>
              <span className="ds-hero__insight-k">
                Today&apos;s insight · <b>{exp.insight.tag}</b>
              </span>
              <span className="ds-hero__insight-t">{exp.insight.title}</span>
              <span className="ds-hero__insight-b">{exp.insight.body}</span>
            </span>
          </div>
          {metric ? (
            <Badge tone={dark ? "glass" : exp.accent === "ai" ? "ai" : "forest"} icon="activity" size="lg">
              {metric}
            </Badge>
          ) : null}
        </div>
      </div>
      <div className="ds-hero__visual">
        <HeroVisual exp={exp} stats={stats} activity={activity} scanAccuracy={scanAccuracy} />
      </div>
    </section>
  );
}

export function HeroPlaceholder() {
  return (
    <section className="ds-hero ds-hero--split ds-hero--sage ds-hero--placeholder" aria-busy="true" aria-label="Loading today’s overview">
      <div className="ds-hero__bg" aria-hidden />
      <div className="ds-hero__copy" style={{ gap: 14 }}>
        <Skeleton w={220} h={12} />
        <Skeleton w="72%" h={56} r={12} />
        <Skeleton w="54%" h={56} r={12} />
        <Skeleton w="80%" h={14} />
        <div style={{ display: "flex", gap: 12, marginTop: 10 }}>
          <Skeleton w={190} h={48} r={999} />
          <Skeleton w={160} h={48} r={999} />
        </div>
      </div>
      <div className="ds-hero__visual">
        <Skeleton w="78%" h="78%" r={999} style={{ margin: "auto", aspectRatio: "1" }} />
      </div>
    </section>
  );
}

/* ---- Engine: choose today's experience; dev-only preview controls ----------- */
const DEV = process.env.NODE_ENV !== "production";

export function DailyHeroEngine(props: {
  userName?: string | null;
  stats: HeroStats;
  activity: ActivityItem[];
  scanAccuracyFor: (slug: string) => number | null | undefined;
}) {
  const search = useSearchParams();
  const [today, setToday] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [forcedId, setForcedId] = useState<string | null>(null);

  // Local date is only known in the browser — avoids SSR/timezone mismatches.
  useEffect(() => setToday(localDayNumber(new Date())), []);

  const devMode = DEV && search?.get("hero") === "dev";

  const day = today == null ? null : today + (devMode ? offset : 0);
  const exp = useMemo(() => {
    if (day == null) return null;
    if (devMode && forcedId) return HERO_EXPERIENCES.find((e) => e.id === forcedId) ?? experienceForDay(day);
    return experienceForDay(day);
  }, [day, devMode, forcedId]);

  if (day == null || !exp) return <HeroPlaceholder />;

  const scanAccuracy = exp.visual.kind === "scan" ? props.scanAccuracyFor(exp.visual.slug) : undefined;

  return (
    <>
      <DailyHero key={`${exp.id}-${day}`} exp={exp} day={day} userName={props.userName} stats={props.stats} activity={props.activity} scanAccuracy={scanAccuracy} />
      {devMode ? (
        <HeroDevPanel
          day={day}
          offset={offset}
          expId={exp.id}
          index={experienceIndexForDay(day)}
          onOffset={(o) => {
            setForcedId(null);
            setOffset(o);
          }}
          onRandom={() => {
            const pick = HERO_EXPERIENCES[Math.floor(Math.random() * HERO_EXPERIENCES.length)]!;
            setForcedId(pick.id);
          }}
          onPick={(id) => setForcedId(id)}
        />
      ) : null}
    </>
  );
}

/** Development-only (`?hero=dev`, never in production builds). */
function HeroDevPanel({
  day,
  offset,
  expId,
  index,
  onOffset,
  onRandom,
  onPick
}: {
  day: number;
  offset: number;
  expId: string;
  index: number;
  onOffset: (o: number) => void;
  onRandom: () => void;
  onPick: (id: string) => void;
}) {
  return (
    <div className="ds-hero-dev" role="region" aria-label="Hero preview (development only)">
      <div className="ds-row" style={{ justifyContent: "space-between" }}>
        <b>Hero preview</b>
        <span className="ds-badge ds-badge--sm ds-badge--warning">dev only</span>
      </div>
      <div className="ds-tiny">
        Day {day} · {dateForDay(day).toDateString()} · #{index + 1} <code>{expId}</code>
      </div>
      <div className="ds-row ds-row--wrap" style={{ gap: 6 }}>
        <Button size="sm" variant={offset === -1 ? "primary" : "secondary"} onClick={() => onOffset(-1)}>
          Yesterday
        </Button>
        <Button size="sm" variant={offset === 0 ? "primary" : "secondary"} onClick={() => onOffset(0)}>
          Today
        </Button>
        <Button size="sm" variant={offset === 1 ? "primary" : "secondary"} onClick={() => onOffset(1)}>
          Tomorrow
        </Button>
        <Button size="sm" variant="ghost" iconLeft="refresh-cw" onClick={onRandom}>
          Random
        </Button>
      </div>
      <div className="ds-row" style={{ gap: 6 }}>
        <label className="ds-tiny" htmlFor="ds-hero-day">
          Day offset
        </label>
        <input id="ds-hero-day" className="ds-input" style={{ minHeight: 32, padding: "4px 8px", width: 90 }} type="number" value={offset} onChange={(e) => onOffset(Number(e.target.value) || 0)} />
        <select className="ds-select" style={{ minHeight: 32, padding: "4px 30px 4px 8px" }} value={expId} onChange={(e) => onPick(e.target.value)} aria-label="Pick experience">
          {HERO_EXPERIENCES.map((e) => (
            <option key={e.id} value={e.id}>
              {e.id}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
