/**
 * MCPServer — Full Project Overview Report (A to Z)
 *
 * Generates project-overview.html + project-overview.pdf in the repo root.
 *
 * Run:  npm run report:overview
 */

import { writeFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const OUT_HTML = join(process.cwd(), "project-overview.html");
const OUT_PDF = join(process.cwd(), "project-overview.pdf");
const NOW = new Date().toLocaleDateString("en-IN", {
  day: "2-digit",
  month: "long",
  year: "numeric",
});

const DISEASES = [
  ["brain-tumor", "Brain tumor (MRI)", "Imaging", "HOG + sklearn"],
  ["pneumonia", "Pneumonia (chest X-ray)", "Imaging", "HOG + sklearn"],
  ["tuberculosis", "Tuberculosis", "Clinical + Text ML", "Lexicon + TF-IDF sklearn"],
  ["covid-19", "COVID-19", "Imaging", "HOG + sklearn"],
  ["skin-cancer", "Skin cancer", "Imaging", "HOG + sklearn"],
  ["diabetic-retinopathy", "Diabetic retinopathy", "Imaging", "HOG + sklearn"],
  ["glaucoma", "Glaucoma", "Imaging", "HOG + sklearn"],
  ["cataract", "Cataract", "Imaging", "HOG + sklearn"],
  ["breast-cancer", "Breast cancer", "Imaging", "HOG + sklearn"],
  ["lung-cancer", "Lung cancer", "Imaging", "HOG + sklearn"],
  ["bone-fracture", "Bone fracture", "Imaging", "HOG + sklearn"],
  ["alzheimers", "Alzheimer's", "Imaging", "HOG + sklearn"],
  ["diabetes", "Diabetes", "Clinical", "Logistic regression (ADA criteria)"],
  ["heart-disease", "Heart disease", "Clinical", "Framingham-inspired"],
  ["kidney-disease", "Kidney disease", "Clinical", "CKD-EPI + KDIGO"],
  ["liver-disease", "Liver disease", "Clinical", "NAFLD Fibrosis Score"],
  ["stroke", "Stroke risk", "Clinical", "CHA₂DS₂-VASc"],
  ["hypertension", "Hypertension", "Clinical", "ACC/AHA 2017 staging"],
  ["parkinsons", "Parkinson's", "Signal", "Acoustic voice heuristics"],
  ["sleep-apnea", "Sleep apnea", "Signal", "STOP-BANG questionnaire"],
];

const h = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function section(id: string, title: string, icon: string, content: string): string {
  return `
<section id="${id}" class="section">
  <div class="section-header"><span class="section-icon">${icon}</span><h2>${title}</h2></div>
  <div class="section-body">${content}</div>
</section>`;
}

function badge(text: string, color = "teal"): string {
  return `<span class="badge badge-${color}">${text}</span>`;
}

function code(text: string): string {
  return `<code class="inline-code">${h(text)}</code>`;
}

function codeBlock(text: string): string {
  return `<pre class="code-block">${h(text)}</pre>`;
}

function table(headers: string[], rows: string[][]): string {
  const th = headers.map((c) => `<th>${c}</th>`).join("");
  const tr = rows
    .map(
      (r, i) =>
        `<tr class="${i % 2 === 0 ? "even" : "odd"}">${r.map((c) => `<td>${c}</td>`).join("")}</tr>`
    )
    .join("");
  return `<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}

function stepList(steps: string[]): string {
  return `<ol class="step-list">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
}

const CSS = `
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{--navy:#0f4c75;--teal:#1abc9c;--blue:#2980b9;--green:#27ae60;--orange:#e67e22;--red:#e74c3c;--gray:#ecf0f1;--dark:#2c3e50;--muted:#7f8c8d}
body{font-family:'Segoe UI',Arial,sans-serif;font-size:13px;color:var(--dark);background:#f5f6fa;line-height:1.6}
.cover{background:linear-gradient(135deg,var(--navy) 0%,#1a6fa6 60%,var(--teal) 100%);color:#fff;padding:70px 50px;min-height:100vh;display:flex;flex-direction:column;justify-content:center;page-break-after:always}
.cover-logo{font-size:48px;margin-bottom:16px}
.cover h1{font-size:34px;font-weight:800;margin-bottom:8px}
.cover-subtitle{font-size:17px;opacity:.88;margin-bottom:32px}
.cover-meta{opacity:.7;font-size:12px;margin-bottom:40px}
.stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.stat-box{background:rgba(255,255,255,.12);border-radius:10px;padding:18px;text-align:center}
.stat-value{font-size:32px;font-weight:900;color:var(--teal)}
.stat-label{font-size:10px;text-transform:uppercase;letter-spacing:1px;opacity:.85;margin-top:4px}
.cover-note{margin-top:40px;font-size:11px;opacity:.65;border-top:1px solid rgba(255,255,255,.2);padding-top:16px}
.section{background:#fff;margin:18px 0;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.08);overflow:hidden;page-break-inside:avoid}
.section-header{background:var(--navy);color:#fff;padding:16px 22px;display:flex;align-items:center;gap:10px}
.section-icon{font-size:20px}
.section-header h2{font-size:15px;font-weight:700}
.section-body{padding:22px}
.table-wrap{overflow-x:auto;margin:10px 0;border-radius:8px;border:1px solid #dde}
table{width:100%;border-collapse:collapse;font-size:11.5px}
th{background:var(--navy);color:#fff;padding:9px 11px;text-align:left;font-weight:600}
td{padding:8px 11px;border-bottom:1px solid #eef;vertical-align:top}
tr.even td{background:#fafbfc}
.badge{display:inline-block;padding:2px 9px;border-radius:20px;font-size:10.5px;font-weight:600}
.badge-teal{background:#d1f5ec;color:#0d6e56}
.badge-blue{background:#d6eaf8;color:#1a5276}
.badge-green{background:#d5f5e3;color:#1e6b3c}
.badge-orange{background:#fdebd0;color:#784212}
.badge-purple{background:#e8daef;color:#4a235a}
.badge-gray{background:#eaecee;color:#566573}
.inline-code{background:#f0f2f5;color:#c0392b;padding:1px 5px;border-radius:4px;font-family:Consolas,monospace;font-size:10.5px}
.code-block{background:#1e2a3a;color:#abb2bf;padding:14px 18px;border-radius:8px;font-family:Consolas,monospace;font-size:10.5px;overflow-x:auto;margin:10px 0;line-height:1.65;white-space:pre-wrap}
.arch-box{display:flex;align-items:center;justify-content:center;padding:11px 16px;border-radius:8px;font-weight:600;font-size:11.5px;text-align:center}
.arch-arrow{text-align:center;font-size:18px;color:var(--muted);margin:5px 0}
.arch-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0}
.step-list{list-style:none;padding:0}
.step-list li{display:flex;align-items:flex-start;gap:9px;padding:7px 0;border-bottom:1px solid #eee;font-size:11.5px}
.step-list li::before{content:counter(steps);counter-increment:steps;background:var(--navy);color:#fff;border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;flex-shrink:0}
.step-list{counter-reset:steps}
h3{color:var(--navy);font-size:13.5px;margin:16px 0 7px;padding-bottom:3px;border-bottom:2px solid var(--gray)}
h4{color:var(--blue);font-size:12.5px;margin:12px 0 5px}
p{margin:7px 0;font-size:11.5px;color:#444}
.note{background:#fff9e6;border-left:4px solid #f39c12;padding:9px 13px;border-radius:4px;font-size:11px;color:#784212;margin:9px 0}
.info{background:#eaf4fb;border-left:4px solid var(--blue);padding:9px 13px;border-radius:4px;font-size:11px;color:#1a5276;margin:9px 0}
.toc{background:#fff;border-radius:12px;padding:22px;margin:18px 0;box-shadow:0 2px 12px rgba(0,0,0,.08);page-break-after:always}
.toc h2{color:var(--navy);margin-bottom:14px;font-size:17px}
.toc ol{list-style:none;padding:0;counter-reset:toc}
.toc ol li{counter-increment:toc;padding:6px 0;border-bottom:1px solid #eef;display:flex;align-items:center;gap:9px}
.toc ol li::before{content:counter(toc);background:var(--navy);color:#fff;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;flex-shrink:0}
.toc a{color:var(--blue);text-decoration:none;font-size:12.5px}
.cards-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.card{background:#fafbfc;border-radius:8px;padding:14px 16px;margin:10px 0;border-left:4px solid var(--teal)}
.card-title{font-weight:700;font-size:12.5px;color:var(--navy);margin-bottom:6px}
@media print{
  body{background:#fff;font-size:10.5px}
  .cover{page-break-after:always;min-height:auto;padding:45px 35px}
  .toc{page-break-after:always}
  .section{page-break-before:always;box-shadow:none;border:1px solid #ddd;margin:0}
  .section:first-of-type{page-break-before:avoid}
  .code-block{font-size:9px}
}
@page{margin:14mm 11mm;size:A4}
`;

// ── Section content ────────────────────────────────────────────────────────

const s0 = `
<p><b>MCPServer</b> (package name: ${code("agents-assemble-sharp-mcp")}) is a <b>SHARP-on-MCP compliant healthcare demonstration platform</b> built for the <b>Agents Assemble hackathon</b>. It exposes clinical-style tools to AI agents via the <b>Model Context Protocol (MCP)</b>, a REST API, and a <b>Next.js</b> patient/doctor web UI.</p>
<div class="note"><b>Important:</b> All patient data, reports, and outputs are <b>synthetic / educational only</b>. This is NOT medical advice. Do not upload real PHI.</div>
<h3>What the platform does (A → Z)</h3>
${stepList([
  "<b>A</b>gent integration — MCP Streamable HTTP at <code>/mcp</code> for Cursor, Prompt Opinion, and other MCP hosts",
  "<b>B</b>ank RAG — 100 pre-seeded Wikipedia questions (<code>qb_001</code>…<code>qb_100</code>) with vector search",
  "<b>C</b>are gaps &amp; care plans — FHIR-aware tools when host passes patient context",
  "<b>D</b>isease pipelines — 20 diseases: clinical calculators, imaging ML, signal heuristics, TB text ML",
  "<b>E</b>mbeddings — Xenova Transformers (local), Gemini, or OpenAI for RAG vectors",
  "<b>F</b>rontend — Next.js 16 UI on port 3001: chat, diseases, report analyzer, ML dashboards, doctor platform",
  "<b>G</b>roq / Gemini LLM — optional synthesis for RAG answers and report interpretation",
  "<b>H</b>ealer — dev self-healing CLI that learns fix patterns from errors",
  "<b>I</b>maging classifiers — 11 diseases via Python Flask sidecar (HOG + sklearn)",
  "<b>J</b>oint doctor–patient platform — auth, consultations, DigiLocker verification, ratings",
  "<b>K</b>nowledge corpora — 37 MBBS textbooks + 7 Vedic Ayurveda texts indexed for RAG",
  "<b>L</b>ab report analyzer — PDF/text → disease detection, organ panels, 76 lab elements",
  "<b>M</b>anual demo flows — q2 (remedies+doctors), q3 (stage doctors), q4 (report outline)",
  "<b>N</b>ext.js + Node.js + PostgreSQL + Prisma full-stack architecture",
  "<b>O</b>rgan health wizard — 10 organ systems, 76 tracked lab elements with reference ranges",
  "<b>P</b>atient chat — conversational API backed by RAG and disease context",
  "<b>Q</b>A unified API — <code>POST /api/qa/ask</code> resolves manual, bank, or free-form questions",
  "<b>R</b>eport analysis — 8-step pipeline with medical RAG citations and yoga recommendations",
  "<b>S</b>ignal predictors — Parkinson's voice analysis, STOP-BANG sleep apnea screening",
  "<b>T</b>uberculosis ML — TF-IDF + sklearn classifier trained on TB corpus",
  "<b>U</b>nified REST under <code>/api/*</code> alongside MCP tools",
  "<b>V</b>edic yoga knowledge — disease-specific asanas/pranayama with contraindications",
  "<b>W</b>ikipedia RAG — dynamic questions fetch and index Wikipedia intros on demand",
  "<b>X</b>-ray / MRI / fundus imaging support through disease pipelines",
  "<b>Y</b>oga panel in UI with pose illustrations per disease",
  "<b>Z</b>ero-cost local embeddings option — no API key required for basic RAG",
])}
<h3>Demo video</h3>
<p>Walkthrough (Prompt Opinion + MCP + A2A): <b>YouTube — Qvs_QK4meHc</b></p>`;

const s1 = `
<div style="background:#f8f9fa;border-radius:10px;padding:18px;margin:14px 0">
  <div class="arch-box" style="background:#0f4c75;color:#fff;max-width:520px;margin:0 auto">Inputs: Clinical Form · PDF Lab Report · Medical Image · Audio Signal · Natural Language Q&amp;A</div>
  <div class="arch-arrow">↓</div>
  <div class="arch-box" style="background:#1abc9c;color:#fff;max-width:420px;margin:0 auto">Node.js MCP + REST Server (port 3333) — TypeScript</div>
  <div class="arch-arrow">↓</div>
  <div class="arch-grid">
    <div class="arch-box" style="background:#2980b9;color:#fff;font-size:10.5px">MCP Tools<br><small>30+ tools</small></div>
    <div class="arch-box" style="background:#8e44ad;color:#fff;font-size:10.5px">REST API<br><small>/api/*</small></div>
    <div class="arch-box" style="background:#e67e22;color:#fff;font-size:10.5px">Disease Registry<br><small>20 diseases</small></div>
    <div class="arch-box" style="background:#16a085;color:#fff;font-size:10.5px">RAG Engine<br><small>Wiki + Medical + Ayurveda</small></div>
  </div>
  <div class="arch-arrow">↓</div>
  <div class="arch-grid">
    <div class="arch-box" style="background:#34495e;color:#fff;font-size:10.5px">PostgreSQL<br><small>Prisma ORM</small></div>
    <div class="arch-box" style="background:#c0392b;color:#fff;font-size:10.5px">Flask ML Sidecar<br><small>Python · optional</small></div>
    <div class="arch-box" style="background:#2ecc71;color:#fff;font-size:10.5px">Next.js Frontend<br><small>port 3001</small></div>
    <div class="arch-box" style="background:#9b59b6;color:#fff;font-size:10.5px">Doctor Platform<br><small>JWT · 2FA · DigiLocker</small></div>
  </div>
  <div class="arch-arrow">↓</div>
  <div class="arch-box" style="background:#27ae60;color:#fff;max-width:580px;margin:0 auto">Outputs: Risk Scores · Care Plans · Yoga Plans · MBBS Citations · Organ Analysis · Consultations</div>
</div>
${table(
  ["Layer", "Technology", "Purpose"],
  [
    ["MCP Server", "Node.js 18+ · TypeScript 5 · @modelcontextprotocol/sdk", "Agent tool host — stdio or Streamable HTTP"],
    ["REST API", "Node http module · Zod validation", "Frontend + external integrations"],
    ["Database", "PostgreSQL · Prisma 6.18", "Users, RAG chunks, platform, ML metadata"],
    ["Frontend", "Next.js 16 · React 19", "Patient UI, disease hub, report tools, platform"],
    ["Embeddings", "Xenova Transformers (local) · Gemini · OpenAI", "Vector search for RAG"],
    ["LLM", "Groq · Gemini · HuggingFace", "Answer synthesis, chat, report analysis"],
    ["ML Sidecar", "Python Flask · scikit-learn", "Imaging HOG classifiers, TB sklearn"],
    ["Auth", "JWT · bcrypt · TOTP 2FA · Google OAuth", "Doctor/patient platform security"],
  ]
)}
<h3>Repository layout</h3>
${table(
  ["Path", "Purpose"],
  [
    [code("src/index.ts"), "Main entry — MCP stdio or HTTP transport"],
    [code("src/mcp/"), "Tool definitions, handlers, HTTP adapter"],
    [code("src/api/"), "REST routes — httpApi, qaAsk, patientChat, doctorPlatform"],
    [code("src/diseases/"), "20-disease registry, predictors, risk calculators"],
    [code("src/report/"), "PDF analyzer, organ panels, lab catalog (76 elements)"],
    [code("src/rag/"), "Embeddings, Wikipedia fetch, dynamic web RAG"],
    [code("src/ayurveda/"), "Yoga/pranayama knowledge + RAG recommendations"],
    [code("src/medical/"), "37 MBBS textbook ingest + lab element RAG"],
    [code("src/care/"), "Care gaps, care plans, doctor RAG queries"],
    [code("src/healer/"), "Self-healing dev CLI"],
    [code("frontend/"), "Next.js 16 web application"],
    [code("ml/flask_disease/"), "Optional Python disease ML API"],
    [code("ml/diseases/"), "Per-disease Python MVC packages"],
    [code("prisma/"), "Schema, migrations, seeds"],
    [code("data/"), "Medical books, test reports, imaging artifacts"],
    [code("tests/"), "Clinical, signal, and report analyzer tests"],
  ]
)}`;

const s2 = `
<p>The MCP server name is <b>agents-assemble-sharp-mcp</b>. Default transport: <b>stdio</b> (Cursor). Set ${code("MCP_TRANSPORT=http")} for Streamable HTTP on port <b>3333</b> at path <b>/mcp</b>.</p>
<h3>SHARP / FHIR context</h3>
<p>Hosts may pass FHIR workspace context via ${code("_meta")} on tool calls or HTTP headers:</p>
${table(
  ["Concept", "_meta keys", "HTTP headers"],
  [
    ["FHIR base URL", "fhirUrl / url", "X-FHIR-Server-URL"],
    ["Bearer token", "fhirToken / token", "X-FHIR-Access-Token"],
    ["Patient ID", "patientId", "X-Patient-ID"],
  ]
)}
<h3>Care-gap tools (FHIR-aware)</h3>
${table(
  ["Tool", "Purpose"],
  [
    [code("get_patient_facts"), "Fetch normalized patient facts from FHIR context"],
    [code("identify_care_gaps"), "Detect care gaps from patient facts + optional notes"],
    [code("compute_risk_table"), "Compute risk table from facts and extracted signals"],
    [code("render_output_table"), "Render structured output table for display"],
  ]
)}
<h3>Disease pipeline tools (20)</h3>
<p>One MCP tool per disease: ${code("disease_{slug}_pipeline")} — accepts clinical form fields and/or base64 image.</p>
${table(
  ["Slug", "Name", "Modality", "Model"],
  DISEASES.map((d) => [code(d[0]), d[1], badge(d[2], d[2] === "Imaging" ? "purple" : d[2] === "Clinical" ? "blue" : "orange"), d[3]])
)}
<h3>Other MCP tools</h3>
${table(
  ["Tool", "Domain", "Purpose"],
  [
    [code("care_plan_for_disease"), "care-plan", "Generate treatment steps for a disease slug"],
    [code("suggest_ayurveda_yoga"), "ayurveda", "Yoga/pranayama plan from Vedic corpus RAG"],
    [code("manual_q2_home_remedies_doctors"), "manual", "Home remedies + synthetic doctor list"],
    [code("manual_q3_stage_doctors"), "manual", "Doctors ordered by clinical stage 1/2/3"],
    [code("manual_q4_health_report_outline"), "manual", "PDF/text report → structured disease outline"],
    [code("disease_corpus_ml_ingest"), "disease-ml", "Ingest PDF/image training assets"],
    [code("disease_corpus_ml_train"), "disease-ml", "Train sklearn pipeline on ingested corpus"],
    [code("disease_corpus_ml_models"), "disease-ml", "List trained model versions"],
    [code("disease_corpus_ml_predict"), "disease-ml", "Predict from trained corpus model"],
    [code("ask_bank_rag"), "rag-web", "Answer from 100-question Wikipedia bank"],
    [code("ask_web_rag"), "rag-web", "Answer arbitrary question via Wikipedia RAG"],
    [code("analyze_patient_report_pdf"), "disease", "Full 8-step lab report analysis pipeline"],
  ]
)}`;

const s3 = `
<h3>Core endpoints</h3>
${table(
  ["Method", "Endpoint", "Purpose"],
  [
    ["GET", code("/api/health"), "Liveness check"],
    ["GET", code("/api/diseases"), "List all 20 disease configurations"],
    ["POST", code("/api/diseases/:slug/predict"), "Run disease prediction pipeline"],
    ["GET", code("/api/ml/status"), "ML model availability status"],
    ["POST", code("/api/qa/ask"), "Unified QA — manual / bank / free-form"],
    ["POST", code("/api/v1/ask"), "Alias for unified QA"],
    ["GET", code("/api/qa/info"), "QA API usage examples"],
    ["POST", code("/api/chat/patient"), "Patient conversational chat"],
    ["GET", code("/api/rag/catalog"), "Full RAG question catalog"],
    ["POST", code("/api/rag/ask-bank"), "Ask a bank question by slug"],
    ["POST", code("/api/rag/ask"), "Ask free-form Wikipedia RAG question"],
    ["GET", code("/api/questions"), "List stored questions"],
    ["GET", code("/api/answers"), "List stored answers"],
    ["DELETE", code("/api/answers"), "Clear all answers (demo)"],
    ["GET", code("/api/ayurveda/yoga?disease="), "Yoga recommendation for disease"],
    ["POST", code("/api/report/analyze"), "Analyze PDF/text/XLSX lab report"],
    ["GET", code("/api/report/corpus/aggregate"), "Report corpus aggregate metadata"],
    ["GET", code("/api/manual/questions"), "List manual demo questions q2–q4"],
    ["POST", code("/api/manual/q2"), "Manual flow: remedies + doctors"],
    ["POST", code("/api/manual/q3"), "Manual flow: stage-based doctors"],
    ["POST", code("/api/manual/q4"), "Manual flow: report disease outline"],
    ["GET", code("/api/diseases/tuberculosis/lexicon"), "TB lexicon + sklearn model meta"],
  ]
)}
<h3>Unified QA resolution order</h3>
${stepList([
  `${code("manualId")}: q2 | q3 | q4 — runs manual demo flows`,
  `${code("slug")}: qb_XXX — bank RAG (requires npm run db:train-bank)`,
  `${code("question")}: arbitrary string — dynamic Wikipedia RAG + embeddings`,
])}
<h3>Report analyzer output</h3>
${codeBlock(`{
  extracted: { pages, textPreview, charCount },
  detectedDiseases: DiseaseHit[],    // top 5 keyword + ML hits
  primaryDisease, carePlan, organReport,
  labCatalog: LabCatalogRow[],       // 76 elements
  yogaRecommendation: YogaPlan,
  medicalAnalysis: ElementOrganAnalysis[],  // MBBS RAG citations
  notes: string[]
}`)}`;

const s4 = `
<p>Full doctor–patient social/consultation platform under ${code("/api/platform/*")}. JWT auth, optional TOTP 2FA, Google OAuth sign-in.</p>
<h3>Authentication</h3>
${table(
  ["Endpoint", "Purpose"],
  [
    ["POST /api/platform/auth/signup", "Register doctor or patient"],
    ["POST /api/platform/auth/login", "Email/password login → JWT"],
    ["POST /api/platform/auth/google", "Google OAuth ID token login"],
    ["POST /api/platform/auth/verify-2fa", "Complete TOTP 2FA challenge"],
    ["GET /api/platform/auth/me", "Current user profile"],
    ["POST /api/platform/auth/setup-2fa", "Enable TOTP authenticator"],
  ]
)}
<h3>Doctor verification (DigiLocker)</h3>
${table(
  ["Endpoint", "Purpose"],
  [
    ["GET /api/platform/doctors/digilocker/start", "Start official DigiLocker OAuth flow"],
    ["GET /api/platform/doctors/digilocker/callback", "OAuth callback — fetch degree document"],
    ["GET /api/platform/doctors/verification-status", "Check verification state"],
  ]
)}
<h3>Consultations &amp; ratings</h3>
${table(
  ["Endpoint", "Purpose"],
  [
    ["GET/POST /api/platform/consultations", "List / start consultations"],
    ["POST /api/platform/consultations/:id/message", "Send consultation message"],
    ["POST /api/platform/consultations/:id/recording", "Attach consultation recording"],
    ["POST /api/platform/ratings/doctor", "Patient rates doctor (10-point bilateral)"],
    ["POST /api/platform/ratings/patient", "Doctor rates patient"],
    ["GET /api/platform/ratings/review-queue", "Flagged ratings for human review"],
  ]
)}
<h3>Disease board (social)</h3>
<p>Doctors and patients can post questions tagged by organ/disease. Posts support visibility: PUBLIC, DOCTORS_ONLY, PRIVATE. Includes tips, likes, and doctor responses.</p>
<div class="info">Automation produces validation flags for ratings; final truth decisions remain reviewer-driven. All data is synthetic/demo.</div>`;

const s5 = `
<p>Next.js 16 app in ${code("frontend/")} — runs on <b>http://localhost:3001</b>. Configure ${code("MCP_API_BASE_URL")} in ${code("frontend/.env.local")} to point at the Node API (default ${code("http://127.0.0.1:3333")}).</p>
${table(
  ["Route", "Feature"],
  [
    ["/login, /signup, /verify-2fa", "Platform authentication flows"],
    ["/platform", "Doctor/patient social platform dashboard"],
    ["/(main)/hub", "Disease hub — browse all 20 diseases"],
    ["/(main)/diseases/[slug]", "Per-disease detector, forms, imaging upload"],
    ["/(main)/report", "Lab report analyzer — PDF/text upload"],
    ["/(main)/report/organs", "Organ health wizard — 10 systems, 76 elements"],
    ["/(main)/chat", "Patient chat interface"],
    ["/(main)/history", "Analysis history"],
    ["/(main)/about", "About the project"],
    ["/(main)/ml/setup", "ML setup guide dashboard"],
    ["/(main)/ml/training-status", "Training status for models/corpora"],
    ["/(main)/ml/api-tokens", "API token management for ML services"],
    ["/medical-hub", "Medical knowledge hub"],
    ["/flashcards", "Health flashcards from report analysis"],
    ["/mcp-tester", "MCP tool testing UI"],
    ["/agents", "Agent integration page"],
  ]
)}
<h3>Key UI components</h3>
${table(
  ["Component", "Purpose"],
  [
    ["StunningReportAnalyzer", "Primary report upload and analysis UI"],
    ["MedicalAnalysisPanel", "MBBS RAG lab element interpretations"],
    ["YogaPanel + YogaPoseIllustration", "Disease-specific yoga with pose diagrams"],
    ["HealthFlashcardsReport", "Flashcard generation from lab findings"],
    ["ReportAnalyzerPanel / ResultPanels", "Structured analysis result display"],
    ["OrganHealthWizard", "Step-by-step organ system health check"],
    ["MlSetupGuide / MlTrainingStatus", "ML pipeline setup and status"],
    ["PlatformApp", "Doctor/patient platform shell"],
    ["AuthGate / AuthTabs", "Authentication UI"],
  ]
)}`;

const s6 = `
<h3>Three RAG corpora</h3>
${table(
  ["Corpus", "Source", "Train command", "Use case"],
  [
    ["Wikipedia Bank", "100 seeded questions (qb_001–qb_100)", code("npm run db:train-bank"), "Structured health Q&A from Wikipedia intros"],
    ["Dynamic Wikipedia", "On-demand fetch per new question", "Automatic on first ask", "Free-form natural language questions"],
    ["Ayurveda / Yoga", "7 Vedic texts (Hatha Yoga Pradipika, Charaka Samhita, etc.)", code("npm run db:train-ayurveda"), "Disease yoga/pranayama recommendations"],
    ["Medical MBBS", "37 public-domain textbooks (pre-1928)", code("npm run db:train-medical"), "Lab element interpretation with citations"],
    ["Doctor RAG", "Seeded doctor profiles", code("npm run db:train-doctors"), "Doctor recommendations in care flows"],
  ]
)}
<h3>Embedding providers</h3>
<p>Controlled by ${code("RAG_EMBEDDING_PROVIDER")}: ${badge("auto")} ${badge("gemini")} ${badge("openai")} ${badge("local")} (Xenova Transformers — no API cost).</p>
<h3>Data models (Prisma)</h3>
${table(
  ["Model", "Purpose"],
  [
    ["Question + RagChunk", "RAG questions and vector-indexed chunks"],
    ["Answer", "Persisted responses from manual flows and RAG"],
    ["RagTrainingRun", "Training job audit trail"],
    ["DiseaseWebInfo", "Wikipedia summary per disease slug"],
    ["DiseaseYogaPranayamInfo", "Yoga practice entries per disease"],
    ["DiseaseTrainingAsset / DiseaseTrainedModel", "Per-disease ML corpus and artifacts"],
    ["PlatformUser / PlatformDoctor / PlatformPatient", "Doctor/patient platform accounts"],
    ["Consultation / ConsultationMessage", "Teleconsultation workflow"],
    ["DiseasePost / DiseaseTip", "Social disease board content"],
    ["ErrorFixPattern", "Self-healer learned fix patterns"],
  ]
)}`;

const s7 = `
<p>Six clinical risk calculators in ${code("src/diseases/riskCalculator.ts")}. Risk bands: <b>Low</b> &lt;0.35 · <b>Medium</b> 0.35–0.65 · <b>High</b> &gt;0.65.</p>
${table(
  ["Disease", "Algorithm", "Clinical reference"],
  [
    ["Diabetes", "Logistic regression (hand-coded)", "ADA diagnostic criteria"],
    ["Heart disease", "Framingham 2008 sex-specific log-risk", "D'Agostino et al., Circulation 2008"],
    ["Kidney disease", "CKD-EPI 2021 + KDIGO staging", "KDIGO 2012 guideline"],
    ["Liver disease", "NAFLD Fibrosis Score (NFS)", "Angulo et al., Hepatology 2007"],
    ["Hypertension", "ACC/AHA 2017 BP classification", "Whelton et al., JACC 2018"],
    ["Stroke", "CHA₂DS₂-VASc score", "Lip et al., Chest 2010"],
  ]
)}
<h3>Signal predictors</h3>
${table(
  ["Disease", "Method", "Inputs"],
  [
    ["Parkinson's", "Acoustic voice heuristics (jitter, shimmer, HNR)", "jitter%, shimmer%, HNR dB, tremor flag"],
    ["Sleep apnea", "STOP-BANG questionnaire (8 factors)", "Snoring, tiredness, observed apnea, BP, BMI, age, neck, gender"],
  ]
)}
<h3>Self-trained models</h3>
${table(
  ["Model", "Training", "Artifact"],
  [
    ["Diabetes LR", code("npm run train:diabetes"), code("src/diseases/models/diabetes-lr.json")],
    ["TB TF-IDF+sklearn", code("npm run train:tb2-ml"), code("data/tuberculosis/tb2_sklearn_pipeline.joblib")],
    ["Imaging HOG+sklearn (11 diseases)", code("npm run train:imaging"), code("ml/artifacts/imaging/*/pipeline.joblib")],
  ]
)}
<h3>Report analyzer — 8 steps</h3>
${stepList([
  "PDF text extraction (pdf-parse)",
  "Medical keyword gate (≥3 clinical signals)",
  "Disease detection — keyword lexicons for 20 diseases",
  "TB ML enhancement — sklearn probability merge",
  "Organ report building — 10 organ system panels",
  "Lab catalog parsing — 76 elements with alias matching",
  "Medical RAG — MBBS textbook cosine similarity + LLM synthesis",
  "Yoga recommendation — instant static lookup + async RAG enhancement",
])}`;

const s8 = `
<h3>Quick start</h3>
${codeBlock(`# 1. Install & configure
npm install
copy .env.example .env          # Set DATABASE_URL

# 2. Database
npm run setup:all               # migrate + generate + seed

# 3. Start backend (Terminal 1)
$env:MCP_TRANSPORT = "http"
npm run dev                     # → http://localhost:3333

# 4. Start frontend (Terminal 2)
cd frontend && npm install && npm run dev   # → http://localhost:3001`)}
<h3>Optional training pipeline</h3>
${stepList([
  `${code("npm run train:diabetes")} — Diabetes LR model (~10 sec)`,
  `${code("npm run db:seed-yoga")} — Static yoga knowledge for 20 diseases`,
  `${code("npm run db:train-ayurveda")} — Index 7 Vedic texts (~5–10 min)`,
  `${code("npm run db:download-medical")} + ${code("npm run db:train-medical")} — 37 MBBS books (~30–60 min)`,
  `${code("npm run db:train-bank")} — 100-question Wikipedia bank (network-heavy)`,
  `${code("npm run train:imaging:all")} — Download datasets + train imaging classifiers (Python)`,
  `${code("npm run train:tb2-ml")} — TB sklearn classifier (Python)`,
])}
<h3>Tests</h3>
${table(
  ["Command", "Coverage"],
  [
    [code("npx tsx tests/test-clinical.ts"), "19 tests — all 6 clinical predictors"],
    [code("npx tsx tests/test-signal.ts"), "13 tests — Parkinson's + STOP-BANG"],
    [code("npx tsx tests/test-report-analyzer.ts"), "15 synthetic lab reports (severe/average/minor)"],
    [code("npm run smoke:health"), "HTTP health check"],
    [code("npm run test:e2e"), "Medical hub + platform flow tests"],
  ]
)}
<h3>Deployment</h3>
<p>Docker (${code("Dockerfile")}), Render (${code("render.yaml")}), ngrok for public MCP URL. Set ${code("DATABASE_URL")}, ${code("JWT_SECRET")}, and optional API keys in host environment — never commit secrets.</p>
<h3>Environment variables (key)</h3>
${table(
  ["Variable", "Purpose"],
  [
    ["DATABASE_URL", "PostgreSQL connection (required)"],
    ["MCP_TRANSPORT / PORT", "http transport and port (default 3333)"],
    ["RAG_EMBEDDING_PROVIDER", "auto | gemini | openai | local"],
    ["GEMINI_API_KEY / GROQ_API_KEY", "LLM and embedding APIs"],
    ["DISEASE_ML_URL", "Flask imaging sidecar URL"],
    ["JWT_SECRET", "Platform auth signing (≥16 chars in production)"],
    ["HEALER_*", "Self-healer configuration"],
  ]
)}`;

// ── Assemble HTML ──────────────────────────────────────────────────────────

const TOC = [
  ["intro", "Executive Summary — What This Project Does (A to Z)"],
  ["arch", "System Architecture & Repository Layout"],
  ["mcp", "MCP Server — Tools, FHIR, Disease Pipelines"],
  ["api", "REST API — Endpoints & Report Analyzer"],
  ["platform", "Doctor & Patient Platform"],
  ["frontend", "Next.js Frontend Application"],
  ["rag", "RAG, Knowledge Corpora & Database Models"],
  ["ml", "AI/ML — Clinical, Signal, Imaging & Report Pipeline"],
  ["deploy", "Setup, Training, Tests & Deployment"],
];

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>MCPServer — Full Project Overview (A to Z)</title>
<style>${CSS}</style>
</head>
<body>

<div class="cover">
  <div class="cover-logo">🏥</div>
  <h1>MCPServer — Full Project Overview</h1>
  <div class="cover-subtitle">SHARP-on-MCP Healthcare Platform · A-to-Z Technical &amp; Feature Reference</div>
  <div class="cover-meta">agents-assemble-sharp-mcp · Generated ${NOW} · Node.js · TypeScript · Next.js · Prisma · MCP</div>
  <div class="stats-grid">
    <div class="stat-box"><div class="stat-value">20</div><div class="stat-label">Disease Pipelines</div></div>
    <div class="stat-box"><div class="stat-value">30+</div><div class="stat-label">MCP Tools</div></div>
    <div class="stat-box"><div class="stat-value">76</div><div class="stat-label">Lab Elements</div></div>
    <div class="stat-box"><div class="stat-value">37</div><div class="stat-label">MBBS Textbooks</div></div>
    <div class="stat-box"><div class="stat-value">10</div><div class="stat-label">Organ Panels</div></div>
    <div class="stat-box"><div class="stat-value">11</div><div class="stat-label">Imaging Classifiers</div></div>
    <div class="stat-box"><div class="stat-value">100</div><div class="stat-label">RAG Bank Questions</div></div>
    <div class="stat-box"><div class="stat-value">19</div><div class="stat-label">Frontend Pages</div></div>
  </div>
  <div class="cover-note">
    Built for the Agents Assemble hackathon · SHARP-on-MCP compliant · Synthetic/educational data only<br>
    Walkthrough video: YouTube Qvs_QK4meHc · NOT FOR CLINICAL USE
  </div>
</div>

<div class="toc">
  <h2>Table of Contents</h2>
  <ol>${TOC.map(([id, label]) => `<li><a href="#${id}">${label}</a></li>`).join("")}</ol>
</div>

${section("intro", "1 — Executive Summary (A to Z)", "📋", s0)}
${section("arch", "2 — System Architecture & Repository", "🏗️", s1)}
${section("mcp", "3 — MCP Server & Tools", "🔌", s2)}
${section("api", "4 — REST API & Report Analyzer", "🌐", s3)}
${section("platform", "5 — Doctor & Patient Platform", "👨‍⚕️", s4)}
${section("frontend", "6 — Next.js Frontend", "💻", s5)}
${section("rag", "7 — RAG & Knowledge Systems", "📚", s6)}
${section("ml", "8 — AI/ML Pipelines", "🧠", s7)}
${section("deploy", "9 — Setup, Tests & Deployment", "🚀", s8)}

<div style="text-align:center;padding:28px;color:#999;font-size:10.5px;border-top:1px solid #eee;margin-top:18px">
  MCPServer Full Project Overview · Generated ${NOW} · MIT License · Educational use only
</div>
</body>
</html>`;

writeFileSync(OUT_HTML, HTML, "utf-8");

// ── PDF via headless Chrome/Edge ───────────────────────────────────────────

const BROWSERS = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

const fileUrl = "file:///" + OUT_HTML.replace(/\\/g, "/");
let pdfOk = false;

for (const browser of BROWSERS) {
  if (!existsSync(browser)) continue;
  const result = spawnSync(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--run-all-compositor-stages-before-draw",
      "--virtual-time-budget=10000",
      `--print-to-pdf=${OUT_PDF}`,
      fileUrl,
    ],
    { timeout: 120_000, stdio: "pipe" }
  );
  if (existsSync(OUT_PDF) && result.status === 0) {
    pdfOk = true;
    break;
  }
}

const kb = Math.round(Buffer.byteLength(HTML, "utf-8") / 1024);
const pdfKb = pdfOk ? Math.round(statSync(OUT_PDF).size / 1024) : 0;

process.stdout.write(`\n✅ Project overview generated!\n`);
process.stdout.write(`   HTML : project-overview.html (${kb} KB)\n`);
if (pdfOk) {
  process.stdout.write(`   PDF  : project-overview.pdf (${pdfKb} KB)\n`);
} else {
  process.stdout.write(`   PDF  : not auto-generated — open project-overview.html → Ctrl+P → Save as PDF\n`);
}
process.stdout.write(`   Path : ${OUT_HTML}\n\n`);
