"use client";

import { useState } from "react";

type Step = {
  icon: string;
  title: string;
  commands?: string[];
  note?: string;
  tip?: string;
};

type Section = {
  id: string;
  title: string;
  subtitle: string;
  color: string;
  icon: string;
  steps: Step[];
};

const SECTIONS: Section[] = [
  {
    id: "prereq",
    title: "Prerequisites",
    subtitle: "One-time setup — takes ~5 min",
    color: "#06b6d4",
    icon: "🛠️",
    steps: [
      {
        icon: "1",
        title: "Node.js 20+ and npm",
        commands: ["node --version", "npm --version"],
        note: "Install from nodejs.org if missing. Node 20 LTS recommended."
      },
      {
        icon: "2",
        title: "Install project dependencies",
        commands: ["npm install"],
        note: "This installs Xenova Transformers (local embeddings) — no extra downloads needed."
      },
      {
        icon: "3",
        title: "Set up your .env file",
        commands: ["cp .env.example .env"],
        tip: "Open .env and add your free API keys. See the Free API Tokens page for how to get each key."
      },
      {
        icon: "4",
        title: "Initialize the database",
        commands: ["npm run db:push"],
        note: "Creates a local SQLite database (no server needed). Prisma ORM handles everything."
      }
    ]
  },
  {
    id: "yoga",
    title: "Yoga & Ayurveda Module",
    subtitle: "Instant — no training needed",
    color: "var(--risk-low)",
    icon: "🧘",
    steps: [
      {
        icon: "🌿",
        title: "Seed disease yoga knowledge",
        commands: ["npm run db:seed-yoga"],
        note: "Seeds all 20 diseases with yoga asanas + pranayamas from Vedic scriptures (Hatha Yoga Pradipika, Charaka Samhita, Gheranda Samhita)."
      },
      {
        icon: "✓",
        title: "Train Ayurveda RAG corpus (optional — enriches yoga answers)",
        commands: ["npm run db:train-ayurveda"],
        tip: "Downloads public-domain Ayurveda texts and builds a vector index. Takes 10-15 min on first run. Skip if you only want static yoga data."
      }
    ]
  },
  {
    id: "clinical",
    title: "Clinical Predictors",
    subtitle: "No training needed — rule-based algorithms",
    color: "#8b5cf6",
    icon: "🩺",
    steps: [
      {
        icon: "✓",
        title: "Clinical predictors run immediately",
        note: "Framingham (heart), CKD-EPI (kidney), NAFLD Score (liver), CHA₂DS₂-VASc (stroke), ACC/AHA (hypertension), Logistic Regression (diabetes) — all built-in with zero setup."
      },
      {
        icon: "📋",
        title: "Test clinical predictors",
        commands: ["npx tsx tests/test-clinical.ts"],
        note: "Runs all 6 predictors with known test inputs and checks expected outputs."
      }
    ]
  },
  {
    id: "signal",
    title: "Signal Predictors",
    subtitle: "Heuristic acoustic + STOP-BANG models",
    color: "#f97316",
    icon: "📡",
    steps: [
      {
        icon: "✓",
        title: "Signal predictors run immediately — no training",
        note: "Parkinson's acoustic heuristic + STOP-BANG sleep apnea model — fully built-in."
      },
      {
        icon: "📋",
        title: "Test signal predictors",
        commands: ["npx tsx tests/test-signal.ts"],
        note: "Verifies Parkinson's acoustic scoring and sleep apnea STOP-BANG calculation."
      }
    ]
  },
  {
    id: "ml",
    title: "ML Sidecar (Tuberculosis sklearn)",
    subtitle: "Needs a trained model file",
    color: "var(--risk-med)",
    icon: "🤖",
    steps: [
      {
        icon: "1",
        title: "Check if TB sklearn model exists",
        commands: ["ls data/tuberculosis/"],
        note: "Look for ml/artifacts/tuberculosis/tb2_sklearn_pipeline.joblib. If missing, the system falls back to the keyword lexicon model."
      },
      {
        icon: "2",
        title: "Train the TB sklearn model (one-time)",
        commands: ["npm run train:tb2-ml"],
        tip: "Uses the public TB symptom dataset from WHO + Indian literature. Saved to ml/artifacts/tuberculosis/tb2_sklearn_pipeline.joblib."
      },
      {
        icon: "3",
        title: "Start ML sidecar (optional — for live inference)",
        commands: ["docker compose up -d disease-ml imaging-ml"],
        note: "Starts Flask sidecars on ports 8090 (disease) and 8091 (imaging). Only needed for live sklearn inference. The main server auto-detects them via DISEASE_ML_URL / IMAGING_ML_URL."
      }
    ]
  },
  {
    id: "imaging",
    title: "Medical Imaging",
    subtitle: "Pneumonia + COVID chest X-ray models",
    color: "#ec4899",
    icon: "🔬",
    steps: [
      {
        icon: "1",
        title: "Download imaging models (free HuggingFace models)",
        commands: ["npm run train:imaging:download"],
        note: "Downloads microsoft/resnet-50 (pneumonia ViT) from HuggingFace. ~100MB. Requires HF_API_TOKEN in .env."
      },
      {
        icon: "2",
        title: "Test imaging pipeline",
        commands: ["npx tsx tests/test-report-analyzer.ts --imaging"],
        note: "Runs imaging inference on a sample chest X-ray from tests/fixtures/."
      }
    ]
  },
  {
    id: "medical-rag",
    title: "Medical MBBS RAG Corpus",
    subtitle: "Public-domain textbooks — enriches lab analysis",
    color: "#60a5fa",
    icon: "📚",
    steps: [
      {
        icon: "1",
        title: "Train medical corpus (one-time, ~20 min)",
        commands: ["npm run db:train-medical"],
        note: "Downloads 8 public-domain MBBS textbooks from Internet Archive (Gray's Anatomy, Osler, Howell, Todd, etc.) and builds vector index."
      },
      {
        icon: "2",
        title: "Verify training completed",
        commands: ["curl http://localhost:3001/api/ml/status"],
        tip: "Look for 'medical-corpus' showing trained: true. Lab report analysis will now include organ-level explanations with textbook citations."
      }
    ]
  },
  {
    id: "full-test",
    title: "Full System Test",
    subtitle: "Test all predictors with synthetic reports",
    color: "var(--risk-low)",
    icon: "🧪",
    steps: [
      {
        icon: "1",
        title: "Run clinical predictor tests",
        commands: ["npx tsx tests/test-clinical.ts"],
        note: "Tests all 6 clinical predictors (Framingham, CKD-EPI, NAFLD, CHA₂DS₂-VASc, ACC/AHA, diabetes LR)."
      },
      {
        icon: "2",
        title: "Run signal predictor tests",
        commands: ["npx tsx tests/test-signal.ts"]
      },
      {
        icon: "3",
        title: "Run report analyzer tests (15 synthetic reports)",
        commands: ["npx tsx tests/test-report-analyzer.ts"],
        note: "Tests severe (5), minor (5), average (5) disease reports. Reports are in data/test-reports/."
      },
      {
        icon: "4",
        title: "TypeScript compile check",
        commands: ["node node_modules/typescript/bin/tsc --noEmit"],
        note: "Should produce no output (zero errors)."
      }
    ]
  }
];

