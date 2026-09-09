"use client";

/*
 * Health report flashcard popup deck.
 * Native React port of the standalone flashcard_popup_deck.html. Behaviour is
 * preserved 1:1: each deck shows home cards; clicking one opens an in-place
 * popup (not a fixed modal) with prev/next navigation and progress dots; the
 * close button dismisses it and the home cards animate back into place. Copy
 * (English), data, and Tabler icon classes match the original. Styles live in
 * styles/flashcard-deck.css scoped under `.flashcard-deck-root`.
 */

import { useCallback, useEffect, useRef, useState } from "react";

interface Acronym {
  t: string;
  m: string;
}
interface WorkItem {
  s: "critical" | "improve" | "ok";
  lbl: string;
  t: string;
  d: string;
}
interface Disease {
  name: string;
  score: number;
  risk: "high" | "medium" | "low";
  icon: string;
  keywords: string[];
  badge: "high" | "moderate" | "low" | "teal";
  badgeText: string;
  acronyms: Acronym[];
  work: WorkItem[];
}
interface Exercise {
  icon: string;
  t: string;
  desc: string;
  freq: string;
  intensity: string;
  docSpec: string;
  src: string;
}
interface DoctorMed {
  n: string;
  d: string;
}
interface Doctor {
  name: string;
  spec: string;
  hosp: string;
  exp: string;
  con: number;
  bio: string;
  meds: DoctorMed[];
}
interface Affirmation {
  sym: string;
  theme: string;
  quote: string;
}

const DISEASES: Disease[] = [
  {
    name: "Liver disease (clinical)",
    score: 100,
    risk: "high",
    icon: "ti-virus-search",
    keywords: ["alt", "ast", "bilirubin", "cirrhosis", "hepatitis", "fatty liver"],
    badge: "high",
    badgeText: "High risk",
    acronyms: [
      { t: "ALT", m: "Alanine Aminotransferase — liver enzyme. Elevated ALT means liver cells are being damaged. Normal: 7–56 U/L." },
      { t: "AST", m: "Aspartate Aminotransferase — another liver enzyme. AST/ALT ratio >2 = advanced fibrosis. Near 1 = fatty liver (NAFLD)." },
      { t: "Bilirubin", m: "Formed when red blood cells break down; the liver processes it. High = jaundice. Normal: 0.1–1.2 mg/dL." },
      { t: "Cirrhosis", m: "Severe scarring of the liver. Healthy tissue is replaced by scar tissue. Progression can often be slowed." },
    ],
    work: [
      { s: "critical", lbl: "Critical", t: "ALT Levels", d: "ALT is elevated. Target: below 56 U/L. Recheck in 4–6 weeks." },
      { s: "improve", lbl: "Work on this", t: "AST / ALT Ratio", d: "Calculate AST ÷ ALT. >2 = serious. ~1 = fatty liver." },
      { s: "improve", lbl: "Lifestyle", t: "Fatty Liver (NAFLD)", d: "Control HbA1c, cut refined carbs. Walk 30 minutes daily." },
      { s: "ok", lbl: "OK", t: "Bilirubin", d: "Normal values are reassuring. Keep monitoring." },
    ],
  },
  {
    name: "Diabetes risk (clinical)",
    score: 80,
    risk: "medium",
    icon: "ti-droplet-half-2",
    keywords: ["diabetes", "hbA1c", "a1c"],
    badge: "moderate",
    badgeText: "Medium risk",
    acronyms: [
      { t: "HbA1c", m: "Haemoglobin A1c — average blood sugar over 2–3 months. >6.5% = diabetes. 5.7–6.4% = prediabetes. T2DM target: below 7%." },
      { t: "A1c", m: "Shorthand for HbA1c — the same test. Each 1% reduction lowers complication risk by ~14%." },
    ],
    work: [
      { s: "critical", lbl: "Primary target", t: "HbA1c Control", d: "Reduce by 1% = ~14% fewer complications. Target: below 7%." },
      { s: "improve", lbl: "Linked risk", t: "Diabetes + Liver Loop", d: "Poorly controlled diabetes worsens fatty liver. Treat both together." },
    ],
  },
  {
    name: "Heart disease risk",
    score: 65,
    risk: "medium",
    icon: "ti-heart-rate-monitor",
    keywords: ["cad", "ascvd"],
    badge: "moderate",
    badgeText: "Medium risk",
    acronyms: [
      { t: "CAD", m: "Coronary Artery Disease — plaque builds up in the heart's arteries. A leading cause of heart attack. Risk factors: BP, diabetes, high LDL, smoking." },
      { t: "ASCVD", m: "Atherosclerotic Cardiovascular Disease — all diseases driven by plaque. 10-year ASCVD score >7.5% = statin therapy recommended." },
    ],
    work: [
      { s: "improve", lbl: "Risk score", t: "Calculate ASCVD Score", d: "Use age, cholesterol, BP, diabetes, and smoking. Score >7.5% = statin indicated." },
      { s: "critical", lbl: "Critical marker", t: "Blood Pressure", d: "Target: under 130/80 mmHg. Stage 2 HTN >140/90 = prompt treatment needed." },
    ],
  },
  {
    name: "Chronic kidney disease",
    score: 65,
    risk: "medium",
    icon: "ti-filter",
    keywords: ["creatinine", "proteinuria", "egfr"],
    badge: "moderate",
    badgeText: "Medium risk",
    acronyms: [
      { t: "eGFR", m: "Estimated Glomerular Filtration Rate — how much the kidneys filter per minute. Normal: >90. CKD stage 3: 30–59. Trend matters more than a single reading." },
      { t: "Creatinine", m: "Waste made by muscle that the kidneys filter. High creatinine = kidneys are not filtering well. Normal: 0.6–1.2 mg/dL." },
      { t: "Proteinuria", m: "Protein in urine — normally protein stays in the blood. Leakage means the kidney filter is damaged. Microalbuminuria = earliest sign." },
    ],
    work: [
      { s: "improve", lbl: "Key test", t: "Watch eGFR Trend", d: "Drop >5 mL/min/year = progressive CKD. Retest every 3–6 months." },
      { s: "critical", lbl: "Best treatment", t: "BP + Glucose Control", d: "BP <130/80 and HbA1c <7% — the most effective way to slow CKD." },
    ],
  },
];

