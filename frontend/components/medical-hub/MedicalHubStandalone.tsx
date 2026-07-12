"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl } from "../../lib/api-base";
import { TourLauncher } from "../tour/TourLauncher";
import { DISEASE_TOUR } from "../../lib/tour/tours";
import { SectionArt, type SectionKey } from "../../lib/section-art";

/* ───────── types ───────── */
type Med = { name: string; dose: string; schedule: string; rationale: string; cautions: string[] };
type Doctor = {
  name: string;
  specialty: string;
  yearsOfExperience: number;
  hospital: { name: string; city: string; country: string };
  bio: string;
  medications: Med[];
};
type Exercise = { name: string; description: string; frequency: string; intensity: string; cautions: string[] };
type Affirmation = { theme: string; statement: string };
type CarePlan = {
  diseaseSlug: string;
  diseaseName: string;
  synthetic?: boolean;
  generatedAt?: string;
  exercises: Exercise[];
  topDoctors: Doctor[];
  affirmations: Affirmation[];
  disclaimers: string[];
};
type Hit = { slug: string; name: string; score: number; evidence: string[] };
type ReportResult = {
  extracted?: { charCount?: number; pages?: number; textPreview?: string };
  detectedDiseases?: Hit[];
  primaryDisease?: { slug: string; name: string; score: number; evidence: string[] };
  carePlan?: CarePlan;
  notes?: string[];
};
type ChatMsg = { role: "user" | "ai"; text: string; sources: string[] };
type HistoryItem = {
  questionText?: string;
  question?: string;
  answerText?: string;
  answer?: string;
  source?: string;
  answerSource?: string;
  createdAt?: string;
  created_at?: string;
};

type PageName = "diseases" | "chat" | "report" | "history" | "about";

const THREE_DAYS = 3 * 24 * 60 * 60 * 1000;

const PAGE_META: Record<PageName, { title: string; sub: string }> = {
  diseases: { title: "Disease Hub", sub: "All 20 supported detection models" },
  chat: { title: "Patient Chat", sub: "AI-powered health Q&A — Wikipedia RAG" },
  report: { title: "Report Analyzer", sub: "AI-assisted PDF disease detection" },
  history: { title: "Answer History", sub: "Past sessions from Postgres database" },
  about: { title: "About & Sources", sub: "Where the data comes from" },
};

const HUB_ART: Record<PageName, SectionKey> = {
  diseases: "disease-hub",
  chat: "chat",
  report: "report",
  history: "history",
  about: "about",
};

const DISEASE_DATA = [
  { slug: "brain-tumor", name: "Brain tumor (MRI)", cat: "imaging", icon: "🧠" },
  { slug: "pneumonia", name: "Pneumonia (chest X-ray)", cat: "imaging", icon: "🫁" },
  { slug: "tuberculosis", name: "Tuberculosis (chest X-ray)", cat: "imaging", icon: "🫁" },
  { slug: "covid-19", name: "COVID-19 (chest X-ray)", cat: "imaging", icon: "🦠" },
  { slug: "skin-cancer", name: "Skin lesion (dermatology)", cat: "imaging", icon: "🔬" },
  { slug: "diabetic-retinopathy", name: "Diabetic retinopathy", cat: "imaging", icon: "👁" },
  { slug: "glaucoma", name: "Glaucoma (retina)", cat: "imaging", icon: "👁" },
  { slug: "cataract", name: "Cataract (eye)", cat: "imaging", icon: "👁" },
  { slug: "breast-cancer", name: "Breast cancer (mammogram)", cat: "imaging", icon: "🎗" },
  { slug: "lung-cancer", name: "Lung cancer (CT)", cat: "imaging", icon: "🫁" },
  { slug: "bone-fracture", name: "Bone fracture (X-ray)", cat: "imaging", icon: "🦴" },
  { slug: "alzheimers", name: "Alzheimer's (brain MRI)", cat: "imaging", icon: "🧠" },
  { slug: "diabetes", name: "Diabetes risk (clinical)", cat: "clinical", icon: "🩸" },
  { slug: "heart-disease", name: "Heart disease risk", cat: "clinical", icon: "❤️" },
  { slug: "kidney-disease", name: "Chronic kidney disease", cat: "clinical", icon: "🫘" },
  { slug: "liver-disease", name: "Liver disease", cat: "clinical", icon: "🍃" },
  { slug: "hypertension", name: "Hypertension", cat: "clinical", icon: "💊" },
  { slug: "stroke", name: "Stroke risk", cat: "clinical", icon: "⚡" },
  { slug: "parkinsons", name: "Parkinson's", cat: "clinical", icon: "🧠" },
  { slug: "sleep-apnea", name: "Sleep apnea", cat: "clinical", icon: "😴" },
];

