"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { diseaseTitle } from "../../lib/ds/disease-visuals";
import { aurocLabel } from "../../lib/evaluation";
import { Icon, type IconName } from "../ds/icons";
import { LiveDot } from "../ds/Badge";
import { Ripples } from "../ds/Ambient";
import { Reveal } from "../ds/Reveal";
import { CountUp } from "../ds/Metric";
import { useInView } from "../ds/hooks";
import type { SystemHealth } from "../shell/hooks";

/** Questions people commonly bring; each opens Patient Chat and asks it. */
const SUGGESTIONS = ["What does a high LDL mean?", "Explain my HbA1c result", "Is an eGFR of 75 normal?"];

function statusCopy(h: SystemHealth): { tone: "success" | "warning" | "danger" | "idle"; text: string } {
  if (h.state === "online") {
    const llm = h.llmProvider ? `${h.llmProvider[0]!.toUpperCase()}${h.llmProvider.slice(1)}` : null;
    return { tone: "success", text: llm ? `All systems operational · care assistant on ${llm}` : "All systems operational" };
  }
  if (h.state === "degraded") return { tone: "warning", text: "Partially available — history and sources paused" };
  if (h.state === "offline") return { tone: "danger", text: "API offline — start the backend to get answers" };
  return { tone: "idle", text: "Checking services…" };
}

/** Accuracy ring that draws itself in when it scrolls into view. */
function AccuracyRing({ value, name, meta, index }: { value: number; name: string; meta: string; index: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref);
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div ref={ref} className="ds-water-ring" data-seen={seen ? "true" : undefined} style={{ ["--ds-i" as string]: index } as CSSProperties}>
      <div className="ds-water-ring__fig">
        <svg viewBox="0 0 64 64" aria-hidden>
          <circle className="ds-water-ring__track" cx="32" cy="32" r={r} />
          <circle
            className="ds-water-ring__arc"
            cx="32"
            cy="32"
            r={r}
            style={{ ["--c" as string]: c, ["--v" as string]: value } as CSSProperties}
            strokeDasharray={`${c} ${c}`}
          />
        </svg>
        <span className="ds-water-ring__val">
          <CountUp value={value * 100} decimals={1} />
          <small aria-hidden>%</small>
        </span>
      </div>
      <span className="ds-water-ring__name">{name}</span>
      <span className="ds-water-ring__meta">{meta}</span>
    </div>
  );
}

/** "X-ray · n=207 · CI 88–95% · AUROC 0.978 (95% CI 0.961–0.991)" for a served model's ring. */
function ringMeta(d: DiseaseSummary): string {
  const modality = (d.name.match(/\(([^)]+)\)\s*$/)?.[1] ?? "Imaging").replace(/^\w/, (c) => c.toUpperCase());
  if (d.evaluation.kind !== "held-out") return modality;
  const e = d.evaluation;
  const auroc = aurocLabel(e);
  return `${modality} · n=${e.n} · CI ${(e.ci95[0] * 100).toFixed(0)}–${(e.ci95[1] * 100).toFixed(0)}%${auroc ? ` · ${auroc}` : ""}`;
}