const EXERCISES: Exercise[] = [
  { icon: "🚶", t: "Walking program", desc: "Low-impact aerobic walks at a conversational pace.", freq: "20–30 min, 5×/week", intensity: "Moderate", docSpec: "Hepatology", src: "Hepatology RAG + dataPools.ts" },
  { icon: "💪", t: "Strength basics", desc: "Sit-to-stands, wall push-ups, banded rows.", freq: "2–3 sets × 10, 2–3×/week", intensity: "Low", docSpec: "Internal Medicine", src: "Physical therapy RAG" },
  { icon: "🧘", t: "Mobility & stretching", desc: "Full-body stretches — hips, shoulders, neck.", freq: "10 min daily", intensity: "Low", docSpec: "Physiotherapy", src: "WHO guidelines RAG" },
  { icon: "🫁", t: "Mindful breathing", desc: "Box breathing 4-4-4-4 for stress regulation.", freq: "10 min, 2×/day", intensity: "Low", docSpec: "Psychiatry", src: "Mindfulness RAG + dataPools.ts" },
];

const DOCTORS: Doctor[] = [
  { name: "Dr. Idris Ahmed", spec: "Neuro-oncology", hosp: "Greenfield Research Hospital · Berlin", exp: "13 yrs", con: 38, bio: "Expert in primary brain tumours and CNS metastases. 13 years in European clinical research. Specialises in glioma surgery.", meds: [{ n: "Dexamethasone", d: "4 mg · q6h" }, { n: "Levetiracetam", d: "500 mg · BD" }, { n: "Omeprazole", d: "20 mg · OD" }, { n: "Temozolomide", d: "75 mg/m²" }, { n: "Ondansetron", d: "8 mg · PRN" }] },
  { name: "Dr. Hannah Becker", spec: "Neurology", hosp: "Lighthouse University Hospital · London", exp: "17 yrs", con: 52, bio: "Specialises in neurorehabilitation and seizure management. UCL trained. 24 published papers on post-surgical outcomes.", meds: [{ n: "Levetiracetam", d: "1000 mg · BD" }, { n: "Acetaminophen", d: "1000 mg · PRN" }, { n: "Sertraline", d: "50 mg · OD" }, { n: "Melatonin", d: "5 mg · bedtime" }, { n: "Vitamin D3", d: "1000 IU · OD" }] },
  { name: "Dr. Yuki Tanaka", spec: "Radiation Oncology", hosp: "Sapphire Coast Medical College · Mumbai", exp: "14 yrs", con: 41, bio: "Expert in stereotactic radiosurgery — Gamma Knife, CyberKnife. Pioneered a low-dose fractionation protocol reducing side-effects by 40%.", meds: [{ n: "Bevacizumab", d: "10 mg/kg" }, { n: "Dexamethasone", d: "4 mg · TDS" }, { n: "Ondansetron", d: "8 mg · TDS" }, { n: "Metoclopramide", d: "10 mg · PRN" }, { n: "Pantoprazole", d: "40 mg · OD" }] },
  { name: "Dr. Priya Iyer", spec: "Surgical Oncology", hosp: "Mountain View Memorial Hospital · Denver", exp: "20 yrs", con: 67, bio: "Head of Neuro-surgical Oncology. 20 years of awake craniotomies for tumour resection, preserving neurological function.", meds: [{ n: "Cefazolin", d: "1g · IV pre-op" }, { n: "Mannitol", d: "1 g/kg · IV" }, { n: "Dexamethasone", d: "8 mg · q8h" }, { n: "Tramadol", d: "50 mg · PRN" }, { n: "Ondansetron", d: "4 mg · PRN" }] },
  { name: "Dr. Samir Choudhury", spec: "Psychiatry", hosp: "Sapphire Coast Medical College · Mumbai", exp: "12 yrs", con: 44, bio: "Psycho-oncology specialist — supporting patients through cognitive and emotional challenges of brain tumour diagnoses using CBT and mindfulness.", meds: [{ n: "Sertraline", d: "50 mg · OD" }, { n: "Alprazolam", d: "0.25 mg · PRN" }, { n: "Melatonin", d: "3 mg · bedtime" }, { n: "Mirtazapine", d: "15 mg · bedtime" }, { n: "Vitamin B12", d: "500 mcg · OD" }] },
];

