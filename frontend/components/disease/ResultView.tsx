"use client";

import type { DiseasePipelineResult, DiseaseSummary, RiskLevel } from "../../lib/types";
import { Icon, type IconName } from "../ds/icons";
import { Badge } from "../ds/Badge";
import { ProgressRing } from "../ds/Metric";
import { humanize } from "../ds/format";
import { modelKindLabel } from "../../lib/ds/disease-visuals";
import { evaluationOf } from "../../lib/evaluation";
import { formatScore, heldOutMissSentence, scoreNote } from "../../lib/score";

export const RISK: Record<RiskLevel, { label: string; tone: "success" | "warning" | "danger"; icon: IconName; ring: string }> = {
  low: { label: "Low risk", tone: "success", icon: "circle-check", ring: "var(--ds-success)" },
  medium: { label: "Medium risk", tone: "warning", icon: "triangle-alert", ring: "var(--ds-warning)" },
  high: { label: "High risk", tone: "danger", icon: "circle-alert", ring: "var(--ds-danger)" }
};

function fmtSignal(v: string | number): string {
  if (typeof v === "number") {
    if (v > 0 && v < 1 && !Number.isInteger(v)) return v.toFixed(3);
    return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2);
  }
  return humanize(String(v));
}

/** Trustworthy result: what the model said, how sure it is, and what that does not mean. */
export function ResultView({
  data,
  disease,
  inputDescription,
  elapsedMs
}: {
  data: DiseasePipelineResult;
  disease: DiseaseSummary;
  inputDescription: string;
  elapsedMs: number | null;
}) {
  const det = data.detection;
  const risk = RISK[det.riskLevel] ?? RISK.medium;
  const conf = Math.max(0, Math.min(1, det.confidence));
  const mode = det.signals?.find((s) => s.label.toLowerCase() === "mode")?.value;
  const otherSignals = (det.signals ?? []).filter((s) => s.label.toLowerCase() !== "mode");
  // An imaging score is not a calibrated probability (lib/score.ts): the ring shows the
  // raw score from 0 to 1 with the risk band, never a percentage, and the held-out
  // sensitivity sits next to the answer.
  const imaging = disease.category === "imaging";
  const score = imaging ? (det.score ?? null) : null;
  const missSentence = imaging ? heldOutMissSentence(disease.evaluation) : null;

  return (
    <div className="ds-result" aria-live="polite">
      <div className="ds-result__status">
        <span className="ds-result__status-ico" aria-hidden>
          <Icon name="circle-check" size={16} />
        </span>
        Analysis complete
        {elapsedMs != null ? <span className="ds-result__time">· processed in {(elapsedMs / 1000).toFixed(1)} s</span> : null}
      </div>

      <div className="ds-result__main">
        <div style={{ minWidth: 0 }}>
          <div className="ds-eyebrow">Prediction</div>
          <div className="ds-result__prediction">{humanize(det.classification)}</div>
          <div className="ds-row ds-row--wrap" style={{ gap: 8, marginTop: 12 }}>
            <Badge tone={risk.tone} icon={risk.icon} size="lg">
              {risk.label}
            </Badge>
            <Badge tone="outline" icon="cpu" size="lg">
              {modelKindLabel(disease.modelKind)}
            </Badge>
          </div>
          {missSentence ? (
            <p className="ds-tiny" style={{ marginTop: 10, maxWidth: "52ch" }}>
              {missSentence}
            </p>
          ) : null}
        </div>
        <div className="ds-result__conf">
          {imaging ? (
            <>
              <ProgressRing
                value={score ? score.value : 0}
                size={104}
                stroke={9}
                color={risk.ring}
                label={score ? `Model score ${formatScore(score.value)} of 1, not a calibrated probability. ${risk.label}.` : `${risk.label}. No model score recorded.`}
              >
                {score ? formatScore(score.value) : "n/a"}
              </ProgressRing>
              <span className="ds-result__conf-k">Model score, not a probability</span>
            </>
          ) : (
            <>
              <ProgressRing value={conf} size={104} stroke={9} color={risk.ring} label={`Model confidence ${(conf * 100).toFixed(1)} percent`}>
                {(conf * 100).toFixed(1)}%
              </ProgressRing>
              <span className="ds-result__conf-k">Model confidence</span>
            </>
          )}
        </div>
      </div>

      <p className="ds-result__note">
        {imaging
          ? scoreNote(score ? score.threshold : null, disease.evaluation)
          : "Confidence is the probability the model assigns to its own prediction for this input. It is not the chance that the condition is present."}
      </p>

      <dl className="ds-result__meta">
        <div>
          <dt>Model</dt>
          <dd>{mode ? humanize(String(mode)) : modelKindLabel(disease.modelKind)}</dd>
        </div>
        <div>
          <dt>Input</dt>
          <dd>{inputDescription}</dd>
        </div>
        <div>
          <dt>{disease.evaluation.kind === "held-out" ? "Held-out accuracy" : disease.category === "imaging" ? "Status" : "Evaluation"}</dt>
          <dd title={evaluationOf(disease).detail}>
            {disease.evaluation.kind === "held-out"
              ? `${(disease.evaluation.accuracy * 100).toFixed(1)}% · n=${disease.evaluation.n} · CI ${(disease.evaluation.ci95[0] * 100).toFixed(0)}–${(disease.evaluation.ci95[1] * 100).toFixed(0)}%`
              : evaluationOf(disease).headline}
          </dd>
        </div>
        <div>
          <dt>Processed</dt>
          <dd>{elapsedMs != null ? `${(elapsedMs / 1000).toFixed(1)} s round trip` : "—"}</dd>
        </div>
      </dl>

      <div className="ds-result__method">
        <div className="ds-eyebrow" style={{ marginBottom: 6 }}>
          Method
        </div>
        <p>{det.rationale}</p>
      </div>

      {otherSignals.length ? (
        <div className="ds-result__signals">
          <div className="ds-eyebrow" style={{ marginBottom: 8 }}>
            Signals
          </div>
          <ul>
            {otherSignals.map((s) => (
              <li key={s.label}>
                <span>{s.label}</span>
                <b className="ds-num">{fmtSignal(s.value)}</b>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="ds-callout ds-callout--warning" style={{ marginTop: 16 }}>
        <Icon name="shield-alert" size={17} />
        <div>
          <strong>Limitations.</strong>{" "}
          {disease.category === "imaging"
            ? "Educational decision-support from a model trained on public research images; not validated for clinical use."
            : "Educational decision-support on synthetic / non-PHI data."}{" "}
          This is not a diagnosis: confirm any finding with a qualified clinician.
        </div>
      </div>
    </div>
  );
}

/** Resolution and solution steps, laid out as next steps. */
export function NextSteps({ data }: { data: DiseasePipelineResult }) {
  const cols: Array<{ title: string; icon: IconName; items: string[]; sub?: string }> = [
    { title: "Resolution", icon: "workflow", items: data.resolution.steps, sub: `For ${data.resolution.forRiskLevel} risk` },
    { title: "Immediate actions", icon: "zap", items: data.solution.immediateActions },
    { title: "Follow-up", icon: "calendar-check", items: data.solution.followUp },
    { title: "Patient education", icon: "book-open-text", items: data.solution.patientEducation }
  ];
  return (
    <div className="ds-next">
      {cols.map((c, i) => (
        <div key={c.title} className="ds-next__col" style={{ ["--ds-i" as string]: i }}>
          <div className="ds-next__head">
            <span className="ds-next__ico" aria-hidden>
              <Icon name={c.icon} size={16} />
            </span>
            <div>
              <div className="ds-next__title">
                <span className="ds-next__num">0{i + 1}</span> {c.title}
              </div>
              {c.sub ? <div className="ds-tiny">{c.sub}</div> : null}
            </div>
          </div>
          {c.items.length ? (
            <ol className="ds-next__list">
              {c.items.map((it, k) => (
                <li key={k}>{it}</li>
              ))}
            </ol>
          ) : (
            <p className="ds-tiny">Nothing additional for this risk level.</p>
          )}
        </div>
      ))}
    </div>
  );
}