const INTENSITY_CLASS: Record<string, string> = { low: "intensity-low", moderate: "intensity-mod", high: "intensity-high" };
const AFFY_ICONS: Record<string, string> = { presence: "🧘", agency: "💪", support: "🤝", compassion: "💙", hope: "🌱", rest: "😌", trust: "🌟", celebration: "🎉" };
const SOURCE_MAP: Record<string, string> = {
  web_rag: "📖 Wikipedia RAG",
  pdf_excerpt: "📄 PDF",
  llm_groq: "🤖 Groq (free)",
  llm_gemini: "🤖 Gemini (free)",
  llm_anthropic: "🤖 Claude",
  llm_openai: "🤖 OpenAI",
  image_attachment_meta: "🖼 Image",
};

function getMockMeds(): Med[] {
  return [
    { name: "Acetaminophen", dose: "500 mg PO", schedule: "every 6 hours PRN", rationale: "Pain and fever management.", cautions: [] },
    { name: "Ibuprofen", dose: "400 mg PO", schedule: "every 6-8 hours PRN", rationale: "Anti-inflammatory pain control.", cautions: ["GI bleeding", "Renal caution"] },
    { name: "Pantoprazole", dose: "40 mg PO", schedule: "once daily", rationale: "Gastric protection.", cautions: [] },
    { name: "Cetirizine", dose: "10 mg PO", schedule: "once daily", rationale: "Antihistamine adjunct.", cautions: [] },
    { name: "Vitamin D3", dose: "1000 IU PO", schedule: "once daily", rationale: "Bone health support.", cautions: [] },
    { name: "Multivitamin", dose: "1 tablet PO", schedule: "once daily", rationale: "General supplementation.", cautions: [] },
    { name: "Sertraline", dose: "50 mg PO", schedule: "once daily", rationale: "Mood support during chronic illness.", cautions: [] },
    { name: "Melatonin", dose: "3 mg PO", schedule: "at bedtime", rationale: "Sleep support.", cautions: [] },
    { name: "Atorvastatin", dose: "20 mg PO", schedule: "once daily", rationale: "Cardiovascular risk reduction.", cautions: [] },
    { name: "Aspirin", dose: "81 mg PO", schedule: "once daily", rationale: "Cardiovascular prevention (case-by-case).", cautions: [] },
  ];
}

function mockCarePlan(slug: string): CarePlan {
  return {
    diseaseSlug: slug,
    diseaseName: slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    synthetic: true,
    generatedAt: new Date().toISOString(),
    exercises: [
      { name: "Walking program", description: "Low-impact aerobic walks at conversational pace.", frequency: "20-30 min, 5x/week", intensity: "moderate", cautions: [] },
      { name: "Strength basics", description: "Sit-to-stands, wall push-ups, banded rows.", frequency: "2-3 sets × 10, 2-3x/week", intensity: "low", cautions: [] },
      { name: "Mobility & stretching", description: "Full-body stretches focused on hips, shoulders, neck.", frequency: "10 min daily", intensity: "low", cautions: [] },
      { name: "Mindful breathing", description: "Box breathing 4-4-4-4 for stress regulation.", frequency: "10 min, 2x/day", intensity: "low", cautions: [] },
    ],
    topDoctors: [
      { name: "Dr. Theo Larsen", specialty: "Hepatology", yearsOfExperience: 16, hospital: { name: "Mountain View Memorial Hospital", city: "Denver", country: "USA" }, bio: "Fatty liver disease and hepatitis follow-up clinics.", medications: getMockMeds() },
      { name: "Dr. Daniel Okafor", specialty: "Internal Medicine", yearsOfExperience: 12, hospital: { name: "Lotus Bay Multispecialty Hospital", city: "Singapore", country: "Singapore" }, bio: "Chronic disease management, HbA1c clinics, motivational interviewing.", medications: getMockMeds() },
      { name: "Dr. Olivia Park", specialty: "Infectious Disease", yearsOfExperience: 15, hospital: { name: "Cedarbrook Cancer Institute", city: "Seattle", country: "USA" }, bio: "Respiratory infections and antimicrobial stewardship.", medications: getMockMeds() },
      { name: "Dr. Beatrice Lin", specialty: "Geriatric Medicine", yearsOfExperience: 18, hospital: { name: "Greenfield Research Hospital", city: "Berlin", country: "Germany" }, bio: "Dementia care, falls prevention, polypharmacy reviews.", medications: getMockMeds() },
      { name: "Dr. Samir Choudhury", specialty: "Psychiatry", yearsOfExperience: 12, hospital: { name: "Banyan Tree Medical Center", city: "Bengaluru", country: "India" }, bio: "Mood disorders co-occurring with chronic disease.", medications: getMockMeds() },
    ],
    affirmations: [
      { theme: "Presence", statement: "I take this one breath, one moment at a time." },
      { theme: "Agency", statement: "I am an active participant in my own care, not a passive observer." },
      { theme: "Support", statement: "I let trusted people walk beside me on this path." },
      { theme: "Compassion", statement: "I extend the same kindness to myself that I would to a dear friend." },
      { theme: "Hope", statement: "Healing is not linear; small steps still count." },
      { theme: "Rest", statement: "Resting is part of getting better, not the opposite of it." },
      { theme: "Trust", statement: "I trust the team and the process even when it is hard." },
      { theme: "Celebration", statement: "I notice and celebrate every small improvement." },
    ],
    disclaimers: [
      "All doctors, hospitals, and patient details shown are SYNTHETIC and fictional.",
      "Medication names are real but doses/regimens are illustrative only and NOT a clinical recommendation.",
      "Always consult a qualified clinician before starting, stopping, or changing any treatment.",
    ],
  };
}

