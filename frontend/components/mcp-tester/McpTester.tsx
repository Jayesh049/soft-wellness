"use client";

/*
 * Medical Intelligence Platform — MCP Tester.
 * Native React port of public/mcp-tester.html. All flows (disease hub
 * accordions, report analyzer with live /api/report/analyze + demo fallback,
 * patient chat against /api/chat/patient, Postgres answer history, LLM badge
 * detection, and the synthetic doctor modal) are preserved 1:1. Styles live in
 * styles/mcp-tester.css scoped under `.mcp-tester-root`.
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { apiUrl } from "../../lib/api-base";

type PageName = "diseases" | "chat" | "report" | "history" | "about";

interface Hospital {
  name: string;
  city: string;
  country: string;
}
interface Medication {
  name: string;
  dose: string;
  schedule: string;
  rationale: string;
  cautions: string[];
}
interface Doctor {
  name: string;
  specialty: string;
  yearsOfExperience: number;
  hospital: Hospital;
  bio: string;
  medications: Medication[];
}
interface Exercise {
  name: string;
  description: string;
  frequency: string;
  intensity: string;
  cautions: string[];
}
interface Affirmation {
  theme: string;
  statement: string;
}
interface CarePlan {
  diseaseSlug: string;
  diseaseName: string;
  synthetic: boolean;
  generatedAt: string;
  exercises: Exercise[];
  topDoctors: Doctor[];
  affirmations: Affirmation[];
  disclaimers: string[];
}

interface DetectedDisease {
  slug: string;
  name: string;
  score: number;
  evidence?: string[];
}
interface AnalyzeResult {
  extracted?: { charCount?: number; pages?: number; textPreview?: string };
  detectedDiseases?: DetectedDisease[];
  primaryDisease?: { slug: string };
  carePlan?: CarePlan;
}

interface ChatMsg {
  role: "ai" | "u";
  text: string;
  srcs: string[];
}

interface HistEntry {
  questionText?: string;
  question?: string;
  answerText?: string;
  answer?: string;
  source?: string;
  createdAt?: string;
  created_at?: string;
}

const META: Record<PageName, { t: string; s: string }> = {
  diseases: { t: "Disease Hub", s: "All 20 supported detection models — imaging · clinical · signal" },
  chat: { t: "Patient Chat", s: "Wikipedia RAG + LLM synthesis · multi-turn · source-labeled" },
  report: { t: "Report Analyzer", s: "PDF disease detection · keyword matching · synthetic care plan" },
  history: { t: "Answer History", s: "Past Q&A sessions stored in Postgres database" },
  about: { t: "About & Sources", s: "Training status, free API tokens, and all data sources" },
};

const SM: Record<string, string> = {
  web_rag: "📖 Wikipedia RAG",
  pdf_excerpt: "📄 PDF",
  llm_groq: "🤖 Groq (free)",
  llm_gemini: "🤖 Gemini (free)",
  llm_anthropic: "🤖 Claude",
  llm_openai: "🤖 OpenAI",
};

const IT: Record<string, string> = { low: "it-l", moderate: "it-m", high: "it-h" };
const AI_ICON: Record<string, string> = {
  presence: "✦",
  agency: "◈",
  support: "⬡",
  compassion: "♡",
  hope: "◎",
  rest: "◌",
  trust: "✧",
  celebration: "◆",
};

function mkMeds(): Medication[] {
  return [
    { name: "Acetaminophen", dose: "500 mg PO", schedule: "every 6 hrs PRN", rationale: "Pain & fever.", cautions: [] },
    { name: "Ibuprofen", dose: "400 mg PO", schedule: "every 6–8 hrs PRN", rationale: "Anti-inflammatory.", cautions: ["GI bleeding", "Renal caution"] },
    { name: "Pantoprazole", dose: "40 mg PO", schedule: "once daily", rationale: "Gastric protection.", cautions: [] },
    { name: "Cetirizine", dose: "10 mg PO", schedule: "once daily", rationale: "Antihistamine adjunct.", cautions: [] },
    { name: "Vitamin D3", dose: "1000 IU PO", schedule: "once daily", rationale: "Bone health.", cautions: [] },
    { name: "Multivitamin", dose: "1 tablet PO", schedule: "once daily", rationale: "Supplementation.", cautions: [] },
    { name: "Sertraline", dose: "50 mg PO", schedule: "once daily", rationale: "Mood support.", cautions: [] },
    { name: "Melatonin", dose: "3 mg PO", schedule: "at bedtime", rationale: "Sleep support.", cautions: [] },
    { name: "Atorvastatin", dose: "20 mg PO", schedule: "once daily", rationale: "CV risk reduction.", cautions: [] },
    { name: "Aspirin", dose: "81 mg PO", schedule: "once daily", rationale: "CV prevention.", cautions: [] },
  ];
}

function mkPlan(slug: string, name?: string): CarePlan {
  const diseaseName =
    name || slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return {
    diseaseSlug: slug,
    diseaseName,
    synthetic: true,
    generatedAt: new Date().toISOString(),
    exercises: [
      { name: "Walking program", description: "Low-impact aerobic walks at conversational pace.", frequency: "20–30 min · 5×/week", intensity: "moderate", cautions: [] },
      { name: "Strength basics", description: "Sit-to-stands, wall push-ups, banded rows.", frequency: "2–3 sets × 10 · 3×/week", intensity: "low", cautions: [] },
      { name: "Mobility & stretching", description: "Full-body stretches — hips, shoulders, neck.", frequency: "10 min daily", intensity: "low", cautions: [] },
      { name: "Mindful breathing", description: "Box breathing 4-4-4-4 for stress regulation.", frequency: "10 min · 2×/day", intensity: "low", cautions: [] },
    ],
    topDoctors: [
      { name: "Dr. Theo Larsen", specialty: "Hepatology", yearsOfExperience: 16, hospital: { name: "Mountain View Memorial", city: "Denver", country: "USA" }, bio: "Fatty liver disease and hepatitis follow-up clinics. 16 years specialising in advanced liver conditions.", medications: mkMeds() },
      { name: "Dr. Daniel Okafor", specialty: "Internal Medicine", yearsOfExperience: 12, hospital: { name: "Lotus Bay Multispecialty", city: "Singapore", country: "Singapore" }, bio: "Chronic disease management, HbA1c clinics, and motivational interviewing for lifestyle change.", medications: mkMeds() },
      { name: "Dr. Olivia Park", specialty: "Infectious Disease", yearsOfExperience: 15, hospital: { name: "Cedarbrook Institute", city: "Seattle", country: "USA" }, bio: "Respiratory infections and antimicrobial stewardship. Published researcher in evidence-based protocols.", medications: mkMeds() },
    ],
    affirmations: [
      { theme: "Presence", statement: "I take this one breath, one moment at a time." },
      { theme: "Agency", statement: "I am an active participant in my own care, not a passive observer." },
      { theme: "Support", statement: "I let trusted people walk beside me on this path." },
      { theme: "Compassion", statement: "I extend the same kindness to myself I would to a dear friend." },
      { theme: "Hope", statement: "Healing is not linear; small steps still count." },
      { theme: "Rest", statement: "Resting is part of getting better, not the opposite of it." },
      { theme: "Trust", statement: "I trust the team and the process even when it is hard." },
      { theme: "Celebration", statement: "I notice and celebrate every small improvement." },
    ],
    disclaimers: [
      "All doctors, hospitals, and patient details are SYNTHETIC and fictional.",
      "Medication doses are illustrative only — NOT clinical recommendations.",
      "Always consult a qualified clinician before changing any treatment.",
    ],
  };
}

function mkDemo(): AnalyzeResult {
  return {
    extracted: {
      charCount: 49967,
      pages: 26,
      textPreview:
        "PERSONAL HEALTH SMART REPORT\nPrepared for Jayesh Kumar Singh\nBasic Info — Male / 25 Yrs\nSample collection date 06/01/2026\nNational Reference Lab, Delhi\n",
    },
    detectedDiseases: [
      { slug: "liver-disease", name: "Liver disease (clinical)", score: 1.0, evidence: ["alt", "ast", "bilirubin", "cirrhosis", "hepatitis", "fatty liver"] },
      { slug: "diabetes", name: "Diabetes risk (clinical)", score: 0.8, evidence: ["diabetes", "hbA1c", "a1c"] },
      { slug: "tuberculosis", name: "Tuberculosis (X-ray)", score: 0.65, evidence: ["tuberculosis", "tb"] },
      { slug: "heart-disease", name: "Heart disease risk", score: 0.65, evidence: ["cad", "ascvd"] },
      { slug: "kidney-disease", name: "Chronic kidney disease", score: 0.65, evidence: ["creatinine", "proteinuria"] },
    ],
    primaryDisease: { slug: "liver-disease" },
    carePlan: mkPlan("liver-disease", "Liver disease (clinical)"),
  };
}

interface DiseaseItem {
  slug: string;
  name: string;
  icon: string;
  cat: string;
  tp: { cls: string; label: string };
}

const imagingItems: DiseaseItem[] = [
  { slug: "brain-tumor", name: "Brain tumor (MRI)", icon: "🧠", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "pneumonia", name: "Pneumonia (X-ray)", icon: "🫁", cat: "imaging", tp: { cls: "tp-hf", label: "HF API" } },
  { slug: "tuberculosis", name: "Tuberculosis", icon: "🦠", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "covid-19", name: "COVID-19", icon: "🦠", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "skin-cancer", name: "Skin lesion", icon: "🔬", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "diabetic-retinopathy", name: "Diabetic retinopathy", icon: "👁", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "glaucoma", name: "Glaucoma", icon: "👁", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "cataract", name: "Cataract", icon: "👁", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "breast-cancer", name: "Breast cancer", icon: "🎗", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "lung-cancer", name: "Lung cancer (CT)", icon: "🫁", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
  { slug: "bone-fracture", name: "Bone fracture", icon: "🦴", cat: "imaging", tp: { cls: "tp-stub", label: "stub" } },
];

const clinicalItems: DiseaseItem[] = [
  { slug: "diabetes", name: "Diabetes risk", icon: "🩸", cat: "clinical", tp: { cls: "tp-rule", label: "LR + formula" } },
  { slug: "heart-disease", name: "Heart disease", icon: "❤️", cat: "clinical", tp: { cls: "tp-rule", label: "Framingham" } },
  { slug: "kidney-disease", name: "Kidney disease", icon: "🫘", cat: "clinical", tp: { cls: "tp-rule", label: "CKD-EPI" } },
  { slug: "liver-disease", name: "Liver disease", icon: "🍃", cat: "clinical", tp: { cls: "tp-rule", label: "NAFLD score" } },
  { slug: "hypertension", name: "Hypertension", icon: "💊", cat: "clinical", tp: { cls: "tp-rule", label: "ACC/AHA 2017" } },
  { slug: "stroke", name: "Stroke risk", icon: "⚡", cat: "clinical", tp: { cls: "tp-rule", label: "CHA₂DS₂-VASc" } },
];

const signalItems: DiseaseItem[] = [
  { slug: "parkinsons", name: "Parkinson's", icon: "🧠", cat: "signal", tp: { cls: "tp-none", label: "jitter/shimmer" } },
  { slug: "sleep-apnea", name: "Sleep apnea", icon: "😴", cat: "signal", tp: { cls: "tp-none", label: "STOP-BANG" } },
];

export default function McpTester() {
  const [page, setPage] = useState<PageName>("diseases");
  const [openDD, setOpenDD] = useState<Record<string, boolean>>({});
  const [openHub, setOpenHub] = useState<Record<string, boolean>>({});

  const [plan, setPlan] = useState<CarePlan | null>(null);
  const [hits, setHits] = useState<DetectedDisease[] | null>(null);
  const [primarySlug, setPrimarySlug] = useState<string | undefined>(undefined);
  const [hlMessage, setHlMessage] = useState<{ name: string } | null>(null);
  const [extracted, setExtracted] = useState<AnalyzeResult["extracted"] | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<string | null>(null);
  const [b64, setB64] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [docModal, setDocModal] = useState<Doctor | null>(null);

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const chatHistRef = useRef<{ role: string; content: string }[]>([]);
  const chatMsgsRef = useRef<HTMLDivElement>(null);

  const [llmBadge, setLlmBadge] = useState("🤖 detecting LLM…");

  const [histItems, setHistItems] = useState<HistEntry[] | null>(null);
  const [histError, setHistError] = useState(false);
  const histLoadedRef = useRef(false);

  const loadHist = useCallback(async () => {
    histLoadedRef.current = true;
    try {
      const r = await fetch(apiUrl("/api/answers?limit=25"));
      if (!r.ok) throw new Error("bad");
      const d = await r.json();
      const items: HistEntry[] = d.answers || d || [];
      setHistItems(items);
      setHistError(false);
    } catch {
      setHistItems([]);
      setHistError(true);
    }
  }, []);

  const go = useCallback(
    (n: PageName) => {
      setPage(n);
      if (n === "history" && !histLoadedRef.current) loadHist();
    },
    [loadHist]
  );

  const toggleDD = useCallback((id: string) => setOpenDD((prev) => ({ ...prev, [id]: !prev[id] })), []);
  const toggleHub = useCallback((id: string) => setOpenHub((prev) => ({ ...prev, [id]: !prev[id] })), []);

  const renderResult = useCallback((data: AnalyzeResult) => {
    setExtracted(data.extracted?.textPreview ? data.extracted : null);
    setHits(data.detectedDiseases || []);
    setPrimarySlug(data.primaryDisease?.slug);
    setHlMessage(null);
    if (data.carePlan) setPlan(data.carePlan);
  }, []);

  const pickD = useCallback(
    (slug: string, name: string) => {
      setPage("report");
      const p = mkPlan(slug, name);
      setPlan(p);
      setHits(null);
      setHlMessage({ name });
    },
    []
  );

  const onFile = useCallback((f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    setFileSize((f.size / 1024).toFixed(0) + " KB");
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result;
      if (typeof res === "string") setB64(res.split(",")[1] ?? null);
    };
    reader.readAsDataURL(f);
  }, []);

  const analyze = useCallback(async () => {
    if (!b64) return;
    setAnalyzing(true);
    setHits(null);
    setHlMessage(null);
    try {
      const r = await fetch(apiUrl("/api/report/analyze"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pdfBase64: b64, pdfFilename: fileName }),
      });
      if (!r.ok) throw new Error("bad");
      renderResult(await r.json());
    } catch {
      renderResult(mkDemo());
    } finally {
      setAnalyzing(false);
    }
  }, [b64, fileName, renderResult]);

  const demo = useCallback(() => renderResult(mkDemo()), [renderResult]);

  const detectLLM = useCallback(async () => {
    try {
      const r = await fetch(apiUrl("/api/healer/status"));
      if (r.ok) {
        const d = await r.json();
        setLlmBadge("🤖 LLM: " + (d.llmProvider || "unknown"));
      } else {
        setLlmBadge("🤖 Set GROQ_API_KEY or GEMINI_API_KEY");
      }
    } catch {
      setLlmBadge("🤖 Set GROQ_API_KEY or GEMINI_API_KEY");
    }
  }, []);

  useEffect(() => {
    detectLLM();
  }, [detectLLM]);

  const sc = useCallback(async () => {
    const msg = chatInput.trim();
    if (!msg) return;
    setChatInput("");
    setMessages((prev) => [...prev, { role: "u", text: msg, srcs: [] }]);
    chatHistRef.current.push({ role: "user", content: msg });
    setThinking(true);
    try {
      const r = await fetch(apiUrl("/api/chat/patient"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, history: chatHistRef.current.slice(-6) }),
      });
      const d = await r.json();
      const text = d.patientText || d.error || "No response.";
      chatHistRef.current.push({ role: "assistant", content: text });
      setMessages((prev) => [...prev, { role: "ai", text, srcs: d.sourcesUsed || [] }]);
    } catch {
      setMessages((prev) => [...prev, { role: "ai", text: "Backend not running. Start with `npm run dev` to enable AI chat.", srcs: [] }]);
    } finally {
      setThinking(false);
    }
  }, [chatInput]);

  const ck = useCallback(
    (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sc();
      }
    },
    [sc]
  );

  useEffect(() => {
    const m = chatMsgsRef.current;
    if (m) m.scrollTop = m.scrollHeight;
  }, [messages, thinking]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDocModal(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const meta = META[page];

  const navBtn = (n: PageName, label: string, badge?: string) => (
    <button className={`ni${page === n ? " on" : ""}`} onClick={() => go(n)}>
      <span className="nd" />
      {label}
      {badge ? <span className="nbadge">{badge}</span> : null}
    </button>
  );

  const ddItem = (slug: string, label: string, tpCls: string, tpLabel: string) => (
    <button className="ni" onClick={() => pickD(slug, label === "Retinopathy" ? "Diabetic retinopathy" : label)}>
      <span className="nd" />
      {label}
      <span className={`tp ${tpCls}`}>{tpLabel}</span>
    </button>
  );

  return (
    <div className="mcp-tester-root">
      <div className="bg" />
      <div className="shell">
        {/* SIDEBAR */}
        <aside className="sb">
          <div className="sb-logo">
            <div className="brand">
              <div className="bmark">🧬</div>
              <div>
                <div className="bname">
                  Agents
                  <br />
                  Assemble
                </div>
                <div className="btag">Medical Intelligence</div>
              </div>
            </div>
          </div>
          <nav className="sb-nav">
            <div className="ng-lbl">Navigation</div>
            {navBtn("diseases", "Disease Hub", "20")}
            {navBtn("chat", "Patient Chat")}
            {navBtn("report", "Report Analyzer")}
            {navBtn("history", "History")}
            {navBtn("about", "About & Sources")}

            <div className="ng-lbl" style={{ marginTop: 6 }}>
              Disease Categories
            </div>

            <button className={`ddt${openDD["dd-img"] ? " op" : ""}`} onClick={() => toggleDD("dd-img")}>
              <span className="nd" />
              🔬 Imaging (11)
              <span className="dda">▶</span>
            </button>
            <div className={`ddb${openDD["dd-img"] ? " op" : ""}`}>
              {ddItem("brain-tumor", "Brain tumor", "tp-stub", "stub")}
              {ddItem("pneumonia", "Pneumonia", "tp-hf", "HF API")}
              {ddItem("tuberculosis", "Tuberculosis", "tp-stub", "stub")}
              {ddItem("covid-19", "COVID-19", "tp-stub", "stub")}
              {ddItem("skin-cancer", "Skin lesion", "tp-stub", "stub")}
              {ddItem("diabetic-retinopathy", "Retinopathy", "tp-stub", "stub")}
              {ddItem("glaucoma", "Glaucoma", "tp-stub", "stub")}
              {ddItem("cataract", "Cataract", "tp-stub", "stub")}
              {ddItem("breast-cancer", "Breast cancer", "tp-stub", "stub")}
              {ddItem("lung-cancer", "Lung cancer", "tp-stub", "stub")}
              {ddItem("bone-fracture", "Bone fracture", "tp-stub", "stub")}
            </div>

            <button className={`ddt${openDD["dd-clin"] ? " op" : ""}`} onClick={() => toggleDD("dd-clin")}>
              <span className="nd" />
              🩺 Clinical (6)
              <span className="dda">▶</span>
            </button>
            <div className={`ddb${openDD["dd-clin"] ? " op" : ""}`}>
              {ddItem("diabetes", "Diabetes", "tp-rule", "formula")}
              {ddItem("heart-disease", "Heart disease", "tp-rule", "Framingham")}
              {ddItem("kidney-disease", "Kidney disease", "tp-rule", "CKD-EPI")}
              {ddItem("liver-disease", "Liver disease", "tp-rule", "NAFLD")}
              {ddItem("hypertension", "Hypertension", "tp-rule", "ACC/AHA")}
              {ddItem("stroke", "Stroke", "tp-rule", "CHA₂DS₂")}
            </div>

            <button className={`ddt${openDD["dd-sig"] ? " op" : ""}`} onClick={() => toggleDD("dd-sig")}>
              <span className="nd" />
              📡 Signal (2)
              <span className="dda">▶</span>
            </button>
            <div className={`ddb${openDD["dd-sig"] ? " op" : ""}`}>
              {ddItem("parkinsons", "Parkinson's", "tp-none", "heuristic")}
              {ddItem("sleep-apnea", "Sleep apnea", "tp-none", "STOP-BANG")}
            </div>

            <button className={`ddt${openDD["dd-ml"] ? " op" : ""}`} onClick={() => toggleDD("dd-ml")}>
              <span className="nd" />
              🤖 ML Sidecar
              <span className="dda">▶</span>
            </button>
            <div className={`ddb${openDD["dd-ml"] ? " op" : ""}`}>
              <button className="ni" onClick={() => go("about")}>
                <span className="nd" />
                Training status
              </button>
              <button className="ni" onClick={() => go("about")}>
                <span className="nd" />
                Free API tokens
              </button>
              <button className="ni" onClick={() => go("about")}>
                <span className="nd" />
                Setup guide
              </button>
            </div>
          </nav>
          <div className="sb-foot">
            <div className="sp">
              <span className="sd" />
              <span style={{ fontSize: 11, color: "var(--txt2)" }}>MCP Tester Active</span>
            </div>
          </div>
        </aside>

        {/* MAIN */}
        <main className="mn">
          <header className="topbar">
            <div>
              <div className="tb-t">{meta.t}</div>
              <div className="tb-s">{meta.s}</div>
            </div>
            <div className="tabrow">
              <button className={`tab${page === "diseases" ? " on" : ""}`} onClick={() => go("diseases")}>
                Diseases
              </button>
              <button className={`tab${page === "chat" ? " on" : ""}`} onClick={() => go("chat")}>
                Chat
              </button>
              <button className={`tab${page === "report" ? " on" : ""}`} onClick={() => go("report")}>
                Report
              </button>
              <button className={`tab${page === "history" ? " on" : ""}`} onClick={() => go("history")}>
                History
              </button>
              <button className={`tab${page === "about" ? " on" : ""}`} onClick={() => go("about")}>
                About
              </button>
            </div>
          </header>

          <div className="content">
            {/* DISEASE HUB */}
            <div className={`page${page === "diseases" ? " on" : ""}`}>
              <div className="sh">
                <div>
                  <div className="sh-t">Disease Hub</div>
                  <div className="sh-s">Click a section to expand. Every disease shows its training status and data source.</div>
                </div>
                <span className="pill">⚡ /api/diseases</span>
              </div>
              <div className="stats">
                <div className="stat">
                  <div className="stat-v">20</div>
                  <div className="stat-l">Total diseases</div>
                  <div className="stat-c">11 imaging · 6 clinical · 2 signal · 1 lab</div>
                </div>
                <div className="stat">
                  <div className="stat-v">6</div>
                  <div className="stat-l">Real formula models</div>
                  <div className="stat-c">Framingham · CKD-EPI · NAFLD</div>
                </div>
                <div className="stat">
                  <div className="stat-v">10+</div>
                  <div className="stat-l">Sklearn imaging</div>
                  <div className="stat-c">npm run train:imaging</div>
                </div>
                <div className="stat">
                  <div className="stat-v">Daily</div>
                  <div className="stat-l">Care plan refresh</div>
                  <div className="stat-c">Date-seeded RNG</div>
                </div>
              </div>

              <HubSection
                id="hb-img"
                icon="🔬"
                title="Imaging Diseases (11)"
                sub="Brain MRI · Chest X-ray · Retinal · Skin · CT"
                pill={<span className="pill g">✓ Sklearn after train:imaging</span>}
                items={imagingItems}
                open={!!openHub["hb-img"]}
                onToggle={() => toggleHub("hb-img")}
                onPick={pickD}
                footer={
                  <div className="disc" style={{ margin: "0 16px 16px" }}>
                    <strong style={{ color: "var(--gold)" }}>Imaging note:</strong> Run <code>npm run train:imaging:all</code> for sklearn models on 10 diseases.
                    Pneumonia uses <code>HF_API_TOKEN</code> (ViT) or a labeled content stub. Brain tumor keeps its own HF-trained set.
                  </div>
                }
              />

              <HubSection
                id="hb-clin"
                icon="🩺"
                title="Clinical Diseases (6)"
                sub="Validated formula-based risk scoring on form fields"
                pill={<span className="pill g">✓ Real formulas · isStub: false</span>}
                items={clinicalItems}
                open={!!openHub["hb-clin"]}
                onToggle={() => toggleHub("hb-clin")}
                onPick={pickD}
                footer={
                  <div style={{ padding: "0 16px 14px", fontSize: 11.5, color: "var(--txt3)", lineHeight: 1.55 }}>
                    <span style={{ color: "var(--acc)" }}>isStub: false</span> — These use validated scoring formulas (not trained on PHI). Diabetes additionally
                    supports a self-trained LR model: run <code>npm run train:diabetes</code> to generate <code>src/diseases/models/diabetes-lr.json</code>.
                  </div>
                }
              />

              <HubSection
                id="hb-sig"
                icon="📡"
                title="Signal / Heuristic (2)"
                sub="Rule-based scoring, no trained model"
                pill={<span className="pill d">Hand-tuned rules</span>}
                items={signalItems}
                open={!!openHub["hb-sig"]}
                onToggle={() => toggleHub("hb-sig")}
                onPick={pickD}
              />
            </div>

            {/* CHAT */}
            <div className={`page${page === "chat" ? " on" : ""}`}>
              <div className="sh">
                <div>
                  <div className="sh-t">Patient Chat</div>
                  <div className="sh-s">Wikipedia RAG + LLM synthesis · multi-turn · source-labeled answers</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5, alignItems: "flex-end" }}>
                  <span className="pill">📖 Wikipedia RAG</span>
                  <span className="pill g">{llmBadge}</span>
                </div>
              </div>
              <div className="card chat-wrap">
                <div className="chat-msgs" ref={chatMsgsRef}>
                  <div className="cmsg">
                    <div className="cav ai">🧬</div>
                    <div>
                      <div className="cbub">Hello! Ask me anything about a health condition, medication, or symptom. I search Wikipedia medical articles and answer in plain language.</div>
                      <div className="csrc">
                        <span className="pill">Wikipedia RAG</span>
                        <span className="pill y">Education only · not clinical advice</span>
                      </div>
                    </div>
                  </div>
                  {messages.map((m, i) => (
                    <div key={i} className={`cmsg ${m.role === "u" ? "u" : ""}`}>
                      <div className={`cav ${m.role === "ai" ? "ai" : "u"}`}>{m.role === "ai" ? "🧬" : "👤"}</div>
                      <div>
                        <div className={`cbub ${m.role === "u" ? "u" : ""}`} dangerouslySetInnerHTML={{ __html: m.text.replace(/\n/g, "<br>") }} />
                        {m.srcs.length ? (
                          <div className="csrc">
                            {m.srcs.map((s, j) => (
                              <span key={j} className={`pill ${m.role === "ai" ? "" : "y"}`}>
                                {SM[s] || s}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {thinking ? (
                    <div className="cmsg">
                      <div className="cav ai">🧬</div>
                      <div className="cbub" style={{ color: "var(--txt3)" }}>
                        <span className="spinner" /> Thinking…
                      </div>
                    </div>
                  ) : null}
                </div>
                <div className="ci-row">
                  <textarea
                    className="cin"
                    rows={1}
                    placeholder="Ask a health question… e.g. What is HbA1c?"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={ck}
                  />
                  <button className="btn btn-p" onClick={sc}>
                    Send ↗
                  </button>
                </div>
              </div>
            </div>

            {/* REPORT */}
            <div className={`page${page === "report" ? " on" : ""}`}>
              <div className="sh">
                <div>
                  <div className="sh-t">Report Analyzer</div>
                  <div className="sh-s">Upload a PDF health report · keyword detection · synthetic care plan</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 5, alignItems: "flex-end" }}>
                  <span className="pill">📄 pdf-parse · local</span>
                  <span className="pill r">Synthetic · no PHI</span>
                </div>
              </div>
              <div className="two-col">
                <div>
                  <div className="sec-lbl" style={{ marginBottom: 8 }}>
                    PDF Input
                  </div>
                  <div className={`upz${fileName ? " has" : ""}`} onClick={() => fileRef.current?.click()}>
                    <input ref={fileRef} type="file" accept=".pdf" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} />
                    <div style={{ fontSize: 26, marginBottom: 8 }}>📋</div>
                    <div style={{ fontSize: 13, color: "var(--txt2)" }}>{fileName ?? "Select report PDF"}</div>
                    <div style={{ fontSize: 11, color: "var(--txt3)", marginTop: 3 }}>{fileSize ?? "De-identified reports only · No PHI"}</div>
                  </div>
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <button className="btn btn-p" onClick={analyze} disabled={!b64 || analyzing} style={{ flex: 1 }}>
                      {analyzing ? <span className="spinner" /> : null}
                      Analyze
                    </button>
                    <button className="btn btn-g" onClick={demo} style={{ flex: 1 }}>
                      ▶ Demo data
                    </button>
                  </div>
                </div>
                <div>
                  <div className="sec-lbl" style={{ marginBottom: 8 }}>
                    Detected Diseases{" "}
                    <span className="pill d" style={{ marginLeft: 5, verticalAlign: "middle" }}>
                      keyword · weighted
                    </span>
                  </div>
                  <div className="hl">
                    {hlMessage ? (
                      <div className="hi pri">
                        <div className="hi-bar">
                          <div className="hi-fill" style={{ width: "100%" }} />
                        </div>
                        <div className="hi-score">100%</div>
                        <div>
                          <div className="hi-n">{hlMessage.name} ★</div>
                          <div className="hi-e">Loaded from Disease Hub</div>
                        </div>
                      </div>
                    ) : analyzing ? (
                      <div style={{ color: "var(--txt3)", fontSize: 12 }}>
                        <span className="spinner" /> Analyzing…
                      </div>
                    ) : hits ? (
                      hits.map((h, i) => (
                        <div key={i} className={`hi ${h.slug === primarySlug ? "pri" : ""}`}>
                          <div className="hi-bar">
                            <div className="hi-fill" style={{ width: `${Math.round(h.score * 100)}%` }} />
                          </div>
                          <div className="hi-score">{Math.round(h.score * 100)}%</div>
                          <div>
                            <div className="hi-n">
                              {h.name}
                              {h.slug === primarySlug ? " ★" : ""}
                            </div>
                            <div className="hi-e">{(h.evidence || []).slice(0, 5).join(" · ")}</div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div style={{ color: "var(--txt3)", fontSize: 12, padding: "10px 0" }}>Upload a report or click Demo data.</div>
                    )}
                  </div>
                </div>
              </div>

              {extracted?.textPreview ? (
                <div style={{ marginBottom: 16 }}>
                  <div className="sec-lbl" style={{ marginBottom: 6 }}>
                    Extracted Text
                  </div>
                  <div className="tp-box">{extracted.textPreview}</div>
                  <div style={{ fontSize: 10, color: "var(--txt3)", marginTop: 4 }}>
                    Characters: {(extracted.charCount || 0).toLocaleString()}
                    {extracted.pages ? " — Pages: " + extracted.pages : ""}
                  </div>
                </div>
              ) : null}

              {plan && page === "report" ? <CarePlanView plan={plan} onOpenDoc={setDocModal} /> : null}
            </div>

            {/* HISTORY */}
            <div className={`page${page === "history" ? " on" : ""}`}>
              <div className="sh">
                <div>
                  <div className="sh-t">Answer History</div>
                  <div className="sh-s">Past Q&amp;A sessions stored in Postgres · persisted across sessions</div>
                </div>
                <span className="pill g">🗄 Postgres · /api/answers</span>
              </div>
              <div>
                {histItems === null ? (
                  <div style={{ color: "var(--txt3)", fontSize: 12 }}>
                    <span className="spinner" /> Loading…
                  </div>
                ) : histError ? (
                  <div style={{ color: "var(--txt3)", fontSize: 12, padding: "16px 0" }}>Backend not running — history unavailable.</div>
                ) : histItems.length === 0 ? (
                  <div style={{ color: "var(--txt3)", fontSize: 12, padding: "16px 0" }}>No history yet — ask a question in Patient Chat.</div>
                ) : (
                  histItems.map((a, i) => (
                    <div key={i} className="hist-item">
                      <div style={{ fontSize: 13, fontWeight: 500, color: "var(--txt)", lineHeight: 1.4 }}>{a.questionText || a.question || "—"}</div>
                      <div style={{ fontSize: 11.5, color: "var(--txt3)", marginTop: 4, lineHeight: 1.5 }}>{(a.answerText || a.answer || "").slice(0, 220)}…</div>
                      <div style={{ display: "flex", gap: 6, marginTop: 7, flexWrap: "wrap" }}>
                        <span className="pill">{a.source || "rag"}</span>
                        <span className="pill y">{new Date(a.createdAt || a.created_at || Date.now()).toLocaleString()}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* ABOUT */}
            <div className={`page${page === "about" ? " on" : ""}`}>
              <AboutPage />
            </div>
          </div>
        </main>
      </div>

      {/* Doctor Modal */}
      <div className={`mo-bg${docModal ? " op" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) setDocModal(null); }}>
        <div className="mo">
          <div className="mo-h">
            <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
              <div className="doc-av" style={{ width: 44, height: 44, fontSize: 20 }}>
                👨‍⚕️
              </div>
              <div>
                <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 17, fontWeight: 700, color: "var(--txt)" }}>{docModal?.name ?? "—"}</div>
                <div style={{ fontSize: 12, color: "var(--rose)", marginTop: 2 }}>{docModal?.specialty ?? "—"}</div>
                <div style={{ fontSize: 11, color: "var(--txt3)", marginTop: 2 }}>
                  {docModal ? `${docModal.hospital.name} · ${docModal.hospital.city}, ${docModal.hospital.country}` : "—"}
                </div>
              </div>
            </div>
            <button className="mo-x" onClick={() => setDocModal(null)}>
              ×
            </button>
          </div>
          <div className="mo-b">
            <div style={{ fontSize: 12.5, color: "var(--txt2)", lineHeight: 1.55, background: "rgba(79,209,199,.06)", border: "1px solid var(--bdr)", borderRadius: "var(--r2)", padding: "11px 13px", marginBottom: 15 }}>
              {docModal?.bio ?? "—"}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 9, marginBottom: 16 }}>
              <div className="hs-c">
                <div className="hs-v">{docModal?.yearsOfExperience ?? "—"}</div>
                <div className="hs-l">Yrs exp.</div>
              </div>
              <div className="hs-c">
                <div className="hs-v">10</div>
                <div className="hs-l">Medications</div>
              </div>
              <div className="hs-c">
                <div className="hs-v">{docModal?.hospital.city ?? "—"}</div>
                <div className="hs-l">Location</div>
              </div>
            </div>
            <div className="sec-lbl" style={{ marginBottom: 8 }}>
              Suggested Medications{" "}
              <span className="pill r" style={{ marginLeft: 4, verticalAlign: "middle" }}>
                illustrative only
              </span>
            </div>
            <table className="med-t">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Medication</th>
                  <th>Dose · Schedule</th>
                  <th>Rationale</th>
                </tr>
              </thead>
              <tbody>
                {docModal?.medications.map((m, j) => (
                  <tr key={j}>
                    <td style={{ color: "var(--txt3)" }}>{j + 1}</td>
                    <td>
                      <div className="med-nm">{m.name}</div>
                      {m.cautions.length ? <div className="med-cau">⚠ {m.cautions.join(", ")}</div> : null}
                    </td>
                    <td>
                      {m.dose} · {m.schedule}
                    </td>
                    <td style={{ color: "var(--txt3)" }}>{m.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="disc" style={{ marginTop: 12 }}>
              All details SYNTHETIC. Medication doses are illustrative only — NOT clinical recommendations.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function HubSection({
  id,
  icon,
  title,
  sub,
  pill,
  items,
  open,
  onToggle,
  onPick,
  footer,
}: {
  id: string;
  icon: string;
  title: string;
  sub: string;
  pill: ReactNode;
  items: DiseaseItem[];
  open: boolean;
  onToggle: () => void;
  onPick: (slug: string, name: string) => void;
  footer?: ReactNode;
}) {
  return (
    <div className="hub-sec">
      <div className={`hub-head${open ? " op" : ""}`} onClick={onToggle}>
        <span style={{ fontSize: 18 }}>{icon}</span>
        <div>
          <div className="hub-title">{title}</div>
          <div className="hub-sub">{sub}</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          {pill}
          <span className="hub-arrow">▶</span>
        </div>
      </div>
      <div className={`hub-body${open ? " op" : ""}`}>
        <div className="hub-grid">
          {items.map((d) => (
            <div key={d.slug} className="dc" onClick={() => onPick(d.slug, d.name)}>
              <div className="dc-icon">{d.icon}</div>
              <div className="dc-name">{d.name}</div>
              <div className="dc-meta">
                <span className="dc-cat">{d.cat}</span>
                <span className={`tp ${d.tp.cls}`}>{d.tp.label}</span>
              </div>
            </div>
          ))}
        </div>
        {footer}
      </div>
    </div>
  );
}

function CarePlanView({ plan, onOpenDoc }: { plan: CarePlan; onOpenDoc: (d: Doctor) => void }) {
  return (
    <div>
      <div className="cp-sec">
        <div className="cp-lbl">
          01 · Personal Health Overview <span className="pill" style={{ marginLeft: 4 }}>/api/diseases/:slug/care-plan</span>
        </div>
        <div className="hs">
          <div className="hs-d">{plan.diseaseName}</div>
          <div className="hs-g">
            <div className="hs-c">
              <div className="hs-v">{plan.exercises.length}</div>
              <div className="hs-l">Exercises</div>
            </div>
            <div className="hs-c">
              <div className="hs-v">{plan.topDoctors.length}</div>
              <div className="hs-l">Specialists</div>
            </div>
            <div className="hs-c">
              <div className="hs-v">{plan.affirmations.length}</div>
              <div className="hs-l">Affirmations</div>
            </div>
            <div className="hs-c">
              <div className="hs-v" style={{ fontSize: 15 }}>
                ↻ Daily
              </div>
              <div className="hs-l">Refresh</div>
            </div>
          </div>
        </div>
      </div>
      <div className="cp-sec">
        <div className="cp-lbl">
          02 · Exercises <span className="pill d">synthetic · daily refresh</span>
        </div>
        <div className="car">
          {plan.exercises.map((e, i) => (
            <div key={i} className="fc">
              <div className="fc-icon">🏃</div>
              <div className="fc-t">{e.name}</div>
              <div className="fc-b">{e.description}</div>
              <div className="fc-f">⏱ {e.frequency}</div>
              <span className={`itag ${IT[e.intensity] || "it-l"}`}>{e.intensity}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="cp-sec">
        <div className="cp-lbl">
          03 · Top 3 Specialists <span className="pill d">fictional doctors</span>
        </div>
        <div className="car">
          {plan.topDoctors.slice(0, 3).map((d, i) => (
            <div key={i} className="doc-c" onClick={() => onOpenDoc(d)}>
              <div className="doc-av">👨‍⚕️</div>
              <div className="doc-n">{d.name}</div>
              <div className="doc-sp">{d.specialty}</div>
              <div className="doc-h">
                {d.hospital.name} · {d.hospital.city}
              </div>
              <span className="doc-xp">⭐ {d.yearsOfExperience} yrs</span>
              <button className="doc-btn">View full profile →</button>
            </div>
          ))}
        </div>
      </div>
      <div className="cp-sec">
        <div className="cp-lbl">
          04 · Positive Manifestations <span className="pill y">mindfulness</span>
        </div>
        <div className="car">
          {plan.affirmations.map((a, i) => (
            <div key={i} className="aff-c">
              <div className="aff-th">
                {AI_ICON[a.theme.toLowerCase()] || "◇"} {a.theme}
              </div>
              <div className="aff-q">&quot;{a.statement}&quot;</div>
            </div>
          ))}
        </div>
      </div>
      <div className="disc">
        {plan.disclaimers.map((d, i) => (
          <span key={i}>
            — {d}
            {i < plan.disclaimers.length - 1 ? <br /> : null}
          </span>
        ))}
      </div>
    </div>
  );
}

function AboutPage() {
  return (
    <>
      <div className="ab-hero">
        <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 24, fontWeight: 700, color: "var(--txt)", marginBottom: 8, position: "relative" }}>
          What's trained, what's a stub, and where does every piece of data come from?
        </div>
        <div style={{ fontSize: 13, color: "var(--txt2)", lineHeight: 1.65, maxWidth: 540, position: "relative" }}>
          Every component is labeled with its source and training status. This is a medical education demo — always consult a clinician for real decisions.
        </div>
      </div>

      <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 18, fontWeight: 700, color: "var(--txt)", marginBottom: 14 }}>
        Model Training Status — All 20 Diseases
      </div>
      <div className="card" style={{ padding: 0, marginBottom: 26 }}>
        <table className="ttbl">
          <thead>
            <tr>
              <th>Disease</th>
              <th>Category</th>
              <th>Status</th>
              <th>Method</th>
              <th>How to enable</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Pneumonia</td>
              <td>imaging</td>
              <td>
                <span className="tp tp-hf">HF API</span>
              </td>
              <td>
                <code>lxyuan/vit-xray-pneumonia-classification</code>
              </td>
              <td>
                <code>HF_API_TOKEN=hf_…</code>
              </td>
            </tr>
            <tr>
              <td>Diabetes</td>
              <td>clinical</td>
              <td>
                <span className="tp tp-rule">formula+LR</span>
              </td>
              <td>
                Rule fallback · optional LR via <code>npm run train:diabetes</code>
              </td>
              <td>Trains on synthetic data — no token needed</td>
            </tr>
            <tr>
              <td>Heart disease</td>
              <td>clinical</td>
              <td>
                <span className="tp tp-rule">Framingham</span>
              </td>
              <td>Simplified Framingham Heart Study 10-year risk formula</td>
              <td>No token — formula only</td>
            </tr>
            <tr>
              <td>Kidney disease</td>
              <td>clinical</td>
              <td>
                <span className="tp tp-rule">CKD-EPI</span>
              </td>
              <td>CKD-EPI 2021 eGFR + KDIGO staging</td>
              <td>No token — formula only</td>
            </tr>
            <tr>
              <td>Liver disease</td>
              <td>clinical</td>
              <td>
                <span className="tp tp-rule">NAFLD</span>
              </td>
              <td>NAFLD Fibrosis Score (AST/ALT ratio + albumin + platelets)</td>
              <td>No token — formula only</td>
            </tr>
            <tr>
              <td>Hypertension</td>
              <td>clinical</td>
              <td>
                <span className="tp tp-rule">ACC/AHA</span>
              </td>
              <td>ACC/AHA 2017 blood pressure staging</td>
              <td>No token — formula only</td>
            </tr>
            <tr>
              <td>Stroke</td>
              <td>clinical</td>
              <td>
                <span className="tp tp-rule">CHA₂DS₂-VASc</span>
              </td>
              <td>CHA₂DS₂-VASc score</td>
              <td>No token — formula only</td>
            </tr>
            <tr>
              <td>Parkinson's</td>
              <td>signal</td>
              <td>
                <span className="tp tp-none">heuristic</span>
              </td>
              <td>Hand-tuned jitter/shimmer/HNR scoring rules</td>
              <td>No token — rule-based</td>
            </tr>
            <tr>
              <td>Sleep apnea</td>
              <td>signal</td>
              <td>
                <span className="tp tp-none">STOP-BANG</span>
              </td>
              <td>STOP-BANG yes-count questionnaire rules</td>
              <td>No token — rule-based</td>
            </tr>
            <tr>
              <td colSpan={5} style={{ color: "var(--txt3)", fontSize: 11, padding: 10, borderTop: "1px solid var(--bdr)" }}>
                Remaining 11 imaging diseases →{" "}
                <span className="tp tp-stub" style={{ verticalAlign: "middle" }}>
                  content-aware stub
                </span>{" "}
                (brightness/contrast heuristic, <code>isStub: true</code>). Set <code>DISEASE_ML_URL</code> to point at <code>ml/flask_disease/</code> and call{" "}
                <code>POST /v1/diseases/&lt;slug&gt;/train</code> with PDFs to enable real sklearn TF-IDF+LR predictions.
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 18, fontWeight: 700, color: "var(--txt)", marginBottom: 14 }}>
        Free API Tokens You Need
      </div>
      <div className="tok-grid">
        <div className="tok-c free">
          <div style={{ fontSize: 20, marginBottom: 8 }}>🤗</div>
          <div className="tok-name">Hugging Face — Pneumonia imaging</div>
          <div className="tok-desc">
            Enables <code>lxyuan/vit-xray-pneumonia-classification</code> — a real ViT image classifier. Free tier: 30,000 requests/month.
          </div>
          <div className="tok-env" style={{ color: "var(--green)" }}>
            HF_API_TOKEN=hf_xxxxxxxxxxxxxxxx
          </div>
          <a className="tok-link" style={{ color: "var(--green)" }} href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">
            → huggingface.co/settings/tokens (free)
          </a>
        </div>
        <div className="tok-c free">
          <div style={{ fontSize: 20, marginBottom: 8 }}>⚡</div>
          <div className="tok-name">Groq — Patient Chat + Healer (Free)</div>
          <div className="tok-desc">Llama 3.1 70B via Groq. Fastest free LLM — ~6,000 tokens/min. Used by patient chat and auto-healer. Recommended first choice.</div>
          <div className="tok-env" style={{ color: "var(--gold)" }}>
            GROQ_API_KEY=gsk_xxxxxxxxxxxx
          </div>
          <a className="tok-link" style={{ color: "var(--gold)" }} href="https://console.groq.com/keys" target="_blank" rel="noreferrer">
            → console.groq.com/keys (free)
          </a>
        </div>
        <div className="tok-c free">
          <div style={{ fontSize: 20, marginBottom: 8 }}>🌊</div>
          <div className="tok-name">Google Gemini — Chat + Healer (Free)</div>
          <div className="tok-desc">Gemini 1.5 Flash. 1 million tokens/day free. Used if GROQ key is not set. Reliable fallback for patient chat.</div>
          <div className="tok-env" style={{ color: "var(--acc)" }}>
            GEMINI_API_KEY=AIzaxxxxxxxx
          </div>
          <a className="tok-link" style={{ color: "var(--acc)" }} href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            → aistudio.google.com/apikey (free)
          </a>
        </div>
        <div className="tok-c free">
          <div style={{ fontSize: 20, marginBottom: 8 }}>🗄</div>
          <div className="tok-name">Neon — PostgreSQL (Free)</div>
          <div className="tok-desc">Free Postgres for Q&amp;A history, RAG embeddings, healer fix-pattern cache, and ML model artifacts. 0.5 GB free tier.</div>
          <div className="tok-env" style={{ color: "var(--txt3)" }}>
            DATABASE_URL=postgresql://neon…
          </div>
          <a className="tok-link" style={{ color: "var(--acc2)" }} href="https://neon.tech" target="_blank" rel="noreferrer">
            → neon.tech (free)
          </a>
        </div>
        <div className="tok-c local">
          <div style={{ fontSize: 20, marginBottom: 8 }}>🔧</div>
          <div className="tok-name">Flask ML Sidecar — Imaging (Local)</div>
          <div className="tok-desc">Run the Flask sidecar locally to enable real sklearn predictions for all 11 imaging diseases. Ingest PDFs, then train per slug.</div>
          <div className="tok-env" style={{ color: "var(--violet)" }}>
            DISEASE_ML_URL=http://localhost:5001
            <br />
            DISEASE_ML_SECRET=your-secret-key
          </div>
          <span style={{ fontSize: 10.5, color: "var(--violet)" }}>cd ml &amp;&amp; pip install -r requirements.txt &amp;&amp; python wsgi.py</span>
        </div>
        <div className="tok-c paid">
          <div style={{ fontSize: 20, marginBottom: 8 }}>🤖</div>
          <div className="tok-name">Anthropic Claude — Optional (Paid)</div>
          <div className="tok-desc">Only used if GROQ and GEMINI keys are not set. Claude Haiku is cheapest at ~$0.80/M tokens. Best code-fix quality for healer.</div>
          <div className="tok-env" style={{ color: "var(--rose)" }}>
            ANTHROPIC_API_KEY=sk-ant-…
          </div>
          <a className="tok-link" style={{ color: "var(--rose)" }} href="https://console.anthropic.com" target="_blank" rel="noreferrer">
            → console.anthropic.com (paid)
          </a>
        </div>
      </div>

      <div style={{ fontFamily: "'Playfair Display',serif", fontSize: 18, fontWeight: 700, color: "var(--txt)", marginBottom: 14 }}>
        All Data Sources
      </div>
      <div className="src-grid">
        <div className="src-c">
          <div style={{ fontSize: 18, marginBottom: 7 }}>📖</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--txt)" }}>Wikipedia RAG</div>
          <div style={{ fontSize: 11.5, color: "var(--txt3)", marginTop: 4, lineHeight: 1.5 }}>
            Patient chat fetches Wikipedia medical articles, chunks + embeds via Transformers.js (free), stores in Postgres, retrieves by cosine similarity per
            question.
          </div>
          <span className="src-tag">Refreshed per question</span>
        </div>
        <div className="src-c">
          <div style={{ fontSize: 18, marginBottom: 7 }}>🧬</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--txt)" }}>Disease Registry</div>
          <div style={{ fontSize: 11.5, color: "var(--txt3)", marginTop: 4, lineHeight: 1.5 }}>
            20 diseases in <code>src/diseases/registry.ts</code>. Clinical diseases use validated scoring formulas. Imaging uses Flask sidecar or
            brightness/contrast stub.
          </div>
          <span className="src-tag">Local · src/diseases/</span>
        </div>
        <div className="src-c">
          <div style={{ fontSize: 18, marginBottom: 7 }}>📄</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--txt)" }}>PDF Extraction</div>
          <div style={{ fontSize: 11.5, color: "var(--txt3)", marginTop: 4, lineHeight: 1.5 }}>
            PDFs parsed locally via <code>pdf-parse</code>. Text matched to weighted keyword dictionaries (<code>detectDiseasesFromText.ts</code>). No PHI leaves
            the server.
          </div>
          <span className="src-tag">Local · keyword weighted</span>
        </div>
        <div className="src-c">
          <div style={{ fontSize: 18, marginBottom: 7 }}>👨‍⚕️</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--txt)" }}>Synthetic Care Plans</div>
          <div style={{ fontSize: 11.5, color: "var(--txt3)", marginTop: 4, lineHeight: 1.5 }}>
            All doctors, hospitals, and medications are fictional. Generated with a date-seeded RNG — rotates daily from <code>src/care/dataPools.ts</code>.
          </div>
          <span className="src-tag">Synthetic · daily refresh</span>
        </div>
        <div className="src-c">
          <div style={{ fontSize: 18, marginBottom: 7 }}>🔧</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--txt)" }}>Auto-Healer (3 processes)</div>
          <div style={{ fontSize: 11.5, color: "var(--txt3)", marginTop: 4, lineHeight: 1.5 }}>
            Watches Prisma, backend, and frontend simultaneously. Runtime errors → LLM generates patch → applies to source file → cached in Postgres.
          </div>
          <span className="src-tag">LLM-powered · all processes</span>
        </div>
        <div className="src-c">
          <div style={{ fontSize: 18, marginBottom: 7 }}>🌐</div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--txt)" }}>MCP / FHIR Tools</div>
          <div style={{ fontSize: 11.5, color: "var(--txt3)", marginTop: 4, lineHeight: 1.5 }}>
            When MCP transport is active the app exposes FHIR care-gap analysis tools via a synthetic adapter. No real EHR data.
          </div>
          <span className="src-tag">MCP · Synthetic FHIR</span>
        </div>
      </div>
      <div className="disc" style={{ marginTop: 22 }}>
        <strong style={{ color: "var(--gold)" }}>Education only.</strong> All doctors, hospitals, medications, and risk scores are SYNTHETIC. Not medical advice.
        Always consult a qualified clinician.
      </div>
    </>
  );
}