const AFFIRMATIONS: Affirmation[] = [
  { sym: "✦", theme: "Presence", quote: "I take this one breath, one moment at a time." },
  { sym: "◈", theme: "Agency", quote: "I am an active participant in my own care, not a passive observer." },
  { sym: "⬡", theme: "Support", quote: "I let trusted people walk beside me on this path." },
  { sym: "♡", theme: "Compassion", quote: "I extend the same kindness to myself that I would to a dear friend." },
  { sym: "◎", theme: "Hope", quote: "Healing is not linear; small steps still count." },
  { sym: "◌", theme: "Rest", quote: "Resting is part of getting better, not the opposite of it." },
  { sym: "✧", theme: "Trust", quote: "I trust the team and the process even when it is hard." },
  { sym: "◆", theme: "Celebration", quote: "I notice and celebrate every small improvement." },
];

function ProgressDots({ total, current }: { total: number; current: number }) {
  return (
    <div className="pp-dots">
      {Array.from({ length: total }, (_, i) => (
        <div key={i} className={`pp-dot ${i < current ? "done" : i === current ? "active" : ""}`} />
      ))}
    </div>
  );
}

interface DeckState {
  open: boolean;
  index: number;
  closing: boolean;
  returning: boolean;
}

const initialDeck: DeckState = { open: false, index: 0, closing: false, returning: false };

