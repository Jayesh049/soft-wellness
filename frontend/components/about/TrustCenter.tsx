"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { trainingPill } from "../../lib/disease-training-pill";
import { evaluationOf, modelLabelOf } from "../../lib/evaluation";
import { CATEGORY_META, diseaseIcon, diseaseTitle, inputLabel, modelKindLabel } from "../../lib/ds/disease-visuals";
import { PageHeader } from "../ds/PageHeader";
import { Badge } from "../ds/Badge";
import { Button } from "../ds/Button";
import { MetricCard } from "../ds/Metric";
import { Icon, type IconName } from "../ds/icons";
import { ReportAccuracyBanner } from "../report/ReportAccuracyBanner";

const SECTIONS: Array<{ id: string; label: string; icon: IconName }> = [
  { id: "data-sources", label: "Data sources", icon: "database" },
  { id: "models", label: "AI models", icon: "cpu" },
  { id: "medical-sources", label: "Medical sources", icon: "book-open-text" },
  { id: "privacy", label: "Privacy & storage", icon: "lock" },
  { id: "synthetic-data", label: "Synthetic data", icon: "flask-conical" },
  { id: "limitations", label: "Limitations", icon: "triangle-alert" },
  { id: "methodology", label: "Methodology", icon: "workflow" },
  { id: "credentials", label: "Credentials", icon: "key-round" }
];

function Section({ id, eyebrow, title, lede, children }: { id: string; eyebrow: string; title: string; lede?: string; children: ReactNode }) {
  return (
    <section id={id} className="ds-trust__sec" aria-labelledby={`${id}-h`}>
      <span className="ds-eyebrow">{eyebrow}</span>
      <h2 id={`${id}-h`} className="ds-trust__h">
        {title}
      </h2>
      {lede ? <p className="ds-trust__lede">{lede}</p> : null}
      {children}
    </section>
  );
}

const MASK = "••••••••";