function mockReportResult(): ReportResult {
  return {
    extracted: { charCount: 49967, pages: 26, textPreview: "PERSONAL HEALTH\nSMART REPORT\nPrepared for\nJayesh Kumar Singh\nBasic Info\nMale /25 Yrs\n" },
    detectedDiseases: [
      { slug: "liver-disease", name: "Liver disease (clinical)", score: 1.0, evidence: ["alt", "ast", "bilirubin", "cirrhosis", "hepatitis", "fatty liver"] },
      { slug: "diabetes", name: "Diabetes risk (clinical)", score: 0.8, evidence: ["diabetes", "hbA1c", "a1c"] },
      { slug: "tuberculosis", name: "Tuberculosis (chest X-ray)", score: 0.65, evidence: ["tuberculosis", "tb"] },
      { slug: "heart-disease", name: "Heart disease risk", score: 0.65, evidence: ["cad", "ascvd"] },
      { slug: "kidney-disease", name: "Chronic kidney disease", score: 0.65, evidence: ["creatinine", "proteinuria"] },
    ],
    primaryDisease: { slug: "liver-disease", name: "Liver disease (clinical)", score: 1.0, evidence: ["alt", "ast", "bilirubin"] },
    carePlan: mockCarePlan("liver-disease"),
    notes: ["Keyword-based detection only.", "Use synthetic/de-identified reports only."],
  };
}

function getPlanCache(slug: string): CarePlan | null {
  try {
    const raw = localStorage.getItem("cp_" + slug);
    if (!raw) return null;
    const { data, at } = JSON.parse(raw);
    if (Date.now() - at > THREE_DAYS) return null;
    return data;
  } catch {
    return null;
  }
}
function setPlanCache(slug: string, data: CarePlan) {
  try {
    localStorage.setItem("cp_" + slug, JSON.stringify({ data, at: Date.now() }));
  } catch {
    /* ignore */
  }
}