function CodeBlock({ lines }: { lines: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = lines.join("\n");
  return (
    <div style={{ position: "relative", marginTop: 8 }}>
      <pre style={{ fontFamily: "monospace", fontSize: 11, color: "var(--risk-low)", background: "rgba(0,0,0,.4)", borderRadius: 6, padding: "8px 12px", margin: 0, overflowX: "auto", paddingRight: 60 }}>
        {lines.map((l, i) => <div key={i}>$ {l}</div>)}
      </pre>
      <button
        type="button"
        onClick={() => { void navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); }}
        style={{ position: "absolute", top: 6, right: 8, fontSize: 9, background: copied ? "rgba(34,197,94,.2)" : "color-mix(in srgb, var(--txt) 6%, transparent)", border: "1px solid color-mix(in srgb, var(--txt) 10%, transparent)", borderRadius: 4, color: copied ? "var(--risk-low)" : "#666", cursor: "pointer", padding: "2px 7px" }}
      >
        {copied ? "✓" : "Copy"}
      </button>
    </div>
  );
}

function StepCard({ step, color }: { step: Step; color: string }) {
  return (
    <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
      <div style={{ width: 28, height: 28, borderRadius: 8, background: `${color}18`, border: `1px solid ${color}33`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700, color, flexShrink: 0, marginTop: 2 }}>
        {step.icon}
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 600, fontSize: 13, color: "var(--txt,#eee)", marginBottom: 4 }}>{step.title}</div>
        {step.commands && <CodeBlock lines={step.commands} />}
        {step.note && (
          <div style={{ fontSize: 11, color: "var(--txt3,#888)", marginTop: 6, lineHeight: 1.6 }}>{step.note}</div>
        )}
        {step.tip && (
          <div style={{ fontSize: 11, color: "var(--risk-med)", marginTop: 6, lineHeight: 1.6, background: "rgba(234,179,8,.06)", border: "1px solid rgba(234,179,8,.2)", borderRadius: 6, padding: "6px 10px" }}>
            💡 {step.tip}
          </div>
        )}
      </div>
    </div>
  );
}

