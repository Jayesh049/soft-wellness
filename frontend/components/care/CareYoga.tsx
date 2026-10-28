"use client";

/**
 * Care · Yoga and exercises: a gentle per-condition movement plan (poses /
 * breathing / exercise + cautions). Curated, offline-reliable plans keyed by the
 * report's detected conditions, enriched by the report's grounded
 * yogaRecommendation (from the Ayurveda RAG) when present.
 */
import { useEffect, useMemo, useState } from "react";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { diseaseDisplayName } from "../../lib/nutrition-kb";
import type { DiseaseHit, YogaRecommendation, Exercise, ReportPatient } from "../../lib/types";
import { childActivityGuide, type ChildActivityGuide } from "../report/journal/child-activity";
import { countNeedsAttention } from "../../lib/needs-attention";
import { leftOutFor } from "../../lib/practice-safety";
import { PageHeader } from "../ds/PageHeader";
import { Button } from "../ds/Button";
import { EmptyState, Skeleton } from "../ds/States";
import { Reveal } from "../ds/Reveal";
import { Icon, type IconName } from "../ds/icons";
import { plainDashes } from "./plain-dashes";

type Item = { name: string; note: string; dur: string };
type YogaCardData = {
  id: string;
  name: string;
  icon: IconName;
  goal: string;
  asanas: Item[];
  pranayama: Item[];
  exercise: Item[];
  caution: string;
  src: string[];
  grounded?: boolean;
};

const CURATED: Record<string, Omit<YogaCardData, "id">> = {
  hypertension: {
    name: "Hypertension", icon: "heart-pulse", goal: "calm the nervous system and support a lower resting blood pressure",
    asanas: [
      { name: "Shavasana", dur: "5 to 10 min", note: "deep relaxation" },
      { name: "Setu Bandha (supported)", dur: "1 to 2 min", note: "gentle bridge" },
      { name: "Cat-Cow (Marjari)", dur: "8 rounds", note: "spinal ease" }
    ],
    pranayama: [
      { name: "Anulom-Vilom", dur: "5 min", note: "alternate nostril" },
      { name: "Bhramari", dur: "6 rounds", note: "humming breath, calming" }
    ],
    exercise: [{ name: "Brisk walk", dur: "30 min a day", note: "moderate pace" }],
    caution: "Avoid Kapalabhati, breath holding and full inversions if blood pressure is uncontrolled (above 160).",
    src: ["Hatha Yoga Pradipika", "AYUSH · Yoga for HTN"]
  },
  "heart-disease": {
    name: "Heart health", icon: "heart-pulse", goal: "gentle cardio and relaxation for the heart",
    asanas: [
      { name: "Shavasana", dur: "5 to 10 min", note: "rest and recover" },
      { name: "Sukhasana with breath", dur: "5 min", note: "seated calm" }
    ],
    pranayama: [{ name: "Anulom-Vilom", dur: "5 min", note: "steady breath" }],
    exercise: [
      { name: "Brisk walk", dur: "30 min a day", note: "build up gradually" },
      { name: "Swimming", dur: "2 to 3 times a week", note: "low impact" }
    ],
    caution: "Stop with chest pain, breathlessness or dizziness; avoid strenuous holds until your doctor says it is fine.",
    src: ["AHA activity", "AYUSH"]
  },
  diabetes: {
    name: "Diabetes", icon: "droplet", goal: "support insulin sensitivity and circulation",
    asanas: [
      { name: "Bhujangasana (cobra)", dur: "20 s, 3 times", note: "abdominal tone" },
      { name: "Setu Bandha", dur: "1 min", note: "gentle backbend" },
      { name: "Ardha Matsyendrasana", dur: "30 s each side", note: "spinal twist" }
    ],
    pranayama: [{ name: "Kapalabhati (gentle)", dur: "3 min", note: "only without high blood pressure" }],
    exercise: [{ name: "Walk after meals", dur: "10 to 15 min, 3 times a day", note: "helps blood sugar after eating" }],
    caution: "Carry a snack in case of low blood sugar; skip Kapalabhati if you also have high blood pressure.",
    src: ["AYUSH · Yoga for diabetes", "ADA activity"]
  },
  "kidney-disease": {
    name: "Kidney care", icon: "droplets", goal: "gentle movement and blood pressure control",
    asanas: [
      { name: "Shavasana", dur: "5 to 10 min", note: "rest" },
      { name: "Viparita Karani", dur: "3 to 5 min", note: "legs up the wall" }
    ],
    pranayama: [{ name: "Anulom-Vilom", dur: "5 min", note: "calming" }],
    exercise: [{ name: "Light walk", dur: "20 to 30 min", note: "as you can manage" }],
    caution: "Drink fluids as your doctor advises; avoid strong pressure on the belly and over-exertion.",
    src: ["KDIGO lifestyle", "AYUSH"]
  },
  "liver-disease": {
    name: "Liver care", icon: "leaf", goal: "support metabolism and a healthy weight",
    asanas: [
      { name: "Ardha Matsyendrasana", dur: "30 s each side", note: "abdominal twist" },
      { name: "Bhujangasana", dur: "20 s, 3 times", note: "core tone" }
    ],
    pranayama: [{ name: "Kapalabhati (gentle)", dur: "3 min", note: "abdominal" }],
    exercise: [{ name: "Brisk walk", dur: "30 min a day", note: "regular activity helps with liver fat" }],
    caution: "Avoid deep twists right after meals; stop if you feel nausea or pain.",
    src: ["AASLD lifestyle", "Charaka"]
  },
  stroke: {
    name: "Stroke recovery", icon: "brain", goal: "gentle mobility, circulation and calm",
    asanas: [
      { name: "Supported seated poses", dur: "5 min", note: "with support" },
      { name: "Cat-Cow (gentle)", dur: "6 rounds", note: "spine mobility" }
    ],
    pranayama: [{ name: "Anulom-Vilom", dur: "5 min", note: "calming" }],
    exercise: [{ name: "Assisted walking", dur: "as advised", note: "with your physiotherapist" }],
    caution: "Practice only once your doctor or physiotherapist agrees; never strain or hold the breath.",
    src: ["Stroke rehab guidance", "AYUSH"]
  }
};

