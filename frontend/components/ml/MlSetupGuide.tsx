"use client";

import { useMemo } from "react";
import { PageHeader } from "../ds/PageHeader";
import { Badge } from "../ds/Badge";
import { Button } from "../ds/Button";
import { Accordion } from "../ds/Accordion";
import { CodeBlock } from "../ds/CodeBlock";
import { ProgressBar } from "../ds/Metric";
import { Icon, type IconName } from "../ds/icons";
import { useStoredState } from "../ds/hooks";

type Step = {
  title: string;
  commands?: string[];
  note?: string;
  tip?: string;
};

type Section = {
  id: string;
  title: string;
  subtitle: string;
  icon: IconName;
  steps: Step[];
};

const SECTIONS: Section[] = [
  {
    id: "prereq",
    title: "Prerequisites",
    subtitle: "One-time setup — takes ~5 min",
    icon: "square-terminal",
    steps: [
      {
        title: "Node.js 20+ and npm",
        commands: ["node --version", "npm --version"],
        note: "Install from nodejs.org if missing. Node 20 LTS recommended."
      },
      {
        title: "Install project dependencies",
        commands: ["npm install"],
        note: "This installs Transformers.js for local embeddings; its small model downloads on first use."
      },
      {
        title: "Set up your .env file",
        commands: ["cp .env.example .env"],
        tip: "Open .env and add your free API keys. See the Free API Tokens page for how to get each key."
      },
      {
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
    icon: "flower-2",
    steps: [
      {
        title: "Seed disease yoga knowledge",
        commands: ["npm run db:seed-yoga"],
        note: "Seeds all 20 diseases with yoga asanas + pranayamas from Vedic scriptures (Hatha Yoga Pradipika, Charaka Samhita, Gheranda Samhita)."
      },
      {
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
    icon: "stethoscope",
    steps: [
      {
        title: "Clinical predictors run immediately",
        note: "Framingham (heart), CKD-EPI (kidney), NAFLD Score (liver), CHA₂DS₂-VASc (stroke), ACC/AHA (hypertension), Logistic Regression (diabetes) — all built-in with zero setup."
      },
      {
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
    icon: "activity",
    steps: [
      {
        title: "Signal predictors run immediately — no training",
        note: "Parkinson's acoustic heuristic + STOP-BANG sleep apnea model — fully built-in."
      },
      {
        title: "Test signal predictors",
        commands: ["npx tsx tests/test-signal.ts"],
        note: "Verifies Parkinson's acoustic scoring and sleep apnea STOP-BANG calculation."
      }
    ]
  },
  {
    id: "ml",
    title: "Imaging models (TorchScript sidecar)",
    subtitle: "Served only when evaluated",
    icon: "server",
    steps: [
      {
        title: "See which imaging models are evaluated and served",
        commands: ["npm run imaging:summary"],
        note: "Rebuilds data/imaging-test/metrics-summary.json from the held-out evaluation. Only models marked servable answer predictions."
      },
      {
        title: "Re-evaluate after training",
        commands: ["npm run imaging:eval:holdout", "npm run imaging:summary"],
        tip: "The sidecar reports the SHA-256 of the model file it serves, and the API refuses a file that differs from the evaluated one."
      },
      {
        title: "Start the imaging sidecar (required for any image prediction)",
        commands: ["docker compose up -d imaging-ml"],
        note: "Serves the TorchScript models on port 8091. Set IMAGING_ML_URL=http://localhost:8091 (and the same IMAGING_ML_SECRET on both sides). Without it every imaging upload answers 503 model_unavailable. The separate disease-ml sidecar (8090) is for text corpora only."
      }
    ]
  },
  {
    id: "imaging",
    title: "Retrain an imaging model",
    subtitle: "Public datasets, held-out evaluation, leakage gate",
    icon: "scan-line",
    steps: [
      {
        title: "Install the training requirements (torch included)",
        commands: ["npm run imaging:setup"],
        note: "Python 3.11+ with pip. No API token: the datasets are public."
      },
      {
        title: "Run the pipeline end to end",
        commands: ["npm run imaging:pipeline", "SLUG=pneumonia npm run imaging:pipeline"],
        note: "Download, held-out split, transfer training, held-out evaluation, metadata-leakage and duplicate checks, then the metrics summary. A model is served only if the summary marks it servable; the number shown is whatever the held-out set measured."
      },
      {
        title: "Check the summary is what the files produce",
        commands: ["npm run imaging:summary:check", "npx tsx tests/test-evaluation.ts"],
        note: "CI runs both: the reported accuracy must equal metrics.json and the served file must be the evaluated one."
      }
    ]
  },
  {
    id: "medical-rag",
    title: "Medical MBBS RAG Corpus",
    subtitle: "Public-domain textbooks — enriches lab analysis",
    icon: "library",
    steps: [
      {
        title: "Train medical corpus (one-time, ~20 min)",
        commands: ["npm run db:train-medical"],
        note: "Downloads 8 public-domain MBBS textbooks from Internet Archive (Gray's Anatomy, Osler, Howell, Todd, etc.) and builds vector index."
      },
      {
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
    icon: "flask-conical",
    steps: [
      {
        title: "Run clinical predictor tests",
        commands: ["npx tsx tests/test-clinical.ts"],
        note: "Tests all 6 clinical predictors (Framingham, CKD-EPI, NAFLD, CHA₂DS₂-VASc, ACC/AHA, diabetes LR)."
      },
      {
        title: "Run signal predictor tests",
        commands: ["npx tsx tests/test-signal.ts"]
      },
      {
        title: "Run report analyzer tests (15 synthetic reports)",
        commands: ["npx tsx tests/test-report-analyzer.ts"],
        note: "Tests severe (5), minor (5), average (5) disease reports. Reports are in data/test-reports/."
      },
      {
        title: "TypeScript compile check",
        commands: ["node node_modules/typescript/bin/tsc --noEmit"],
        note: "Should produce no output (zero errors)."
      }
    ]
  }
];

const STORAGE_KEY = "aa-setup-guide-done";

function stepKey(sectionId: string, i: number) {
  return `${sectionId}:${i}`;
}

/** Step-by-step setup with copyable commands; progress is remembered in this browser. */
export function MlSetupGuide() {
  const [done, setDone] = useStoredState<Record<string, boolean>>(STORAGE_KEY, {});
  const total = useMemo(() => SECTIONS.reduce((n, s) => n + s.steps.length, 0), []);
  const completed = SECTIONS.reduce((n, s) => n + s.steps.filter((_, i) => done[stepKey(s.id, i)]).length, 0);

  function toggle(key: string) {
    setDone((d) => {
      const next = { ...d };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  }

  return (
    <div className="ds-ml">
      <PageHeader
        eyebrow="ML Sidecar"
        title="Setup guide"
        description="Step-by-step setup for every ML and AI feature. Everything works with free-tier services — start with Prerequisites, then enable modules as you need them."
        aside={
          <>
            <Badge tone="success" icon="circle-check" size="lg">
              No credit card
            </Badge>
            <Badge tone="outline" icon="house" size="lg">
              Local-first
            </Badge>
            <Badge tone="outline" icon="shield-check" size="lg">
              Graceful degradation
            </Badge>
          </>
        }
      />

      <div className="ds-card ds-card--pad ds-ml__progress">
        <div className="ds-row ds-row--between" style={{ alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
          <div>
            <div className="ds-eyebrow">Your progress</div>
            <div className="ds-ml__progress-v">
              <span className="ds-num">{completed}</span> of <span className="ds-num">{total}</span> steps done
            </div>
          </div>
          {completed > 0 ? (
            <Button variant="ghost" size="sm" iconLeft="rotate-ccw" onClick={() => setDone({})}>
              Reset progress
            </Button>
          ) : (
            <span className="ds-tiny">Tick steps as you go — saved in this browser.</span>
          )}
        </div>
        <ProgressBar value={total ? completed / total : 0} label={`${completed} of ${total} setup steps complete`} />
      </div>

      <div className="ds-ml__sections">
        {SECTIONS.map((s) => {
          const n = s.steps.filter((_, i) => done[stepKey(s.id, i)]).length;
          const all = n === s.steps.length;
          return (
            <Accordion
              key={s.id}
              defaultOpen={s.id === "prereq"}
              iconNode={
                <span className={`ds-ml__sec-ico${all ? " ds-ml__sec-ico--done" : ""}`} aria-hidden>
                  <Icon name={all ? "circle-check" : s.icon} size={18} />
                </span>
              }
              title={s.title}
              subtitle={s.subtitle}
              aside={
                <span className={`ds-ml__sec-n ds-num${all ? " is-done" : ""}`}>
                  {n}/{s.steps.length}
                </span>
              }
            >
              <ol className="ds-ml__guide">
                {s.steps.map((st, i) => {
                  const key = stepKey(s.id, i);
                  const isDone = !!done[key];
                  return (
                    <li key={key} className="ds-ml__gstep" data-done={isDone ? "true" : undefined}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isDone}
                        className="ds-ml__check"
                        onClick={() => toggle(key)}
                        aria-label={`${isDone ? "Mark not done" : "Mark done"}: ${st.title}`}
                      >
                        {isDone ? (
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path className="ds-check-path" d="M5 12.5l4.2 4.2L19 7" />
                          </svg>
                        ) : (
                          <span className="ds-num">{i + 1}</span>
                        )}
                      </button>
                      <div className="ds-ml__gbody">
                        <div className="ds-ml__gtitle">{st.title}</div>
                        {st.commands ? <CodeBlock lines={st.commands} label={st.title} /> : null}
                        {st.note ? <p className="ds-ml__gnote">{st.note}</p> : null}
                        {st.tip ? (
                          <p className="ds-ml__gtip">
                            <Icon name="lightbulb" size={14} /> {st.tip}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Accordion>
          );
        })}
      </div>

      <div className="ds-callout ds-callout--sage" style={{ marginTop: 24 }}>
        <Icon name="zap" size={17} />
        <div>
          <strong>Minimum viable setup (5 minutes):</strong>{" "}
          <code className="ds-inline-code">npm install → npm run db:push → npm run db:seed-yoga → npm start</code>
          <br />
          This gives you: yoga recommendations, all clinical predictors, signal predictors, and report analyzer — all working
          offline with no paid API needed.
        </div>
      </div>
    </div>
  );
}
