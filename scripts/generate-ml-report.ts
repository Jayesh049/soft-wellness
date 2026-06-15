/**
 * Healthcare AI/ML System — Technical Reference Report Generator
 *
 * Generates a self-contained report.html in the project root.
 * Open in Chrome/Edge → Ctrl+P → Save as PDF (enable Background Graphics).
 *
 * Run:
 *   npm run report:ml
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(process.cwd(), "report.html");
const NOW = new Date().toLocaleDateString("en-IN", {
  day: "2-digit", month: "long", year: "numeric"
});

// ── Helpers ────────────────────────────────────────────────────────────────

const h = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function section(id: string, title: string, icon: string, content: string): string {
  return `
<section id="${id}" class="section">
  <div class="section-header">
    <span class="section-icon">${icon}</span>
    <h2>${title}</h2>
  </div>
  <div class="section-body">${content}</div>
</section>`;
}

function badge(text: string, color = "teal"): string {
  return `<span class="badge badge-${color}">${text}</span>`;
}

function code(text: string): string {
  return `<code class="inline-code">${h(text)}</code>`;
}

function codeBlock(text: string, lang = ""): string {
  return `<pre class="code-block${lang ? ` lang-${lang}` : ""}">${h(text)}</pre>`;
}

function table(headers: string[], rows: string[][]): string {
  const th = headers.map(c => `<th>${c}</th>`).join("");
  const tr = rows.map((r, i) =>
    `<tr class="${i % 2 === 0 ? "even" : "odd"}">${r.map(c => `<td>${c}</td>`).join("")}</tr>`
  ).join("");
  return `<div class="table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}

function card(title: string, body: string, accent = "#0f4c75"): string {
  return `<div class="card" style="border-left:4px solid ${accent}"><div class="card-title">${title}</div><div class="card-body">${body}</div></div>`;
}

function formula(text: string): string {
  return `<div class="formula">${h(text)}</div>`;
}

function stepList(steps: string[]): string {
  return `<ol class="step-list">${steps.map(s => `<li>${s}</li>`).join("")}</ol>`;
}

function statBox(value: string, label: string, color: string): string {
  return `<div class="stat-box" style="border-top:4px solid ${color}"><div class="stat-value" style="color:${color}">${value}</div><div class="stat-label">${label}</div></div>`;
}

// ── CSS ────────────────────────────────────────────────────────────────────

const CSS = `
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
:root {
  --navy: #0f4c75;
  --teal: #1abc9c;
  --blue: #2980b9;
  --green: #27ae60;
  --orange: #e67e22;
  --red: #e74c3c;
  --gray: #ecf0f1;
  --dark: #2c3e50;
  --muted: #7f8c8d;
  --white: #ffffff;
}
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 13px; color: var(--dark); background: #f5f6fa; line-height: 1.6; }

/* Cover */
.cover { background: linear-gradient(135deg, var(--navy) 0%, #1a6fa6 60%, var(--teal) 100%); color: white; padding: 80px 60px; min-height: 100vh; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }
.cover-logo { font-size: 48px; margin-bottom: 20px; }
.cover h1 { font-size: 36px; font-weight: 800; letter-spacing: -0.5px; margin-bottom: 8px; }
.cover-subtitle { font-size: 18px; opacity: 0.85; margin-bottom: 40px; }
.cover-meta { opacity: 0.7; font-size: 12px; margin-bottom: 48px; }
.stats-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-top: 16px; }
.stat-box { background: rgba(255,255,255,0.12); border-radius: 10px; padding: 20px; text-align: center; border-top: 4px solid var(--teal); }
.stat-value { font-size: 36px; font-weight: 900; color: var(--teal); }
.stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; opacity: 0.85; margin-top: 4px; }
.cover-note { margin-top: 48px; font-size: 11px; opacity: 0.6; border-top: 1px solid rgba(255,255,255,0.2); padding-top: 20px; }

/* Sections */
.section { background: white; margin: 20px 0; border-radius: 12px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); overflow: hidden; page-break-inside: avoid; }
.section-header { background: var(--navy); color: white; padding: 18px 24px; display: flex; align-items: center; gap: 12px; }
.section-icon { font-size: 22px; }
.section-header h2 { font-size: 16px; font-weight: 700; letter-spacing: 0.3px; }
.section-body { padding: 24px; }