const GENERAL: Omit<YogaCardData, "id"> = {
  name: "General wellness", icon: "sprout", goal: "balanced strength, flexibility and calm",
  asanas: [
    { name: "Vrksasana (tree)", dur: "30 s each side", note: "balance" },
    { name: "Cat-Cow", dur: "8 rounds", note: "spine mobility" },
    { name: "Shavasana", dur: "5 min", note: "relaxation" }
  ],
  pranayama: [{ name: "Anulom-Vilom", dur: "5 min", note: "alternate nostril" }],
  exercise: [{ name: "Daily walk", dur: "30 min", note: "moderate pace" }],
  caution: "Practice gently; stop if you feel pain, dizziness or breathlessness.",
  src: ["Hatha Yoga Pradipika", "AYUSH"]
};

/** One line icon per practice, by what it is: breathing, a pose, or movement. */
function practiceIcon(name: string, group: "asana" | "breath" | "move"): IconName {
  if (/pranayama|breath|bhramari|anulom|kapal|bhastrika|nadi/i.test(name)) return "lungs";
  if (group === "asana" || /asana|pose|shavasana|yoga|stretch/i.test(name)) return "person-standing";
  return "footprints";
}

/** A child's card: the WHO activity for the age, no asanas or breathing practice. */
function fromChildGuide(g: ChildActivityGuide): YogaCardData {
  return {
    id: "child-activity",
    name: g.title,
    icon: "person-standing",
    goal: "active play, movement and sleep for the child's age",
    asanas: [],
    pranayama: [],
    exercise: g.items.map((it) => ({ name: it.name, note: it.detail, dur: "" })),
    caution: g.caution,
    src: [g.source]
  };
}

function fromRecommendation(y: YogaRecommendation): YogaCardData {
  const map = (p: YogaRecommendation["asanas"][number]): Item => ({
    name: p.name, note: p.purpose ?? p.howTo ?? "", dur: p.duration ?? p.frequency ?? ""
  });
  return {
    id: `rec-${y.diseaseSlug}`,
    name: y.diseaseName,
    icon: "person-standing",
    goal: y.intent,
    asanas: y.asanas.map(map),
    pranayama: y.pranayama.map(map),
    exercise: [],
    caution: y.contraindications.join("; ") || "Practice gently and stop if uncomfortable.",
    src: y.citations.map((c) => c.sourceTitle).filter(Boolean),
    grounded: true
  };
}

/**
 * The card without the practices the plan leaves out for these flagged organs
 * (lib/practice-safety.ts), and one line in its caution naming them. With
 * ["pregnancy"] it leaves out what the registry says to avoid in pregnancy.
 */
