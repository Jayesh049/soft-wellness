"use client";

/**
 * Care · Yoga & Exercises — a safe per-condition movement plan (asanas /
 * pranayama / exercise + cautions). Curated, offline-reliable plans keyed by the
 * report's detected conditions, enriched by the report's grounded
 * yogaRecommendation (from the Ayurveda RAG) when present.
 */
import { useEffect, useMemo, useState } from "react";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { diseaseDisplayName } from "../../lib/nutrition-kb";
import type { DiseaseHit, YogaRecommendation, Exercise, ReportPatient } from "../../lib/types";
import { LeafLoader } from "../ui/LeafLoader";
import { childActivityGuide, type ChildActivityGuide } from "../report/journal/child-activity";

type Item = { em: string; name: string; note: string; dur: string };
type YogaCardData = {
  id: string;
  name: string;
  em: string;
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
    name: "Hypertension", em: "🫀", goal: "calm the nervous system, lower resting BP",
    asanas: [
      { em: "🧘", name: "Shavasana", dur: "5–10 min", note: "deep relaxation" },
      { em: "🌉", name: "Setu Bandha (supported)", dur: "1–2 min", note: "gentle bridge" },
      { em: "🐈", name: "Cat–Cow (Marjari)", dur: "8 rounds", note: "spinal ease" }
    ],
    pranayama: [
      { em: "🌬️", name: "Anulom-Vilom", dur: "5 min", note: "alternate nostril" },
      { em: "🐝", name: "Bhramari", dur: "6 rounds", note: "humming, lowers BP" }
    ],
    exercise: [{ em: "🚶", name: "Brisk walk", dur: "30 min/day", note: "moderate pace" }],
    caution: "Avoid Kapalbhati, breath-retention and full inversions if BP is uncontrolled (>160).",
    src: ["Hatha Yoga Pradipika", "AYUSH · Yoga for HTN"]
  },
  "heart-disease": {
    name: "Heart health", em: "🫀", goal: "gentle cardio + relaxation for the heart",
    asanas: [
      { em: "🧘", name: "Shavasana", dur: "5–10 min", note: "rest & recover" },
      { em: "🙆", name: "Sukhasana + breath", dur: "5 min", note: "seated calm" }
    ],
    pranayama: [{ em: "🌬️", name: "Anulom-Vilom", dur: "5 min", note: "steady breath" }],
    exercise: [{ em: "🚶", name: "Brisk walk", dur: "30 min/day", note: "build gradually" }, { em: "🏊", name: "Swimming", dur: "2–3×/week", note: "low impact" }],
    caution: "Stop with chest pain, breathlessness or dizziness; avoid strenuous holds without clearance.",
    src: ["AHA activity", "AYUSH"]
  },
  diabetes: {
    name: "Diabetes", em: "🩸", goal: "improve insulin sensitivity & circulation",
    asanas: [
      { em: "🐍", name: "Bhujangasana (cobra)", dur: "20 s ×3", note: "abdominal tone" },
      { em: "🌉", name: "Setu Bandha", dur: "1 min", note: "pancreas stimulation" },
      { em: "🔄", name: "Ardha Matsyendrasana", dur: "30 s/side", note: "spinal twist" }
    ],
    pranayama: [{ em: "🌬️", name: "Kapalbhati (gentle)", dur: "3 min", note: "only if no HTN" }],
    exercise: [{ em: "🚶", name: "Post-meal walk", dur: "10–15 min ×3", note: "lowers glucose spikes" }],
    caution: "Carry a snack for hypoglycaemia; skip Kapalbhati if you also have high BP.",
    src: ["AYUSH · Yoga for diabetes", "ADA activity"]
  },
  "kidney-disease": {
    name: "Kidney care", em: "💧", goal: "gentle movement, blood-pressure control",
    asanas: [{ em: "🧘", name: "Shavasana", dur: "5–10 min", note: "rest" }, { em: "🦵", name: "Viparita Karani", dur: "3–5 min", note: "legs-up-wall" }],
    pranayama: [{ em: "🌬️", name: "Anulom-Vilom", dur: "5 min", note: "calming" }],
    exercise: [{ em: "🚶", name: "Light walk", dur: "20–30 min", note: "as tolerated" }],
    caution: "Stay hydrated as advised; avoid strong abdominal compression and over-exertion.",
    src: ["KDIGO lifestyle", "AYUSH"]
  },
  "liver-disease": {
    name: "Liver care", em: "🍃", goal: "support metabolism, reduce liver fat",
    asanas: [{ em: "🔄", name: "Ardha Matsyendrasana", dur: "30 s/side", note: "abdominal twist" }, { em: "🐍", name: "Bhujangasana", dur: "20 s ×3", note: "core tone" }],
    pranayama: [{ em: "🌬️", name: "Kapalbhati (gentle)", dur: "3 min", note: "abdominal" }],
    exercise: [{ em: "🚶", name: "Brisk walk", dur: "30 min/day", note: "reduces liver fat" }],
    caution: "Avoid deep twists right after meals; stop if you feel nausea or pain.",
    src: ["AASLD lifestyle", "Charaka"]
  },
  stroke: {
    name: "Stroke recovery", em: "🧠", goal: "gentle mobility, circulation, calm",
    asanas: [{ em: "🧘", name: "Supported seated poses", dur: "5 min", note: "with support" }, { em: "🐈", name: "Cat–Cow (gentle)", dur: "6 rounds", note: "spine mobility" }],
    pranayama: [{ em: "🌬️", name: "Anulom-Vilom", dur: "5 min", note: "calming" }],
    exercise: [{ em: "🚶", name: "Assisted walking", dur: "as advised", note: "with physio" }],
    caution: "Practise only with medical/physio clearance; never strain or hold the breath.",
    src: ["Stroke rehab guidance", "AYUSH"]
  }
};