export function TrustCenter({ diseases }: { diseases: DiseaseSummary[] }) {
  const [active, setActive] = useState(SECTIONS[0]!.id);

  // Scroll-spy for the section index.
  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: "-90px 0px -60% 0px", threshold: 0 }
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);

  const imaging = diseases.filter((d) => d.category === "imaging");
  const clinical = diseases.filter((d) => d.category === "clinical");
  const signal = diseases.filter((d) => d.category === "signal");
  const measured = diseases.filter((d) => d.accuracy != null).length;

  const dataSources: Array<{ icon: IconName; name: string; desc: string; tag: string }> = [
    {
      icon: "globe",
      name: "Wikipedia RAG",
      desc: "Patient chat fetches Wikipedia medical articles, chunks + embeds via Gemini or local embeddings, stores in Postgres, retrieves by cosine similarity.",
      tag: "Refreshed per question"
    },
    {
      icon: "layout-grid",
      name: "Disease registry",
      desc: `${diseases.length || "All"} diseases in the live registry. Clinical diseases use Framingham, CKD-EPI, NAFLD score, CHA₂DS₂-VASc — real validated scoring.`,
      tag: "Local · real models"
    },
    {
      icon: "file-search",
      name: "PDF extraction",
      desc: "PDFs parsed locally via pdf-parse. Text matched to weighted keyword dictionaries. No PHI leaves the server.",
      tag: "Local · keyword weighted"
    },
    {
      icon: "clipboard-list",
      name: "Synthetic care plans",
      desc: "Generated with a date-seeded RNG from the care-plan data pools, rotating daily. Specialist names are not referrals or endorsements, and medication lists are illustrative only.",
      tag: "Synthetic · daily refresh"
    },
    {
      icon: "database",
      name: "Postgres / Neon",
      desc: "Q&A history and RAG embeddings live in Postgres.",
      tag: "Postgres · Neon"
    },
    {
      icon: "sparkles",
      name: "LLM providers",
      desc: "Chat uses whichever free or paid key you set: Anthropic Claude, Gemini Flash, Groq/Llama 70B, or OpenAI.",
      tag: "Anthropic · Gemini · Groq"
    },
    {
      icon: "network",
      name: "MCP / FHIR tools",
      desc: "When MCP transport is active the app exposes FHIR care-gap analysis tools via a synthetic adapter.",
      tag: "MCP · Synthetic FHIR"
    }
  ];

  return (
    <div className="ds-trust">
      <PageHeader
        eyebrow="About & Sources"
        title="Trust & transparency"
        description="Where every piece of data comes from, what each model can and can’t do, and where your information is kept. Every data source is labeled throughout this interface. This platform is for medical education only."
        aside={
          <>
            <Badge tone="warning" icon="graduation-cap" size="lg">
              Education only
            </Badge>
            <Badge tone="outline" icon="layout-grid" size="lg">
              {diseases.length} models · live registry
            </Badge>
          </>
        }
      />

      <nav className="ds-trust__chips" aria-label="On this page">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="ds-chip" aria-current={active === s.id ? "true" : undefined}>
            <Icon name={s.icon} size={14} /> {s.label}
          </a>
        ))}
      </nav>

      <div className="ds-trust__layout">
        <nav className="ds-trust__toc" aria-label="Sections">
          <div className="ds-eyebrow" style={{ marginBottom: 10 }}>
            On this page
          </div>
          <ol>
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} aria-current={active === s.id ? "true" : undefined}>
                  <Icon name={s.icon} size={15} /> {s.label}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="ds-trust__body">
          <Section
            id="data-sources"
            eyebrow="01 · Data sources"
            title="Where does every piece of data come from?"
            lede="Each part of the product is backed by one of these — and the interface labels which one you’re looking at."
          >
            <div className="ds-trust__grid ds-stagger">
              {dataSources.map((s, i) => (
                <article key={s.name} className="ds-trust__src" style={{ ["--ds-i" as string]: i }}>
                  <span className="ds-trust__src-ico" aria-hidden>
                    <Icon name={s.icon} size={18} />
                  </span>
                  <h3>{s.name}</h3>
                  <p>{s.desc}</p>
                  <span className="ds-trust__tag">{s.tag}</span>
                </article>
              ))}
            </div>
          </Section>

          <Section
            id="models"
            eyebrow="02 · AI models"
            title="Every model, its input and its measured accuracy"
            lede="Pulled live from /api/diseases. A number appears only for an imaging model that was measured on a held-out test set and is actually served; rule-based diseases show their implementation tests instead."
          >
            <div className="ds-trust__metrics">
              <MetricCard value={imaging.length} label="Imaging" caption={CATEGORY_META.imaging.description} icon="scan-line" />
              <MetricCard value={clinical.length} label="Clinical" caption="Published formulas: ADA, Framingham, CKD-EPI, NAFLD, ACC/AHA, CHA₂DS₂-VASc" icon="stethoscope" />
              <MetricCard value={signal.length} label="Signal" caption="Voice features and questionnaires" icon="activity" tone="ai" />
              <MetricCard value={measured} label="With measured accuracy" caption="Others report none — never invented" icon="target" tone="warning" />
            </div>
            {diseases.length ? (
              <div className="ds-table-wrap ds-trust__table">
                <table className="ds-table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>Input</th>
                      <th>Method</th>
                      <th style={{ textAlign: "right" }}>Evaluation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diseases.map((d) => (
                      <tr key={d.slug}>
                        <td>
                          <Link href={`/diseases/${d.slug}`} className="ds-trust__model">
                            <span className="ds-trust__model-ico" aria-hidden>
                              <Icon name={diseaseIcon(d.slug, d.category)} size={15} />
                            </span>
                            {diseaseTitle(d)}
                          </Link>
                        </td>
                        <td className="ds-muted">{inputLabel(d)}</td>
                        <td>
                          {modelLabelOf(d, modelKindLabel(d.modelKind))} <span className="ds-faint">· {trainingPill(d).label}</span>
                        </td>
                        <td className="ds-num" style={{ textAlign: "right" }} title={evaluationOf(d).detail}>
                          {d.evaluation.kind === "held-out" ? (
                            <>
                              {(d.evaluation.accuracy * 100).toFixed(1)}%{" "}
                              <span className="ds-faint">
                                n={d.evaluation.n} · CI {(d.evaluation.ci95[0] * 100).toFixed(0)}–{(d.evaluation.ci95[1] * 100).toFixed(0)}%
                                {d.evaluation.auroc != null
                                  ? ` · AUROC ${d.evaluation.auroc.toFixed(3)}${
                                      d.evaluation.aurocCi95 ? ` (${d.evaluation.aurocCi95[0].toFixed(2)}–${d.evaluation.aurocCi95[1].toFixed(2)})` : ""
                                    }`
                                  : ""}
                              </span>
                            </>
                          ) : d.evaluation.kind === "not-served" ? (
                            <span className="ds-faint" data-reason={d.evaluation.notServedReason}>
                              {evaluationOf(d).headline}
                              {evaluationOf(d).headline === "Not served" ? ` · ${evaluationOf(d).blockedBy}` : ""}
                            </span>
                          ) : d.evaluation.kind === "rule-tests" ? (
                            <span className="ds-faint">
                              {d.evaluation.passed}/{d.evaluation.total} rule tests
                            </span>
                          ) : (
                            <span className="ds-faint">{evaluationOf(d).headline}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="ds-callout ds-callout--warning">
                <Icon name="triangle-alert" size={17} />
                <div>The model registry didn’t load, so the live table is unavailable. Start the backend and refresh.</div>
              </div>
            )}
            <div className="ds-row ds-row--wrap" style={{ gap: 8, marginTop: 14 }}>
              <Button variant="secondary" size="sm" href="/ml/training-status" iconLeft="graduation-cap">
                Training status
              </Button>
              <Button variant="ghost" size="sm" href="/test-lab" iconLeft="flask-conical">
                Held-out examples in the Test Lab
              </Button>
            </div>
          </Section>

          <Section
            id="medical-sources"
            eyebrow="03 · Medical sources"
            title="How answers and explanations are grounded"
            lede="Every Patient Chat answer lists the sources it used, right under the message."
          >
            <div className="ds-trust__cols">
              {[
                { icon: "book-open-text" as IconName, t: "Care tips library", d: "Built-in care-education tips retrieved for everyday wellness questions." },
                { icon: "globe" as IconName, t: "Wikipedia", d: "Live background retrieval for questions that need broader or current context." },
                { icon: "file-text" as IconName, t: "Medical reference PDFs", d: "Excerpts from indexed reference documents when they match the question." },
                { icon: "test-tube" as IconName, t: "Lab reference ranges", d: "Each flagged value in the Health Journal shows its reference range and cited sources." }
              ].map((c) => (
                <div key={c.t} className="ds-trust__col">
                  <span className="ds-trust__col-ico" aria-hidden>
                    <Icon name={c.icon} size={17} />
                  </span>
                  <h3>{c.t}</h3>
                  <p>{c.d}</p>
                </div>
              ))}
            </div>
            <div className="ds-callout ds-callout--info" style={{ marginTop: 16 }}>
              <Icon name="sparkles" size={17} />
              <div>
                A language model (Groq, Gemini, Claude or OpenAI — whichever key is configured) writes the final wording from the
                retrieved context. Retrieval reduces errors but doesn’t eliminate them.
              </div>
            </div>
          </Section>

          <Section id="privacy" eyebrow="04 · Privacy & storage" title="What’s kept, where, and how to remove it">
            <div className="ds-table-wrap">
              <table className="ds-table ds-trust__privacy">
                <thead>
                  <tr>
                    <th>What</th>
                    <th>Where it’s kept</th>
                    <th>How to remove it</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Chat questions &amp; answers</td>
                    <td>Postgres database (when DATABASE_URL is set)</td>
                    <td>
                      <Link className="ds-link" href="/history">
                        History
                      </Link>{" "}
                      → delete entries one at a time
                    </td>
                  </tr>
                  <tr>
                    <td>Detection results</td>
                    <td>This browser (local storage)</td>
                    <td>History → clear detections on this device</td>
                  </tr>
                  <tr>
                    <td>Lab report analysis</td>
                    <td>This browser tab (session storage)</td>
                    <td>Cleared when the tab closes</td>
                  </tr>
                  <tr>
                    <td>Uploaded PDFs and images</td>
                    <td>Sent to your API for analysis; PDFs are parsed locally on the server</td>
                    <td>Upload de-identified files only</td>
                  </tr>
                  <tr>
                    <td>Health card</td>
                    <td>Your Platform profile (signed-in users)</td>
                    <td>Patient Chat → Health card → Edit</td>
                  </tr>
                  <tr>
                    <td>Theme and setup progress</td>
                    <td>This browser</td>
                    <td>Clear site data</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="ds-callout ds-callout--warning" style={{ marginTop: 16 }}>
              <Icon name="shield-alert" size={17} />
              <div>
                Prefer de-identified reports only. Do not upload documents with names, addresses, or phone numbers.
              </div>
            </div>
          </Section>

          <Section id="synthetic-data" eyebrow="05 · Synthetic data" title="What’s synthetic, and how it’s labeled">
            <ul className="ds-trust__list">
              <li>
                <Icon name="clipboard-list" size={16} />
                <span>
                  <strong>Care plans</strong> are synthetic and date-seeded — exercises, specialists, affirmations and illustrative
                  medications rotate daily. The API’s own disclaimers are shown verbatim with every plan.
                </span>
              </li>
              <li>
                <Icon name="flask-conical" size={16} />
                <span>
                  <strong>Example images</strong> in the Test Lab are real public research images from each model&apos;s held-out
                  test set, shown with the dataset&apos;s positive or negative label; they are not synthetic. The{" "}
                  <strong>lab reports</strong> there are an educational, non-PHI test set.
                </span>
              </li>
              <li>
                <Icon name="network" size={16} />
                <span>
                  <strong>FHIR tools</strong> run on a synthetic adapter when MCP transport is active.
                </span>
              </li>
              <li>
                <Icon name="file-text" size={16} />
                <span>
                  <strong>Demo report results</strong> open only when you choose them, and carry a “Demo data” note.
                </span>
              </li>
            </ul>
          </Section>

          <Section id="limitations" eyebrow="06 · Limitations" title="What these tools can’t do">
            <div className="ds-trust__limits">
              {[
                { t: "Not a diagnosis", d: "Everything here is educational decision support. Confirm any finding with a qualified clinician." },
                { t: "Confidence isn’t likelihood", d: "Model confidence is the probability a model assigns to its own prediction — not the chance a condition is present." },
                { t: "Image scores aren’t probabilities", d: "No imaging model here was calibrated after training, and on held-out images their scores near 0 or 1 were wrong more often than they look. So an imaging answer shows the raw model score from 0 to 1, its risk band and how often held-out cases with the condition got the other answer, never a percentage confidence." },
                { t: "Accuracy can drop on new data", d: "Held-out accuracy is measured on each model's own held-out test set. Different scanners, labs or populations can perform worse." },
                { t: "No model, no answer", d: "An imaging model that is not served (withdrawn for retraining, no trained file, no held-out evaluation, a shortcut-leakage verdict, test images that also sit in the training set, or a model that changed after it was evaluated) answers 503 instead of a substitute score. Nothing falls back to a stub." },
                { t: "Language models make mistakes", d: "Answers can be incomplete or wrong even with sources. Check anything important with a professional." },
                { t: "Reports can be misread", d: "Scanned or unusual PDFs may have values missed or misread. Compare flags with your original report." }
              ].map((l) => (
                <div key={l.t} className="ds-trust__limit">
                  <Icon name="triangle-alert" size={16} />
                  <div>
                    <h3>{l.t}</h3>
                    <p>{l.d}</p>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section id="methodology" eyebrow="07 · Methodology" title="How the pipelines work">
            <div className="ds-trust__method">
              <div className="ds-card ds-card--pad">
                <h3>
                  <Icon name="scan-search" size={17} /> Detection
                </h3>
                <ol>
                  <li>Your image or clinical values go to the disease’s model.</li>
                  <li>The model returns a classification, confidence and risk level.</li>
                  <li>Risk-matched resolution steps and solutions are attached.</li>
                  <li>A synthetic care plan is added when risk is elevated.</li>
                </ol>
              </div>
              <div className="ds-card ds-card--pad">
                <h3>
                  <Icon name="target" size={17} /> Accuracy
                </h3>
                <ol>
                  <li>Imaging models report held-out accuracy with the sample size and a Wilson 95% interval, and AUROC with a bootstrap 95% interval where it was measured, only while the served file is the evaluated one (SHA-256 checked on every answer).</li>
                  <li>A model that is not served (withdrawn, shortcut leakage, test images also in training, changed since evaluation, or not evaluated) shows no number anywhere in the app or the API, only the reason.</li>
                  <li>Rule-based diseases report implementation tests against the published formula, never an accuracy.</li>
                  <li>Lab-report reading is scored on a labeled gold corpus.</li>
                </ol>
                <ReportAccuracyBanner />
              </div>
              <div className="ds-card ds-card--pad">
                <h3>
                  <Icon name="message-circle" size={17} /> Patient Chat
                </h3>
                <ol>
                  <li>Relevant passages are retrieved (care tips, Wikipedia, PDFs).</li>
                  <li>A language model writes a plain-language answer.</li>
                  <li>Sources used are listed under the answer.</li>
                  <li>The Q&amp;A is saved to History when the database is available.</li>
                </ol>
              </div>
            </div>
          </Section>

          <Section
            id="credentials"
            eyebrow="08 · Credentials"
            title="Credentials — when do you need them?"
            lede="Keys live in the server’s .env file. Values below are masked examples, never real secrets."
          >
            <div className="ds-trust__creds">
              {[
                {
                  icon: "database" as IconName,
                  name: "DATABASE_URL — required (history + RAG)",
                  desc: "Patient chat history and embeddings. Without it the history page stays empty.",
                  env: "DATABASE_URL=postgresql://…?sslmode=require",
                  link: { href: "https://neon.tech", label: "neon.tech (free Postgres)" }
                },
                {
                  icon: "scan-line" as IconName,
                  name: "IMAGING_ML_URL — imaging sidecar",
                  desc: "Every image prediction comes from the TorchScript sidecar (docker compose up -d imaging-ml). It serves only models marked servable in the held-out evaluation summary and reports the hash of the file it loaded; the API refuses any other file. No token.",
                  env: "IMAGING_ML_URL=http://localhost:8091"
                },
                {
                  icon: "zap" as IconName,
                  name: "GROQ_API_KEY — Patient Chat (prefer this)",
                  desc: "Chat answers: Groq first, then Gemini fallback. Each question pulls Wikipedia context first.",
                  env: `GROQ_API_KEY=gsk_${MASK}`,
                  link: { href: "https://console.groq.com/keys", label: "console.groq.com/keys" }
                },
                {
                  icon: "sparkles" as IconName,
                  name: "GEMINI_API_KEY — Chat + embeddings",
                  desc: "Used when Groq fails or is off. Can also power embeddings.",
                  env: `GEMINI_API_KEY=AIza${MASK}`,
                  link: { href: "https://aistudio.google.com/apikey", label: "aistudio.google.com/apikey" }
                },
                {
                  icon: "microscope" as IconName,
                  name: "Retrain or re-evaluate — no token",
                  desc: "npm run imaging:setup, then npm run imaging:pipeline: download, held-out split, transfer training, evaluation, leakage checks and the metrics summary. Python, torch and disk space only.",
                  env: "npm run imaging:pipeline"
                },
                {
                  icon: "server" as IconName,
                  name: "DISEASE_ML_URL — optional Flask",
                  desc: "PDF corpus train/predict sidecar. Imaging sklearn is a separate pipeline.",
                  env: "DISEASE_ML_URL=http://localhost:5001"
                }
              ].map((c) => (
                <article key={c.name} className="ds-trust__cred">
                  <span className="ds-trust__src-ico" aria-hidden>
                    <Icon name={c.icon} size={17} />
                  </span>
                  <h3>{c.name}</h3>
                  <p>{c.desc}</p>
                  <code className="ds-trust__env">{c.env}</code>
                  {c.link ? (
                    <a className="ds-link ds-trust__ext" href={c.link.href} target="_blank" rel="noopener noreferrer">
                      {c.link.label} <Icon name="arrow-up-right" size={13} />
                    </a>
                  ) : null}
                </article>
              ))}
            </div>

            <div className="ds-card ds-card--pad ds-trust__priority">
              <h3>Quick priority</h3>
              <ol>
                <li>
                  <strong>Minimum demo:</strong> nothing optional required for the rule-based diseases and lab reports. Imaging uploads
                  answer 503 until the sidecar runs.
                </li>
                <li>
                  <strong>Chat + history:</strong> <code className="ds-inline-code">DATABASE_URL</code> +{" "}
                  <code className="ds-inline-code">GROQ_API_KEY</code> (preferred), optional{" "}
                  <code className="ds-inline-code">GEMINI_API_KEY</code>.
                </li>
                <li>
                  <strong>Imaging uploads:</strong> <code className="ds-inline-code">IMAGING_ML_URL</code> pointing at the sidecar (
                  <code className="ds-inline-code">docker compose up -d imaging-ml</code>).
                </li>
                <li>
                  <strong>Retrain a model:</strong> <code className="ds-inline-code">npm run imaging:pipeline</code> (no API key).
                </li>
              </ol>
              <p>
                Full walkthrough in the{" "}
                <Link className="ds-link" href="/ml/setup">
                  Setup guide
                </Link>
                .
              </p>
            </div>
          </Section>

          <div className="ds-callout ds-callout--warning ds-trust__final">
            <Icon name="graduation-cap" size={17} />
            <div>
              <strong>Education only.</strong> Risk scores and care plans are synthetic or model-generated, and nothing here
              constitutes medical advice. Always consult a qualified clinician.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