function withoutLeftOut(card: YogaCardData, flaggedOrgans: string[], label = "Left out for your safety, as in your plan"): YogaCardData {
  if (!flaggedOrgans.length) return card;
  const removed: string[] = [];
  const keep = (items: Item[]) =>
    items.filter((it) => {
      const out = leftOutFor(it.name, flaggedOrgans);
      if (out) removed.push(it.name);
      return !out;
    });
  const next = { ...card, asanas: keep(card.asanas), pranayama: keep(card.pranayama), exercise: keep(card.exercise) };
  if (!removed.length) return card;
  const caution = card.caution.trim().replace(/[.;,]?$/, ".");
  return { ...next, caution: `${caution} ${label}: ${removed.join(", ")}.` };
}

function Group({ lbl, icon, group, items }: { lbl: string; icon: IconName; group: "asana" | "breath" | "move"; items: Item[] }) {
  if (!items.length) return null;
  return (
    <div className="yg-group">
      <div className="yg-glbl">
        <Icon name={icon} size={15} /> {lbl}
      </div>
      <div className="yg-items">
        {items.map((it) => (
          <div className="yg-item" key={it.name}>
            <span className="yg-ico" aria-hidden>
              <Icon name={practiceIcon(it.name, group)} size={18} />
            </span>
            <div><b>{plainDashes(it.name)}</b>{it.note && <span className="nt">{plainDashes(it.note)}</span>}</div>
            {it.dur && <span className="dur">{plainDashes(it.dur)}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function YogaCard({ y, index }: { y: YogaCardData; index: number }) {
  return (
    <Reveal as="article" className="aa-card yg-card" id={y.id} index={index % 3} aria-labelledby={`${y.id}-h`}>
      <div className="yg-head">
        <span className="care-ico" aria-hidden>
          <Icon name={y.icon} size={22} />
        </span>
        <div><h2 id={`${y.id}-h`}>{plainDashes(y.name)}</h2><span>{y.grounded ? "Practices from the classical texts" : "Practice plan for your report"}</span></div>
      </div>
      <div className="yg-goal">
        <Icon name="target" size={16} />
        <span>Goal: {plainDashes(y.goal)}</span>
      </div>
      <Group lbl="Poses (asanas)" icon="person-standing" group="asana" items={y.asanas} />
      <Group lbl="Breathing (pranayama)" icon="lungs" group="breath" items={y.pranayama} />
      <Group lbl="Exercise" icon="footprints" group="move" items={y.exercise} />
      <div className="yg-caution">
        <Icon name="triangle-alert" size={17} />
        <div><b>Caution:</b> {plainDashes(y.caution)}</div>
      </div>
      {y.src.length > 0 && (
        <div className="aa-srcs">
          <span className="lbl">Sources</span>
          {y.src.map((s) => <span key={s} className="aa-chip src">{plainDashes(s)}</span>)}
        </div>
      )}
    </Reveal>
  );
}

function CareHeader({ count }: { count?: number }) {
  return (
    <>
      <a className="cp-back" href="/report">
        <Icon name="arrow-left" size={15} /> Report Analyzer
      </a>
      <PageHeader
        eyebrow="Care"
        title="Yoga and exercises"
        description="A gentle movement plan for each condition found in your report, from classical yoga texts and modern exercise guidance, with cautions on what to avoid."
        aside={count ? <span className="care-count">{count === 1 ? "1 practice plan" : `${count} practice plans`}</span> : undefined}
      />
    </>
  );
}

export function CareYoga() {
  const [diseases, setDiseases] = useState<DiseaseHit[] | null>(null);
  const [rec, setRec] = useState<YogaRecommendation | null>(null);
  const [lifestyle, setLifestyle] = useState<Exercise[] | null>(null);
  const [patient, setPatient] = useState<ReportPatient | null>(null);
  const [planForChild, setPlanForChild] = useState(false);
  const [hasReport, setHasReport] = useState(false);
  // Organs with a result out of range: the plan's safety rule leaves out practices for them.
  const [flaggedOrgans, setFlaggedOrgans] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const s = loadReportOrganSession();
    if (s?.organReport?.organs?.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved report from sessionStorage after mount; the server render has none
      setHasReport(true);
      setFlaggedOrgans(countNeedsAttention(s.organReport.organs).organs.map((o) => o.slug));
      setDiseases(s.detectedDiseases ?? null);
      setRec(s.yogaRecommendation ?? null);
      setLifestyle(s.carePlan?.exercises ?? null);
      setPlanForChild(s.carePlan?.audience === "child");
      setPatient(s.organReport.patient ?? null);
    }
    setReady(true);
  }, []);

  const childGuide = childActivityGuide(patient);

  const cards = useMemo<YogaCardData[]>(() => {
    if (!hasReport) return [];
    const out: YogaCardData[] = [];
    const seen = new Set<string>();
    // A child sees care-plan exercises only from a plan written for a child.
    if (lifestyle && lifestyle.length && (!childGuide || planForChild)) {
      out.push({
        id: "lifestyle",
        name: "Lifestyle and exercise",
        icon: "footprints",
        goal: "daily habits and movement from your care plan",
        asanas: [],
        pranayama: [],
        exercise: lifestyle.map((e) => ({ name: e.name, note: e.description, dur: e.frequency })),
        caution: lifestyle.flatMap((e) => e.cautions ?? []).slice(0, 2).join("; ") || "Build up gradually; stop if you feel unwell.",
        src: ["Your care plan"]
      });
    }
    // One name per finding, as on /care/foods and Evidence: the detected condition's
    // own name, a risk range labelled as one and a lab-only finding as a lab finding.
    const hitBySlug = new Map((diseases ?? []).map((d) => [d.slug, d] as const));
    const label = (slug: string, name: string) => diseaseDisplayName(hitBySlug.get(slug) ?? { name });
    if (rec && (rec.asanas.length || rec.pranayama.length)) {
      // For a child the analyzer sends the age's activity (no breathing practice).
      // An adult-shaped plan reaching a child is replaced by the WHO guide.
      if (childGuide && rec.pranayama.length > 0) {
        out.push(fromChildGuide(childGuide));
      } else {
        const card = fromRecommendation(rec);
        const named = { ...card, name: label(rec.diseaseSlug, card.name) };
        // A child's activities are play and movement, listed as such rather than as asanas.
        out.push(childGuide ? { ...named, asanas: [], exercise: card.asanas } : named);
      }
      seen.add(rec.diseaseSlug);
    }
    // The curated plans are written for adults (some use Kapalbhati): never for a child.
    if (!childGuide) {
      for (const d of diseases ?? []) {
        if (seen.has(d.slug)) continue;
        const c = CURATED[d.slug];
        if (c) {
          seen.add(d.slug);
          out.push({ id: d.slug, ...c, name: label(d.slug, c.name) });
        }
      }
    }
    // A child with no activity card from the analyzer still gets the WHO activity for the age.
    if (childGuide && !(rec && (rec.asanas.length || rec.pranayama.length))) out.push(fromChildGuide(childGuide));
    if (out.length === 0) out.push({ id: "general", ...GENERAL });
    // The same safety rule as the 7, 14 or 21-day plan, and a pregnancy's own (the registry's "Avoid ... in pregnancy").
    const pregnant = patient?.pregnant === true;
    return out.map((card) =>
      withoutLeftOut(withoutLeftOut(card, flaggedOrgans), pregnant ? ["pregnancy"] : [], "Ask your obstetrician before starting yoga. Left out in pregnancy")
    );
  }, [hasReport, rec, diseases, lifestyle, childGuide, planForChild, flaggedOrgans, patient]);

  if (!ready)
    return (
      <div className="aa-wrap care-page ds-stack" aria-label="Loading your practice plan">
        <Skeleton h={40} w="40%" />
        <Skeleton h={320} r={18} />
      </div>
    );

  if (!hasReport) {
    return (
      <div className="aa-wrap care-page">
        <CareHeader />
        <EmptyState
          icon="person-standing"
          title="No practice plan yet"
          description="Analyze a lab report first. A gentle yoga and exercise plan for it then appears here."
          action={
            <Button variant="primary" href="/report" iconRight="arrow-right">
              Open Report Analyzer
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="aa-wrap care-page">
      <CareHeader count={cards.length} />
      <nav className="cp-jump" aria-label="Jump to a practice plan">
        {cards.map((y) => (
          <a key={y.id} href={`#${y.id}`}>
            <Icon name={y.icon} size={14} /> {plainDashes(y.name)}
          </a>
        ))}
      </nav>
      {cards.map((y, i) => <YogaCard key={y.id} y={y} index={i} />)}
      <p className="aa-disc">
        Practice gently and stop if you feel pain, dizziness or breathlessness. If you are pregnant, recovering from surgery or
        have a serious illness, ask a qualified yoga therapist or your doctor first.
      </p>
    </div>
  );
}
