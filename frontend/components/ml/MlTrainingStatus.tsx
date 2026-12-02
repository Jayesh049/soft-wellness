"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "../ds/PageHeader";
import { Button } from "../ds/Button";
import { StatusBadge, type Status } from "../ds/Badge";
import { MetricCard, ProgressRing } from "../ds/Metric";
import { CodeBlock, CopyButton } from "../ds/CodeBlock";
import { ErrorState, Skeleton, describeError } from "../ds/States";
import { Icon, type IconName } from "../ds/icons";
import { timeAgo } from "../ds/format";

type ModelStatus = {
  id: string;
  label: string;
  category: string;
  /** A model file exists (imaging: according to the metrics summary). */
  trained: boolean;
  /** Imaging only: whether the model passed the evaluation gate and answers. */
  served?: boolean;
  /** Imaging only: why it does not answer (withdrawn, leakage, duplicates, stale, not-evaluated, no-model). */
  notServedReason?: string | null;
  path: string;
  trainCmd: string;
  notes: string;
};

const NOT_SERVED_LABEL: Record<string, string> = {
  withdrawn: "Withdrawn",
  leakage: "Not served",
  duplicates: "Not served",
  stale: "Not served",
  "not-evaluated": "Not evaluated"
};

type StatusResponse = {
  models: ModelStatus[];
  checkedAt: string;
};

const CATS: Array<{ id: string; label: string; icon: IconName; blurb: string }> = [
  { id: "clinical", label: "Clinical models", icon: "stethoscope", blurb: "Published formulas and the lexicons used by the report analyzer" },
  { id: "signal", label: "Signal models", icon: "activity", blurb: "Acoustic and questionnaire scoring" },
  { id: "imaging", label: "Imaging models", icon: "scan-line", blurb: "Datasets and classifiers for image uploads" },
  { id: "corpus", label: "Corpus enrichment", icon: "library", blurb: "Optional — pre-aggregated report data" }
];

function isBuiltIn(m: ModelStatus) {
  return m.path === "(built-in)" || /built-in/i.test(m.trainCmd);
}

/** A trained imaging model that the evaluation gate refuses: it has a file but does not answer. */
function isBlocked(m: ModelStatus): boolean {
  return m.category === "imaging" && m.trained && m.served === false;
}

function stateOf(m: ModelStatus): Status {
  if (isBuiltIn(m)) return "built-in";
  if (isBlocked(m)) return "degraded";
  if (m.trained) return "ready";
  return m.category === "corpus" ? "optional" : "missing";
}

/** A model that answers: built in, or trained and (for imaging) served. */
function isReady(m: ModelStatus): boolean {
  const st = stateOf(m);
  return st === "ready" || st === "built-in";
}

function ModelRow({ m }: { m: ModelStatus }) {
  const st = stateOf(m);
  const builtIn = st === "built-in";
  const blocked = st === "degraded";
  return (
    <li className={`ds-ml-model ds-ml-model--${st}`}>
      <div className="ds-ml-model__head">
        <div style={{ minWidth: 0 }}>
          <div className="ds-ml-model__name">{m.label}</div>
          {!builtIn ? (
            <div className="ds-ml-model__path">
              <Icon name="folder-open" size={13} />
              <code>{m.path}</code>
              <CopyButton text={m.path} label="Copy path" className="ds-ml-copy" />
            </div>
          ) : null}
        </div>
        <StatusBadge status={st} label={blocked ? (NOT_SERVED_LABEL[m.notServedReason ?? ""] ?? "Not served") : undefined} />
      </div>
      <p className="ds-ml-model__notes">
        {m.trained && !builtIn && !blocked ? <Icon name="circle-check" size={14} /> : null}
        {m.notes}
      </p>
      {!builtIn ? (
        m.trained ? (
          <div className="ds-ml-model__rebuild">
            <span>Rebuild</span>
            <code>{m.trainCmd}</code>
            <CopyButton text={m.trainCmd} label="Copy" className="ds-ml-copy" />
          </div>
        ) : (
          <CodeBlock lines={[m.trainCmd]} label={`Train ${m.label}`} />
        )
      ) : null}
    </li>
  );
}

