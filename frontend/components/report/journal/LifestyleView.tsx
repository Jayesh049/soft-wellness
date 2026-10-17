"use client";

/**
 * Lifestyle — Today + Library layout.
 * Left: Do today + yoga picks + Start Day Plan.
 * Right: practice library with photo cards (Open how-to) interleaved with
 * classical evidence quotes.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import type { ElementOrganAnalysis, ReportPatient, YogaRecommendation } from "../../../lib/types";
import { PoseFigure } from "../../../lib/pose-figure";
import { FormGuide } from "../../../lib/form-guide";
import { type ClassicalPassage, type NavId, DownloadReportButton, LeafMark } from "./shared";
import { PassagePageViewer } from "./PassagePageViewer";
import { useHealthJournal } from "../../../lib/use-health-journal-session";
import { HjModuleLoader } from "./HjModuleLoader";
import { CHILD_LIBRARY_NOTE, childActivityGuide, practiceSafeForChild, type ChildActivity } from "./child-activity";

function formatUpdated(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  } catch {
    return "—";
  }
}

type PracticeKind = "asana" | "pranayama" | "exercise";
type PoseFilter = "all" | "standing" | "seated" | "backbend" | "twist" | "inversion" | "restorative";

type Passage = ClassicalPassage & {
  english?: string;
  priority?: boolean;
  sourceId?: string;
};

type Pack = {
  organ: string;
  label?: string;
  practices?: Record<PracticeKind, Passage[]>;
};

type RegistryPractice = {
  id: string;
  name: string;
  english: string;
  kind: PracticeKind;
  organs: string[];
  durationText: string;
  purpose?: string;
  howTo?: string;
  minutes?: number;
  sources?: string[];
  cautions?: string[];
  /** From the registry: a child's library leaves out intermediate practices, forceful breathing and breath holding. */
  level?: string;
  breath?: { holdIn?: number; holdOut?: number; style?: string };
};

type ImageEntry = {
  file: string;
  /** Annotated Form diagram (Yoga Library Card). */
  formFile?: string;
  formFetchedAt?: string;
  licence: string;
  artist: string;
  sourcePage: string;
  fetchedAt?: string;
};

function imageSrc(image?: ImageEntry): string | undefined {
  if (!image?.file) return undefined;
  // Bust browser cache when we re-download lifestyle poses into the same path.
  const v = image.fetchedAt ? encodeURIComponent(image.fetchedAt.slice(0, 16)) : "2";
  return `${image.file}?v=${v}`;
}

function formImageSrc(image?: ImageEntry, practiceId?: string): string {
  const file = image?.formFile || (practiceId ? `/yoga/form/${practiceId}.svg` : undefined);
  if (!file) return "";
  const v = image?.formFetchedAt
    ? encodeURIComponent(image.formFetchedAt.slice(0, 16))
    : "1";
  return `${file}?v=${v}`;
}

const KIND_LABEL: Record<PracticeKind, string> = {
  asana: "Asana",
  pranayama: "Pranayama",
  exercise: "Exercise"
};

const KIND_BADGE: Record<PracticeKind, string> = {
  asana: "YOGA",
  pranayama: "BREATH",
  exercise: "MOVE"
};

const POSE_FILTERS: { id: PoseFilter; label: string }[] = [
  { id: "all", label: "All Asanas" },
  { id: "standing", label: "Standing" },
  { id: "seated", label: "Seated" },
  { id: "backbend", label: "Backbend" },
  { id: "twist", label: "Twist" },
  { id: "inversion", label: "Inversion" },
  { id: "restorative", label: "Restorative" }
];