export default function FlashcardPopupDeck() {
  const [disease, setDisease] = useState<DeckState>(initialDeck);
  const [ex, setEx] = useState<DeckState>(initialDeck);
  const [doc, setDoc] = useState<DeckState>(initialDeck);
  const [aff, setAff] = useState<DeckState>(initialDeck);
  const [barWidth, setBarWidth] = useState(0);

  const diseaseOvRef = useRef<HTMLDivElement>(null);
  const exOvRef = useRef<HTMLDivElement>(null);
  const docOvRef = useRef<HTMLDivElement>(null);
  const affOvRef = useRef<HTMLDivElement>(null);

  // Animate the disease match-confidence bar from 0 → score on open / navigation.
  useEffect(() => {
    if (!disease.open) return;
    setBarWidth(0);
    const id = window.setTimeout(() => setBarWidth(DISEASES[disease.index].score), 80);
    return () => window.clearTimeout(id);
  }, [disease.open, disease.index]);

  const scrollTo = (ref: React.RefObject<HTMLDivElement | null>) => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const open = useCallback(
    (
      setter: React.Dispatch<React.SetStateAction<DeckState>>,
      ref: React.RefObject<HTMLDivElement | null>,
      idx: number
    ) => {
      setter({ open: true, index: idx, closing: false, returning: false });
      window.setTimeout(() => scrollTo(ref), 0);
    },
    []
  );

  const nav = useCallback((setter: React.Dispatch<React.SetStateAction<DeckState>>, total: number, dir: number) => {
    setter((prev) => ({ ...prev, index: Math.max(0, Math.min(total - 1, prev.index + dir)) }));
  }, []);

  const close = useCallback((setter: React.Dispatch<React.SetStateAction<DeckState>>) => {
    setter((prev) => ({ ...prev, closing: true }));
    window.setTimeout(() => {
      setter((prev) => ({ ...prev, open: false, closing: false, returning: true }));
      window.setTimeout(() => setter((prev) => ({ ...prev, returning: false })), 700);
    }, 200);
  }, []);

  const cardClass = (deck: DeckState, i: number) =>
    `home-card${deck.open && deck.index === i ? " active-source" : ""}${deck.returning ? " card-returned" : ""}`;
  const cardStyle = (deck: DeckState, i: number): React.CSSProperties =>
    deck.returning ? { animationDelay: `${i * 0.05}s` } : {};

  const d = DISEASES[disease.index];
  const e = EXERCISES[ex.index];
  const dc = DOCTORS[doc.index];
  const af = AFFIRMATIONS[aff.index];

  return (
    <div className="flashcard-deck-root">
      <h2 className="sr-only">
        Health report flashcard deck — cards open one by one as popups, close with the X, and return to place
      </h2>

      <div className="page">
        {/* DISEASE DECK */}
        <div className="deck-section">
          <div className="sec-head">
            <div className="sec-line" />
            <div className="sec-num">Detected diseases</div>
            <span className="sec-pill">keyword match</span>
          </div>
          <div className="deck-label">
            <i className="ti ti-hand-click" aria-hidden="true" /> Click any card — open the popup for full detail
          </div>
          <div className={`popup-overlay${disease.open ? " open" : ""}`} ref={diseaseOvRef}>
            {disease.open ? (
              <div key={disease.index} className={`popup-card${disease.closing ? " closing" : ""}`}>
                <div className="pc-rainbow" />
                <div className="pc-head">
                  <div className="pc-head-left">
                    <div className="pc-av">
                      <i className={`ti ${d.icon}`} aria-hidden="true" style={{ fontSize: 20, color: "var(--color-text-info)" }} />
                    </div>
                    <div>
                      <div className="pc-title">{d.name}</div>
                      <div className="pc-subtitle">Match: {d.score}% · Risk: {d.risk}</div>
                    </div>
                  </div>
                  <button className="close-btn" onClick={() => close(setDisease)} title="Close — return to place">
                    <i className="ti ti-x" aria-hidden="true" />
                  </button>
                </div>
                <div className="pc-body">
                  <div className="pc-progress">
                    <ProgressDots total={DISEASES.length} current={disease.index} />
                    <span className="pp-count">{disease.index + 1} / {DISEASES.length}</span>
                  </div>
                  <div className="risk-bar-wrap">
                    <div className="rb-label">
                      <span>Match confidence</span>
                      <span style={{ fontWeight: 500 }}>{d.score}%</span>
                    </div>
                    <div className="rb-track">
                      <div className={`rb-fill ${d.risk}`} style={{ width: `${barWidth}%` }} />
                    </div>
                  </div>
                  <div className="acronym-block">
                    <div className="ab-head">
                      <i className="ti ti-book" aria-hidden="true" /> What do these terms mean?
                    </div>
                    {d.acronyms.map((a, i) => (
                      <div key={i} className="ac-item">
                        <span className="ac-term">{a.t}</span>
                        <span className="ac-meaning">{a.m}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".07em", textTransform: "uppercase", color: "var(--color-text-secondary)", marginBottom: ".6rem" }}>
                    What to work on?
                  </div>
                  <div className="work-grid">
                    {d.work.map((w, i) => (
                      <div key={i} className={`wk-card ${w.s}`}>
                        <div className="wk-lbl">{w.lbl}</div>
                        <div className="wk-title">{w.t}</div>
                        <div className="wk-desc">{w.d}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="pc-nav">
                  <button className="nav-btn" disabled={disease.index === 0} onClick={() => nav(setDisease, DISEASES.length, -1)}>
                    <i className="ti ti-chevron-left" aria-hidden="true" /> Prev
                  </button>
                  <button className="nav-btn next" disabled={disease.index === DISEASES.length - 1} onClick={() => nav(setDisease, DISEASES.length, 1)}>
                    Next <i className="ti ti-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="card-grid">
            {DISEASES.map((item, i) => (
              <div key={i} className={cardClass(disease, i)} style={cardStyle(disease, i)} onClick={() => open(setDisease, diseaseOvRef, i)} title="Click for detail">
                <i className={`ti ${item.icon}`} aria-hidden="true" style={{ fontSize: 22, color: "var(--color-text-info)" }} />
                <div className="hc-title">{item.name}</div>
                <div className="hc-sub">{item.keywords.slice(0, 3).join(" · ")}</div>
                <span className={`hc-badge ${item.badge}`}>
                  {item.badgeText} · {item.score}%
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* EXERCISE DECK */}
        <div className="deck-section">
          <div className="sec-head">
            <div className="sec-line" />
            <div className="sec-num">02 · Exercises</div>
            <span className="sec-pill">synthetic · daily refresh</span>
          </div>
          <div className="deck-label">
            <i className="ti ti-hand-click" aria-hidden="true" /> Click an exercise card — detail opens in a popup
          </div>
          <div className={`popup-overlay${ex.open ? " open" : ""}`} ref={exOvRef}>
            {ex.open ? (
              <div key={ex.index} className={`popup-card${ex.closing ? " closing" : ""}`}>
                <div className="pc-rainbow" />
                <div className="pc-head">
                  <div className="pc-head-left">
                    <div className="pc-av" style={{ fontSize: 20 }}>
                      {e.icon}
                    </div>
                    <div>
                      <div className="pc-title">{e.t}</div>
                      <div className="pc-subtitle">{e.freq}</div>
                    </div>
                  </div>
                  <button className="close-btn" onClick={() => close(setEx)}>
                    <i className="ti ti-x" aria-hidden="true" />
                  </button>
                </div>
                <div className="pc-body">
                  <div className="pc-progress">
                    <ProgressDots total={EXERCISES.length} current={ex.index} />
                    <span className="pp-count">{ex.index + 1} / {EXERCISES.length}</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Description</span>
                    <span className="ir-val">{e.desc}</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Frequency</span>
                    <span className="ir-val">{e.freq}</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Intensity</span>
                    <span className="ir-val">{e.intensity}</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">RAG source</span>
                    <span className="ir-val" style={{ color: "var(--color-text-info)" }}>{e.src}</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Doctor specialty</span>
                    <span className="ir-val">{e.docSpec}</span>
                  </div>
                </div>
                <div className="rag-note">
                  <i className="ti ti-books" aria-hidden="true" /> Source: Wikipedia RAG + consulted doctor specialty + dataPools.ts
                </div>
                <div className="pc-nav">
                  <button className="nav-btn" disabled={ex.index === 0} onClick={() => nav(setEx, EXERCISES.length, -1)}>
                    <i className="ti ti-chevron-left" aria-hidden="true" /> Prev
                  </button>
                  <button className="nav-btn next" disabled={ex.index === EXERCISES.length - 1} onClick={() => nav(setEx, EXERCISES.length, 1)}>
                    Next <i className="ti ti-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="card-grid">
            {EXERCISES.map((item, i) => (
              <div key={i} className={cardClass(ex, i)} style={cardStyle(ex, i)} onClick={() => open(setEx, exOvRef, i)}>
                <div style={{ fontSize: 24, lineHeight: 1 }}>{item.icon}</div>
                <div className="hc-title">{item.t}</div>
                <div className="hc-sub">{item.desc}</div>
                <span className="hc-badge teal">{item.intensity}</span>
              </div>
            ))}
          </div>
        </div>

        {/* DOCTOR DECK */}
        <div className="deck-section">
          <div className="sec-head">
            <div className="sec-line" />
            <div className="sec-num">03 · Top Specialists</div>
            <span className="sec-pill">fictional · date-seeded</span>
          </div>
          <div className="deck-label">
            <i className="ti ti-hand-click" aria-hidden="true" /> Click a doctor card — see full profile and medications
          </div>
          <div className={`popup-overlay${doc.open ? " open" : ""}`} ref={docOvRef}>
            {doc.open ? (
              <div key={doc.index} className={`popup-card${doc.closing ? " closing" : ""}`}>
                <div className="pc-rainbow" />
                <div className="pc-head">
                  <div className="pc-head-left">
                    <div className="pc-av">
                      <i className="ti ti-stethoscope" aria-hidden="true" style={{ fontSize: 20, color: "var(--color-text-info)" }} />
                    </div>
                    <div>
                      <div className="pc-title">{dc.name}</div>
                      <div className="pc-subtitle">{dc.spec}</div>
                    </div>
                  </div>
                  <button className="close-btn" onClick={() => close(setDoc)}>
                    <i className="ti ti-x" aria-hidden="true" />
                  </button>
                </div>
                <div className="pc-body">
                  <div className="pc-progress">
                    <ProgressDots total={DOCTORS.length} current={doc.index} />
                    <span className="pp-count">{doc.index + 1} / {DOCTORS.length}</span>
                  </div>
                  <div className="doc-inner">
                    <div className="di-row">
                      <div className="di-av">
                        <i className="ti ti-user-circle" aria-hidden="true" style={{ fontSize: 22, color: "var(--color-text-secondary)" }} />
                      </div>
                      <div>
                        <div className="di-name">{dc.name}</div>
                        <div className="di-spec">{dc.hosp}</div>
                      </div>
                    </div>
                    <div className="di-bio">{dc.bio}</div>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Experience</span>
                    <span className="ir-val">{dc.exp}</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Consultations</span>
                    <span className="ir-val">{dc.con} consultations</span>
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 500, letterSpacing: ".07em", textTransform: "uppercase", color: "var(--color-text-secondary)", margin: ".75rem 0 .5rem", display: "flex", alignItems: "center", gap: 5 }}>
                    <i className="ti ti-pill" aria-hidden="true" /> Suggested medications (illustrative only)
                  </div>
                  <div>
                    {dc.meds.map((m, i) => (
                      <div key={i} className="med-row">
                        <span className="med-name">{i + 1}. {m.n}</span>
                        <span className="med-dose">{m.d}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rag-note">
                  <i className="ti ti-books" aria-hidden="true" /> Source: dataPools.ts date-seeded · synthetic · not clinical advice
                </div>
                <div className="pc-nav">
                  <button className="nav-btn" disabled={doc.index === 0} onClick={() => nav(setDoc, DOCTORS.length, -1)}>
                    <i className="ti ti-chevron-left" aria-hidden="true" /> Prev
                  </button>
                  <button className="nav-btn next" disabled={doc.index === DOCTORS.length - 1} onClick={() => nav(setDoc, DOCTORS.length, 1)}>
                    Next <i className="ti ti-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="card-grid">
            {DOCTORS.map((item, i) => (
              <div key={i} className={cardClass(doc, i)} style={cardStyle(doc, i)} onClick={() => open(setDoc, docOvRef, i)}>
                <i className="ti ti-stethoscope" aria-hidden="true" style={{ fontSize: 22, color: "var(--color-text-info)" }} />
                <div className="hc-title">{item.name}</div>
                <div className="hc-sub">
                  {item.spec} · {item.hosp.split("·")[0].trim()}
                </div>
                <span className="hc-badge teal">{item.exp} experience</span>
              </div>
            ))}
          </div>
        </div>

        {/* AFFIRMATION DECK */}
        <div className="deck-section">
          <div className="sec-head">
            <div className="sec-line" />
            <div className="sec-num">04 · Positive Manifestations</div>
            <span className="sec-pill">mindfulness · care plan</span>
          </div>
          <div className="deck-label">
            <i className="ti ti-hand-click" aria-hidden="true" /> Each card is a different affirmation — click to read
          </div>
          <div className={`popup-overlay${aff.open ? " open" : ""}`} ref={affOvRef}>
            {aff.open ? (
              <div key={aff.index} className={`popup-card${aff.closing ? " closing" : ""}`}>
                <div className="pc-rainbow" />
                <div className="pc-head">
                  <div className="pc-head-left">
                    <div className="pc-av" style={{ fontSize: 22, background: "var(--color-background-warning)", borderColor: "var(--color-border-warning)" }}>
                      {af.sym}
                    </div>
                    <div>
                      <div className="pc-title">{af.theme}</div>
                      <div className="pc-subtitle">Positive manifestation — daily reminder</div>
                    </div>
                  </div>
                  <button className="close-btn" onClick={() => close(setAff)}>
                    <i className="ti ti-x" aria-hidden="true" />
                  </button>
                </div>
                <div className="pc-body">
                  <div className="pc-progress">
                    <ProgressDots total={AFFIRMATIONS.length} current={aff.index} />
                    <span className="pp-count">{aff.index + 1} / {AFFIRMATIONS.length}</span>
                  </div>
                  <div className="affirmation-card-inner">
                    <div className="aff-theme">{af.theme.toUpperCase()}</div>
                    <div className="aff-quote">&quot;{af.quote}&quot;</div>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Theme</span>
                    <span className="ir-val" style={{ color: "var(--color-text-info)" }}>{af.theme}</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Source</span>
                    <span className="ir-val">Care plan · mindfulness protocol</span>
                  </div>
                  <div className="info-row">
                    <span className="ir-label">Use</span>
                    <span className="ir-val">Read often — morning or night</span>
                  </div>
                </div>
                <div className="pc-nav">
                  <button className="nav-btn" disabled={aff.index === 0} onClick={() => nav(setAff, AFFIRMATIONS.length, -1)}>
                    <i className="ti ti-chevron-left" aria-hidden="true" /> Prev
                  </button>
                  <button className="nav-btn next" disabled={aff.index === AFFIRMATIONS.length - 1} onClick={() => nav(setAff, AFFIRMATIONS.length, 1)}>
                    Next <i className="ti ti-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <div className="card-grid">
            {AFFIRMATIONS.map((item, i) => (
              <div key={i} className={cardClass(aff, i)} style={cardStyle(aff, i)} onClick={() => open(setAff, affOvRef, i)}>
                <div style={{ fontSize: 22, lineHeight: 1 }}>{item.sym}</div>
                <div className="hc-title">{item.theme}</div>
                <div className="hc-sub">&quot;{item.quote.slice(0, 55)}…&quot;</div>
                <span className="hc-badge teal">Mindfulness</span>
              </div>
            ))}
          </div>
        </div>

        <div className="disc-note">
          — All doctors, hospitals, and patient details are SYNTHETIC and fictional.
          <br />
          — Medicine names are real but doses/regimens are illustrative only — not a clinical recommendation.
          <br />
          — See a qualified doctor before starting or stopping any treatment.
        </div>
      </div>
    </div>
  );
}