export function MlTrainingStatus() {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<{ message: string; detail?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const r = await fetch("/api/ml/status", { cache: "no-store" });
      if (!r.ok) throw new Error(`Status check failed (${r.status})`);
      setData((await r.json()) as StatusResponse);
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches the status on mount; load() marks the request as loading before it starts
    void load();
  }, [load]);

  const models = data?.models ?? [];
  // "Ready" means the model answers: a trained imaging model the evaluation gate refuses is not ready.
  const ready = models.filter(isReady).length;
  const total = models.length;
  const missing = models.filter((m) => stateOf(m) === "missing").length;
  const optional = models.filter((m) => stateOf(m) === "optional").length;
  const builtIn = models.filter((m) => stateOf(m) === "built-in").length;
  const trainedFiles = models.filter((m) => stateOf(m) === "ready").length;
  const blockedCount = models.filter(isBlocked).length;

  return (
    <div className="ds-ml">
      <PageHeader
        eyebrow="ML Sidecar"
        title="Training status"
        description="Every model file the API looks for, whether it’s trained, and the exact command to build it. All models run locally — no paid API needed. Training uses your own data."
        aside={
          <div className="ds-ml__head-aside">
            {data ? (
              <ProgressRing value={total ? ready / total : 0} size={64} stroke={6} label={`${ready} of ${total} models ready`}>
                <span className="ds-num" style={{ fontSize: 14, fontWeight: 700 }}>
                  {ready}/{total}
                </span>
              </ProgressRing>
            ) : null}
            <div>
              <div className="ds-ml__head-k">{data ? `${ready} of ${total} ready` : loading ? "Checking model files…" : "Status unavailable"}</div>
              <div className="ds-tiny">{data ? `Checked ${timeAgo(data.checkedAt)}` : "GET /api/ml/status"}</div>
            </div>
            <Button variant="secondary" size="sm" iconLeft="refresh-cw" onClick={() => void load()} loading={loading && data != null}>
              Refresh
            </Button>
          </div>
        }
      />

      {err && !data ? (
        <ErrorState
          title="Couldn’t check the model files"
          description={`${err.message} Is the backend running?`}
          detail={err.detail ?? "GET /api/ml/status"}
          action={
            <Button variant="primary" iconLeft="refresh-cw" onClick={() => void load()}>
              Try again
            </Button>
          }
        />
      ) : !data ? (
        <div className="ds-ml__skeleton" aria-label="Checking model files">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} h={92} r={16} />
          ))}
        </div>
      ) : (
        <>
          <div className="ds-ml__metrics">
            <MetricCard
              value={trainedFiles}
              label="Trained and served"
              caption={blockedCount ? `${blockedCount} more have a model file but are not served` : "Model files found and answering"}
              icon="circle-check"
            />
            <MetricCard value={missing} label="Not trained" caption={missing ? "Run the command shown on each card" : "Nothing missing"} icon="circle-x" tone="warning" />
            <MetricCard value={optional} label="Optional" caption="Enrichment only — safe to skip" icon="layers" tone="ai" />
            <MetricCard value={builtIn} label="Built-in" caption="Always available, no training" icon="cpu" />
          </div>

          {err ? (
            <div className="ds-callout ds-callout--warning" style={{ marginBottom: 20 }}>
              <Icon name="triangle-alert" size={17} />
              <div>The last refresh failed ({err.message}). Showing the previous check.</div>
            </div>
          ) : null}

          {CATS.map((cat) => {
            const list = models.filter((m) => m.category === cat.id);
            if (!list.length) return null;
            const done = list.filter(isReady).length;
            return (
              <section key={cat.id} className="ds-ml__cat" aria-labelledby={`ml-cat-${cat.id}`}>
                <div className="ds-ml__cat-head">
                  <span className="ds-ml__cat-ico" aria-hidden>
                    <Icon name={cat.icon} size={17} />
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2 id={`ml-cat-${cat.id}`} className="ds-ml__cat-t">
                      {cat.label}
                    </h2>
                    <div className="ds-tiny">{cat.blurb}</div>
                  </div>
                  <span className="ds-ml__cat-n ds-num">
                    {done}/{list.length} ready
                  </span>
                </div>
                <ul className="ds-ml__list ds-stagger">
                  {list.map((m) => (
                    <ModelRow key={m.id} m={m} />
                  ))}
                </ul>
              </section>
            );
          })}

          {models.some((m) => !CATS.some((c) => c.id === m.category)) ? (
            <section className="ds-ml__cat">
              <div className="ds-ml__cat-head">
                <span className="ds-ml__cat-ico" aria-hidden>
                  <Icon name="boxes" size={17} />
                </span>
                <h2 className="ds-ml__cat-t">Other models</h2>
              </div>
              <ul className="ds-ml__list">
                {models
                  .filter((m) => !CATS.some((c) => c.id === m.category))
                  .map((m) => (
                    <ModelRow key={m.id} m={m} />
                  ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
