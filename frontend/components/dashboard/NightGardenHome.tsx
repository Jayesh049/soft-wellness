"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { diseaseIcon, diseaseOrgan, diseaseTitle, inputLabel, organArtUrl } from "../../lib/ds/disease-visuals";
import { aurocLabel, evaluationOf } from "../../lib/evaluation";
import { trainingPill } from "../../lib/disease-training-pill";
import { Icon, type IconName } from "../ds/icons";
import { StatusBadge } from "../ds/Badge";
import { GoldDust } from "../ds/Ambient";
import { Reveal } from "../ds/Reveal";
import { Skeleton } from "../ds/States";
import { timeAgo } from "../ds/format";
import type { ActivityItem, SystemHealth } from "../shell/hooks";

/** Four models, one per organ system, shown as luminous cards. */
const FEATURED = ["pneumonia", "alzheimers", "diabetic-retinopathy", "kidney-disease"];

/**
 * The one fact a featured card shows. A served imaging model shows its held-out
 * accuracy; any other imaging model shows its status (Withdrawn, Not served,
 * No model), never a number and never an image count that reads like a score.
 */
function cardStat(d: DiseaseSummary): { label: string; value: string; title?: string } {
  // Rule-based clinical / signal models follow a published rule: never show their test pass rate as accuracy.
  if (d.category !== "imaging") return { label: "Method", value: trainingPill(d).label };
  const view = evaluationOf(d);
  if (d.evaluation.kind === "held-out") {
    return { label: "Held-out accuracy", value: `${(d.evaluation.accuracy * 100).toFixed(1)}%`, title: view.detail };
  }
  return { label: "Status", value: view.headline, title: view.detail };
}

/** "n=320 · CI 84–90% · AUROC 0.912 (95% CI 0.871–0.948)" for a served model. */
function measuredMeta(d: DiseaseSummary): string {
  if (d.evaluation.kind !== "held-out") return "";
  const e = d.evaluation;
  const auroc = aurocLabel(e);
  return `n=${e.n} · CI ${(e.ci95[0] * 100).toFixed(0)}–${(e.ci95[1] * 100).toFixed(0)}%${auroc ? ` · ${auroc}` : ""}`;
}

function ActivityIcon({ kind }: { kind: ActivityItem["kind"] }) {
  const name: IconName = kind === "chat" ? "message-circle" : kind === "imaging" ? "scan-line" : kind === "report" ? "file-text" : "stethoscope";
  return (
    <span className="ds-garden__act-ico" aria-hidden>
      <Icon name={name} size={16} />
    </span>
  );
}

