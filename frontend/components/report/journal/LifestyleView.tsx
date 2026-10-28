"use client";

/**
 * Lifestyle: Today + Library layout.
 * Left: Do today + yoga picks + the button to the day plan.
 * Right: practice library with photo cards (Open how-to) interleaved with
 * classical evidence quotes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import type { ElementOrganAnalysis, ReportPatient, YogaRecommendation } from "../../../lib/types";
import { PoseFigure } from "../../../lib/pose-figure";
import { FormGuide } from "../../../lib/form-guide";
import { useModalA11y } from "../../../lib/use-modal-a11y";
import { leftOutFor } from "../../../lib/practice-safety";
import { HJ_HEADINGS } from "../../../lib/health-journal-nav";
import {
  type ClassicalPassage,
  type NavId,
  JournalButton,
  JournalErrorState,
  JournalHeader,
  SegmentedControl
} from "./shared";
import { PassagePageViewer } from "./PassagePageViewer";
import { useHealthJournal } from "../../../lib/use-health-journal-session";
import { HjModuleLoader } from "./HjModuleLoader";
import { CHILD_LIBRARY_NOTE, childActivityGuide, practiceSafeForChild, type ChildActivity } from "./child-activity";
import { cleanScannedText, clipText, plainDashes } from "./plain-text";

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

/** The small label on each photo card. */
const KIND_BADGE: Record<PracticeKind, string> = {
  asana: "Yoga",
  pranayama: "Breathing",
  exercise: "Movement"
};

const KIND_OPTIONS = (["asana", "pranayama", "exercise"] as PracticeKind[]).map((k) => ({
  value: k,
  label: KIND_LABEL[k]
}));

const POSE_FILTERS: { value: PoseFilter; label: string }[] = [
  { value: "all", label: "All poses" },
  { value: "standing", label: "Standing" },
  { value: "seated", label: "Seated" },
  { value: "backbend", label: "Backbend" },
  { value: "twist", label: "Twist" },
  { value: "inversion", label: "Inversion" },
  { value: "restorative", label: "Restorative" }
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

function PracticeMedia({
  practice,
  image,
  className,
  decorative = false
}: {
  practice: RegistryPractice;
  image?: ImageEntry;
  className?: string;
  /** Inside a button that already names the practice: the photo adds no words. */
  decorative?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={className}>
      {image && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageSrc(image)}
          alt={decorative ? "" : `${practice.name} (${practice.english})`}
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <PoseFigure practiceId={practice.id} kind={practice.kind} size={72} />
      )}
    </span>
  );
}

/** Photo card: kind label, duration and one "Open how-to" button. */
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
    <article className="hj-lv2-card yoga hj-lift">
      <div className="hj-lv2-card-media">
        <span className={`hj-lv2-badge ${practice.kind}`}>{KIND_BADGE[practice.kind]}</span>
        <PracticeMedia practice={practice} image={image} className="hj-lv2-card-img" />
      </div>
      <div className="hj-lv2-card-body">
        <h3>{practice.name}</h3>
        <p>{practice.english}</p>
        <span className="hj-lv2-dur">
          <i className="ti ti-clock" aria-hidden /> {plainDashes(practice.durationText)}
        </span>
      </div>
      <footer className="hj-lv2-card-foot">
        <button type="button" onClick={onOpen} aria-label={`Open how-to: ${practice.name}`}>
          Open how-to
          <i className="ti ti-arrow-right" aria-hidden />
        </button>
      </footer>
    </article>
  );
}