const POSE_CAT: Partial<Record<string, PoseFilter[]>> = {
  tadasana: ["standing"],
  virabhadrasana: ["standing"],
  vrikshasana: ["standing"],
  anjaneyasana: ["standing"],
  "paschimottanasana": ["seated"],
  "ardha-matsyendrasana": ["seated", "twist"],
  gomukhasana: ["seated"],
  mandukasana: ["seated"],
  bhujangasana: ["backbend"],
  dhanurasana: ["backbend"],
  "setu-bandhasana": ["backbend"],
  matsyasana: ["backbend"],
  sarvangasana: ["inversion"],
  "viparita-karani": ["inversion"],
  shavasana: ["restorative"],
  balasana: ["restorative"],
  "supta-baddha-konasana": ["restorative"],
  "yoga-nidra": ["restorative"],
  makarasana: ["restorative"]
};

function matchesPoseFilter(id: string, filter: PoseFilter): boolean {
  if (filter === "all") return true;
  return (POSE_CAT[id] ?? []).includes(filter);
}

function formatToday(): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(new Date());
  } catch {
    return new Date().toDateString();
  }
}

function PracticeMedia({
  practice,
  image,
  className
}: {
  practice: RegistryPractice;
  image?: ImageEntry;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={className}>
        {image && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
          src={imageSrc(image)}
          alt={`${practice.name} — ${practice.english}`}
            loading="lazy"
            onError={() => setBroken(true)}
          />
        ) : (
        <PoseFigure practiceId={practice.id} kind={practice.kind} size={72} />
        )}
      </span>
  );
}

/** Photo card — first-image style (YOGA badge, duration, Open how-to). */
function YogaLibCard({
  practice,
  image,
  onOpen
}: {
  practice: RegistryPractice;
  image?: ImageEntry;
  onOpen: () => void;
}) {
  return (
    <article className="hj-lv2-card yoga">
      <div className="hj-lv2-card-media">
        <span className={`hj-lv2-badge ${practice.kind}`}>{KIND_BADGE[practice.kind]}</span>
        <PracticeMedia practice={practice} image={image} className="hj-lv2-card-img" />
      </div>
      <div className="hj-lv2-card-body">
        <h4>{practice.name}</h4>
        <p>{practice.english}</p>
        <span className="hj-lv2-dur">
          <span aria-hidden>⏱</span> {practice.durationText}
        </span>
    </div>
      <footer className="hj-lv2-card-foot">
        <button type="button" onClick={onOpen}>
          Open how-to
        </button>
        <button type="button" className="hj-lv2-arrow" onClick={onOpen} aria-label="Open how-to">
          →
        </button>
      </footer>
    </article>
  );
}