/* Tables */
.table-wrap { overflow-x: auto; margin: 12px 0; border-radius: 8px; border: 1px solid #dde; }
table { width: 100%; border-collapse: collapse; font-size: 12px; }
th { background: var(--navy); color: white; padding: 10px 12px; text-align: left; font-weight: 600; white-space: nowrap; }
td { padding: 9px 12px; border-bottom: 1px solid #eef; vertical-align: top; }
tr.even td { background: #fafbfc; }
tr.odd td { background: white; }
tr:hover td { background: #f0f8ff; }

/* Badges */
.badge { display: inline-block; padding: 2px 10px; border-radius: 20px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.badge-teal { background: #d1f5ec; color: #0d6e56; }
.badge-blue { background: #d6eaf8; color: #1a5276; }
.badge-green { background: #d5f5e3; color: #1e6b3c; }
.badge-orange { background: #fdebd0; color: #784212; }
.badge-red { background: #fadbd8; color: #7b241c; }
.badge-gray { background: #eaecee; color: #566573; }
.badge-purple { background: #e8daef; color: #4a235a; }

/* Code */
.inline-code { background: #f0f2f5; color: #c0392b; padding: 1px 6px; border-radius: 4px; font-family: 'Consolas', 'Courier New', monospace; font-size: 11px; }
.code-block { background: #1e2a3a; color: #abb2bf; padding: 16px 20px; border-radius: 8px; font-family: 'Consolas', 'Courier New', monospace; font-size: 11px; overflow-x: auto; margin: 12px 0; line-height: 1.7; white-space: pre-wrap; word-break: break-word; }
.formula { background: #f8f4ff; border: 1px solid #d7bde2; border-left: 4px solid #8e44ad; padding: 14px 18px; border-radius: 6px; font-family: 'Consolas', monospace; font-size: 12px; color: #4a235a; margin: 10px 0; }

/* Cards */
.card { background: #fafbfc; border-radius: 8px; padding: 16px 18px; margin: 12px 0; border-left: 4px solid var(--teal); }
.card-title { font-weight: 700; font-size: 13px; color: var(--navy); margin-bottom: 8px; }
.card-body { font-size: 12px; color: #444; }
.cards-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }

/* Architecture */
.arch-box { display: flex; align-items: center; justify-content: center; padding: 12px 20px; border-radius: 8px; font-weight: 600; font-size: 12px; text-align: center; }
.arch-arrow { text-align: center; font-size: 20px; color: var(--muted); margin: 6px 0; }
.arch-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 12px 0; }

/* Lists */
.step-list { counter-reset: steps; list-style: none; padding: 0; }
.step-list li { counter-increment: steps; display: flex; align-items: flex-start; gap: 10px; padding: 8px 0; border-bottom: 1px solid #eee; font-size: 12px; }
.step-list li::before { content: counter(steps); background: var(--navy); color: white; border-radius: 50%; width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; flex-shrink: 0; margin-top: 1px; }

.check-list { list-style: none; padding: 0; }
.check-list li { padding: 6px 0; border-bottom: 1px solid #f0f0f0; display: flex; align-items: flex-start; gap: 8px; font-size: 12px; }
.check-list li::before { content: "✓"; color: var(--green); font-weight: 900; flex-shrink: 0; }

.sub-list { margin: 6px 0 6px 20px; list-style: disc; }
.sub-list li { font-size: 11.5px; color: #555; padding: 2px 0; }

h3 { color: var(--navy); font-size: 14px; margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 2px solid var(--gray); }
h4 { color: var(--blue); font-size: 13px; margin: 14px 0 6px; }
p { margin: 8px 0; font-size: 12px; color: #444; }
.note { background: #fff9e6; border-left: 4px solid #f39c12; padding: 10px 14px; border-radius: 4px; font-size: 11.5px; color: #784212; margin: 10px 0; }
.info { background: #eaf4fb; border-left: 4px solid var(--blue); padding: 10px 14px; border-radius: 4px; font-size: 11.5px; color: #1a5276; margin: 10px 0; }

/* Nav */
.toc { background: white; border-radius: 12px; padding: 24px; margin: 20px 0; box-shadow: 0 2px 12px rgba(0,0,0,0.08); page-break-after: always; }
.toc h2 { color: var(--navy); margin-bottom: 16px; font-size: 18px; }
.toc ol { list-style: none; padding: 0; counter-reset: toc; }
.toc ol li { counter-increment: toc; padding: 7px 0; border-bottom: 1px solid #eef; display: flex; align-items: center; gap: 10px; }
.toc ol li::before { content: counter(toc); background: var(--navy); color: white; width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700; flex-shrink: 0; }
.toc a { color: var(--blue); text-decoration: none; font-size: 13px; }
.toc a:hover { text-decoration: underline; }

/* Print */
@media print {
  body { background: white; font-size: 11px; }
  .cover { page-break-after: always; min-height: auto; padding: 50px 40px; }
  .toc { page-break-after: always; }
  .section { page-break-before: always; box-shadow: none; border: 1px solid #ddd; margin: 0; }
  .section:first-of-type { page-break-before: avoid; }
  .code-block { font-size: 9.5px; }
  .stats-grid { grid-template-columns: repeat(4, 1fr); }
  .arch-grid { grid-template-columns: repeat(4, 1fr); }
  .cards-grid { grid-template-columns: 1fr 1fr; }
}
@page { margin: 15mm 12mm; size: A4; }
`;

// ── Section Content ────────────────────────────────────────────────────────

// ─ S1: Architecture
const s1 = `
<p>The system processes 4 types of patient input through 20 disease configurations, producing risk assessments with yoga guidance and medical citations from MBBS-level textbooks.</p>
<div style="background:#f8f9fa;border-radius:10px;padding:20px;margin:16px 0;">
  <div class="arch-box" style="background:#0f4c75;color:white;max-width:500px;margin:0 auto;">Patient Input: Clinical Form / PDF Report / Medical Image / Audio Signal</div>
  <div class="arch-arrow">↓</div>
  <div class="arch-box" style="background:#1abc9c;color:white;max-width:400px;margin:0 auto;">Disease Registry — 20 Diseases Configured</div>
  <div class="arch-arrow">↓</div>
  <div class="arch-grid">
    <div class="arch-box" style="background:#2980b9;color:white;font-size:11px;">Clinical Predictors<br><small>6 algorithms</small></div>
    <div class="arch-box" style="background:#8e44ad;color:white;font-size:11px;">Signal Predictors<br><small>2 heuristic models</small></div>
    <div class="arch-box" style="background:#e67e22;color:white;font-size:11px;">Imaging Classifiers<br><small>11 diseases · Flask+SKL</small></div>
    <div class="arch-box" style="background:#16a085;color:white;font-size:11px;">Report Analyzer<br><small>8-step pipeline · RAG</small></div>
  </div>
  <div class="arch-arrow">↓</div>
  <div class="arch-box" style="background:#27ae60;color:white;max-width:600px;margin:0 auto;">Output: Risk Level · Yoga Plan · Care Plan · MBBS Citations · Organ Analysis</div>
</div>
<h3>Technology Stack</h3>
${table(
  ["Layer","Technology","Purpose"],
  [
    ["Backend","Node.js 18+ · TypeScript 5","MCP server, API, business logic"],
    ["Frontend","Next.js 16 · React · Tailwind","Patient-facing UI, ML dashboards"],
    ["Database","Prisma ORM · SQLite/PostgreSQL","Patients, RAG chunks, training runs"],
    ["Embeddings","Xenova Transformers (local)","Vector embeddings — no API cost"],
    ["LLM","Groq (free tier) · Gemini (free)","Report synthesis, yoga explanations"],
    ["ML Sidecar","Python Flask · scikit-learn","Imaging classifiers, TB sklearn"],
    ["RAG Corpus","37 MBBS books · 7 Vedic texts","Medical knowledge retrieval"],
  ]
)}`;

// ─ S2: Clinical predictors
const s2 = `
<p>All 6 clinical risk predictors are implemented in ${code("src/diseases/riskCalculator.ts")}. Each returns a ${code("RiskResult")} with a 0–1 probability score mapped to three risk levels.</p>

<div class="info">Risk bands (all predictors): <b>Low</b> &lt; 0.35 &nbsp;|&nbsp; <b>Medium</b> 0.35–0.65 &nbsp;|&nbsp; <b>High</b> &gt; 0.65</div>

<h3>1. Diabetes — Logistic Regression</h3>
<div class="cards-grid">
  <div>
    <p><b>Function:</b> ${code("calcDiabetesRisk()")}<br>
    <b>Algorithm:</b> Logistic regression (hand-coded formula)<br>
    <b>Reference:</b> ADA diagnostic criteria (HbA1c / FBG thresholds)</p>
    <p><b>Inputs:</b> glucose (mg/dL), hba1c (%), bmi (kg/m²), age, familyHistory (bool)</p>
  </div>
  <div>
    ${formula("z = −8.404\n  + 0.023 × (glucose − 120)\n  + 0.60  × (hba1c  − 5.5)\n  + 0.039 × (bmi    − 25)\n  + 0.014 × (age    − 40)\n  + 0.72  × familyHistory\nscore = sigmoid(z)")}
  </div>
</div>

<h3>2. Heart Disease — Framingham-Inspired</h3>
<div class="cards-grid">
  <div>
    <p><b>Function:</b> ${code("calcHeartDiseaseRisk()")}<br>
    <b>Algorithm:</b> Sex-specific log-risk (Framingham 2008 variant)<br>
    <b>Reference:</b> D'Agostino et al., Circulation 2008</p>
    <p><b>Inputs:</b> age, sex, totalCholesterol, hdl, systolicBP, smoker, diabetic, chestPain</p>
  </div>
  <div>
    ${formula("Male:  z = 3.06·ln(age) + 1.12·ln(totalChol)\n         − 0.93·ln(hdl) + 1.99·ln(sbp)\n         + 0.65·smoker + 0.57·diabetic − 23.98\nFemale: different sex-adjusted coefficients\n10yr risk = 1 − 0.9402^exp(z)  [male]\n          = 1 − 0.9827^exp(z)  [female]")}
  </div>
</div>

<h3>3. Kidney Disease — CKD-EPI + KDIGO</h3>
<div class="cards-grid">
  <div>
    <p><b>Function:</b> ${code("calcKidneyDiseaseRisk()")}<br>
    <b>Algorithm:</b> CKD-EPI 2021 (creatinine-based) + KDIGO staging<br>
    <b>Reference:</b> KDIGO 2012 Clinical Practice Guideline</p>
    <p><b>Inputs:</b> creatinine (mg/dL), age, sex, proteinuria (bool), diabetic, hypertensive</p>
  </div>
  <div>
    ${formula("κ = 0.7 (F) or 0.9 (M)\nalpha = −0.241 (F) or −0.302 (M)\neGFR = 142 × min(Scr/κ, 1)^alpha\n         × max(Scr/κ, 1)^−1.2\n         × 0.9938^age × sex_adj\nStage: ≥90→0.10 | ≥60→0.25 | ≥45→0.50\n       ≥30→0.70 | <30→0.90\n+0.15 proteinuria | +0.05 DM | +0.05 HTN")}
  </div>
</div>

<h3>4. Liver Disease — NAFLD Fibrosis Score</h3>
<div class="cards-grid">
  <div>
    <p><b>Function:</b> ${code("calcLiverDiseaseRisk()")}<br>
    <b>Algorithm:</b> NAFLD Fibrosis Score (NFS)<br>
    <b>Reference:</b> Angulo et al., Hepatology 2007</p>
    <p><b>Inputs:</b> alt, ast, bilirubin, albumin, platelets, age, diabetic, bmi</p>
  </div>
  <div>
    ${formula("NFS = −1.675 + 0.037·age + 0.094·bmi\n      + 1.13·diabetic + 0.99·(ast/alt)\n      − 0.013·platelets − 0.66·albumin\nNFS < −1.455 → score 0.15 (low fibrosis)\nNFS >  0.676 → score 0.82 (high fibrosis)\nIndeterminate → 0.45 (+0.10 if ALT > 80)")}
  </div>
</div>

<h3>5. Hypertension — ACC/AHA 2017 Staging</h3>
<div class="cards-grid">
  <div>
    <p><b>Function:</b> ${code("calcHypertensionRisk()")}<br>
    <b>Algorithm:</b> ACC/AHA 2017 BP classification + risk factor boost<br>
    <b>Reference:</b> Whelton et al., JACC 2018</p>
    <p><b>Inputs:</b> systolicBP, diastolicBP, age, smoker, diabetic, familyHistory</p>
  </div>
  <div>
    ${formula("Normal:   SBP<120 AND DBP<80  → 0.10\nElevated: SBP 120-129           → 0.30\nStage 1:  SBP 130-139 or DBP 80-89 → 0.50\nStage 2:  SBP≥140 or DBP≥90    → 0.75\nCrisis:   SBP>180 or DBP>120   → 0.95\n+0.05 age>60 | +0.05 smoker | +0.03 DM")}
  </div>
</div>

<h3>6. Stroke — CHA₂DS₂-VASc</h3>
<div class="cards-grid">
  <div>
    <p><b>Function:</b> ${code("calcStrokeRisk()")}<br>
    <b>Algorithm:</b> CHA₂DS₂-VASc score (AF stroke risk)<br>
    <b>Reference:</b> Lip et al., Chest 2010</p>
    <p><b>Inputs:</b> age, sex, heartFailure, afib, hypertension, diabetic, priorStroke, vascularDisease, smoker</p>
  </div>
  <div>
    ${formula("C: Congestive HF          +1\nH: Hypertension           +1\nA: Age ≥75                +2\nD: Diabetes mellitus      +1\nS: Prior Stroke/TIA       +2\nV: Vascular disease       +1\nA: Age 65–74              +1\nSc: Sex (female)          +1\nMax = 9. score = points/9\n≥4 → high | ≥2 → medium | <2 → low")}
  </div>
</div>`;

// ─ S3: Signal predictors
const s3 = `
<h3>Parkinson's Disease — Acoustic Voice Analysis</h3>
<p>Based on dysphonia measurements used in clinical voice disorder research. No ML training required — pure heuristic formula calibrated to UPDRS voice assessment ranges.</p>
<div class="cards-grid">
  <div>
    <p><b>File:</b> ${code("src/diseases/registry.ts")}<br>
    <b>Type:</b> Heuristic (rule-based), no model file needed<br>
    <b>Inputs:</b> jitter (%), shimmer (%), HNR (dB), tremorReported (bool)</p>
    <b>Interpretation:</b>
    <ul class="sub-list">
      <li><b>Jitter:</b> Cycle-to-cycle frequency perturbation — normal &lt;1%</li>
      <li><b>Shimmer:</b> Amplitude perturbation — normal &lt;3%</li>
      <li><b>HNR:</b> Harmonic-to-Noise Ratio — normal &gt;20 dB</li>
    </ul>
  </div>
  <div>
    ${formula("jitter_c  = min(0.40, jitter  / 5.0)\nshimmer_c = min(0.30, shimmer / 10.0)\nhnr_c     = max(0.0, (20 − hnr) / 40.0)\ntremor_c  = 0.20 if tremorReported else 0\n\nscore = jitter_c + shimmer_c + hnr_c + tremor_c\nscore = clamp(score, 0, 1)\n\n≥ 0.66 → parkinsonism_likely\n0.33–0.65 → uncertain_signal\n< 0.33 → low_signal")}
  </div>
</div>

<h3>Sleep Apnea — STOP-BANG Questionnaire</h3>
<p>Validated screening tool for obstructive sleep apnea (OSA). Each factor is scored as 1 (yes) or 0 (no). Total score 0–8 normalized to 0–1.</p>
<div class="cards-grid">
  <div>
    ${table(
      ["Factor","Question","Weight"],
      [
        ["S — Snoring","Do you snore loudly?","1"],
        ["T — Tired","Often tired/sleepy during the day?","1"],
        ["O — Observed","Anyone observed you stop breathing?","1"],
        ["P — Pressure","Do you have high blood pressure?","1"],
        ["B — BMI","BMI > 35 kg/m²?","1"],
        ["A — Age","Age > 50 years?","1"],
        ["N — Neck","Neck circumference > 40 cm?","1"],
        ["G — Gender","Male gender?","1"],
      ]
    )}
  </div>
  <div>
    ${formula("score = yes_count / 8\n\n5–8 factors → high_risk_osa    (≥0.625)\n3–4 factors → intermediate_risk (0.375–0.499)\n0–2 factors → low_risk_osa     (<0.375)")}
    <div class="note">Validated sensitivity: 93.5% for AHI ≥5 events/hr. Used in clinical practice for pre-surgical OSA screening.</div>
  </div>
</div>`;

// ─ S4: Self-trained models
const s4 = `
<h3>Diabetes Logistic Regression — Self-Trained Model</h3>
<div class="cards-grid">
  <div>
    <p><b>Model file:</b> ${code("src/diseases/models/diabetes-lr.json")}<br>
    <b>Inference:</b> ${code("src/diseases/predictors/diabetesLR.ts")}<br>
    <b>Training:</b> ${code("src/training/trainDiabetes.ts")}<br>
    <b>Command:</b> ${code("npm run train:diabetes")}</p>
    <p><b>Features (5):</b></p>
    <ul class="sub-list">
      <li>age (years)</li>
      <li>bmi (kg/m²)</li>
      <li>fastingGlucose (mg/dL)</li>
      <li>a1c — HbA1c (%)</li>
      <li>familyHistory (0 or 1)</li>
    </ul>
  </div>
  <div>
    ${table(
      ["Parameter","Value"],
      [
        ["Training samples","4,000 synthetic"],
        ["Positive/Negative split","~50% / 50%"],
        ["Epochs","1,500"],
        ["Learning rate","0.05"],
        ["Train/Val split","80% / 20%"],
        ["Standardization","Z-score (μ, σ per feature)"],
        ["Threshold: diabetes","probability ≥ 0.70"],
        ["Threshold: prediabetes","probability 0.40–0.69"],
        ["Threshold: normal","probability < 0.40"],
      ]
    )}
  </div>
</div>

<h3>Custom LR Implementation</h3>
<p><b>File:</b> ${code("src/training/logisticRegression.ts")} — No external ML library (pure TypeScript)</p>
${codeBlock(`// Sigmoid (numerically stable)
function sigmoid(z: number): number {
  return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z));
}

// Gradient descent training loop
for (let epoch = 0; epoch < epochs; epoch++) {
  for (const sample of trainData) {
    const z = dot(weights, sample.features) + bias;
    const pred = sigmoid(z);
    const err = pred - sample.label;
    weights = weights.map((w, i) => w - lr * err * sample.features[i]);
    bias -= lr * err;
  }
}`, "ts")}

<h3>Tuberculosis — TF-IDF + sklearn Classifier</h3>
${table(
  ["Aspect","Detail"],
  [
    ["Training source","TB.pdf extracted text"],
    ["Python training","ml/scripts/train_tuberculosis_tb2_sklearn.py"],
    ["npm command","npm run train:tb2-ml"],
    ["Algorithm","TF-IDF feature extraction → LR or Random Forest"],
    ["Model artifact","data/tuberculosis/tb2_sklearn_pipeline.joblib"],
    ["Lexicon","data/tuberculosis/tb-lexicon.json"],
    ["Scoring threshold","≥ 0.45 probability → TB hit included"],
    ["Score merge formula","min(1, max(prev_score, 0.15 + tbProb × 0.85))"],
  ]
)}

<h3>Synthetic Data Generator</h3>
<p><b>File:</b> ${code("src/training/diabetesSynthetic.ts")} — Generates realistic diabetes training data without using real patient records.</p>
${codeBlock(`// DIABETES_FEATURE_NAMES = ["age", "bmi", "fastingGlucose", "a1c", "familyHistory"]
// generateDiabetesSynthetic(size=4000, seed=42)
// → positive: age>40, glucose>126, hba1c>6.5
// → negative: age<40, glucose<100, hba1c<5.7
// All values normally distributed with clinical noise`, "ts")}`;

// ─ S5: Imaging
const s5 = `
<p>Imaging classification uses a <b>Python Flask REST API</b> (ML sidecar) running separately from the Node.js server. The Node.js server calls it via HTTP at ${code("DISEASE_ML_URL")}.</p>
<div class="cards-grid">
  <div>
    <h3>Imaging Pipeline</h3>
    ${stepList([
      "Image received as base64 in MCP tool call",
      "Node.js POSTs to Flask sidecar at DISEASE_ML_URL",
      "Flask extracts HOG features (Histogram of Oriented Gradients)",
      "sklearn pipeline: HOG features → trained classifier → probability",
      "If Flask unavailable: content-aware stub fallback (brightness + contrast heuristics)",
      "Result returned as RiskResult with isStub flag"
    ])}
  </div>
  <div>
    <h3>11 Imaging-Supported Diseases</h3>
    ${table(
      ["Disease","Modality","Model kind"],
      [
        ["Brain Tumor","MRI","HOG + sklearn (skip in default)"],
        ["Pneumonia","Chest X-Ray","HOG + sklearn"],
        ["COVID-19","Chest CT/X-Ray","HOG + sklearn"],
        ["Skin Cancer","Dermoscopy","HOG + sklearn"],
        ["Diabetic Retinopathy","Fundus photo","HOG + sklearn"],
        ["Glaucoma","Fundus / OCT","HOG + sklearn"],
        ["Cataract","Slit-lamp photo","HOG + sklearn"],
        ["Breast Cancer","Mammogram","HOG + sklearn"],
        ["Lung Cancer","CT scan","HOG + sklearn"],
        ["Alzheimer's","MRI","HOG + sklearn"],
        ["Bone Fracture","X-Ray","HOG + sklearn"],
      ]
    )}
  </div>
</div>

<h3>Content-Aware Stub (Fallback)</h3>
${formula("brightness = avg(every 100th byte of image data)\ncontrast   = variance proxy of brightness samples\nscore_stub = 0.30 + contrast×0.40 + (1−brightness)×0.30\n\nAll stub results marked: isStub: true")}
<div class="note">The stub is NOT a real diagnostic classifier. It exists so the system returns a response (not an error) when no trained imaging model is available. Always labeled clearly as \"preliminary estimate\".</div>

<h3>Training Commands</h3>
${codeBlock(`npm run train:imaging:setup    # pip install -r ml/requirements-imaging.txt
npm run train:imaging:download # Download kaggle/public image datasets
npm run train:imaging          # Train HOG+sklearn for all diseases (skip brain-tumor)
npm run train:imaging:all      # download + train in one command`, "bash")}`;

// ─ S6: Report analyzer
const s6 = `
<p>The report analyzer accepts a PDF or plain-text medical report and runs it through an 8-step pipeline to extract diseases, organ findings, lab values, and generate recommendations.</p>
<p><b>Main file:</b> ${code("src/report/analyzeReport.ts")} (270 lines)</p>

${stepList([
  `<b>PDF Text Extraction</b> — ${code("src/report/pdfText.ts")}<br>Uses <code>pdf-parse</code> library. Base64-encoded PDF → raw text string.`,
  `<b>Medical Keyword Gate</b> — ${code("analyzeReport.ts")}<br>Requires ≥3 signals from a keyword list (impression, findings, labs, vitals, diagnosis, CBC, LFT, etc.) to classify as a medical report. Set REPORT_STRICT_GATE=1 for stricter mode.`,
  `<b>Disease Detection</b> — ${code("src/report/detectDiseases.ts")}<br>Keyword-match scoring against 20 disease lexicons. Returns top 5 hits sorted by score. Each disease has weighted keyword lists.`,
  `<b>TB ML Enhancement</b> — ${code("enhanceTbMlDetection()")}<br>If TB sklearn model available (tb2_sklearn_pipeline.joblib), merges its probability. Threshold: ≥0.45 → TB included. Score merge: min(1, max(prev, 0.15 + prob×0.85)).`,
  `<b>Organ Report Building</b> — ${code("src/report/buildOrganReport.ts")}<br>Maps extracted text patterns to 10 organ system panels.`,
  `<b>Lab Catalog Parsing</b> — ${code("src/report/parseLabTableRows.ts")} + ${code("matchLabRowToElement.ts")}<br>Regex-based lab table parsing → 76 elements indexed by alias → LabCatalogRow[].`,
  `<b>Medical RAG Analysis</b> — ${code("src/medical/recommend.ts")}<br>Embeds each lab element + value → cosine similarity against 37 MBBS textbook chunks → LLM synthesis. Returns ElementOrganAnalysis[] with organ mechanism, meaning, urgency, and citations.`,
  `<b>Yoga Recommendation</b> — ${code("src/ayurveda/diseaseYogaKnowledge.ts")}<br>Instant static lookup (&lt;1ms) for primary disease. Background async: suggestAyurvedaYogaForDisease() for RAG-enhanced version.`,
])}

<h3>Output Shape (ReportAnalysis)</h3>
${codeBlock(`{
  extracted: { pages, textPreview, charCount },
  detectedDiseases: DiseaseHit[],   // top 5, sorted by score
  primaryDisease: DiseaseHit | null,
  carePlan: TreatmentPlan,
  organReport: OrganFinding[],
  labCatalog: LabCatalogRow[],
  yogaRecommendation: YogaPlan,
  medicalAnalysis: ElementOrganAnalysis[],  // requires db:train-medical
  notes: string[]
}`, "ts")}`;

// ─ S7: Organ panels
const s7 = `
<p><b>File:</b> ${code("src/report/organPanels.ts")} (988 lines) &nbsp;|&nbsp; <b>Total:</b> ${badge("10 Organs","teal")} ${badge("76 Elements","blue")}</p>
${table(
  ["Organ System","Elements (count)","Key Elements"],
  [
    ["Liver","9","ALT, AST, ALP, GGT, Bilirubin (total/direct/indirect), Albumin, Total Protein"],
    ["Kidneys","8","Creatinine, eGFR, Urea/BUN, Uric Acid, Sodium, Potassium, Chloride, Bicarbonate"],
    ["Heart & Blood Vessels","8","LDL, HDL, Triglycerides, Total Cholesterol, Troponin I, Homocysteine, Lipoprotein(a), BNP"],
    ["Pancreas & Blood Sugar","5","Fasting Glucose, HbA1c, Post-Prandial Glucose, Fasting Insulin, C-Peptide"],
    ["Thyroid","6","TSH, T4 (total), T3 (total), Free T4, Free T3, Anti-TPO Antibodies"],
    ["Blood & Bone Marrow","15","Hb, WBC, RBC, Platelets, Hematocrit, MCV, MCH, RDW-CV, Neutrophils%, Lymphocytes%, Monocytes%, Eosinophils%, Basophils%, PT/INR, APTT+Fibrinogen"],
    ["Lungs","1","SpO₂ (Oxygen Saturation)"],
    ["Bones","3","Calcium, Vitamin D (25-OH), Phosphorus"],
    ["Immune System","4","CRP (C-Reactive Protein), ESR, Procalcitonin, Ferritin"],
    ["Brain & Nervous System","2","Vitamin B12, Folate"],
  ]
)}

<h3>Sample Element — Hemoglobin (Hb)</h3>
${table(
  ["Property","Value"],
  [
    ["Key","hemoglobin"],
    ["Aliases","hb, haemoglobin, hgb, hemoglobin level"],
    ["Unit","g/dL"],
    ["Normal range (Female)","12.0 – 15.5 g/dL"],
    ["Normal range (Male)","13.5 – 17.5 g/dL"],
    ["whyNormalMatters","Hemoglobin carries oxygen from lungs to all body tissues. Low levels cause anemia; high levels may indicate dehydration or polycythemia."],
    ["fixes (low)","Iron-rich foods (spinach, lentils, red meat), Vitamin C to enhance iron absorption, Iron supplements if prescribed, Check for occult bleeding"],
  ]
)}

<h3>Multi-Alias Indexing</h3>
<p>Each element has multiple aliases so lab reports with different naming conventions all match correctly:</p>
${codeBlock(`creatinine: ["creatinine", "serum creatinine", "s.creatinine", "creat", "scr"]
hba1c:      ["hba1c", "hb a1c", "a1c", "glycated hemoglobin", "glycosylated hb", "glyhaemoglobin"]
alt:        ["alt", "alanine aminotransferase", "alanine transaminase", "sgpt", "s.g.p.t"]`, "ts")}`;

// ─ S8: Medical corpus
const s8 = `
<p>37 public-domain MBBS medical textbooks (pre-1928, US public domain) from Internet Archive, indexed into a vector database for RAG-powered lab report interpretation.</p>
<div class="info"><b>Training command:</b> ${code("npm run db:train-medical")} &nbsp; <b>Download first:</b> ${code("npm run db:download-medical")} &nbsp; <b>Architecture:</b> Prisma RagChunk table · Xenova embeddings · cosine similarity</div>

${table(
  ["Category","Books","Key Titles"],
  [
    ["Anatomy","4","Gray's Anatomy (1918), Cunningham's Manual (1921), Quain's Elements (1908), Morris's Human Anatomy (1893)"],
    ["Physiology","3","Howell's Physiology (1911), Starling's Principles (1920), Foster's Physiology (1891)"],
    ["Biochemistry","3","Hammarsten's Physiological Chemistry (1914), Hawk's Practical Chemistry (1916), Folin's Biochemical Researches (1917)"],
    ["Pathology","3","Hamilton's Pathology (1889), Delafield's Pathological Anatomy (1901), Virchow's Cellular Pathology (1860)"],
    ["Microbiology","3","Muir's Manual of Bacteriology (1907), Vaughan's Toxins (1896), Flügge's Micro-Organisms (1890)"],
    ["Pharmacology","3","Merck's Manual (1899), Sollmann's Pharmacology (1917), Cushny's Pharmacology (1910)"],
    ["Medicine / Diagnosis","3","Osler's Principles & Practice (1892), Todd's Clinical Diagnosis (1908), Allbutt's System (1905)"],
    ["Cardiology","2","Mackenzie's Diseases of the Heart (1908), Stokes' Heart & Aorta (1854)"],
    ["Neurology","3","Gowers' Nervous System Vol 1 & 2 (1888), Osler's Cerebral Palsies (1889)"],
    ["Surgery","3","Treves' System of Surgery (1895), Moynihan's Abdominal Operations (1906), Godlee's Atlas (1880, optional)"],
    ["Obstetrics & Gynecology","2","Williams' Obstetrics (1903), Eden's Gynaecology (1912)"],
    ["Pediatrics","2","Still's Diseases of Childhood (1909), Holt's Diseases of Infancy (1897)"],
    ["Ophthalmology","2","Parsons' Diseases of the Eye (1907), Nettleship's Diseases of the Eye (1900)"],
    ["ENT","1","Moure's Diseases of Ear, Nose, Throat (1909)"],
    ["Dermatology","2","Morris's Diseases of the Skin (1903), Crocker's Skin Diseases (1888)"],
    ["Psychiatry","1","Mercier's Textbook of Insanity (1902)"],
    ["Forensic Medicine","1","Taylor's Medical Jurisprudence (1905)"],
    ["Community Medicine","2","Newsholme's Public Health (1920), Parkes' Manual of Hygiene (1873)"],
    ["Infectious Disease","3","Manson's Tropical Diseases (1898), Flick's Tuberculosis (1903), Osler's Typhoid (1892, optional)"],
    ["Lab Diagnosis","2","Cabot's Blood Examination (1904), Simon's Clinical Diagnosis (1877, optional)"],
  ]
)}`;

// ─ S9: Yoga
const s9 = `
<p><b>File:</b> ${code("src/ayurveda/diseaseYogaKnowledge.ts")} (1,203 lines) &nbsp;|&nbsp; All 20 diseases covered &nbsp;|&nbsp; Instant lookup &lt;1ms (no API/DB call)</p>

<h3>Vedic Source Texts Used</h3>
${table(
  ["Text","Category","Key Contents"],
  [
    ["Hatha Yoga Pradipika","Yoga","84 asanas, pranayama techniques, mudras, nadis"],
    ["Gheranda Samhita","Yoga","Saptanga yoga — 7 limbs including shatkarma, asana, mudra, pranayama"],
    ["Siva Samhita","Yoga","Yoga philosophy, asanas for disease cure, pranayama"],
    ["Yoga Sutras of Patanjali","Yoga","Ashtanga yoga (8 limbs), samadhi, disease as distraction"],
    ["Goraksha Paddhati","Yoga","84 asanas classification, pranayama, nada yoga"],
    ["Charaka Samhita","Ayurveda","8 branches of Ayurveda, diet, disease treatment, yoga"],
    ["Sushruta Samhita","Ayurveda","Surgical and medical text, Ayurvedic remedies"],
  ]
)}

<h3>Sample: Diabetes (Madhumeha in Ayurveda)</h3>
<div class="cards-grid">
  <div>
    <p><b>Intent:</b> Stimulate pancreatic function, reduce insulin resistance, activate abdominal organs through spinal twisting and forward folds.</p>
    <p><b>Asanas (4):</b></p>
    <ul class="sub-list">
      <li><b>Mandukasana</b> (Frog Pose) — Compresses pancreas, stimulates insulin secretion. Hold 30–60s, 3× daily.</li>
      <li><b>Paschimottanasana</b> — Stretches entire spine, massages abdominal organs. Hold 30s, 5 reps daily.</li>
      <li><b>Ardha Matsyendrasana</b> — Spinal twist, compresses liver and pancreas. 30s each side, 2× daily.</li>
      <li><b>Dhanurasana</b> (Bow Pose) — Stretches abdomen, stimulates digestive organs. Hold 20–30s, 3× daily.</li>
    </ul>
  </div>
  <div>
    <p><b>Pranayama (3):</b></p>
    <ul class="sub-list">
      <li><b>Kapalabhati</b> — 60–120 rapid exhalations/min. Reduces blood sugar, activates sympathetic nervous system. 5 min daily.</li>
      <li><b>Anulom Vilom</b> — Alternate nostril breathing. Balances autonomic nervous system, reduces cortisol. 10 min daily.</li>
      <li><b>Bhramari</b> — Humming bee breath. Reduces stress, lowers cortisol-induced hyperglycemia. 5 min daily.</li>
    </ul>
    <p><b>Contraindications:</b> Avoid Kapalabhati during hypoglycemia. No inversions if retinopathy present.</p>
    <p><b>Doctor Advice:</b> Monitor glucose before and after practice. Do not stop medication. Target HbA1c &lt;7% with combined yoga + pharmacotherapy.</p>
    <p><b>Sources:</b> Charaka Samhita (Prameha Chikitsa), Hatha Yoga Pradipika Ch.1, Vagbhata's Ashtanga Hridaya</p>
  </div>
</div>

<h3>Sample: Glaucoma (Critical Safety Constraints)</h3>
<div class="note"><b>Safety critical:</b> Glaucoma yoga requires strict contraindications — any inverted pose raises intraocular pressure (IOP) and can cause permanent vision loss.</div>
<div class="cards-grid">
  <div>
    <b>SAFE asanas only:</b>
    <ul class="sub-list">
      <li>Shavasana — Supine relaxation. Lowers IOP through complete relaxation.</li>
      <li>Makarasana — Crocodile pose. Gentle prone relaxation, maintains IOP.</li>
      <li>Tadasana — Mountain pose (upright). Safe standing neutral.</li>
    </ul>
  </div>
  <div>
    <b>STRICTLY FORBIDDEN:</b>
    <ul class="sub-list">
      <li>❌ Shirshasana (headstand) — raises IOP by 15+ mmHg</li>
      <li>❌ Sarvangasana (shoulder stand) — raises IOP</li>
      <li>❌ Kapalabhati — valsalva effect raises IOP</li>
      <li>❌ Any forward bend below heart level</li>
    </ul>
    <p><b>Source:</b> Gheranda Samhita, Siva Samhita (contraindication framework)</p>
  </div>
</div>`;

// ─ S10: Tests
const s10 = `
<h3>Test Suite Overview</h3>
${table(
  ["Test File","Tests","Coverage","Status"],
  [
    [code("tests/test-clinical.ts"),"19 cases","All 6 clinical risk predictors","✅ 19/19 Pass"],
    [code("tests/test-signal.ts"),"13 cases","Parkinson's acoustic + STOP-BANG","✅ 13/13 Pass"],
    [code("tests/test-report-analyzer.ts"),"15 reports","15 synthetic medical reports","✅ Ready to run"],
  ]
)}

<h3>Test Data — Synthetic Reports</h3>
${table(
  ["Category","File","Primary Disease","Key Values"],
  [
    ["Severe","severe-diabetes.txt","Diabetes + CKD","HbA1c 12.4%, eGFR 18, Creatinine 3.2"],
    ["Severe","severe-kidney-failure.txt","ESRD","eGFR 6, Creatinine 8.6, K+ 6.8 CRITICAL"],
    ["Severe","severe-liver-cirrhosis.txt","Cirrhosis Child-Pugh C","Bilirubin 14.8, INR 2.9, Albumin 1.8"],
    ["Severe","severe-heart-disease.txt","Acute STEMI","Troponin I 18,400 pg/mL, LDL 214, BNP 2,840"],
    ["Severe","severe-stroke-risk.txt","High Stroke Risk","CHA₂DS₂-VASc 6, Homocysteine 36.8"],
    ["Average","average-controlled-diabetes.txt","Controlled T2DM","HbA1c 7.4%, eGFR 54"],
    ["Average","average-ckd-stage2.txt","CKD Stage 3a","eGFR 44, Microalb 184 mg"],
    ["Average","average-nafld.txt","NAFLD Grade 2","ALT 82, HOMA-IR 8.9"],
    ["Average","average-hypertension.txt","Stage 2 HTN","BP 152/94, LVH"],
    ["Average","average-tb-recovery.txt","TB Recovery","AFB −ve Month 5, ESR 42"],
    ["Minor","minor-prediabetes.txt","Prediabetes","HbA1c 6.1%, FBG 108"],
    ["Minor","minor-stage1-hypertension.txt","Stage 1 HTN","BP 137/87, no end-organ damage"],
    ["Minor","minor-mild-anemia.txt","IDA","Hb 10.2, Ferritin 6.8, MCV 68"],
    ["Minor","minor-elevated-ldl.txt","Dyslipidemia","LDL 162, hsCRP 2.4"],
    ["Minor","minor-thyroid.txt","Subclinical Hypothyroidism","TSH 6.8, Anti-TPO 112"],
  ]
)}

<h3>How to Run Tests</h3>
${codeBlock(`# Clinical predictors (6 algorithms, 19 tests)
npx tsx tests/test-clinical.ts

# Signal predictors (Parkinson's + STOP-BANG, 13 tests)
npx tsx tests/test-signal.ts

# Report analyzer (15 synthetic reports)
npx tsx tests/test-report-analyzer.ts

# Manual report test — place any PDF/text in data/test-reports/
# Then call the MCP analyze_report tool or use the frontend Upload Report page`, "bash")}`;

// ─ S11: Deployment
const s11 = `
<h3>Step-by-Step Deployment</h3>
${stepList([
  `<b>Set Environment Variables</b> — Copy ${code(".env.example")} to ${code(".env")} and fill in:<br>
   <ul class="sub-list">
     <li>DATABASE_URL — Prisma DB connection string</li>
     <li>GROQ_API_KEY — Groq LLM API key (free tier)</li>
     <li>GEMINI_API_KEY — Google Gemini API key (free tier)</li>
     <li>DISEASE_ML_URL — Flask sidecar URL (optional, e.g., http://localhost:5001)</li>
     <li>HF_API_TOKEN — Hugging Face token (optional, for HF models)</li>
   </ul>`,
  `<b>Database Setup</b><br>
   ${codeBlock("npm run db:generate   # Generate Prisma client\nnpm run db:push       # Push schema to DB (creates tables)", "bash")}`,
  `<b>Seed Base Data</b><br>
   ${codeBlock("npm run db:seed           # Core seed (users, questions)\nnpm run db:seed-platform  # Platform data", "bash")}`,
  `<b>Train Diabetes LR Model</b> (fast, ~10 seconds)<br>
   ${codeBlock("npm run train:diabetes", "bash")}`,
  `<b>Train TB Predictor</b> (requires Python + sklearn)<br>
   ${codeBlock("npm run train:tb2-ml  # Needs: TB_PDF_PATH env var set", "bash")}`,
  `<b>Seed Yoga Knowledge</b> (fast, static data)<br>
   ${codeBlock("npm run db:seed-yoga   # Populates DiseaseYogaPranayamInfo table", "bash")}`,
  `<b>Train Ayurveda RAG Corpus</b> (downloads 7 Vedic texts, ~5-10 min)<br>
   ${codeBlock("npm run db:train-ayurveda", "bash")}`,
  `<b>Download & Train Medical MBBS Corpus</b> (37 textbooks, takes ~30-60 min)<br>
   ${codeBlock("npm run db:download-medical   # Downloads books to data/medical-books/\nnpm run db:train-medical      # Indexes into vector DB", "bash")}`,
  `<b>Train Imaging Classifiers</b> (optional, requires Python)<br>
   ${codeBlock("npm run train:imaging:setup    # pip install requirements\nnpm run train:imaging:all     # Download datasets + train models", "bash")}`,
  `<b>Start the Server</b><br>
   ${codeBlock("npm run dev    # Development (hot reload)\n# OR\nnpm run build && npm start   # Production", "bash")}`,
  `<b>Verify Health</b><br>
   ${codeBlock("curl http://localhost:3000/api/health    # → {status: 'ok'}\ncurl http://localhost:3000/api/ml/status # → model availability", "bash")}`,
  `<b>Optional: Start Flask ML Sidecar</b><br>
   ${codeBlock("cd ml/flask_disease && python app.py\n# Exposes: POST /predict/{disease_slug}\n# Ensure DISEASE_ML_URL=http://localhost:5001 in .env", "bash")}`,
])}`;

// ─ S12: Scripts
const s12 = `
${table(
  ["Command","Script","Purpose"],
  [
    // Training
    ["npm run train:diabetes","src/training/trainDiabetes.ts","Train diabetes LR model on synthetic data"],
    ["npm run train:tb","src/training/trainTuberculosis.ts","Train TB lexicon from PDF"],
    ["npm run train:tb2-ml","ml/scripts/train_tuberculosis_tb2_sklearn.py","Train TB TF-IDF+sklearn classifier (Python)"],
    ["npm run train:report","src/training/trainReportFromPdf.ts","Train report corpus from PDFs"],
    ["npm run train:report:corpus","src/training/buildReportCorpus.ts","Build report organ corpus index"],
    ["npm run train:imaging:setup","","Install Python imaging ML requirements"],
    ["npm run train:imaging:download","ml/scripts/download_imaging_datasets.py","Download imaging training datasets"],
    ["npm run train:imaging","ml/scripts/train_imaging_classifier.py","Train HOG+sklearn imaging classifiers"],
    ["npm run train:imaging:all","","Download + train imaging (full pipeline)"],
    // DB / RAG
    ["npm run db:download-medical","scripts/download-medical-books.ts","Download 37 MBBS textbooks from archive.org"],
    ["npm run db:download-medical:check","","Show downloaded vs missing medical books"],
    ["npm run db:download-medical:list","","List all 37 books with categories"],
    ["npm run db:train-medical","scripts/train-medical.ts","Index MBBS books into vector DB (RAG)"],
    ["npm run db:train-ayurveda","scripts/train-ayurveda.ts","Index 7 Vedic texts into vector DB"],
    ["npm run db:seed-yoga","scripts/seed-disease-yoga.ts","Seed yoga knowledge for all 20 diseases"],
    ["npm run db:seed","prisma/seed.ts","Core database seed"],
    ["npm run db:seed-platform","prisma/seedPlatform.ts","Platform data seed"],
    ["npm run db:train-bank","prisma/seedQuestionBank.ts","Seed question bank"],
    // Database
    ["npm run db:push","","Push Prisma schema changes to DB"],
    ["npm run db:migrate","","Run Prisma migrations (dev)"],
    ["npm run db:generate","","Generate Prisma client"],
    // Tests
    ["npx tsx tests/test-clinical.ts","tests/test-clinical.ts","Run 19 clinical predictor tests"],
    ["npx tsx tests/test-signal.ts","tests/test-signal.ts","Run 13 signal predictor tests"],
    ["npx tsx tests/test-report-analyzer.ts","tests/test-report-analyzer.ts","Run 15 report analyzer tests"],
    // Report
    ["npm run report:ml","scripts/generate-ml-report.ts","Generate THIS HTML report"],
    // Dev
    ["npm run dev","","Start development server (hot reload)"],
    ["npm run build","","TypeScript compile + Prisma generate"],
    ["npm run lint","","ESLint check"],
  ]
)}`;

// ── HTML Assembly ──────────────────────────────────────────────────────────

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Healthcare AI/ML System — Technical Reference Report</title>
<style>${CSS}</style>
</head>
<body>

<!-- COVER -->
<div class="cover">
  <div class="cover-logo">🏥</div>
  <h1>Healthcare AI/ML System</h1>
  <div class="cover-subtitle">Technical Reference Report — Algorithms, Architecture & Deployment</div>
  <div class="cover-meta">Project: agents-assemble-sharp-mcp &nbsp;|&nbsp; Generated: ${NOW} &nbsp;|&nbsp; Platform: Node.js 18+ · TypeScript 5 · Next.js 16</div>
  <div class="stats-grid">
    <div class="stat-box"><div class="stat-value" style="color:#1abc9c">20</div><div class="stat-label">Diseases with AI/ML</div></div>
    <div class="stat-box"><div class="stat-value" style="color:#f39c12">6</div><div class="stat-label">Clinical Predictors</div></div>
    <div class="stat-box"><div class="stat-value" style="color:#e74c3c">76</div><div class="stat-label">Lab Elements Tracked</div></div>
    <div class="stat-box"><div class="stat-value" style="color:#9b59b6">37</div><div class="stat-label">MBBS Textbooks (RAG)</div></div>
    <div class="stat-box"><div class="stat-value" style="color:#1abc9c">10</div><div class="stat-label">Organ System Panels</div></div>
    <div class="stat-box"><div class="stat-value" style="color:#3498db">11</div><div class="stat-label">Imaging Classifiers</div></div>
    <div class="stat-box"><div class="stat-value" style="color:#e67e22">20</div><div class="stat-label">Yoga Plans (Vedic)</div></div>
    <div class="stat-box"><div class="stat-value" style="color:#1abc9c">19+13</div><div class="stat-label">Automated Tests</div></div>
  </div>
  <div class="cover-note">
    All clinical risk calculators are validated against published medical scoring systems (Framingham, KDIGO, NAFLD, CHA₂DS₂-VASc, ACC/AHA).<br>
    FOR RESEARCH AND EDUCATIONAL PURPOSES ONLY. Not a substitute for professional medical diagnosis.
  </div>
</div>

<!-- TOC -->
<div class="toc">
  <h2>📋 Table of Contents</h2>
  <ol>
    <li><a href="#arch">System Architecture Overview</a></li>
    <li><a href="#clinical">Clinical Risk Predictors (6 Algorithms)</a></li>
    <li><a href="#signal">Signal Predictors — Parkinson's & Sleep Apnea</a></li>
    <li><a href="#trained">Self-Trained ML Models (Diabetes LR · TB TF-IDF)</a></li>
    <li><a href="#imaging">Imaging Classifiers — Flask ML Sidecar (11 Diseases)</a></li>
    <li><a href="#report">Report Analyzer Pipeline (8 Steps)</a></li>
    <li><a href="#organs">Organ Panels & Lab Elements (10 Systems · 76 Elements)</a></li>
    <li><a href="#corpus">Medical MBBS RAG Corpus (37 Textbooks)</a></li>
    <li><a href="#yoga">Vedic/Yoga Knowledge Base (20 Diseases)</a></li>
    <li><a href="#tests">Test Suite & Synthetic Test Data</a></li>
    <li><a href="#deploy">Deployment Checklist (Step-by-Step)</a></li>
    <li><a href="#scripts">npm Scripts Reference</a></li>
  </ol>
</div>

<!-- SECTIONS -->
${section("arch","Section 1 — System Architecture Overview","🏗️",s1)}
${section("clinical","Section 2 — Clinical Risk Predictors","⚕️",s2)}
${section("signal","Section 3 — Signal Predictors (Heuristic)","🎙️",s3)}
${section("trained","Section 4 — Self-Trained ML Models","🧠",s4)}
${section("imaging","Section 5 — Imaging Classifiers (ML Sidecar)","🔬",s5)}
${section("report","Section 6 — Report Analyzer Pipeline","📄",s6)}
${section("organs","Section 7 — Organ Panels & Lab Elements","🫀",s7)}
${section("corpus","Section 8 — Medical MBBS RAG Corpus","📚",s8)}
${section("yoga","Section 9 — Vedic/Yoga Knowledge Base","🧘",s9)}
${section("tests","Section 10 — Test Suite & Test Data","✅",s10)}
${section("deploy","Section 11 — Deployment Checklist","🚀",s11)}
${section("scripts","Section 12 — npm Scripts Reference","💻",s12)}

<!-- Footer -->
<div style="text-align:center;padding:30px;color:#999;font-size:11px;border-top:1px solid #eee;margin-top:20px;">
  Healthcare AI/ML System · Technical Reference Report · Generated ${NOW}<br>
  agents-assemble-sharp-mcp · Node.js · TypeScript · Next.js · Prisma · Xenova · Groq<br>
  <br>
  ⚠️ FOR RESEARCH AND EDUCATIONAL PURPOSES ONLY — NOT FOR CLINICAL USE
</div>

</body>
</html>`;

// ── Write ──────────────────────────────────────────────────────────────────

writeFileSync(OUT, HTML, "utf-8");
const kb = Math.round(Buffer.byteLength(HTML, "utf-8") / 1024);

process.stdout.write(`\n✅ Report generated!\n`);
process.stdout.write(`   File  : report.html (${kb} KB)\n`);
process.stdout.write(`   Path  : ${OUT}\n`);
process.stdout.write(`\n📄 To get PDF:\n`);
process.stdout.write(`   1. Open report.html in Chrome or Edge\n`);
process.stdout.write(`   2. Press  Ctrl+P  (or  Cmd+P  on Mac)\n`);
process.stdout.write(`   3. Destination → "Save as PDF"\n`);
process.stdout.write(`   4. More Settings → enable "Background graphics"\n`);
process.stdout.write(`   5. Click Save\n\n`);