/* ════════════════════════════ COMPONENT ════════════════════════════ */
export default function MedicalHubStandalone() {
  const [page, setPage] = useState<PageName>("report");
  const [plan, setPlan] = useState<CarePlan | null>(null);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [primarySlug, setPrimarySlug] = useState<string | null>(null);
  const [primaryName, setPrimaryName] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<{ text: string; stats: string } | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<string>("");
  const fileB64 = useRef<string | null>(null);
  const fileObj = useRef<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const [llmProvider, setLlmProvider] = useState("detecting…");
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatHistory, setChatHistory] = useState<{ role: string; content: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const chatBoxRef = useRef<HTMLDivElement | null>(null);

  const [history, setHistory] = useState<HistoryItem[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [modalDoc, setModalDoc] = useState<Doctor | null>(null);

  const [toast, setToast] = useState<{ msg: string; key: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast({ msg, key: Date.now() });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const fetchCarePlan = useCallback(async (slug: string): Promise<CarePlan> => {
    const cached = getPlanCache(slug);
    if (cached) return cached;
    try {
      const r = await fetch(apiUrl("/api/diseases/" + slug + "/care-plan"));
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const p = (j.carePlan || j) as CarePlan;
      setPlanCache(slug, p);
      return p;
    } catch {
      return mockCarePlan(slug);
    }
  }, []);

  const loadDiseasePlan = useCallback(
    async (slug: string, name: string) => {
      showToast("Loading care plan for " + name + "…");
      const p = await fetchCarePlan(slug);
      setPlan(p);
      setPage("report");
      setTextPreview(null);
      setHits(null);
      setPrimarySlug(null);
      setPrimaryName(name);
    },
    [fetchCarePlan, showToast]
  );

  const onFile = useCallback((file: File | undefined) => {
    if (!file) return;
    fileObj.current = file;
    setFileName(file.name);
    setFileSize((file.size / 1024).toFixed(0) + " KB");
    const reader = new FileReader();
    reader.onload = () => {
      fileB64.current = String(reader.result).split(",")[1];
    };
    reader.readAsDataURL(file);
  }, []);

  const analyzeReport = useCallback(async () => {
    if (!fileB64.current) return;
    setAnalyzing(true);
    setHits([]);
    try {
      const res = await fetch(apiUrl("/api/report/analyze"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pdfBase64: fileB64.current, pdfFilename: fileObj.current?.name }),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = (await res.json()) as ReportResult;
      applyReportResult(data);
    } catch {
      applyReportResult(mockReportResult());
      showToast("Backend not running — showing demo data");
    } finally {
      setAnalyzing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToast]);

  const applyReportResult = useCallback((data: ReportResult) => {
    if (data.extracted?.textPreview) {
      setTextPreview({
        text: data.extracted.textPreview,
        stats:
          "Characters: " +
          (data.extracted.charCount || 0).toLocaleString() +
          (data.extracted.pages ? " — Pages: " + data.extracted.pages : ""),
      });
    }
    setHits(data.detectedDiseases || []);
    setPrimarySlug(data.primaryDisease?.slug || null);
    setPrimaryName(null);
    if (data.carePlan) setPlan(data.carePlan);
  }, []);

  const detectLLMProvider = useCallback(async () => {
    try {
      const r = await fetch(apiUrl("/api/healer/status"));
      if (r.ok) {
        const d = await r.json();
        setLlmProvider(d.llmProvider || "unknown");
      } else {
        setLlmProvider("not detected");
      }
    } catch {
      setLlmProvider("not detected");
    }
  }, []);

  const sendChat = useCallback(async () => {
    const msg = chatInput.trim();
    if (!msg) return;
    setChatInput("");
    setChat((c) => [...c, { role: "user", text: msg, sources: [] }]);
    const nextHistory = [...chatHistory, { role: "user", content: msg }];
    setChatHistory(nextHistory);
    setThinking(true);
    try {
      const res = await fetch(apiUrl("/api/chat/patient"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, history: nextHistory.slice(-6) }),
      });
      const data = await res.json();
      const text = data.patientText || data.error || "Sorry, no response received.";
      const sources: string[] = data.sourcesUsed || [];
      setChatHistory((h) => [...h, { role: "assistant", content: text }]);
      setChat((c) => [...c, { role: "ai", text, sources }]);
    } catch {
      setChat((c) => [...c, { role: "ai", text: "Backend is not running. Start the server with `npm run dev` to enable AI chat.", sources: [] }]);
    } finally {
      setThinking(false);
    }
  }, [chatInput, chatHistory]);

  const loadHistory = useCallback(async () => {
    setHistory(null);
    setHistoryError(null);
    try {
      const r = await fetch(apiUrl("/api/answers?limit=30"));
      if (!r.ok) throw new Error();
      const d = await r.json();
      const items: HistoryItem[] = d.answers || d || [];
      setHistory(items);
    } catch {
      setHistoryError("Could not load history — backend not running.");
    }
  }, []);

  useEffect(() => {
    detectLLMProvider();
  }, [detectLLMProvider]);

  useEffect(() => {
    if (chatBoxRef.current) chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
  }, [chat, thinking]);

  const goto = useCallback(
    (name: PageName) => {
      setPage(name);
      if (name === "history") loadHistory();
    },
    [loadHistory]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalDoc(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const m = PAGE_META[page];
  const navItem = (name: PageName, label: string, badge?: string) => (
    <button className={`nav-item${page === name ? " active" : ""}`} onClick={() => goto(name)} data-tour={`hub-${name}`}>
      <SectionArt section={HUB_ART[name]} size={22} /> {label}
      {badge && <span className="nav-badge">{badge}</span>}
    </button>
  );
  const tabBtn = (name: PageName, label: string) => (
    <button className={`tab-btn${page === name ? " active" : ""}`} onClick={() => goto(name)}>
      {label}
    </button>
  );

  return (
    <div className="hub-standalone-root">
      <div className="shell">
        <aside className="sidebar">
          <div className="sidebar-head">
            <div className="brand">
              <div className="brand-mark">🌿</div>
              <div>
                <div className="brand-name">Agents Assemble</div>
                <div className="brand-tag">Medical Intelligence</div>
              </div>
            </div>
          </div>
          <nav>
            <div className="nav-section">
              <div className="nav-section-label">Navigation</div>
              {navItem("diseases", "Disease Hub", "20")}
              {navItem("chat", "Patient Chat")}
              {navItem("report", "Report Analyzer")}
              {navItem("history", "History")}
              {navItem("about", "About & Sources")}
            </div>
            <div className="nav-section">
              <div className="nav-section-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <SectionArt section="imaging" size={16} /> Imaging
              </div>
              {["Brain tumor (MRI)", "Pneumonia (X-ray)", "Tuberculosis (X-ray)", "COVID-19 (X-ray)", "Skin lesion", "Diabetic retinopathy", "Glaucoma", "Cataract"].map((l) => (
                <button className="nav-item" key={l} onClick={() => goto("diseases")}>
                  <span className="dot" />
                  {l}
                </button>
              ))}
            </div>
            <div className="nav-section">
              <div className="nav-section-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <SectionArt section="clinical" size={16} /> Clinical
              </div>
              {["Diabetes risk", "Heart disease risk", "Kidney disease"].map((l) => (
                <button className="nav-item" key={l} onClick={() => goto("diseases")}>
                  <span className="dot" />
                  {l}
                </button>
              ))}
            </div>
          </nav>
          <div className="sidebar-footer">
            <div className="status-pill">
              <span className="status-dot" />
              MCP Tester Active
            </div>
          </div>
        </aside>

        <main className="main">
          <header className="topbar">
            <div className="topbar-left">
              <SectionArt section={HUB_ART[page]} size={42} bob />
              <div>
                <div className="topbar-title">{m.title}</div>
                <div className="topbar-sub">{m.sub}</div>
              </div>
            </div>
            <div className="topbar-right">
              <div className="tab-nav">
                {tabBtn("diseases", "Diseases")}
                {tabBtn("chat", "Patient Chat")}
                {tabBtn("report", "Report Analyzer")}
                {tabBtn("history", "History")}
                {tabBtn("about", "About")}
              </div>
            </div>
          </header>

          <div className="content">
            {/* DISEASES */}
            <div className={`page${page === "diseases" ? " active" : ""}`}>
              <div className="section-head">
                <div>
                  <div className="section-title">Disease Hub</div>
                  <div className="section-sub">Explore all supported detection models. Imaging uses image input; clinical uses form fields.</div>
                </div>
                <div className="source-badge sage">📡 Source: Backend /api/diseases</div>
              </div>
              <div className="card-row-3">
                <div className="stat-card"><div className="stat-val">20</div><div className="stat-label">Supported diseases</div><div className="stat-change">↑ 8 imaging · 12 clinical</div></div>
                <div className="stat-card"><div className="stat-val">15+</div><div className="stat-label">Risk models active</div><div className="stat-change">Logistic · Framingham · eGFR</div></div>
                <div className="stat-card"><div className="stat-val">Daily</div><div className="stat-label">Care plan refresh</div><div className="stat-change">Date-seeded deterministic RNG</div></div>
              </div>
              <div className="disease-grid">
                {DISEASE_DATA.map((d) => (
                  <div className="disease-card" key={d.slug} onClick={() => loadDiseasePlan(d.slug, d.name)}>
                    <span className="disease-icon">{d.icon}</span>
                    <div className="disease-name">{d.name}</div>
                    <div className="disease-cat">{d.cat}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* CHAT */}
            <div className={`page${page === "chat" ? " active" : ""}`}>
              <div className="section-head">
                <div>
                  <div className="section-title">Patient Chat</div>
                  <div className="section-sub">Ask any health question in plain language. Answers are grounded in Wikipedia medical articles via RAG.</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                  <span className="source-badge">📖 Wikipedia RAG</span>
                  <span className="source-badge sage">🤖 LLM: {llmProvider}</span>
                </div>
              </div>
              <div className="card card-pad chat-wrap">
                <div className="chat-msgs" ref={chatBoxRef}>
                  <div className="chat-msg">
                    <div className="msg-avatar ai">🌿</div>
                    <div>
                      <div className="msg-bubble">
                        Hello! I&apos;m your patient education assistant. Ask me anything about a health condition, medication, or symptom — I&apos;ll search trusted medical sources and explain it in plain language.
                      </div>
                      <div className="msg-source">
                        <span className="source-badge">📖 Wikipedia RAG</span>
                        <span className="source-badge warm">Education only · not clinical advice</span>
                      </div>
                    </div>
                  </div>
                  {chat.map((msgItem, i) => (
                    <div className={`chat-msg${msgItem.role === "user" ? " user" : ""}`} key={i}>
                      <div className={`msg-avatar ${msgItem.role === "ai" ? "ai" : "user"}`}>{msgItem.role === "ai" ? "🌿" : "👤"}</div>
                      <div>
                        <div className={`msg-bubble${msgItem.role === "user" ? " user" : ""}`}>
                          {msgItem.text.split("\n").map((line, j) => (
                            <span key={j}>
                              {line}
                              {j < msgItem.text.split("\n").length - 1 && <br />}
                            </span>
                          ))}
                        </div>
                        {msgItem.sources.length > 0 && (
                          <div className="msg-source">
                            {msgItem.sources.map((s, j) => (
                              <span className="source-badge" key={j}>
                                {SOURCE_MAP[s] || s}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {thinking && (
                    <div className="chat-msg">
                      <div className="msg-avatar ai">🌿</div>
                      <div className="msg-bubble" style={{ color: "var(--ink-muted)" }}>
                        <span className="spinner" /> Thinking…
                      </div>
                    </div>
                  )}
                </div>
                <div className="chat-input-row">
                  <textarea
                    className="chat-input"
                    rows={1}
                    placeholder="Ask a health question… e.g. What is HbA1c?"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendChat();
                      }
                    }}
                  />
                  <button className="btn btn-primary" onClick={sendChat}>
                    <span>Send</span>
                  </button>
                </div>
              </div>
            </div>

            {/* REPORT */}
            <div className={`page${page === "report" ? " active" : ""}`}>
              <div className="section-head">
                <div>
                  <div className="section-title">Report Analyzer</div>
                  <div className="section-sub">Upload a PDF health report. We extract text, match disease keywords, and build a synthetic care plan.</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
                  <span className="source-badge">📄 PDF text extraction</span>
                  <span className="source-badge warm">Synthetic · de-identified only</span>
                </div>
              </div>
              <div className="card-row">
                <div>
                  <div className="label" style={{ marginBottom: 10 }}>PDF Input</div>
                  <label className={`upload-zone${fileName ? " has-file" : ""}`} style={{ display: "block" }}>
                    <input type="file" accept=".pdf" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} />
                    <span className="upload-icon">🌿</span>
                    <div className="upload-text">{fileName || "Select report PDF"}</div>
                    <div className="upload-hint">{fileName ? fileSize : "De-identified / synthetic reports only · No PHI"}</div>
                  </label>
                  {fileName && (
                    <div style={{ marginTop: 10, fontSize: "12.5px", color: "var(--ink-muted)" }}>✓ {fileName} ready to analyze</div>
                  )}
                  <button className="btn btn-primary" style={{ marginTop: 14, width: "100%" }} disabled={!fileName || analyzing} onClick={analyzeReport}>
                    {analyzing && <span className="spinner" />}
                    <span>Analyze report</span>
                  </button>
                </div>
                <div>
                  <div className="label" style={{ marginBottom: 10 }}>
                    Detected Diseases <span className="source-badge" style={{ marginLeft: 8, verticalAlign: "middle" }}>Keyword matching · local</span>
                  </div>
                  <div className="hit-list">
                    {analyzing ? (
                      <div style={{ color: "var(--ink-muted)", fontSize: 13, padding: "12px 0" }}>
                        <span className="spinner" /> Analyzing…
                      </div>
                    ) : hits === null ? (
                      <div style={{ color: "var(--ink-muted)", fontSize: 13, padding: "16px 0" }}>Upload and analyze a report to see results.</div>
                    ) : primaryName && hits.length === 0 ? (
                      <div className="hit-item primary">
                        <div className="hit-score">100%</div>
                        <div>
                          <div className="hit-name">{primaryName}</div>
                          <div className="hit-evidence">Loaded from disease hub</div>
                        </div>
                      </div>
                    ) : hits.length === 0 ? (
                      <div style={{ color: "var(--ink-muted)", fontSize: 13 }}>No diseases detected.</div>
                    ) : (
                      hits.map((h, i) => (
                        <div className={`hit-item${h.slug === primarySlug ? " primary" : ""}`} key={i}>
                          <div>
                            <div className="progress-bar">
                              <div className="progress-fill" style={{ width: Math.round(h.score * 100) + "%" }} />
                            </div>
                          </div>
                          <div className="hit-score">{Math.round(h.score * 100)}%</div>
                          <div>
                            <div className="hit-name">
                              {h.name} {h.slug === primarySlug ? "★" : ""}
                            </div>
                            <div className="hit-evidence">{(h.evidence || []).join(", ")}</div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {textPreview && (
                <div style={{ marginBottom: 24 }}>
                  <div className="label" style={{ marginBottom: 8 }}>Extracted Text Preview</div>
                  <div style={{ background: "var(--sand)", border: "1px solid var(--border)", borderRadius: "var(--r-sm)", padding: "14px 16px", fontSize: 12, fontFamily: "monospace", color: "var(--ink-muted)", maxHeight: 160, overflowY: "auto", lineHeight: 1.6 }}>
                    {textPreview.text}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 5 }}>{textPreview.stats}</div>
                </div>
              )}

              {plan && <CarePlanView plan={plan} onOpenDoc={(d) => setModalDoc(d)} />}
            </div>

            {/* HISTORY */}
            <div className={`page${page === "history" ? " active" : ""}`}>
              <div className="section-head">
                <div>
                  <div className="section-title">Answer History</div>
                  <div className="section-sub">Past Q&amp;A sessions stored in Postgres. Persisted across sessions.</div>
                </div>
                <span className="source-badge sage">🗄 Source: Postgres · /api/answers</span>
              </div>
              <div>
                {historyError ? (
                  <div style={{ color: "var(--ink-muted)", fontSize: 13, padding: "20px 0" }}>{historyError}</div>
                ) : history === null ? (
                  <div style={{ color: "var(--ink-muted)", fontSize: 13 }}>
                    <span className="spinner" /> Loading from Postgres…
                  </div>
                ) : history.length === 0 ? (
                  <div style={{ color: "var(--ink-muted)", fontSize: 13, padding: "20px 0" }}>No history yet. Ask a question in Patient Chat.</div>
                ) : (
                  history.map((a, i) => {
                    const ans = a.answerText || a.answer || "";
                    return (
                      <div className="history-item" key={i}>
                        <div className="hist-q">{a.questionText || a.question || "—"}</div>
                        <div className="hist-a">{ans.slice(0, 220)}{ans.length > 220 ? "…" : ""}</div>
                        <div className="hist-meta">
                          <span className="source-badge">{a.source || a.answerSource || "rag"}</span>
                          <span className="source-badge warm">{new Date(a.createdAt || a.created_at || Date.now()).toLocaleString()}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* ABOUT */}
            <div className={`page${page === "about" ? " active" : ""}`}>
              <AboutPage />
            </div>
          </div>
        </main>
      </div>

      {/* Doctor modal */}
      <div className={`modal-overlay${modalDoc ? " open" : ""}`} onClick={(e) => e.target === e.currentTarget && setModalDoc(null)}>
        <div className="modal">
          {modalDoc && (
            <>
              <div className="modal-head">
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div className="doc-avatar" style={{ width: 48, height: 48, fontSize: 22 }}>👨‍⚕️</div>
                  <div>
                    <div style={{ fontFamily: "'Lora',serif", fontSize: 18, fontWeight: 600, color: "var(--ink)" }}>{modalDoc.name}</div>
                    <div style={{ fontSize: 13, color: "var(--mist-dark)", marginTop: 2 }}>{modalDoc.specialty}</div>
                    <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 2 }}>
                      {modalDoc.hospital.name} · {modalDoc.hospital.city}
                    </div>
                  </div>
                </div>
                <button className="modal-close" onClick={() => setModalDoc(null)}>×</button>
              </div>
              <div className="modal-body">
                <div className="label" style={{ marginBottom: 8 }}>About</div>
                <div style={{ fontSize: "13.5px", color: "var(--ink-muted)", lineHeight: 1.6, background: "var(--sage-light)", borderRadius: "var(--r-sm)", padding: "12px 14px", marginBottom: 20 }}>
                  {modalDoc.bio}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 20 }}>
                  <div className="hs-cell"><div className="hs-num">{modalDoc.yearsOfExperience}</div><div className="hs-lbl">Years experience</div></div>
                  <div className="hs-cell"><div className="hs-num">{modalDoc.medications.length}</div><div className="hs-lbl">Medications</div></div>
                  <div className="hs-cell"><div className="hs-num">{modalDoc.hospital.city}</div><div className="hs-lbl">Location</div></div>
                </div>
                <div className="label" style={{ marginBottom: 8 }}>
                  Suggested Medications <span className="source-badge warm" style={{ marginLeft: 6, verticalAlign: "middle" }}>Illustrative only · not clinical advice</span>
                </div>
                <table className="med-table">
                  <thead>
                    <tr><th>#</th><th>Medication</th><th>Dose · Schedule</th><th>Rationale</th></tr>
                  </thead>
                  <tbody>
                    {modalDoc.medications.map((med, i) => (
                      <tr key={i}>
                        <td style={{ color: "var(--ink-muted)" }}>{i + 1}</td>
                        <td>
                          <div className="med-name">{med.name}</div>
                          {med.cautions.length > 0 && <div className="med-caution">⚠ {med.cautions.join(", ")}</div>}
                        </td>
                        <td style={{ color: "var(--ink-light)" }}>{med.dose} · {med.schedule}</td>
                        <td style={{ color: "var(--ink-muted)" }}>{med.rationale}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="disclaimer" style={{ marginTop: 16 }}>All details are SYNTHETIC. Medication doses are illustrative only and are NOT clinical recommendations.</div>
              </div>
            </>
          )}
        </div>
      </div>

      <div className={`toast${toast ? " show" : ""}`} key={toast?.key}>
        {toast?.msg}
      </div>

      <TourLauncher def={DISEASE_TOUR} onNavigate={(k) => goto(k as PageName)} label="Take a tour" auto />
    </div>
  );
}

function CarePlanView({ plan, onOpenDoc }: { plan: CarePlan; onOpenDoc: (d: Doctor) => void }) {
  return (
    <div>
      <div className="flashcard-section">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <div className="label">
            01 — Personal Health Overview <span className="source-badge sage" style={{ marginLeft: 8, verticalAlign: "middle" }}>Backend: /api/diseases/:slug/care-plan</span>
          </div>
        </div>
        <div className="health-summary">
          <div className="hs-disease">{plan.diseaseName}</div>
          <div className="hs-grid">
            <div className="hs-cell"><div className="hs-num">{plan.exercises.length}</div><div className="hs-lbl">Exercises</div></div>
            <div className="hs-cell"><div className="hs-num">{plan.topDoctors.length}</div><div className="hs-lbl">Specialists</div></div>
            <div className="hs-cell"><div className="hs-num">{plan.affirmations.length}</div><div className="hs-lbl">Affirmations</div></div>
            <div className="hs-cell"><div className="hs-num" style={{ color: "var(--sage-dark)", fontSize: 16 }}>✓ Daily</div><div className="hs-lbl">Plan refresh</div></div>
          </div>
        </div>
      </div>

      <div className="flashcard-section">
        <div className="label" style={{ marginBottom: 12 }}>02 — Exercises for the Healing Phase <span className="source-badge sage" style={{ marginLeft: 8, verticalAlign: "middle" }}>Care plan · synthetic</span></div>
        <div className="carousel">
          {plan.exercises.map((ex, i) => (
            <div className="flashcard" key={i}>
              <div className="flashcard-icon">🏃</div>
              <div className="flashcard-title">{ex.name}</div>
              <div className="flashcard-body">{ex.description}</div>
              <div className="flashcard-foot">⏱ {ex.frequency}</div>
              <span className={`intensity ${INTENSITY_CLASS[ex.intensity] || "intensity-low"}`}>{ex.intensity}</span>
              {ex.cautions.length > 0 && <div style={{ fontSize: 11, color: "#c0553a", marginTop: 6 }}>⚠ {ex.cautions[0]}</div>}
            </div>
          ))}
        </div>
      </div>

      <div className="flashcard-section">
        <div className="label" style={{ marginBottom: 12 }}>03 — Top 3 Specialists <span className="source-badge" style={{ marginLeft: 8, verticalAlign: "middle" }}>Synthetic · fictional doctors</span></div>
        <div className="carousel">
          {plan.topDoctors.slice(0, 3).map((doc, i) => (
            <div className="doctor-card" key={i} onClick={() => onOpenDoc(doc)}>
              <div className="doc-avatar">👨‍⚕️</div>
              <div className="doc-name">{doc.name}</div>
              <div className="doc-spec">{doc.specialty}</div>
              <div className="doc-hospital">{doc.hospital.name} · {doc.hospital.city}</div>
              <span className="doc-exp">{doc.yearsOfExperience} yrs experience</span>
              <button className="doc-btn">View full profile →</button>
            </div>
          ))}
        </div>
      </div>

      <div className="flashcard-section">
        <div className="label" style={{ marginBottom: 12 }}>04 — Positive Manifestations <span className="source-badge" style={{ marginLeft: 8, verticalAlign: "middle" }}>Mindfulness · care plan</span></div>
        <div className="carousel">
          {plan.affirmations.map((a, i) => (
            <div className="flashcard" key={i}>
              <div className="flashcard-icon">{AFFY_ICONS[a.theme.toLowerCase()] || "✨"}</div>
              <div className="flashcard-title" style={{ color: "var(--ink-muted)", fontSize: 11, textTransform: "uppercase", letterSpacing: ".07em" }}>{a.theme}</div>
              <div className="flashcard-body" style={{ fontStyle: "italic", fontSize: "13.5px", color: "var(--ink)", lineHeight: 1.6 }}>&quot;{a.statement}&quot;</div>
            </div>
          ))}
        </div>
      </div>

      <div className="disclaimer">
        {plan.disclaimers.map((d, i) => (
          <span key={i}>
            — {d}
            {i < plan.disclaimers.length - 1 && <br />}
          </span>
        ))}
      </div>
    </div>
  );
}

function AboutPage() {
  const sources = [
    { icon: "📖", name: "Wikipedia — Medical Articles", desc: "Patient chat answers are grounded using Wikipedia's medical articles. Articles are fetched, chunked, embedded (Transformers.js or OpenAI), and stored in Postgres for semantic retrieval.", note: "RAG · Refreshed on each new question" },
    { icon: "🧬", name: "Disease Registry", desc: "20 diseases defined in src/diseases/registry.ts. Imaging diseases use deterministic image scoring (no real CNN in demo mode). Clinical diseases use validated scoring rules (Framingham, CKD-EPI, NAFLD score).", note: "Local · src/diseases/registry.ts" },
    { icon: "📄", name: "PDF Report Extraction", desc: "Uploaded PDFs are parsed locally using pdf-parse. Text is matched against disease keyword dictionaries. No PHI leaves the server.", note: "Local · pdf-parse library" },
    { icon: "👨‍⚕️", name: "Synthetic Care Plans", desc: "All doctors, hospitals, medications, and care plans are completely synthetic and fictional. Generated deterministically from a date-seeded RNG so they refresh daily. Defined in src/care/dataPools.ts.", note: "Synthetic · daily refresh" },
    { icon: "🗄", name: "Postgres / Neon", desc: "All Q&A history, RAG embeddings, and healer fix-pattern cache are stored in Postgres (Neon for production). The answer history page reads directly from /api/answers.", note: "Postgres · Neon (free tier prod)" },
    { icon: "🤖", name: "LLM Providers", desc: "Patient chat synthesis uses whichever LLM API key you set: Anthropic Claude, Google Gemini (free), Groq/Llama (free), or OpenAI. The active provider is shown in the chat header.", note: "Anthropic · Gemini · Groq · OpenAI" },
    { icon: "🔧", name: "Auto-Healer (LLM-powered)", desc: "Runtime errors are parsed, sent to an LLM with file context, and a search/replace patch is generated and applied. Fix patterns are cached in Postgres. Source: src/healer/.", note: "LLM · Postgres cache" },
    { icon: "🌐", name: "MCP Tools (FHIR)", desc: "When MCP transport is active, the app exposes FHIR care-gap analysis tools using a synthetic FHIR adapter. Patient data is synthetic; no real EHR connection.", note: "MCP · Synthetic FHIR adapter" },
  ];
  return (
    <>
      <div className="about-hero">
        <h1>Where does the data come from?</h1>
        <p>This platform is a medical education demo. All data sources are clearly labeled throughout the interface so you always know what you&apos;re seeing and why.</p>
      </div>
      <div className="section-title" style={{ marginBottom: 16 }}>Data Sources</div>
      <div className="source-row">
        {sources.map((s, i) => (
          <div className="source-card" key={i}>
            <div className="sc-icon">{s.icon}</div>
            <div className="sc-name">{s.name}</div>
            <div className="sc-desc">{s.desc}</div>
            <span className="sc-note">{s.note}</span>
          </div>
        ))}
      </div>
      <div className="disclaimer" style={{ marginTop: 28 }}>
        <strong>Education-only platform.</strong> All doctors, hospitals, medications, risk scores, and care plans shown are SYNTHETIC and fictional. No content constitutes medical advice. Always consult a qualified clinician for any health concern.
      </div>
    </>
  );
}