function cleanEvidenceText(s: string): string {
  return s
    .replace(/[^\S\n]+/g, " ")
    .replace(/[^\x20-\x7E\u0900-\u097F\n'’"“”.,;:!?()\-–—]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function authorFromBook(title: string): string {
  const m = title.match(/\(([^)]+)\)/);
  if (m) return m[1]!.split(",")[0]!.trim();
  if (/vagbhata/i.test(title)) return "Vagbhata";
  if (/patanjali/i.test(title)) return "Patanjali";
  if (/ramacharaka/i.test(title)) return "Yogi Ramacharaka";
  if (/iyengar/i.test(title)) return "B.K.S. Iyengar";
  return "Classical text";
}

/** Wisdom Tile evidence card — parchment quote + Evidence opens page highlight. */
function EvidenceLibCard({ p, onOpen }: { p: Passage; onOpen: () => void }) {
  const book = p.sourceTitle.replace(/\s*\(.*$/, "");
  const author = authorFromBook(p.sourceTitle);
  const text = cleanEvidenceText(p.english ?? p.quote);
  const short = text.length > 200 ? `${text.slice(0, 197)}…` : text;
    return (
    <article className={`hj-wisdom${p.priority ? " priority" : ""}`}>
      <header className="hj-wisdom-top">
        <span className="hj-wisdom-leaf" aria-hidden>
          ❦
        </span>
        <span className="hj-wisdom-label">Wisdom tile</span>
      </header>
      <p className="hj-wisdom-quote">“{short || "Passage matched from the classical corpus."}”</p>
      <div className="hj-wisdom-rule" aria-hidden>
        <span>✦</span>
      </div>
      <p className="hj-wisdom-attr">
        <strong>— {author}</strong>
        <em>{book}</em>
      </p>
      <span className="hj-wisdom-stamp" aria-hidden>
        Classical text
      </span>
      <footer className="hj-wisdom-foot">
        <span>Evidence</span>
        <button type="button" className="hj-wisdom-go" onClick={onOpen} aria-label="Open cited page">
          →
        </button>
      </footer>
    </article>
  );
}

function HowToModal({
  practice,
  image,
  onClose
}: {
  practice: RegistryPractice;
  image?: ImageEntry;
  onClose: () => void;
}) {
  const [showHowTo, setShowHowTo] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="hj-lv2-modal" role="dialog" aria-modal="true" aria-labelledby="hj-lv2-howto-title">
      <button type="button" className="hj-lv2-modal-backdrop" aria-label="Close" onClick={onClose} />
      <div className="hj-yoga-lib-card">
        <button type="button" className="hj-lv2-modal-x" onClick={onClose} aria-label="Close">
          ×
        </button>
        <header className="hj-yoga-lib-head">
          <span className="hj-yoga-lib-brand">
            <span aria-hidden>❋</span> Yoga library card
          </span>
          <span className="hj-yoga-lib-letter" aria-hidden>
            {(practice.english || practice.name).charAt(0)}
          </span>
          <h3 id="hj-lv2-howto-title">{practice.english}</h3>
          <p className="hj-yoga-lib-sa">
            <span aria-hidden>❧</span>
            {practice.name}
            <span aria-hidden>❧</span>
          </p>
        </header>
        <div className="hj-yoga-lib-split">
          <figure className="hj-yoga-lib-pane">
            <span className="hj-yoga-lib-tab">Photo</span>
            <PracticeMedia practice={practice} image={image} className="hj-yoga-lib-photo" />
          </figure>
          <figure className="hj-yoga-lib-pane form">
            <span className="hj-yoga-lib-tab">Form</span>
            {formImageSrc(image, practice.id) ? (
              <div className="hj-yoga-lib-form-img">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={formImageSrc(image, practice.id)}
                  alt={`${practice.english || practice.name} form alignment`}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                    const fb = e.currentTarget.parentElement?.querySelector(".hj-form-fallback");
                    if (fb) (fb as HTMLElement).hidden = false;
                  }}
                />
                <div className="hj-form-fallback" hidden>
                  <FormGuide practiceId={practice.id} kind={practice.kind} />
                </div>
              </div>
            ) : (
              <FormGuide practiceId={practice.id} kind={practice.kind} />
            )}
          </figure>
        </div>
        {showHowTo ? (
          <div className="hj-yoga-lib-body">
            {practice.howTo ? <p>{practice.howTo}</p> : practice.purpose ? <p>{practice.purpose}</p> : null}
            <p className="hj-lv2-dur">
              <span aria-hidden>⏱</span> {practice.durationText}
            </p>
            {practice.cautions?.length ? (
              <p className="hj-lv2-modal-caution">⚠ {practice.cautions.slice(0, 3).join(" · ")}</p>
            ) : null}
          </div>
        ) : null}
        <footer className="hj-yoga-lib-foot">
          <span className="hj-yoga-lib-foot-orn" aria-hidden>
            ❧
          </span>
          <button
            type="button"
            className="hj-yoga-lib-cta"
            onClick={() => setShowHowTo((v) => !v)}
          >
            <span aria-hidden>📖</span>
            {showHowTo ? "Hide how-to" : "Open how-to"}
            <span aria-hidden>→</span>
          </button>
          <span className="hj-yoga-lib-motto">Breathe. Align. Flourish.</span>
        </footer>
      </div>
    </div>
  );
}

