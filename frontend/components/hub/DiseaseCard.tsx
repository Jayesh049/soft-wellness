"use client";

import Link from "next/link";
import type { DiseaseSummary } from "../../lib/types";
import { trainingPill } from "../../lib/disease-training-pill";
import { accuracyPercent, evaluationOf } from "../../lib/evaluation";
import { CATEGORY_META, diseaseIcon, diseaseImage, diseaseOrgan, diseaseTitle, inputLabel, modelKindLabel } from "../../lib/ds/disease-visuals";
import { OrganArt } from "../ds/OrganArt";
import { Icon } from "../ds/icons";
import { Badge } from "../ds/Badge";
import type { SampleManifest } from "./useSampleManifests";

export function DiseaseCard({
  d,
  samples,
  reportCount,
  onCarePlan,
  carePlanBusy,
  index = 0
}: {
  d: DiseaseSummary;
  samples?: SampleManifest;
  reportCount: number;
  onCarePlan: (d: DiseaseSummary) => void;
  carePlanBusy?: boolean;
  index?: number;
}) {
  const img = diseaseImage(d, samples);
  const pill = trainingPill(d);
  const acc = accuracyPercent(d);
  const evaluation = evaluationOf(d);
  const sampleCount = samples?.[d.slug]?.length ?? 0;
  const href = `/diseases/${d.slug}`;
  const titleId = `dc-${d.slug}`;

  return (
    <article className="ds-dcard" aria-labelledby={titleId} style={{ ["--ds-i" as string]: index }} data-glow="">
      <div className={`ds-dcard__media ds-media${img.kind === "organ" ? " ds-dcard__media--organ" : ""}`}>
        {img.kind === "organ" ? (
          <OrganArt organ={diseaseOrgan(d.slug)} icon={diseaseIcon(d.slug, d.category)} size={150} className="ds-dcard__organ" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img.src} alt="" loading="lazy" decoding="async" width={480} height={300} />
        )}
        <div className="ds-dcard__over">
          <Badge tone="glass" size="sm" icon={CATEGORY_META[d.category].icon}>
            {CATEGORY_META[d.category].label}
          </Badge>
          {acc != null ? (
            <Badge tone="glass" size="sm" icon="target" title={evaluation.detail}>
              {acc}% held-out
            </Badge>
          ) : d.category === "imaging" ? (
            <Badge tone="glass" size="sm" icon={evaluation.servable ? "chart-line" : "circle-x"} title={evaluation.detail}>
              {evaluation.headline}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="ds-dcard__body">
        <div className="ds-dcard__head">
          <span className="ds-dcard__ico" aria-hidden>
            <Icon name={diseaseIcon(d.slug, d.category)} size={17} />
          </span>
          <h3 id={titleId} className="ds-dcard__title">
            <Link href={href} className="ds-dcard__link">
              {diseaseTitle(d)}
            </Link>
          </h3>
        </div>
        <p className="ds-dcard__desc">{d.description}</p>
        <dl className="ds-dcard__meta">
          <div>
            <dt>Input</dt>
            <dd>{inputLabel(d)}</dd>
          </div>
          <div>
            <dt>Model</dt>
            <dd>
              {modelKindLabel(d.modelKind)}
              <span className={`ds-dcard__pill ds-dcard__pill--${pill.className}`}>{pill.label}</span>
            </dd>
          </div>
          <div>
            <dt>Tests</dt>
            <dd>
              {d.category === "imaging"
                ? sampleCount
                  ? `${sampleCount} held-out examples`
                  : "No example images"
                : reportCount
                  ? `${reportCount} lab report${reportCount === 1 ? "" : "s"}`
                  : "Form inputs only"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="ds-dcard__foot">
        <button
          type="button"
          className="ds-dcard__secondary"
          onClick={() => onCarePlan(d)}
          disabled={carePlanBusy}
          aria-label={`Open the ${diseaseTitle(d)} care plan in the Report Analyzer`}
        >
          {carePlanBusy ? <span className="ds-spinner" style={{ ["--sp" as string]: "13px" }} aria-hidden /> : <Icon name="clipboard-list" size={15} />}
          Care plan
        </button>
        <span className="ds-dcard__go" aria-hidden>
          Open detector <Icon name="arrow-right" size={15} />
        </span>
      </div>
    </article>
  );
}