export function StillWaterHome({
  diseases,
  health,
  sampleCount
}: {
  diseases: DiseaseSummary[];
  health: SystemHealth;
  sampleCount: number;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const status = statusCopy(health);

  const imaging = diseases.filter((d) => d.category === "imaging");
  const clinical = diseases.filter((d) => d.category === "clinical");
  const served = imaging.filter((d) => d.evaluation.kind === "held-out" && typeof d.accuracy === "number");
  const servedImaging = served.length;
  const rings = served.sort((a, b) => (b.accuracy as number) - (a.accuracy as number)).slice(0, 4);

  function ask(text: string) {
    const t = text.trim();
    if (!t) return;
    router.push(`/chat?q=${encodeURIComponent(t.slice(0, 1000))}`);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    ask(q);
  }

  const paths: Array<{ href: string; title: string; body: string; foot: string; icon: IconName; tint: "aqua" | "lav" | "mint" }> = [
    {
      href: "/report",
      title: "Read a lab report",
      body: "Each value is checked against its reference range, then mapped to the organ it describes.",
      foot: "PDF · de-identified",
      icon: "file-up",
      tint: "aqua"
    },
    {
      href: "/hub?category=imaging",
      title: "Check an image",
      body: `${imaging.length || "Twelve"} imaging conditions: chest X-ray, brain MRI, retina, skin and more. ${servedImaging} currently answer; each page says why the others do not.`,
      foot: sampleCount ? `${sampleCount} held-out example images` : `${imaging.length} imaging conditions`,
      icon: "scan-line",
      tint: "lav"
    },
    {
      href: "/hub?category=clinical",
      title: "Clinical risk check",
      body: "Short forms for diabetes, heart, kidney, liver, stroke and blood-pressure risk.",
      foot: `${clinical.length} clinical models`,
      icon: "heart-pulse",
      tint: "mint"
    }
  ];

  return (
    <div className="ds-water">
      <Ripples className="ds-water__ripples" />

      <section className="ds-water__hero" aria-labelledby="ds-water-title">
        <span className="ds-water__status" role="status">
          <LiveDot tone={status.tone} still={health.state === "checking"} />
          {status.text}
        </span>
        <h1 id="ds-water-title" className="ds-water__title">
          <span className="ds-line-mask">
            <span style={{ ["--ds-i" as string]: 0 } as CSSProperties}>What would you like</span>
          </span>
          <span className="ds-line-mask">
            <span style={{ ["--ds-i" as string]: 1 } as CSSProperties}>to understand today?</span>
          </span>
        </h1>
        <p className="ds-water__lede">Ask about symptoms, lab values or medications. Every answer shows where it came from.</p>

        <form className="ds-water__composer" onSubmit={onSubmit} data-glow="">
          <label className="ds-visually-hidden" htmlFor="ds-water-ask">
            Your question for the care assistant
          </label>
          <textarea
            id="ds-water-ask"
            rows={2}
            value={q}
            maxLength={1000}
            placeholder="Ask about symptoms, lab values, medications…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                ask(q);
              }
            }}
          />
          <div className="ds-water__bar">
            <Link href="/report" className="ds-water__attach">
              <Icon name="paperclip" size={16} />
              Analyze a lab report
            </Link>
            <span className="ds-water__ai">
              <Icon name="sparkles" size={13} />
              Sources cited
            </span>
            <button type="submit" className="ds-water__send" aria-label="Ask the care assistant" disabled={!q.trim()}>
              <Icon name="send-horizontal" size={18} />
            </button>
          </div>
        </form>

        <div className="ds-water__chips" aria-label="Suggested questions">
          {SUGGESTIONS.map((s, i) => (
            <button key={s} type="button" className="ds-water__chip" onClick={() => ask(s)} style={{ ["--ds-i" as string]: i } as CSSProperties}>
              {s}
            </button>
          ))}
        </div>
        <p className="ds-water__fine">Educational support, not a diagnosis — always talk to a clinician about your care.</p>
      </section>

      <Reveal as="section" className="ds-water__section" aria-labelledby="ds-water-start">
        <h2 id="ds-water-start" className="ds-water__label">
          Or start with
        </h2>
        <div className="ds-water__paths">
          {paths.map((p, i) => (
            <Link key={p.href} href={p.href} className="ds-water__card" data-glow="" style={{ ["--ds-i" as string]: i } as CSSProperties}>
              <span className={`ds-water__ico ds-water__ico--${p.tint}`} aria-hidden>
                <Icon name={p.icon} size={22} />
              </span>
              <span className="ds-water__card-title">{p.title}</span>
              <span className="ds-water__card-body">{p.body}</span>
              <span className="ds-water__card-foot">
                {p.foot}
                <span className="ds-water__go" aria-hidden>
                  <Icon name="arrow-right" size={16} />
                </span>
              </span>
            </Link>
          ))}
        </div>
      </Reveal>

      {/* Always shown: with no served model the section says so instead of disappearing. */}
      <Reveal as="section" className="ds-water__section" aria-labelledby="ds-water-trust">
        <div className="ds-water__trust">
          <div className="ds-water__trust-copy">
            <h2 id="ds-water-trust" className="ds-water__trust-title">
              Measured, not promised
            </h2>
            {rings.length ? (
              <p>
                Held-out accuracy for {rings.length === 4 ? "four" : rings.length} imaging models, from each one’s own test split. Educational
                datasets, not validated for clinical use.
              </p>
            ) : (
              <p>
                No imaging model is served right now, so none reports a held-out score here. Each disease page says why its model does not
                answer.
              </p>
            )}
            <Link className="ds-water__link" href="/hub">
              See all {diseases.length} models
              <Icon name="arrow-right" size={16} />
            </Link>
          </div>
          {rings.length ? (
            <div className="ds-water__rings">
              {rings.map((d, i) => (
                <AccuracyRing key={d.slug} index={i} value={d.accuracy as number} name={diseaseTitle(d)} meta={ringMeta(d)} />
              ))}
            </div>
          ) : null}
        </div>
      </Reveal>

      <p className="ds-water__foot">Agents Assemble · Educational use only · Not a substitute for professional medical advice.</p>
    </div>
  );
}