function SectionCard({ section }: { section: Section }) {
  const [open, setOpen] = useState(section.id === "prereq");
  return (
    <div style={{ border: `1px solid ${open ? section.color + "33" : "var(--bdr,var(--surface2))"}`, borderRadius: 12, overflow: "hidden", marginBottom: 12, transition: "border-color .2s" }}>
      <button
        type="button"
        onClick={() => setOpen((x) => !x)}
        style={{ width: "100%", background: open ? `${section.color}06` : "color-mix(in srgb, var(--txt) 2%, transparent)", border: "none", cursor: "pointer", padding: "14px 18px", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}
      >
        <span style={{ fontSize: 20 }}>{section.icon}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "var(--txt,#eee)" }}>{section.title}</div>
          <div style={{ fontSize: 11, color: "var(--txt3,#888)", marginTop: 2 }}>{section.subtitle}</div>
        </div>
        <span style={{ color: "var(--txt3,#888)", fontSize: 12 }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ padding: "12px 18px 16px", borderTop: `1px solid ${section.color}22` }}>
          {section.steps.map((step, i) => <StepCard key={i} step={step} color={section.color} />)}
        </div>
      )}
    </div>
  );
}

export function MlSetupGuide() {
  return (
    <div style={{ maxWidth: 720 }}>
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: "var(--txt,#eee)", marginBottom: 6 }}>📖 Setup Guide</div>
        <div style={{ fontSize: 13, color: "var(--txt3,#888)", lineHeight: 1.6, marginBottom: 16 }}>
          Step-by-step setup for all ML and AI features. Everything works with free-tier services.
          Start with Prerequisites, then enable modules as needed.
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {[
            { label: "No credit card", color: "var(--risk-low)" },
            { label: "Local-first", color: "#06b6d4" },
            { label: "Graceful degradation", color: "#8b5cf6" }
          ].map((badge) => (
            <span key={badge.label} style={{ fontSize: 10, fontWeight: 700, color: badge.color, background: `${badge.color}12`, border: `1px solid ${badge.color}33`, borderRadius: 4, padding: "3px 8px" }}>
              ✓ {badge.label}
            </span>
          ))}
        </div>
      </div>

      {SECTIONS.map((s) => <SectionCard key={s.id} section={s} />)}

      <div style={{ marginTop: 24, padding: "14px 18px", background: "rgba(34,197,94,.04)", border: "1px solid rgba(34,197,94,.15)", borderRadius: 10, fontSize: 12, color: "var(--txt3,#888)", lineHeight: 1.7 }}>
        <strong style={{ color: "var(--risk-low)" }}>Minimum viable setup (5 minutes):</strong>
        <br />
        <code style={{ fontFamily: "monospace", fontSize: 11 }}>npm install → npm run db:push → npm run db:seed-yoga → npm start</code>
        <br />
        This gives you: yoga recommendations, all clinical predictors, signal predictors, and report analyzer — all working offline with no paid API needed.
      </div>
    </div>
  );
}
