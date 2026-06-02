"use client";

/*
 * Agents Assemble — 20 Disease MCP Tester.
 * Native React port of the legacy agents-assemble-ui.html. Behaviour, copy,
 * and the (synthetic) pipeline simulation are preserved 1:1; only the runtime
 * moves from inline DOM scripting to React state. Styles live in
 * styles/agents-assemble.css scoped under `.agents-root`.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
} from "react";

type ModelKind = "open-source-pretrained" | "self-trained" | "stub";
type Category = "imaging" | "clinical" | "signal";

interface Disease {
  slug: string;
  name: string;
  category: Category;
  modality: Category;
  description: string;
  modelKind: ModelKind;
  icon: string;
}

type PageName = "diseases" | "chat" | "report" | "history" | "about";

const diseases: Disease[] = [
  { slug: "diabetic-retinopathy", name: "Diabetic Retinopathy", category: "imaging", modality: "imaging", description: "Retinal fundus photograph analyzed by CNN for DR grading.", modelKind: "open-source-pretrained", icon: "👁" },
  { slug: "pneumonia", name: "Pneumonia", category: "imaging", modality: "imaging", description: "Chest X-ray binary classifier distinguishing normal vs pneumonia.", modelKind: "open-source-pretrained", icon: "🫁" },
  { slug: "skin-lesion", name: "Skin Lesion", category: "imaging", modality: "imaging", description: "Dermoscopy image classification for melanoma and other lesions.", modelKind: "self-trained", icon: "🔬" },
  { slug: "brain-tumor", name: "Brain Tumor", category: "imaging", modality: "imaging", description: "MRI scan segmentation and tumor type classification.", modelKind: "open-source-pretrained", icon: "🧠" },
  { slug: "breast-cancer", name: "Breast Cancer", category: "imaging", modality: "imaging", description: "Mammography-based malignancy screening model.", modelKind: "self-trained", icon: "🎗" },
  { slug: "colon-cancer", name: "Colon Cancer", category: "imaging", modality: "imaging", description: "Histopathology slide classification for polyp detection.", modelKind: "open-source-pretrained", icon: "🔭" },
  { slug: "glaucoma", name: "Glaucoma", category: "imaging", modality: "imaging", description: "Optic disc analysis from fundus images.", modelKind: "stub", icon: "👀" },
  { slug: "tuberculosis", name: "Tuberculosis", category: "imaging", modality: "imaging", description: "Chest X-ray screening for TB patterns.", modelKind: "self-trained", icon: "🫀" },
  { slug: "diabetes", name: "Diabetes", category: "clinical", modality: "clinical", description: "Glucose, HbA1c, BMI, and insulin biomarker risk model.", modelKind: "self-trained", icon: "💉" },
  { slug: "heart-disease", name: "Heart Disease", category: "clinical", modality: "clinical", description: "Framingham risk score with ECG-derived features.", modelKind: "self-trained", icon: "❤️" },
  { slug: "hypertension", name: "Hypertension", category: "clinical", modality: "clinical", description: "Blood pressure, age, lifestyle factor analysis.", modelKind: "stub", icon: "🩺" },
  { slug: "kidney-disease", name: "Kidney Disease", category: "clinical", modality: "clinical", description: "Creatinine, eGFR, urea nitrogen staging model.", modelKind: "self-trained", icon: "🧪" },
  { slug: "liver-cirrhosis", name: "Liver Cirrhosis", category: "clinical", modality: "clinical", description: "Liver enzyme panels and Child-Pugh scoring.", modelKind: "stub", icon: "🔬" },
  { slug: "anemia", name: "Anemia", category: "clinical", modality: "clinical", description: "CBC, ferritin, B12, folate deficiency classifier.", modelKind: "self-trained", icon: "🩸" },
  { slug: "arrhythmia", name: "Arrhythmia", category: "signal", modality: "signal", description: "12-lead ECG waveform anomaly detection via 1D-CNN.", modelKind: "open-source-pretrained", icon: "📈" },
  { slug: "sleep-apnea", name: "Sleep Apnea", category: "signal", modality: "signal", description: "SpO₂ time-series analysis for apnea-hypopnea index.", modelKind: "stub", icon: "😴" },
  { slug: "parkinsons", name: "Parkinson's", category: "clinical", modality: "clinical", description: "Gait signal and voice tremor feature analysis.", modelKind: "stub", icon: "🤲" },
  { slug: "alzheimers", name: "Alzheimer's", category: "imaging", modality: "imaging", description: "PET and MRI volumetric biomarker analysis.", modelKind: "open-source-pretrained", icon: "🧩" },
  { slug: "covid", name: "COVID-19", category: "imaging", modality: "imaging", description: "CT scan ground-glass opacity pattern recognition.", modelKind: "self-trained", icon: "🦠" },
  { slug: "osteoporosis", name: "Osteoporosis", category: "clinical", modality: "clinical", description: "DEXA scan T-score + clinical risk factor model.", modelKind: "stub", icon: "🦴" },
];

const badgeMap: Record<ModelKind, string> = {
  "open-source-pretrained": "open-source",
  "self-trained": "self-trained",
  stub: "stub",
};
const badgeLabel: Record<ModelKind, string> = {
  "open-source-pretrained": "Open Source",
  "self-trained": "Self-Trained",
  stub: "Stub",
};

const syntheticResults = {
  classes: ["Positive — High Risk", "Positive — Moderate Risk", "Negative — Low Risk", "Borderline — Needs Review"],
  rationales: [
    "Signal features strongly suggest pathological findings consistent with the disease pattern.",
    "Moderate biomarker elevation with confounding factors; clinical follow-up recommended.",
    "No significant abnormality detected; within normal reference ranges.",
    "Borderline result requiring additional workup to confirm or exclude diagnosis.",
  ],
  resolutionSteps: [
    ["Refer to specialist immediately", "Order confirmatory tests", "Initiate monitoring protocol", "Document in EHR"],
    ["Schedule follow-up in 2 weeks", "Lifestyle modification counseling", "Repeat labs in 30 days"],
    ["Annual screening recommended", "Maintain healthy lifestyle", "No immediate intervention required"],
  ],
  immediateActions: ["Notify attending physician", "Ensure patient is informed", "Order follow-up labs"],
  followUp: ["Re-assess in 2 weeks", "Patient education session", "Dietary consultation referral"],
};

const chatResponses = [
  "Based on medical literature, this condition is characterized by elevated biomarkers that signal systemic involvement. Early detection significantly improves outcomes. Please consult a healthcare professional for personalized advice.",
  "This is a common concern. The condition you're asking about typically presents with these key signs. Management usually involves lifestyle modification and, in some cases, medication under medical supervision.",
  "Great question. The disease mechanism involves complex interactions between biological systems. I can provide general information — for diagnosis and treatment, always consult a qualified physician.",
  "The research suggests that risk factors include genetic predisposition, environmental exposure, and lifestyle choices. Regular screening is the most effective preventive measure available.",
];

interface HistoryEntry {
  disease: string;
  result: string;
  confidence: string;
  risk: string;
  time: string;
}

interface PipelineResult {
  cls: string;
  confidence: number;
  risk: "high" | "medium" | "low";
  rationale: string;
  steps: string[];
}

interface ChatMessage {
  role: "user" | "assistant";
  text?: string;
  src?: string;
  thinking?: boolean;
  sources?: boolean;
  intro?: boolean;
}

interface ReportHit {
  name: string;
  score: number;
  evidence: string[];
}

function Starfield() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext("2d");
    if (!ctx) return;
    let stars: { x: number; y: number; r: number; o: number }[] = [];
    let raf = 0;
    const init = () => {
      cvs.width = window.innerWidth;
      cvs.height = window.innerHeight;
      stars = Array.from({ length: 160 }, () => ({
        x: Math.random() * cvs.width,
        y: Math.random() * cvs.height,
        r: Math.random() * 1.2 + 0.2,
        o: Math.random() * 0.5 + 0.1,
      }));
    };
    const draw = () => {
      ctx.clearRect(0, 0, cvs.width, cvs.height);
      stars.forEach((s) => {
        s.o += (Math.random() - 0.5) * 0.02;
        s.o = Math.max(0.05, Math.min(0.6, s.o));
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(180,200,255,${s.o})`;
        ctx.fill();
      });
      raf = requestAnimationFrame(draw);
    };
    init();
    draw();
    window.addEventListener("resize", init);
    return () => {
      window.removeEventListener("resize", init);
      cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <div className="starfield" aria-hidden>
      <canvas ref={canvasRef} />
    </div>
  );
}

export default function AgentsAssemble() {
  const [page, setPage] = useState<PageName>("diseases");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Record<Category, string>>({ imaging: "all", clinical: "all", signal: "all" });

  const [detail, setDetail] = useState<Disease | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PipelineResult | null>(null);
  const [confWidth, setConfWidth] = useState(0);
  const [carePlanOpen, setCarePlanOpen] = useState(false);
  const [detailFileName, setDetailFileName] = useState<string | null>(null);

  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      src: "🏥 Agents Assemble — Patient Chat",
      intro: true,
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [pdfName, setPdfName] = useState<string | null>(null);
  const [lang, setLang] = useState("English");
  const chatMessagesRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const chatPdfRef = useRef<HTMLInputElement>(null);

  const [reportText, setReportText] = useState("");
  const [reportFileName, setReportFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportHits, setReportHits] = useState<ReportHit[] | null>(null);
  const reportFileRef = useRef<HTMLInputElement>(null);

  const navigate = useCallback((p: PageName) => {
    setPage(p);
    return false;
  }, []);

  const openDetail = useCallback((d: Disease) => {
    setDetail(d);
    setRunning(false);
    setResult(null);
    setConfWidth(0);
    setCarePlanOpen(false);
    setDetailFileName(null);
  }, []);

  const closeDetail = useCallback(() => setDetail(null), []);

  const runPipeline = useCallback((name: string) => {
    setRunning(true);
    setResult(null);
    setConfWidth(0);
    setCarePlanOpen(false);
    window.setTimeout(() => {
      const riskIdx = Math.floor(Math.random() * 3);
      const risks: ("high" | "medium" | "low")[] = ["high", "medium", "low"];
      const risk = risks[riskIdx];
      const classIdx = riskIdx;
      const confidence = 0.55 + Math.random() * 0.42;
      const res: PipelineResult = {
        cls: syntheticResults.classes[classIdx],
        confidence,
        risk,
        rationale: syntheticResults.rationales[classIdx],
        steps: syntheticResults.resolutionSteps[riskIdx],
      };
      setResult(res);
      setRunning(false);
      window.setTimeout(() => setConfWidth(confidence * 100), 50);
      setHistory((prev) => [
        { disease: name, result: res.cls, confidence: (confidence * 100).toFixed(1) + "%", risk, time: new Date().toLocaleTimeString() },
        ...prev,
      ]);
    }, 1600);
  }, []);

  const sendChat = useCallback(() => {
    const msg = chatInput.trim();
    if (!msg) return;
    setMessages((prev) => [...prev, { role: "user", text: msg }, { role: "assistant", src: "🏥 Agents Assemble", thinking: true }]);
    setChatInput("");
    if (chatInputRef.current) chatInputRef.current.style.height = "";
    window.setTimeout(() => {
      const reply = chatResponses[Math.floor(Math.random() * chatResponses.length)];
      setMessages((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i].thinking) {
            next[i] = { role: "assistant", src: "🏥 Agents Assemble", text: reply, sources: true };
            break;
          }
        }
        return next;
      });
    }, 1200 + Math.random() * 600);
  }, [chatInput]);

  useEffect(() => {
    const el = chatMessagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const chatKey = useCallback(
    (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendChat();
      }
    },
    [sendChat]
  );

  const autoResize = useCallback((ta: HTMLTextAreaElement) => {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 120) + "px";
  }, []);

  const analyzeReport = useCallback(() => {
    setReportLoading(true);
    setReportHits(null);
    window.setTimeout(() => {
      setReportLoading(false);
      setReportHits([
        { name: "Diabetes", score: 0.87, evidence: ["elevated glucose", "HbA1c 8.2%"] },
        { name: "Hypertension", score: 0.72, evidence: ["BP 145/92", "family history"] },
        { name: "Kidney Disease", score: 0.44, evidence: ["creatinine borderline"] },
      ]);
    }, 1800);
  }, []);

  const clearReport = useCallback(() => {
    setReportText("");
    setReportHits(null);
    setReportFileName(null);
  }, []);

  const filteredCards = useCallback(
    (cat: Category) => {
      const query = search.toLowerCase();
      const kind = filters[cat];
      return diseases
        .filter((d) => d.category === cat)
        .filter((d) => d.name.toLowerCase().includes(query))
        .filter((d) => kind === "all" || d.modelKind === kind);
    },
    [search, filters]
  );

  const sidebarImaging = useMemo(
    () => [
      { name: "Diabetic Retinopathy", slug: "diabetic-retinopathy" },
      { name: "Pneumonia", slug: "pneumonia" },
      { name: "Skin Lesion", slug: "skin-lesion" },
      { name: "Brain Tumor", slug: "brain-tumor" },
    ],
    []
  );
  const sidebarClinical = useMemo(
    () => [
      { name: "Diabetes", slug: "diabetes" },
      { name: "Heart Disease", slug: "heart-disease" },
      { name: "Hypertension", slug: "hypertension" },
    ],
    []
  );
  const sidebarSignal = useMemo(
    () => [
      { name: "Arrhythmia", slug: "arrhythmia" },
      { name: "Sleep Apnea", slug: "sleep-apnea" },
    ],
    []
  );

  const findDisease = (slug: string) => diseases.find((d) => d.slug === slug);

  const navItem = (p: PageName, label: string, icon: ReactElement) => (
    <a
      className={`nav-item${page === p ? " active" : ""}`}
      onClick={(e) => {
        e.preventDefault();
        navigate(p);
      }}
      href="#"
    >
      {icon}
      {label}
    </a>
  );

  return (
    <div className="agents-root">
      <Starfield />
      <div className="app">
        <header className="topbar">
          <a
            className="brand"
            href="#"
            onClick={(e) => {
              e.preventDefault();
              navigate("diseases");
            }}
          >
            <div className="brand-icon">⚕</div>
            Agents Assemble
            <sup>MCP</sup>
          </a>
          <div className="topbar-divider" />
          <nav className="nav">
            {navItem(
              "diseases",
              "Diseases",
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <circle cx="12" cy="12" r="3" />
                <path d="M3 9h3M18 9h3M3 15h3M18 15h3M9 3v3M9 18v3M15 3v3M15 18v3" />
              </svg>
            )}
            {navItem(
              "chat",
              "Patient Chat",
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            )}
            {navItem(
              "report",
              "Report Analyzer",
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
                <polyline points="10 9 9 9 8 9" />
              </svg>
            )}
            {navItem(
              "history",
              "History",
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            )}
            {navItem(
              "about",
              "About",
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            )}
          </nav>
          <div className="topbar-actions">
            <div className="badge-live">MCP Tester Active</div>
          </div>
        </header>

        <div className="layout">
          <aside className="sidebar">
            <div className="sidebar-section-title">Navigation</div>
            <a
              className={`sidebar-item${page === "diseases" ? " active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("diseases");
              }}
              href="#"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width="16" height="16">
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              </svg>
              Disease Hub
              <span className="count">20</span>
            </a>
            <a
              className={`sidebar-item${page === "chat" ? " active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("chat");
              }}
              href="#"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width="16" height="16">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              Patient Chat
            </a>
            <a
              className={`sidebar-item${page === "report" ? " active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("report");
              }}
              href="#"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width="16" height="16">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              </svg>
              Report Analyzer
            </a>
            <a
              className={`sidebar-item${page === "history" ? " active" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                navigate("history");
              }}
              href="#"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width="16" height="16">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              History
            </a>

            <div className="sidebar-section-title">Imaging</div>
            {sidebarImaging.map((s) => (
              <button key={s.slug} className="sidebar-disease" onClick={() => openDetail(findDisease(s.slug)!)}>
                <span className="dot" style={{ background: "#5b8dff" }} />
                {s.name}
              </button>
            ))}

            <div className="sidebar-section-title">Clinical</div>
            {sidebarClinical.map((s) => (
              <button key={s.slug} className="sidebar-disease" onClick={() => openDetail(findDisease(s.slug)!)}>
                <span className="dot" style={{ background: "#f5c76e" }} />
                {s.name}
              </button>
            ))}

            <div className="sidebar-section-title">Signal</div>
            {sidebarSignal.map((s) => (
              <button key={s.slug} className="sidebar-disease" onClick={() => openDetail(findDisease(s.slug)!)}>
                <span className="dot" style={{ background: "#3ddba0" }} />
                {s.name}
              </button>
            ))}
          </aside>

          <main>
            {/* DISEASES */}
            <div className={`page${page === "diseases" ? " active" : ""}`}>
              <div className="hero">
                <div className="hero-eyebrow">Healthcare AI Platform</div>
                <h1>
                  20 Disease Detection <em>Pipelines</em>
                </h1>
                <p className="hero-sub">
                  Each disease is exposed as an MCP tool and REST endpoint. Detection → Resolution → Solution — synthetic data only, no real PHI.
                </p>
                <div className="hero-meta">
                  <div className="hero-stat">
                    <span className="hero-stat-num">20</span>
                    <span className="hero-stat-label">diseases</span>
                  </div>
                  <div className="hero-stat">
                    <span className="hero-stat-num">3</span>
                    <span className="hero-stat-label">modalities</span>
                  </div>
                  <div className="hero-stat">
                    <span className="hero-stat-num">∞</span>
                    <span className="hero-stat-label">synthetic samples</span>
                  </div>
                  <div className="hero-pipeline">
                    <div className="pipeline-step detect">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                      </svg>
                      Detection
                    </div>
                    <div className="pipeline-step resolve">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                      </svg>
                      Resolution
                    </div>
                    <div className="pipeline-step solve">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                        <path d="M9 12l2 2 4-4" />
                        <path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9 9 4.03 9 9z" />
                      </svg>
                      Solution
                    </div>
                  </div>
                </div>
              </div>

              <div className="stats-row">
                <div className="stat-cell">
                  <div className="stat-val">12</div>
                  <div className="stat-lbl">Imaging models</div>
                  <div className="stat-trend up">↑ CNN-based</div>
                </div>
                <div className="stat-cell">
                  <div className="stat-val">6</div>
                  <div className="stat-lbl">Clinical / tabular</div>
                  <div className="stat-trend neutral">biomarker inputs</div>
                </div>
                <div className="stat-cell">
                  <div className="stat-val">2</div>
                  <div className="stat-lbl">Signal-based</div>
                  <div className="stat-trend neutral">ECG / SpO₂</div>
                </div>
                <div className="stat-cell">
                  <div className="stat-val">3</div>
                  <div className="stat-lbl">Pipeline stages</div>
                  <div className="stat-trend up">↑ detect→resolve→solve</div>
                </div>
              </div>

              <div className="search-wrap" style={{ paddingTop: 20 }}>
                <div className="search-input-wrap">
                  <span className="search-icon">🔍</span>
                  <input
                    className="search-input"
                    type="text"
                    placeholder="Search diseases…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>

              <div className="section-header">
                <div className="section-title-group">
                  <div className="section-title">Imaging-based</div>
                  <span className="section-pill imaging">CNN / Vision</span>
                </div>
                <div className="filter-row">
                  {[
                    { kind: "all", label: "All" },
                    { kind: "open-source-pretrained", label: "Open source" },
                    { kind: "self-trained", label: "Self-trained" },
                  ].map((f) => (
                    <button
                      key={f.kind}
                      className={`filter-btn${filters.imaging === f.kind ? " active" : ""}`}
                      onClick={() => setFilters((prev) => ({ ...prev, imaging: f.kind }))}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="disease-grid">
                {filteredCards("imaging").map((d) => (
                  <DiseaseCard key={d.slug} d={d} onClick={() => openDetail(d)} />
                ))}
              </div>

              <div className="section-header">
                <div className="section-title-group">
                  <div className="section-title">Clinical / Tabular</div>
                  <span className="section-pill clinical">Biomarkers</span>
                </div>
              </div>
              <div className="disease-grid">
                {filteredCards("clinical").map((d) => (
                  <DiseaseCard key={d.slug} d={d} onClick={() => openDetail(d)} />
                ))}
              </div>

              <div className="section-header">
                <div className="section-title-group">
                  <div className="section-title">Signal-based</div>
                  <span className="section-pill signal">ECG / SpO₂</span>
                </div>
              </div>
              <div className="disease-grid">
                {filteredCards("signal").map((d) => (
                  <DiseaseCard key={d.slug} d={d} onClick={() => openDetail(d)} />
                ))}
              </div>
            </div>

            {/* CHAT */}
            <div className={`page chat-layout${page === "chat" ? " active" : ""}`}>
              <div className="chat-messages" ref={chatMessagesRef}>
                {messages.map((m, i) => (
                  <div key={i} className={`chat-bubble ${m.role}`}>
                    {m.src ? <div className="bubble-src">{m.src}</div> : null}
                    {m.intro ? (
                      <>
                        Ask me anything in simple terms about a symptom, disease, or condition. You can also upload a PDF report. I'll explain it clearly. <em>Not medical advice.</em>
                      </>
                    ) : m.thinking ? (
                      <div className="spinner" />
                    ) : (
                      <>
                        {m.text}
                        {m.sources ? (
                          <p style={{ fontSize: 11, color: "var(--faint)", marginTop: 10 }}>Sources: synthetic-notes-v2 · Not medical advice.</p>
                        ) : null}
                      </>
                    )}
                  </div>
                ))}
              </div>
              <div className="chat-footer">
                <div style={{ display: "flex", gap: 12, marginBottom: 10, flexWrap: "wrap" }}>
                  <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                    Language:
                    <select
                      value={lang}
                      onChange={(e) => setLang(e.target.value)}
                      style={{ background: "var(--mid)", border: "1px solid var(--border)", color: "var(--text)", padding: "4px 10px", borderRadius: 8, fontSize: 12, fontFamily: "var(--font-body)" }}
                    >
                      <option>English</option>
                      <option>Hindi</option>
                      <option>Tamil</option>
                      <option>Telugu</option>
                      <option>Bengali</option>
                      <option>Spanish</option>
                      <option>French</option>
                      <option>Arabic</option>
                    </select>
                  </label>
                  <label style={{ fontSize: 12, color: "var(--muted)", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                    <input
                      ref={chatPdfRef}
                      type="file"
                      accept="application/pdf,.pdf"
                      style={{ display: "none" }}
                      onChange={(e) => setPdfName(e.target.files?.[0]?.name ?? null)}
                    />
                    <span
                      onClick={() => chatPdfRef.current?.click()}
                      style={{ cursor: "pointer", padding: "4px 10px", border: "1px solid var(--border)", borderRadius: 8, transition: "all 0.15s" }}
                    >
                      {pdfName ? `📎 ${pdfName}` : "📎 Attach PDF"}
                    </span>
                  </label>
                </div>
                <div className="chat-input-wrap">
                  <textarea
                    ref={chatInputRef}
                    className="chat-textarea"
                    rows={1}
                    placeholder="Ask in your own words, e.g. 'What is high blood pressure?'"
                    value={chatInput}
                    onChange={(e) => {
                      setChatInput(e.target.value);
                      autoResize(e.target);
                    }}
                    onKeyDown={chatKey}
                  />
                  <button className="chat-send" onClick={sendChat}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} width="16" height="16">
                      <line x1="22" y1="2" x2="11" y2="13" />
                      <polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                  </button>
                </div>
                <p style={{ fontSize: 11, color: "var(--faint)", marginTop: 8 }}>Uses RAG over Wikipedia-style disease notes. Not medical advice.</p>
              </div>
            </div>

            {/* REPORT */}
            <div className={`page${page === "report" ? " active" : ""}`}>
              <div className="hero" style={{ paddingBottom: 32 }}>
                <div className="hero-eyebrow">AI Analysis</div>
                <h1>
                  Report <em>Analyzer</em>
                </h1>
                <p className="hero-sub">Upload a PDF, CSV, or paste text. We extract the most likely diseases and generate a synthetic care plan.</p>
              </div>
              <div style={{ padding: "32px 48px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, maxWidth: 900 }}>
                <div>
                  <div
                    className={`upload-zone${dragging ? " dragging" : ""}${reportFileName ? " has-file" : ""}`}
                    onClick={() => reportFileRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) setReportFileName(f.name);
                    }}
                  >
                    <div className="upload-icon">📊</div>
                    <div style={{ fontWeight: 500, marginBottom: 4 }}>{reportFileName ?? "Drop report here"}</div>
                    <div style={{ fontSize: 12 }}>PDF · CSV · XLSX · TXT</div>
                    <input
                      ref={reportFileRef}
                      type="file"
                      style={{ display: "none" }}
                      accept=".pdf,.csv,.xlsx,.txt"
                      onChange={(e) => setReportFileName(e.target.files?.[0]?.name ?? null)}
                    />
                  </div>
                  <div style={{ textAlign: "center", color: "var(--faint)", fontSize: 12, margin: "14px 0" }}>— or paste text —</div>
                  <textarea
                    className="form-input"
                    rows={6}
                    placeholder="Paste patient report, lab results, or clinical notes here…"
                    style={{ resize: "vertical", fontSize: 13 }}
                    value={reportText}
                    onChange={(e) => setReportText(e.target.value)}
                  />
                  <div style={{ marginTop: 14, display: "flex", gap: 10 }}>
                    <button className="btn-primary" onClick={analyzeReport}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width="15" height="15">
                        <circle cx="11" cy="11" r="8" />
                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                      </svg>
                      Analyze
                    </button>
                    <button className="btn-ghost" onClick={clearReport}>
                      Clear
                    </button>
                  </div>
                </div>
                {reportLoading ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 12, color: "var(--muted)", fontSize: 14 }}>
                    <div className="spinner" /> Analyzing report…
                  </div>
                ) : reportHits ? (
                  <div>
                    <div className="det-section-title">Detected Conditions</div>
                    <div style={{ display: "grid", gap: 8, marginBottom: 20 }}>
                      {reportHits.map((h) => (
                        <div key={h.name} style={{ background: "var(--deep)", border: "1px solid var(--border)", borderRadius: 10, padding: "12px 14px" }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                            <div style={{ fontSize: 13, fontWeight: 600 }}>{h.name}</div>
                            <div style={{ fontSize: 12, color: "var(--accent)", fontFamily: "var(--font-mono)" }}>{(h.score * 100).toFixed(0)}%</div>
                          </div>
                          <div className="confidence-bar" style={{ marginBottom: 6 }}>
                            <div className="confidence-fill" style={{ width: `${h.score * 100}%` }} />
                          </div>
                          <div style={{ fontSize: 11, color: "var(--muted)" }}>Evidence: {h.evidence.join(" · ")}</div>
                        </div>
                      ))}
                    </div>
                    <div className="det-section-title">Primary Diagnosis</div>
                    <div>
                      <div style={{ background: "rgba(91,141,255,0.07)", border: "1px solid rgba(91,141,255,0.2)", borderRadius: 12, padding: 16 }}>
                        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Diabetes (Primary)</div>
                        <div style={{ fontSize: 13, color: "var(--muted)" }}>Score 87% — elevated glucose and HbA1c are primary indicators. Recommend endocrinology referral.</div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {/* HISTORY */}
            <div className={`page${page === "history" ? " active" : ""}`}>
              <div className="hero">
                <div className="hero-eyebrow">Session Data</div>
                <h1>
                  Detection <em>History</em>
                </h1>
                <p className="hero-sub">All detections run this session. Cleared on page reload. No PHI stored.</p>
              </div>
              <div className="history-list">
                {history.length === 0 ? (
                  <div style={{ color: "var(--muted)", fontSize: 14, textAlign: "center", padding: 40 }}>
                    No detections yet. Run a disease pipeline to see results here.
                  </div>
                ) : (
                  history.map((h, i) => (
                    <div key={i} className="history-item">
                      <div>
                        <div className="history-disease">{h.disease}</div>
                        <div className="history-meta">
                          <span>{h.result}</span>
                          <span>Confidence: {h.confidence}</span>
                        </div>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                        <span className={`risk-pill ${h.risk}`}>{h.risk}</span>
                        <span className="history-time">{h.time}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* ABOUT */}
            <div className={`page${page === "about" ? " active" : ""}`}>
              <div className="about-section">
                <div className="hero-eyebrow" style={{ paddingTop: 40 }}>
                  Project
                </div>
                <h2>Agents Assemble — 20-Disease MCP Tester</h2>
                <p>A manual testing UI for the Agents Assemble Healthcare MCP server. All data is synthetic and fictional — no real PHI ever enters the system.</p>
                <p>
                  The platform demonstrates a full AI pipeline: an image, form, or signal input is processed by a disease-specific model, escalated through a
                  risk-resolution stage, and concluded with actionable solution steps and a synthetic care plan.
                </p>

                <div className="det-section-title" style={{ marginTop: 28 }}>
                  Pipeline Architecture
                </div>
                <div style={{ background: "var(--deep)", border: "1px solid var(--border)", borderRadius: 14, padding: 20, fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 2, color: "var(--muted)" }}>
                  <span style={{ color: "var(--accent)" }}>Input</span> (image | form | signal)
                  <br />
                  &nbsp;→ <span style={{ color: "var(--gold)" }}>Model Inference</span> (CNN | tabular | signal-ML)
                  <br />
                  &nbsp;→ <span style={{ color: "var(--violet)" }}>Prediction</span> (classification, confidence, risk level)
                  <br />
                  &nbsp;→ <span style={{ color: "var(--warn)" }}>Resolution</span> (risk-stratified steps)
                  <br />
                  &nbsp;→ <span style={{ color: "var(--emerald)" }}>Solution</span> (actions, follow-up, patient ed.)
                  <br />
                  &nbsp;→ <span style={{ color: "var(--coral)" }}>Care Plan</span> (doctors, exercises, affirmations)
                </div>

                <div className="det-section-title" style={{ marginTop: 28 }}>
                  Tech Stack
                </div>
                <div className="tech-grid">
                  {[
                    { icon: "⚡", name: "Next.js 15", desc: "App Router, Server Components, TypeScript" },
                    { icon: "🔗", name: "MCP Protocol", desc: "20 disease tools exposed as MCP endpoints" },
                    { icon: "🧠", name: "AI Pipeline", desc: "Detection → Resolution → Solution" },
                    { icon: "🏥", name: "RAG Chat", desc: "Wikipedia-style notes, multi-language" },
                    { icon: "📄", name: "Report Analyzer", desc: "PDF, CSV, XLSX, plain text parsing" },
                    { icon: "🔒", name: "Synthetic Only", desc: "Zero PHI — all data is fictional" },
                  ].map((t) => (
                    <div key={t.name} className="tech-card">
                      <div className="tech-card-icon">{t.icon}</div>
                      <div className="tech-card-name">{t.name}</div>
                      <div className="tech-card-desc">{t.desc}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>

      {/* DETAIL PANEL */}
      <div className={`detail-overlay${detail ? " open" : ""}`} onClick={closeDetail} />
      {detail ? (
        <div className="detail-panel" style={{ display: "flex" }}>
          <div className="detail-topbar">
            <button className="detail-close" onClick={closeDetail}>
              ✕
            </button>
            <div>
              <div className="detail-title">{detail.name}</div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 1 }}>
                {detail.category} · {detail.modality}
              </div>
            </div>
            <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
              <span className={`card-badge ${badgeMap[detail.modelKind]}`}>{badgeLabel[detail.modelKind]}</span>
            </div>
          </div>
          <DetailBody
            d={detail}
            running={running}
            result={result}
            confWidth={confWidth}
            carePlanOpen={carePlanOpen}
            detailFileName={detailFileName}
            onFile={setDetailFileName}
            onRun={() => runPipeline(detail.name)}
            onToggleCarePlan={() => setCarePlanOpen((v) => !v)}
          />
        </div>
      ) : null}
    </div>
  );
}

function DiseaseCard({ d, onClick }: { d: Disease; onClick: () => void }) {
  return (
    <div className={`disease-card ${d.category}`} onClick={onClick}>
      <div className="card-top">
        <div className={`card-icon ${d.category}`}>{d.icon}</div>
        <div className={`card-badge ${badgeMap[d.modelKind]}`}>{badgeLabel[d.modelKind]}</div>
      </div>
      <div className="card-name">{d.name}</div>
      <div className="card-desc">{d.description}</div>
      <div className="card-footer">
        <span className="card-tag">{d.modality}</span>
        <span className="card-tag">{d.modelKind}</span>
        <span className="card-arrow">→</span>
      </div>
    </div>
  );
}

const carePlan = {
  exercises: [
    { name: "Walking", desc: "Light cardiovascular activity, low impact", freq: "Daily 30 min", intensity: "low" },
    { name: "Breathing Exercises", desc: "Diaphragmatic breathing to reduce stress markers", freq: "2x daily, 10 min", intensity: "low" },
    { name: "Stretching Routine", desc: "Full-body flexibility to aid recovery", freq: "Daily morning", intensity: "low" },
  ],
  doctors: [
    { name: "Dr. Aisha Mehta", spec: "Internal Medicine", yrs: 14, hosp: "AIIMS New Delhi" },
    { name: "Dr. Rajan Krishnamurthy", spec: "Endocrinology", yrs: 22, hosp: "Apollo Hospitals Chennai" },
  ],
  affirmations: [
    { theme: "Resilience", statement: "My body has the strength to heal and recover." },
    { theme: "Patience", statement: "I allow healing to unfold at its own pace." },
    { theme: "Hope", statement: "Every day I move closer to full health." },
    { theme: "Gratitude", statement: "I am grateful for the care I receive." },
  ],
};

function DetailBody({
  d,
  running,
  result,
  confWidth,
  carePlanOpen,
  detailFileName,
  onFile,
  onRun,
  onToggleCarePlan,
}: {
  d: Disease;
  running: boolean;
  result: PipelineResult | null;
  confWidth: number;
  carePlanOpen: boolean;
  detailFileName: string | null;
  onFile: (name: string) => void;
  onRun: () => void;
  onToggleCarePlan: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const isImage = d.modality === "imaging";
  const isSignal = d.modality === "signal";
  const isClinical = d.modality === "clinical";

  return (
    <div className="detail-body">
      <div className="det-section">
        <div className="det-section-title">About</div>
        <p style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.7 }}>
          {d.description} This pipeline runs <strong style={{ color: "var(--text)" }}>detection → resolution → solution</strong> on synthetic data.
        </p>
      </div>

      <div className="det-section">
        <div className="det-section-title">{isImage ? "Upload Image" : isClinical ? "Enter Clinical Data" : "Upload Signal"}</div>
        {isImage || isSignal ? (
          <div className={`upload-zone${detailFileName ? " has-file" : ""}`} onClick={() => fileRef.current?.click()}>
            <div className="upload-icon">{isImage ? "🖼" : "📈"}</div>
            <div style={{ fontWeight: 500, marginBottom: 4 }}>{detailFileName ?? (isImage ? "Drop image or click to browse" : "Drop ECG/signal file")}</div>
            <div style={{ fontSize: 12 }}>{isImage ? "JPG · PNG · DICOM" : "CSV · EDF · BIN"}</div>
            <input
              ref={fileRef}
              type="file"
              style={{ display: "none" }}
              accept={isImage ? "image/*" : undefined}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onFile(f.name);
              }}
            />
          </div>
        ) : (
          <>
            <div className="form-row">
              <div className="form-field">
                <label className="form-label">Patient Age</label>
                <input className="form-input" type="number" placeholder="45" min={1} max={120} />
              </div>
              <div className="form-field">
                <label className="form-label">Sex</label>
                <select className="form-select">
                  <option>Male</option>
                  <option>Female</option>
                  <option>Other</option>
                </select>
              </div>
            </div>
            <div className="form-row">
              <div className="form-field">
                <label className="form-label">Primary Biomarker</label>
                <input className="form-input" type="number" placeholder="e.g. 126" step="0.1" />
              </div>
              <div className="form-field">
                <label className="form-label">Secondary Biomarker</label>
                <input className="form-input" type="number" placeholder="e.g. 6.8" step="0.1" />
              </div>
            </div>
            <div className="form-field">
              <label className="form-label">Risk Factors</label>
              <input className="form-input" type="text" placeholder="e.g. hypertension, family history" />
            </div>
          </>
        )}
      </div>

      <div className="det-section">
        <button className="btn-primary" disabled={running} onClick={onRun}>
          {running ? (
            <>
              <div className="spinner" /> Running…
            </>
          ) : result ? (
            <>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width="14" height="14">
                <path d="M23 4v6h-6" />
                <path d="M1 20v-6h6" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
              Re-run
            </>
          ) : (
            <>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} width="14" height="14">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              Run Pipeline
            </>
          )}
        </button>
      </div>

      {result ? (
        <div>
          <div className="result-cards">
            <div className="result-card">
              <div className="result-card-label step-detect">
                <span className="step-num">1</span>
                Detection
              </div>
              <div className="kv-grid">
                <div className="kv-k">Classification</div>
                <div style={{ fontWeight: 600 }}>{result.cls}</div>
                <div className="kv-k">Confidence</div>
                <div>
                  <div style={{ fontSize: 13, marginBottom: 4 }}>{(result.confidence * 100).toFixed(1)}%</div>
                  <div className="confidence-bar">
                    <div className="confidence-fill" style={{ width: `${confWidth}%` }} />
                  </div>
                </div>
                <div className="kv-k">Risk Level</div>
                <div>
                  <span className={`risk-pill ${result.risk}`}>{result.risk}</span>
                </div>
                <div className="kv-k">Rationale</div>
                <div style={{ fontSize: 12, color: "var(--muted)" }}>{result.rationale}</div>
              </div>
            </div>
            <div className="result-card">
              <div className="result-card-label step-resolve">
                <span className="step-num">2</span>
                Resolution
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>
                Steps for risk level: <span style={{ color: "var(--text)", fontWeight: 500 }}>{result.risk}</span>
              </div>
              <ol className="step-list">
                {result.steps.map((s, i) => (
                  <li key={i} data-n={i + 1}>
                    {s}
                  </li>
                ))}
              </ol>
            </div>
            <div className="result-card">
              <div className="result-card-label step-solve">
                <span className="step-num">3</span>
                Solution
              </div>
              <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--faint)", marginBottom: 6 }}>
                Immediate Actions
              </div>
              <ul className="step-list" style={{ marginBottom: 14 }}>
                {syntheticResults.immediateActions.map((a, i) => (
                  <li key={i} data-n={i + 1}>
                    {a}
                  </li>
                ))}
              </ul>
              <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--faint)", marginBottom: 6 }}>
                Follow-up
              </div>
              <ul className="step-list">
                {syntheticResults.followUp.map((a, i) => (
                  <li key={i} data-n={i + 1}>
                    {a}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <button onClick={onToggleCarePlan} className="btn-ghost" style={{ marginTop: 14, width: "100%", justifyContent: "center" }}>
            ✨ View Synthetic Care Plan
          </button>

          {carePlanOpen ? (
            <div style={{ marginTop: 20 }}>
              <div className="det-section-title">Care Plan (synthetic)</div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 14 }}>All doctors, hospitals, and details are SYNTHETIC and fictional.</div>
              <div>
                <div className="care-section" style={{ marginBottom: 18 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--faint)", marginBottom: 10 }}>
                    Exercises
                  </div>
                  {carePlan.exercises.map((ex) => (
                    <div key={ex.name} className="exercise-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                        <div className="exercise-name">{ex.name}</div>
                        <span className="risk-pill low">{ex.intensity}</span>
                      </div>
                      <div className="exercise-meta">
                        {ex.desc} · {ex.freq}
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ marginBottom: 18 }}>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--faint)", marginBottom: 10 }}>
                    Top Doctors
                  </div>
                  {carePlan.doctors.map((doc) => (
                    <div key={doc.name} className="exercise-card" style={{ marginBottom: 8 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{doc.name}</div>
                      <div className="exercise-meta">
                        {doc.spec} · {doc.yrs} yrs · {doc.hosp}
                      </div>
                    </div>
                  ))}
                </div>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--faint)", marginBottom: 10 }}>
                    Affirmations
                  </div>
                  <div className="affirmation-grid">
                    {carePlan.affirmations.map((a) => (
                      <div key={a.theme} className="affirmation-card">
                        <div className="affirmation-theme">{a.theme}</div>
                        <div className="affirmation-text">&quot;{a.statement}&quot;</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div style={{ marginTop: 14, fontSize: 11, color: "var(--faint)" }}>— All doctors and hospitals are synthetic and fictional. Not medical advice.</div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