function cleanEvidenceText(s: string): string {
  return cleanScannedText(
    s
      .replace(/[^\S\n]+/g, " ")
      .replace(/[^\x20-\x7Eऀ-ॿ\n'’"“”.,;:!?()\-–—]/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim()
  );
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

/** A quote from a classical text; the button opens the cited page with the lines marked. */
function EvidenceLibCard({ p, onOpen }: { p: Passage; onOpen: () => void }) {
  const book = p.sourceTitle.replace(/\s*\(.*$/, "");
  const author = authorFromBook(p.sourceTitle);
  const text = cleanEvidenceText(p.english ?? p.quote);
  const short = clipText(text, 200);
  return (
    <article className={`hj-wisdom${p.priority ? " priority" : ""}`}>
      <header className="hj-wisdom-top">
        <span className="hj-wisdom-leaf" aria-hidden>
          <i className="ti ti-quote" />
        </span>
        <span className="hj-wisdom-label">From the classical texts</span>
      </header>
      <p className="hj-wisdom-quote">“{short || "A passage from the classical texts."}”</p>
      <div className="hj-wisdom-rule" aria-hidden>
        <span>✦</span>
      </div>
      <p className="hj-wisdom-attr">
        <strong>{author}</strong>
        <em>{book}</em>
      </p>
      <footer className="hj-wisdom-foot">
        <button type="button" className="hj-wisdom-go" onClick={onOpen}>
          <i className="ti ti-book-2" aria-hidden />
          Read the source page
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
  const cardRef = useRef<HTMLDivElement | null>(null);
  // Focus moves into the card, Tab stays inside, Escape closes, focus returns.
  useModalA11y(true, onClose, cardRef);

  return (
    <div className="hj-lv2-modal" role="dialog" aria-modal="true" aria-labelledby="hj-lv2-howto-title">
      <button type="button" className="hj-lv2-modal-backdrop" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div className="hj-yoga-lib-card" ref={cardRef}>
        <button type="button" className="hj-lv2-modal-x" onClick={onClose} aria-label="Close">
          <i className="ti ti-x" aria-hidden />
        </button>
        <header className="hj-yoga-lib-head">
          <span className="hj-yoga-lib-brand">
            <i className="ti ti-yoga" aria-hidden /> Practice card
          </span>
          <h2 id="hj-lv2-howto-title">{practice.english}</h2>
          <p className="hj-yoga-lib-sa">{practice.name}</p>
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
            {practice.howTo ? (
              <p>{plainDashes(practice.howTo)}</p>
            ) : practice.purpose ? (
              <p>{plainDashes(practice.purpose)}</p>
            ) : null}
            <p className="hj-lv2-dur">
              <i className="ti ti-clock" aria-hidden /> {plainDashes(practice.durationText)}
            </p>
            {practice.cautions?.length ? (
              <p className="hj-lv2-modal-caution">
                <i className="ti ti-alert-triangle" aria-hidden />
                {plainDashes(practice.cautions.slice(0, 3).join(" · "))}
              </p>
            ) : null}
          </div>
        ) : null}
        <footer className="hj-yoga-lib-foot">
          <button
            type="button"
            className="hj-yoga-lib-cta"
            aria-expanded={showHowTo}
            onClick={() => setShowHowTo((v) => !v)}
          >
            <i className={`ti ${showHowTo ? "ti-chevron-up" : "ti-list-numbers"}`} aria-hidden />
            {showHowTo ? "Hide the steps" : "Show the steps"}
          </button>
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
  // The practice library failed to load (it used to spin forever); `attempt` reloads it.
  const [registryFailed, setRegistryFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [kind, setKind] = useState<PracticeKind>("asana");
  const [poseFilter, setPoseFilter] = useState<PoseFilter>("all");
  const [showAll, setShowAll] = useState(false);
  const [howto, setHowto] = useState<RegistryPractice | null>(null);
  const [evidenceOpen, setEvidenceOpen] = useState<Passage | null>(null);
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- a React Compiler notice; this app does not run the compiler (no reactCompiler in next.config.js) and the dependency list is complete
  const closeHowto = useCallback(() => setHowto(null), []);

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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the last failure as this effect fetches the practice library again (attempt is the retry)
    setRegistryFailed(false);
    void fetch(apiUrl("/api/lifestyle/practices"))
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d) => {
        if (cancelled) return;
        if (!d?.ok) {
          setRegistryFailed(true);
          return;
        }
        let images = (d.images ?? {}) as Record<string, ImageEntry>;
        if (!Object.keys(images).length) {
          try {
            const local = await fetch("/yoga/manifest.json").then((r) => (r.ok ? r.json() : {}));
            if (local && typeof local === "object") images = local as Record<string, ImageEntry>;
          } catch {
            /* keep empty: PoseFigure fallback */
          }
        }
        if (!cancelled) setRegistry({ practices: d.practices ?? [], images });
      })
      .catch(() => {
        if (!cancelled) setRegistryFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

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
  // 5 report actions ("Day 2", "Day 3", and so on). Stays on the last page when done.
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

  // The same safety rule as the day plan: a practice it leaves out for a flagged
  // organ (Dhanurasana with heart results) is never picked here.
  const yogaPicks = practicesForFlagged
    .filter((p) => p.kind === "asana" && !leftOutFor(p.name, flaggedOrgans))
    .slice(0, 3);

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
          // Two scans of one book can carry the same passage under different
          // titles or lines: it is shown once, keyed on its first letters.
          const letters = cleanEvidenceText(p.english ?? p.quote)
            .toLowerCase()
            .replace(/[^\p{L}]/gu, "")
            .slice(0, 48);
          const key =
            letters.length >= 24 ? letters : `${p.sourceTitle}:${p.lineStart}:${(p.english ?? p.quote).slice(0, 40)}`;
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

  const heading = HJ_HEADINGS.lifestyle;

  return (
    <section className="hj-view hj-lv2">
      <JournalHeader
        title={heading.title}
        subtitle={heading.sub}
        analyzedAt={analyzedAt}
        actions={
          <JournalButton variant="outline" icon="ti-calendar-check" onClick={() => onNav?.("plan")}>
            {HJ_HEADINGS.plan.title}
          </JournalButton>
        }
      />

      <div className="hj-lv2-main">
        {/* Left: Do today */}
        <aside className="hj-lv2-today">
          <div className="hj-lv2-panel">
            <header className="hj-lv2-panel-h">
              <span className="hj-lv2-kicker">
                {allActionsDone
                  ? "All days done"
                  : actionDay === 0
                    ? "Do today"
                    : `Set ${actionDay + 1} of your priorities`}
              </span>
              <h2>Your priority actions</h2>
              {actions.length > ACTION_PAGE ? (
                <p className="hj-lv2-day-meta">
                  {/* Sets of 5 actions, not the days of the 7, 14 or 21-day plan. */}
                  Set {actionDay + 1} of {actionDayCount}
                  {allActionsDone ? <em> · Every action from this report is ticked.</em> : null}
                </p>
              ) : null}
              {todayActions.length ? (
                <p className="hj-lv2-day-meta">Select an action once you have done it.</p>
              ) : null}
            </header>
            {prevDayComplete && !allActionsDone ? (
              <div className="hj-lv2-day-banner" role="status">
                <i className="ti ti-circle-check" aria-hidden />
                Set {actionDay} done. Here are the next {ACTION_PAGE}.
              </div>
            ) : null}
            {todayActions.length === 0 ? (
              <p className="hj-empty">No actions from this report yet. The practice library has ideas to start with.</p>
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
                          {on ? <i className="ti ti-check" /> : i + 1}
                        </span>
                        <span className="hj-lv2-action-body">
                          <strong>{plainDashes(t.step)}</strong>
                          <em>{t.marker}</em>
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
                <h2 className="hj-lv2-kicker">{childGuide.title}</h2>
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
                <h2 className="hj-lv2-kicker">Yoga picks for you</h2>
              </header>
              <div className="hj-lv2-picks">
                {registryFailed ? (
                  <p className="hj-empty">The practices did not load.</p>
                ) : !registry ? (
                  <HjModuleLoader label="Loading practices" />
                ) : yogaPicks.length === 0 ? (
                  <p className="hj-empty">No yoga picks for this report yet.</p>
                ) : (
                  yogaPicks.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      className="hj-lv2-pick hj-lift"
                      onClick={() => setHowto(p)}
                    >
                      <PracticeMedia
                        practice={p}
                        image={registry?.images[p.id]}
                        className="hj-lv2-pick-img"
                        decorative
                      />
                      <strong>{p.name}</strong>
                      <span>{p.minutes != null ? `${p.minutes} min · ${p.english}` : p.english}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <button type="button" className="hj-lv2-start" onClick={() => onNav?.("plan")}>
            <i className="ti ti-calendar-check" aria-hidden /> Open your day plan
          </button>
          <p className="hj-lv2-start-meta">About {estMinutes} minutes for today&apos;s picks and actions</p>

          {yoga && (yoga.asanas?.length || yoga.pranayama?.length) ? (
            <p className="hj-lv2-disease-hint">
              Also suggested for {yoga.diseaseName || "this report"}. The day plan has the timings for the practices it includes.
            </p>
          ) : null}
        </aside>

        {/* Right: the practice library */}
        <div className="hj-lv2-library">
          <header className="hj-lv2-lib-h">
            <h2>Practice library</h2>
            <p>Open a practice for its photo, form and steps.</p>
          </header>
          {childGuide ? (
            <p className="hj-lv2-child-note" role="note">
              {CHILD_LIBRARY_NOTE}
            </p>
          ) : null}

          <SegmentedControl
            className="hj-lv2-kinds"
            options={KIND_OPTIONS}
            value={kind}
            onChange={(k) => {
              setKind(k);
              setPoseFilter("all");
              setShowAll(false);
            }}
            label="Practice type"
          />

          {kind === "asana" ? (
            <SegmentedControl
              className="hj-lv2-filters"
              options={POSE_FILTERS}
              value={poseFilter}
              onChange={(f) => {
                setPoseFilter(f);
                setShowAll(false);
              }}
              label="Pose type"
            />
          ) : null}

          {registryFailed ? (
            <JournalErrorState
              title="The practice library did not load"
              onRetry={() => setAttempt((n) => n + 1)}
            />
          ) : !registry ? (
            <HjModuleLoader label="Opening the practice library" />
          ) : gridItems.length === 0 ? (
            <p className="hj-empty">
              {childGuide ? "No practice in this tab is listed for a child of this age." : "No practices match this filter."}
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
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? "Show fewer practices" : "Show more practices"}
              <i className={`ti ${showAll ? "ti-chevron-up" : "ti-chevron-down"}`} aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      <p className="hj-nut-disclaimer">
        The practices come from classical texts (scanned books, so Sanskrit meanings may be machine-translated); what
        each one is said to do is a modern summary.
        Educational support only: check with your doctor or a qualified teacher before starting a new practice.
      </p>

      {howto ? (
        <HowToModal
          practice={howto}
          image={registry?.images[howto.id]}
          onClose={closeHowto}
        />
      ) : null}
      {evidenceOpen ? (
        <PassagePageViewer passage={evidenceOpen} onClose={() => setEvidenceOpen(null)} />
      ) : null}
    </section>
  );
}