const GENERAL: Omit<YogaCardData, "id"> = {
  name: "General wellness", em: "🌿", goal: "balanced strength, flexibility and calm",
  asanas: [
    { em: "🌳", name: "Vrksasana (tree)", dur: "30 s/side", note: "balance" },
    { em: "🐈", name: "Cat–Cow", dur: "8 rounds", note: "spine mobility" },
    { em: "🧘", name: "Shavasana", dur: "5 min", note: "relaxation" }
  ],
  pranayama: [{ em: "🌬️", name: "Anulom-Vilom", dur: "5 min", note: "alternate nostril" }],
  exercise: [{ em: "🚶", name: "Daily walk", dur: "30 min", note: "moderate pace" }],
  caution: "Practise gently; stop if you feel pain, dizziness or breathlessness.",
  src: ["Hatha Yoga Pradipika", "AYUSH"]
};

/** A child's card: the WHO activity for the age, no asanas or breathing practice. */
function fromChildGuide(g: ChildActivityGuide): YogaCardData {
  return {
    id: "child-activity",
    name: g.title,
    em: "🧒",
    goal: "active play, movement and sleep for the child's age",
    asanas: [],
    pranayama: [],
    exercise: g.items.map((it) => ({ em: "🏃", name: it.name, note: it.detail, dur: "" })),
    caution: g.caution,
    src: [g.source]
  };
}

function fromRecommendation(y: YogaRecommendation): YogaCardData {
  const map = (em: string) => (p: YogaRecommendation["asanas"][number]): Item => ({
    em, name: p.name, note: p.purpose ?? p.howTo ?? "", dur: p.duration ?? p.frequency ?? ""
  });
  return {
    id: `rec-${y.diseaseSlug}`,
    name: y.diseaseName,
    em: "🧘",
    goal: y.intent,
    asanas: y.asanas.map(map("🧘")),
    pranayama: y.pranayama.map(map("🌬️")),
    exercise: [],
    caution: y.contraindications.join("; ") || "Practise gently and stop if uncomfortable.",
    src: y.citations.map((c) => c.sourceTitle).filter(Boolean),
    grounded: true
  };
}