export function NightGardenHome({
  diseases,
  health,
  activity,
  activityLoading
}: {
  diseases: DiseaseSummary[];
  health: SystemHealth;
  activity: ActivityItem[];
  activityLoading: boolean;
}) {
  const bySlug = new Map(diseases.map((d) => [d.slug, d]));
  const featured = FEATURED.map((s) => bySlug.get(s)).filter((d): d is DiseaseSummary => Boolean(d));
  const measured = diseases
    .filter((d) => d.category === "imaging" && typeof d.accuracy === "number")
    .sort((a, b) => (b.accuracy as number) - (a.accuracy as number))
    .slice(0, 5);

  const llm = health.llmProvider ? `${health.llmProvider[0]!.toUpperCase()}${health.llmProvider.slice(1)}` : null;

  return (
    <div className="ds-garden">
      <section className="ds-garden__hero" aria-labelledby="ds-garden-title">
        <span className="ds-garden__glow" aria-hidden />
        <GoldDust className="ds-garden__dust" count={26} />
        <div className="ds-garden__copy">
          <p className="ds-garden__eyebrow">Technology meets compassion</p>
          <h1 id="ds-garden-title" className="ds-garden__title">
            <span className="ds-line-mask">
              <span style={{ ["--ds-i" as string]: 0 } as CSSProperties}>Every result,</span>
            </span>
            <span className="ds-line-mask">
              <span style={{ ["--ds-i" as string]: 1 } as CSSProperties}>
                <em className="ds-garden__shimmer">gently</em> explained.
              </span>
            </span>
          </h1>
          <p className="ds-garden__lede">
            {diseases.length || "Twenty"} models in one calm place — each showing only what was actually measured, and the sources behind every answer.
          </p>
          <div className="ds-garden__actions">
            <Link href="/hub" className="ds-garden__btn ds-garden__btn--gold">
              <Icon name="scan-line" size={18} />
              Run a detection
            </Link>
            <Link href="/report" className="ds-garden__btn ds-garden__btn--ghost">
              <Icon name="upload" size={18} />
              Analyze a lab report
            </Link>
          </div>
        </div>
        <div className="ds-garden__art" aria-hidden>
          <span className="ds-garden__orbit" />
          <span className="ds-garden__orbit ds-garden__orbit--2" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={organArtUrl("heart")} alt="" width={440} height={440} loading="lazy" decoding="async" />
        </div>
      </section>

      {featured.length ? (
        <section className="ds-garden__organs" aria-label="Featured models">
          {featured.map((d, i) => {
            const stat = cardStat(d);
            return (
              <Link
                key={d.slug}
                href={`/diseases/${d.slug}`}
                className="ds-garden__organ"
                data-glow=""
                data-served={d.category !== "imaging" || d.evaluation.kind === "held-out" ? "true" : "false"}
                title={stat.title}
                style={{ ["--ds-i" as string]: i } as CSSProperties}
              >
                <span className="ds-garden__organ-art" aria-hidden>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={organArtUrl(diseaseOrgan(d.slug))} alt="" width={160} height={160} loading="lazy" decoding="async" />
                </span>
                <span className="ds-garden__organ-body">
                  <span className="ds-garden__organ-name">
                    <Icon name={diseaseIcon(d.slug, d.category)} size={15} />
                    {diseaseTitle(d)}
                  </span>
                  <span className="ds-garden__organ-meta">{inputLabel(d)}</span>
                  <span className="ds-garden__organ-stat">
                    {stat.label}
                    <strong>{stat.value}</strong>
                  </span>
                </span>
              </Link>
            );
          })}
        </section>
      ) : null}

      <div className="ds-garden__lower">
        <Reveal as="section" className="ds-garden__panel" aria-labelledby="ds-garden-models">
          <div>
            <h2 id="ds-garden-models" className="ds-garden__panel-title">
              Measured on held-out tests
            </h2>
            <p className="ds-garden__panel-sub">Accuracy on each model’s own test split. Educational datasets — not validated for clinical use.</p>
          </div>
          {measured.length ? (
            <ul className="ds-garden__models">
              {measured.map((d, i) => {
                const acc = d.accuracy as number;
                return (
                  <li key={d.slug} style={{ ["--ds-i" as string]: i } as CSSProperties}>
                    <Link href={`/diseases/${d.slug}`} className="ds-garden__model">
                      <span>
                        <span className="ds-garden__model-name">{diseaseTitle(d)}</span>
                        <span className="ds-garden__model-meta">
                          {inputLabel(d)} · {measuredMeta(d)}
                          {acc < 0.8 ? " · use with care" : ""}
                        </span>
                      </span>
                      <span className="ds-garden__bar" aria-hidden>
                        <span className={acc < 0.8 ? "is-low" : undefined} style={{ ["--v" as string]: acc } as CSSProperties} />
                      </span>
                      <span className="ds-garden__val">{(acc * 100).toFixed(1)}%</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="ds-garden__panel-sub">No imaging model currently reports a held-out score.</p>
          )}
        </Reveal>

        <Reveal as="section" className="ds-garden__panel" aria-labelledby="ds-garden-today" index={1}>
          <h2 id="ds-garden-today" className="ds-garden__panel-title">
            Today
          </h2>
          <ul className="ds-garden__status">
            <li>
              Medical API
              <StatusBadge size="sm" status={health.api == null ? "checking" : health.api ? "online" : "offline"} />
            </li>
            <li>
              Database
              <StatusBadge size="sm" status={health.db == null ? (health.api === false ? "offline" : "checking") : health.db ? "online" : "offline"} />
            </li>
            <li>
              Care assistant
              {llm ? (
                <StatusBadge size="sm" status="online" label={llm} />
              ) : (
                <StatusBadge size="sm" status={health.state === "checking" ? "checking" : "optional"} label={health.state === "checking" ? undefined : "Not set"} />
              )}
            </li>
          </ul>
          <p className="ds-garden__sublabel">Recent activity</p>
          {activityLoading && activity.length === 0 ? (
            <div style={{ display: "grid", gap: 12 }}>
              {[0, 1].map((n) => (
                <div key={n} className="ds-row" style={{ gap: 12 }}>
                  <Skeleton w={34} h={34} r={10} />
                  <div style={{ flex: 1, display: "grid", gap: 6 }}>
                    <Skeleton h={11} />
                    <Skeleton w="45%" h={10} />
                  </div>
                </div>
              ))}
            </div>
          ) : activity.length === 0 ? (
            <p className="ds-garden__empty">
              Detections you run, reports you analyze and questions you ask will gather here.{" "}
              <Link href="/test-lab" className="ds-link">
                Try a held-out example image
              </Link>
            </p>
          ) : (
            <ul className="ds-garden__acts">
              {activity.slice(0, 3).map((a) => (
                <li key={a.id}>
                  <Link href={a.href} className="ds-garden__act">
                    <ActivityIcon kind={a.kind} />
                    <span style={{ minWidth: 0 }}>
                      <span className="ds-garden__act-title">{a.title}</span>
                      <span className="ds-garden__act-meta">
                        {a.meta} · {timeAgo(a.at)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Reveal>
      </div>

      <p className="ds-garden__foot">Agents Assemble · Educational use only · Not a substitute for professional medical advice.</p>
    </div>
  );
}