function useOrganPacks() {
  const [packs, setPacks] = useState<Record<string, Pack | null>>({});
  const load = useCallback((organ: string) => {
    setPacks((prev) => {
      if (organ in prev) return prev;
      void fetch(apiUrl(`/api/nutrition/organ-evidence?organ=${encodeURIComponent(organ)}`))
        .then((r) => (r.ok ? r.json() : null))
        .then((d: Pack | null) =>
          setPacks((p) => ({ ...p, [organ]: d ? { ...d, organ } : { organ, practices: undefined } }))
        )
        .catch(() => setPacks((p) => ({ ...p, [organ]: { organ, practices: undefined } })));
      return { ...prev, [organ]: null };
    });
  }, []);
  return { packs, load };
}

export function LifestyleView({
  needs,
  yoga,
  checked,
  onToggle,
  onNav,
  patient
}: {
  needs: ElementOrganAnalysis[];
  yoga: YogaRecommendation | null;
  checked: Set<string>;
  onToggle: (key: string) => void;
  onNav?: (id: NavId) => void;
  /** The report's patient: a child gets activity for the age in place of yoga picks. */
  patient?: ReportPatient | null;
}) {
  const { analyzedAt } = useHealthJournal();
  const childGuide = childActivityGuide(patient);
  // For a child the analyzer sends the age's activities as the yoga list, with no
  // breathing practice; any other shape is an adult plan, so the WHO guide is used.
  const childActivities: ChildActivity[] | null = childGuide
    ? yoga && yoga.pranayama.length === 0 && yoga.asanas.length > 0
      ? yoga.asanas.map((p) => ({ name: p.name, detail: p.purpose ?? p.howTo ?? p.frequency ?? p.duration ?? "" }))
      : childGuide.items
    : null;
  const { packs, load } = useOrganPacks();
  const [registry, setRegistry] = useState<{
    practices: RegistryPractice[];
    images: Record<string, ImageEntry>;
  } | null>(null);
  const [kind, setKind] = useState<PracticeKind>("asana");
  const [poseFilter, setPoseFilter] = useState<PoseFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [howto, setHowto] = useState<RegistryPractice | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState<Passage | null>(null);

  const flaggedOrgans = useMemo(() => {
    const out: string[] = [];
    for (const a of needs) {
      const s = a.organSlug;
      if (s && !out.includes(s)) out.push(s);
    }
    return out;
  }, [needs]);

  useEffect(() => {
    for (const o of flaggedOrgans) load(o);
  }, [flaggedOrgans, load]);

  useEffect(() => {
    let cancelled = false;
    void fetch(apiUrl("/api/lifestyle/practices"))
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d) => {
        if (cancelled || !d?.ok) return;
        let images = (d.images ?? {}) as Record<string, ImageEntry>;
        if (!Object.keys(images).length) {
          try {
            const local = await fetch("/yoga/manifest.json").then((r) => (r.ok ? r.json() : {}));
            if (local && typeof local === "object") images = local as Record<string, ImageEntry>;
          } catch {
            /* keep empty — PoseFigure fallback */
          }
        }
        setRegistry({ practices: d.practices ?? [], images });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const ACTION_PAGE = 5;

  const actions = useMemo(() => {
    const list: Array<{ key: string; step: string; marker: string }> = [];
  const seen = new Set<string>();
  for (const a of needs) {
    (a.howToFix ?? []).forEach((step, i) => {
      const norm = step.toLowerCase().replace(/\s+/g, " ").trim();
      if (seen.has(norm)) return;
      seen.add(norm);
        list.push({ key: `${a.elementKey}:${i}`, step, marker: a.elementName });
      });
    }
    return list;
  }, [needs]);

  // When every action in the current page is checked, advance to the next
  // 5 report actions ("Day 2", "Day 3", …). Stays on the last page when done.
  const actionDayCount = Math.max(1, Math.ceil(actions.length / ACTION_PAGE) || 1);
  const actionDay = useMemo(() => {
    if (!actions.length) return 0;
    for (let d = 0; d < actionDayCount; d++) {
      const slice = actions.slice(d * ACTION_PAGE, (d + 1) * ACTION_PAGE);
      if (!slice.length) continue;
      if (!slice.every((t) => checked.has(t.key))) return d;
    }
    return actionDayCount - 1;
  }, [actions, checked, actionDayCount]);

  const todayActions = actions.slice(actionDay * ACTION_PAGE, (actionDay + 1) * ACTION_PAGE);
  const prevDayComplete =
    actionDay > 0 &&
    actions
      .slice((actionDay - 1) * ACTION_PAGE, actionDay * ACTION_PAGE)
      .every((t) => checked.has(t.key));
  const allActionsDone =
    actions.length > 0 && actions.every((t) => checked.has(t.key));

  const practicesForFlagged = useMemo(() => {
    if (!registry) return [];
    const scored = registry.practices.map((p) => {
      const hit = flaggedOrgans.filter((o) => p.organs.includes(o)).length;
      return { p, hit };
    });
    scored.sort((a, b) => b.hit - a.hit || a.p.name.localeCompare(b.p.name));
    const preferred = scored.filter((x) => x.hit > 0).map((x) => x.p);
    return preferred.length ? preferred : registry.practices;
  }, [registry, flaggedOrgans]);

  const yogaPicks = practicesForFlagged.filter((p) => p.kind === "asana").slice(0, 3);

  // A child's library keeps its tabs but lists only practices safe for the age.
  const forChild = childGuide !== null;
  const libraryPractices = useMemo(() => {
    if (!registry) return [];
    return registry.practices.filter((p) => {
      if (p.kind !== kind) return false;
      if (kind === "asana" && !matchesPoseFilter(p.id, poseFilter)) return false;
      if (forChild && !practiceSafeForChild(p, patient)) return false;
      return true;
    });
  }, [registry, kind, poseFilter, forChild, patient]);

  const evidencePassages = useMemo(() => {
    const out: Passage[] = [];
    const seen = new Set<string>();
    for (const o of flaggedOrgans) {
      const pack = packs[o];
      if (!pack?.practices) continue;
      // Breathing passages from the classical texts are not shown for a child.
      for (const k of (forChild ? ["asana", "exercise"] : ["asana", "pranayama", "exercise"]) as PracticeKind[]) {
        for (const p of pack.practices[k] ?? []) {
          const key = `${p.sourceTitle}:${p.lineStart}:${(p.english ?? p.quote).slice(0, 40)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(p);
        }
      }
    }
    return out;
  }, [packs, flaggedOrgans, forChild]);

  type GridItem =
    | { type: "practice"; practice: RegistryPractice }
    | { type: "evidence"; passage: Passage; key: string };

  const gridItems = useMemo(() => {
    const items: GridItem[] = [];
    const limit = showAll ? libraryPractices.length : Math.min(libraryPractices.length, 8);
    let ei = 0;
    for (let i = 0; i < limit; i++) {
      items.push({ type: "practice", practice: libraryPractices[i] });
      // Interleave an evidence card every 2 practices (first-image masonry feel).
      if ((i + 1) % 2 === 0 && ei < evidencePassages.length) {
        const p = evidencePassages[ei++];
        items.push({
          type: "evidence",
          passage: p,
          key: `ev-${p.sourceTitle}-${p.lineStart}-${ei}`
        });
      }
    }
    return items;
  }, [libraryPractices, evidencePassages, showAll]);

  const estMinutes = useMemo(() => {
    const fromPicks = yogaPicks.reduce((n, p) => n + (p.minutes ?? 5), 0);
    return fromPicks + Math.min(todayActions.length * 3, 15) || 45;
  }, [yogaPicks, todayActions.length]);

  return (
    <section className="hj-view hj-lv2">
      <header className="hj-lv2-top">
        <div className="hj-lv2-top-left">
          <h1 className="hj-lv2-title">
            <LeafMark className="hj-title-leaf" />
            Lifestyle
          </h1>
          <p className="hj-lv2-sub">Yoga · Breath · Mindful Living</p>
          <p className="hj-lv2-lead">Daily actions and yoga drawn from this report.</p>
        </div>
        <div className="hj-lv2-top-right">
          <div className="hj-lv2-top-actions">
            <DownloadReportButton />
            <span className="hj-updated">Last updated: {formatUpdated(analyzedAt)}</span>
          </div>
          <div className="hj-lv2-top-tools">
            <span className="hj-lv2-date">{formatToday()}</span>
            <button type="button" className="hj-lv2-cal" onClick={() => onNav?.("plan")}>
              <span aria-hidden>📅</span> Calendar view
            </button>
          </div>
        </div>
      </header>

      <div className="hj-lv2-main">
        {/* ── Left: Do today ─────────────────────────────────────────── */}
        <aside className="hj-lv2-today">
          <div className="hj-lv2-panel">
            <header className="hj-lv2-panel-h">
              <span className="hj-lv2-kicker">
                {allActionsDone
                  ? "All days done"
                  : actionDay === 0
                    ? "Do today"
                    : `Day ${actionDay + 1} priorities`}
              </span>
              <h3>Your priority actions</h3>
              {actions.length > ACTION_PAGE ? (
                <p className="hj-lv2-day-meta">
                  Day {actionDay + 1} of {actionDayCount}
                  {prevDayComplete && !allActionsDone ? (
                    <em> · Day {actionDay} complete — here’s the next 5</em>
                  ) : null}
                  {allActionsDone ? <em> · Every report action checked</em> : null}
                </p>
              ) : null}
            </header>
            {prevDayComplete && !allActionsDone ? (
              <div className="hj-lv2-day-banner" role="status">
                Day {actionDay} complete ✓ — showing next priorities
              </div>
            ) : null}
            {todayActions.length === 0 ? (
              <p className="hj-empty">No flagged actions yet — explore the library on the right.</p>
            ) : (
              <ol className="hj-lv2-actions">
                {todayActions.map((t, i) => {
                const on = checked.has(t.key);
                return (
                  <li key={t.key}>
                    <button
                      type="button"
                        className={`hj-lv2-action${on ? " on" : ""}`}
                      onClick={() => onToggle(t.key)}
                      aria-pressed={on}
                    >
                        <span className="hj-lv2-num" aria-hidden>
                          {on ? "✓" : i + 1}
                        </span>
                        <span className="hj-lv2-action-body">
                          <strong>{t.step}</strong>
                          <em>{t.marker}</em>
                      </span>
                        <span className="hj-lv2-chev" aria-hidden>
                          ›
                      </span>
                    </button>
                  </li>
                );
              })}
              </ol>
            )}
          </div>

          {childGuide && childActivities ? (
            <div className="hj-lv2-panel picks hj-lv2-child">
              <header className="hj-lv2-panel-h">
                <span className="hj-lv2-kicker">{childGuide.title}</span>
              </header>
              <ul className="hj-lv2-child-acts">
                {childActivities.map((act) => (
                  <li key={act.name}>
                    <strong>{act.name}</strong>
                    {act.detail ? <span>{act.detail}</span> : null}
                  </li>
                ))}
              </ul>
              <p className="hj-lv2-child-src">
                {childGuide.caution} Source:{" "}
                <a href={childGuide.sourceUrl} target="_blank" rel="noopener noreferrer">
                  {childGuide.source}
                </a>
              </p>
            </div>
          ) : (
            <div className="hj-lv2-panel picks">
              <header className="hj-lv2-panel-h">
                <span className="hj-lv2-kicker">Yoga picks for you</span>
              </header>
              <div className="hj-lv2-picks">
                {!registry ? (
                  <HjModuleLoader label="Loading practices…" />
                ) : yogaPicks.length === 0 ? (
                  <p className="hj-empty">No yoga picks for this report yet.</p>
                ) : (
                  yogaPicks.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      className="hj-lv2-pick"
                      onClick={() => setHowto(p)}
                    >
                      <PracticeMedia
                        practice={p}
                        image={registry?.images[p.id]}
                        className="hj-lv2-pick-img"
                      />
                      <strong>{p.name}</strong>
                      <span>
                        {p.minutes ?? "\u2014"} min · {p.english}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <button type="button" className="hj-lv2-start" onClick={() => onNav?.("plan")}>
            <span aria-hidden>▶</span> Start Day Plan
          </button>
          <p className="hj-lv2-start-meta">
            ~ {estMinutes} minutes · Mind, Body &amp; Breath
          </p>

        {yoga && (yoga.asanas?.length || yoga.pranayama?.length) ? (
            <p className="hj-lv2-disease-hint">
              Also mapped for {yoga.diseaseName || "this report"} — see Plan for timing.
            </p>
          ) : null}
        </aside>

        {/* ── Right: Library (card style from visual evidence board) ─── */}
        <div className="hj-lv2-library">
          <header className="hj-lv2-lib-h">
            <span className="hj-lv2-kicker">Library</span>
            <h3>Named practices from this report</h3>
          </header>
          {childGuide ? (
            <p className="hj-lv2-child-note" role="note">
              {CHILD_LIBRARY_NOTE}
            </p>
          ) : null}

          <div className="hj-lv2-tabs" role="tablist">
            {(["asana", "pranayama", "exercise"] as PracticeKind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                className={kind === k ? "on" : ""}
                onClick={() => {
                  setKind(k);
                  setPoseFilter("all");
                  setShowAll(false);
                }}
              >
                {KIND_LABEL[k]}
              </button>
                  ))}
                </div>

          {kind === "asana" ? (
            <div className="hj-lv2-filters">
              {POSE_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={poseFilter === f.id ? "on" : ""}
                  onClick={() => {
                    setPoseFilter(f.id);
                    setShowAll(false);
                  }}
                >
                  {f.label}
                </button>
                  ))}
                </div>
              ) : null}

          {!registry ? (
            <HjModuleLoader label="Opening the practice library…" />
          ) : gridItems.length === 0 ? (
            <p className="hj-empty">
              {childGuide ? "No practice in this tab is listed for a child of this age." : "No practices in this filter yet."}
            </p>
          ) : (
            <div className="hj-lv2-grid">
              {gridItems.map((item) =>
                item.type === "practice" ? (
                  <YogaLibCard
                    key={item.practice.id}
                    practice={item.practice}
                    image={registry.images[item.practice.id]}
                    onOpen={() => setHowto(item.practice)}
                  />
                ) : (
                  <EvidenceLibCard
                    key={item.key}
                    p={item.passage}
                    onOpen={() => setEvidenceOpen(item.passage)}
                  />
                )
              )}
            </div>
          )}

          {libraryPractices.length > 8 ? (
            <button
              type="button"
              className="hj-lv2-more"
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? "Show less" : "Load more"} <span aria-hidden>▾</span>
            </button>
            ) : null}
          </div>
      </div>

      <p className="hj-nut-disclaimer">
        Yoga and pranayama are drawn from classical texts (scanned books — Sanskrit meanings may be
        machine-translated). Educational support only; check with your doctor or a qualified teacher
        before starting new practices.
      </p>

      {howto ? (
        <HowToModal
          practice={howto}
          image={registry?.images[howto.id]}
          onClose={() => setHowto(null)}
        />
      ) : null}
      {evidenceOpen ? (
        <PassagePageViewer passage={evidenceOpen} onClose={() => setEvidenceOpen(null)} />
      ) : null}
    </section>
  );
}