function Group({ lbl, items }: { lbl: string; items: Item[] }) {
  if (!items.length) return null;
  return (
    <div className="yg-group">
      <div className="yg-glbl">{lbl}</div>
      <div className="yg-items">
        {items.map((it) => (
          <div className="yg-item" key={it.name}>
            <span className="em">{it.em}</span>
            <div><b>{it.name}</b>{it.note && <span className="nt">{it.note}</span>}</div>
            {it.dur && <span className="dur">{it.dur}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function YogaCard({ y }: { y: YogaCardData }) {
  return (
    <div className="aa-card yg-card" id={y.id}>
      <div className="yg-head">
        <span className="em">{y.em}</span>
        <div><h3>{y.name}</h3><span>{y.grounded ? "Grounded in the Ayurveda corpus" : "Practice plan for your report"}</span></div>
      </div>
      <div className="yg-goal">🎯 Goal — {y.goal}</div>
      <Group lbl="🧘 Asanas" items={y.asanas} />
      <Group lbl="🌬️ Pranayama (breathing)" items={y.pranayama} />
      <Group lbl="🏃 Exercise" items={y.exercise} />
      <div className="yg-caution"><span className="em">⚠️</span><div><b>Caution:</b> {y.caution}</div></div>
      {y.src.length > 0 && (
        <div className="aa-srcs">
          <span className="lbl">Sources</span>
          {y.src.map((s) => <span key={s} className="aa-chip src">{s}</span>)}
        </div>
      )}
    </div>
  );
}

export function CareYoga() {
  const [diseases, setDiseases] = useState<DiseaseHit[] | null>(null);
  const [rec, setRec] = useState<YogaRecommendation | null>(null);
  const [lifestyle, setLifestyle] = useState<Exercise[] | null>(null);
  const [patient, setPatient] = useState<ReportPatient | null>(null);
  const [planForChild, setPlanForChild] = useState(false);
  const [hasReport, setHasReport] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const s = loadReportOrganSession();
    if (s?.organReport?.organs?.length) {
      setHasReport(true);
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
        name: "Lifestyle & exercise",
        em: "🏃",
        goal: "daily habits and movement from your care plan",
        asanas: [],
        pranayama: [],
        exercise: lifestyle.map((e) => ({ em: "🏃", name: e.name, note: e.description, dur: e.frequency })),
        caution: lifestyle.flatMap((e) => e.cautions ?? []).slice(0, 2).join("; ") || "Build up gradually; stop if you feel unwell.",
        src: ["Your care plan"]
      });
    }
    // A risk range (ADA prediabetes) is labelled as one, never shown as the disease.
    const tierBySlug = new Map((diseases ?? []).map((d) => [d.slug, d.tier] as const));
    const label = (slug: string, name: string) => diseaseDisplayName({ name, tier: tierBySlug.get(slug) });
    if (rec && (rec.asanas.length || rec.pranayama.length)) {
      // For a child the analyzer sends the age's activity (no breathing practice).
      // An adult-shaped plan reaching a child is replaced by the WHO guide.
      if (childGuide && rec.pranayama.length > 0) {
        out.push(fromChildGuide(childGuide));
      } else {
        const card = fromRecommendation(rec);
        const named = { ...card, name: label(rec.diseaseSlug, card.name) };
        // A child's activities are play and movement, listed as such rather than as asanas.
        out.push(childGuide ? { ...named, asanas: [], exercise: card.asanas.map((a) => ({ ...a, em: "🏃" })) } : named);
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
    return out;
  }, [hasReport, rec, diseases, lifestyle, childGuide, planForChild]);

  if (!ready)
    return (
      <div className="aa-wrap">
        <LeafLoader overlay label="Loading…" sub="Yoga & movement" />
      </div>
    );

  if (!hasReport) {
    return (
      <div className="care-empty">
        <div className="care-empty-card">
          <div className="care-empty-emoji">🧘</div>
          <h2>No practice plan yet</h2>
          <p>Analyze a lab report first — a safe, personalised yoga &amp; exercise plan appears here.</p>
          <a className="aa-btn aa-btn-pri" href="/report">Open Report Analyzer →</a>
        </div>
      </div>
    );
  }

  return (
    <div className="aa-scroll">
      <div className="aa-wrap">
        <a className="cp-back" href="/report">← Back to report</a>
        <div className="aa-pagehead">
          <div>
            <h2>Yoga &amp; Exercises 🧘</h2>
            <p className="sub">A safe, personalised movement plan for each detected condition — drawn from classical yoga texts and modern exercise guidance, with clear cautions on what to avoid.</p>
          </div>
          <div className="aa-tags">
            <span className="aa-pill">🧘 {cards.length} plans</span>
            <span className="aa-pill amber">🌿 AYUSH + clinical</span>
          </div>
        </div>
        <div className="cp-jump">
          {cards.map((y) => <a key={y.id} href={`#${y.id}`}>{y.em} {y.name}</a>)}
        </div>
        {cards.map((y) => <YogaCard key={y.id} y={y} />)}
        <p className="aa-disc">Practise gently and stop if you feel pain, dizziness or breathlessness. If pregnant, post-surgery, or with severe disease, consult a qualified yoga therapist or doctor first.</p>
      </div>
    </div>
  );
}
