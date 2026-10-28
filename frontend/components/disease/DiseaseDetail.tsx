"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CarePlan, DiseasePipelineResult, DiseaseSummary } from "../../lib/types";
import { fetchCarePlan, predictDisease } from "../../lib/api";
import { appendHistory } from "../../lib/history";
import { trainingPill } from "../../lib/disease-training-pill";
import { accuracyCiLabel, accuracyPercent, aurocLabel, evaluationOf } from "../../lib/evaluation";
import { ApiError } from "../../lib/api";
import { CATEGORY_META, diseaseIcon, diseaseOrgan, diseaseTitle, inputLabel, mistOrganUrl, modelKindLabel, organArtUrl, type OrganArt } from "../../lib/ds/disease-visuals";
import { Icon, type IconName } from "../ds/icons";
import { Badge } from "../ds/Badge";
import { Button } from "../ds/Button";
import { Steps, type StepDef, type StepState } from "../ds/Steps";
import { FileCard, UploadZone } from "../ds/UploadZone";
import { EmptyState, ErrorState, describeError } from "../ds/States";
import { SectionHeader } from "../ds/PageHeader";
import { useElapsed, usePrefersReducedMotion } from "../ds/hooks";
import { useToast } from "../ds/Toast";
import { formatBytes, humanize } from "../ds/format";
import { ClinicalFields } from "./ClinicalFields";
import { NextSteps, RISK, ResultView } from "./ResultView";
import { CarePlanView } from "./CarePlanView";
import {
  SEVERITY_META,
  SEVERITY_ORDER,
  noSamplesText,
  openReportInAnalyzer,
  sampleLabel,
  sampleMimeType,
  useSampleManifests,
  type SampleImage
} from "../hub/useSampleManifests";

type ImagePayload = {
  imageBase64: string;
  imageMimeType: string;
  imageByteLength: number;
  fileName: string;
};

type FormValues = Record<string, string | number | boolean>;

/**
 * idle     – nothing submitted yet (or input changed after a run)
 * sample   – fetching a validation image from /disease-samples
 * model    – request sent; waiting for /api/diseases/:slug/predict
 * scoring  – response received; revealing the remaining (already complete) stages
 * done     – result shown
 * error    – the sample fetch or the predict request failed
 */
type Phase = "idle" | "sample" | "model" | "scoring" | "done" | "error";

/** Chunked base64 (same output as the original byte loop, without freezing on large scans). */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function modelKindShort(kind: DiseaseSummary["modelKind"]): string {
  if (kind === "open-source-pretrained") return "Pretrained";
  if (kind === "self-trained") return "Self-trained";
  return "Rule-based";
}

function acceptLabel(types: string[]): string {
  const names = types.map((t) => {
    const sub = (t.split("/")[1] ?? t).toLowerCase();
    if (sub === "jpeg" || sub === "jpg") return "JPEG";
    if (sub === "webp") return "WebP";
    return sub.toUpperCase();
  });
  return Array.from(new Set(names)).join(" · ");
}

export function DiseaseDetail({ disease }: { disease: DiseaseSummary }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const reduced = usePrefersReducedMotion();
  const { samples: allSamples, skipped, reports: allReports, loaded } = useSampleManifests();

  const isImage = disease.inputSpec.kind === "image";
  const fields = disease.inputSpec.kind === "form" ? disease.inputSpec.fields : [];
  const accepted = disease.inputSpec.kind === "image" ? disease.inputSpec.acceptedMimeTypes : [];
  const title = diseaseTitle(disease);
  const acc = accuracyPercent(disease);
  const evaluation = evaluationOf(disease);
  // Known before any request: an imaging model the API will refuse with 503.
  const notServed = isImage && !evaluation.servable;
  const withdrawn = disease.evaluation.kind === "not-served" && disease.evaluation.notServedReason === "withdrawn" ? disease.evaluation.withdrawn : null;
  const heldOut = disease.evaluation.kind === "held-out" ? disease.evaluation : null;
  const auroc = heldOut ? aurocLabel(heldOut) : null;
  const pill = trainingPill(disease);

  const samples = useMemo<SampleImage[]>(() => allSamples[disease.slug] ?? [], [allSamples, disease.slug]);
  const reports = useMemo(
    () =>
      allReports
        .filter((r) => r.targetSlugs.includes(disease.slug))
        .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)),
    [allReports, disease.slug]
  );

  const [phase, setPhase] = useState<Phase>("idle");
  const [failedAt, setFailedAt] = useState<"input" | "model">("model");
  const [scoreStep, setScoreStep] = useState(0);
  const [image, setImage] = useState<ImagePayload | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [activeSample, setActiveSample] = useState<string | null>(null);
  const activeSampleItem = activeSample ? (samples.find((s) => s.url === activeSample) ?? null) : null;
  const [form, setForm] = useState<FormValues>({});
  const [inputError, setInputError] = useState<string | null>(null);
  const [error, setError] = useState<{ message: string; detail?: string; code?: string | null } | null>(null);
  const [result, setResult] = useState<DiseasePipelineResult | null>(null);
  const [submitted, setSubmitted] = useState("");
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [carePlan, setCarePlan] = useState<CarePlan | null>(null);
  const [carePlanLoading, setCarePlanLoading] = useState(false);
  const [carePlanError, setCarePlanError] = useState<string | null>(null);

  const liveMs = useElapsed(phase === "model");
  const busy = phase === "sample" || phase === "model" || phase === "scoring";

  const outputRef = useRef<HTMLElement>(null);
  const carePlanRef = useRef<HTMLDivElement>(null);
  const objectUrl = useRef<string | null>(null);
  const timers = useRef<number[]>([]);
  const alive = useRef(true);
  const ranSampleRef = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      timers.current.forEach((t) => window.clearTimeout(t));
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);

  function later(ms: number, fn: () => void) {
    timers.current.push(window.setTimeout(fn, ms));
  }

  function clearTimers() {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }

  function setPreviewSrc(src: string | null, isObjectUrl = false) {
    if (objectUrl.current) {
      URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = null;
    }
    if (isObjectUrl && src) objectUrl.current = src;
    setPreview(src);
  }

  /** On stacked layouts, bring the pipeline into view when a run starts (after the DOM has updated). */
  function revealOutput() {
    if (typeof window === "undefined") return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = outputRef.current;
        if (!el || !window.matchMedia("(max-width: 1099px)").matches) return;
        const r = el.getBoundingClientRect();
        if (r.top > window.innerHeight * 0.6 || r.bottom < 80) {
          el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
        }
      })
    );
  }

  async function handleImage(file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    setImage({
      imageBase64: toBase64(bytes),
      imageMimeType: file.type,
      imageByteLength: file.size,
      fileName: file.name
    });
    setActiveSample(null);
    setInputError(null);
    setPreviewSrc(URL.createObjectURL(file), true);
  }

  function clearImage() {
    setImage(null);
    setActiveSample(null);
    setPreviewSrc(null);
  }

  function describeForm(values: FormValues): string {
    const filled = Object.values(values).filter((v) => v !== "").length;
    return `${filled} of ${fields.length} field${fields.length === 1 ? "" : "s"} provided`;
  }

  async function runWith(override: ImagePayload | null, label?: string) {
    clearTimers();
    setError(null);
    setInputError(null);
    setResult(null);
    setCarePlan(null);
    setCarePlanError(null);
    setElapsedMs(null);
    setScoreStep(0);

    const img = override ?? image;
    const body = isImage
      ? img
        ? { imageBase64: img.imageBase64, imageMimeType: img.imageMimeType, imageByteLength: img.imageByteLength }
        : null
      : { form };

    if (!body) {
      setPhase("idle");
      setInputError("Please upload an image first.");
      return;
    }

    setSubmitted(isImage && img ? `${label ?? img.fileName} · ${formatBytes(img.imageByteLength)}` : describeForm(form));
    setPhase("model");
    revealOutput();
    const t0 = performance.now();

    try {
      const r = await predictDisease(disease.slug, body);
      if (!alive.current) return;
      const took = performance.now() - t0;
      setResult(r);
      setCarePlan(r.carePlan ?? null);
      setElapsedMs(took);
      try {
        appendHistory(r, disease);
      } catch {
        /* storage unavailable — the result still shows */
      }
      // The response is complete at this point; the remaining stages are revealed in order.
      if (reduced) {
        setPhase("done");
      } else {
        setPhase("scoring");
        later(160, () => setScoreStep(1));
        later(320, () => setScoreStep(2));
        later(520, () => setPhase("done"));
      }
      const out = outputRef.current?.getBoundingClientRect();
      if (out && (out.bottom < 0 || out.top > window.innerHeight)) {
        toast({
          tone: "success",
          title: "Analysis complete",
          description: `${title} · ${RISK[r.detection.riskLevel]?.label ?? humanize(r.detection.riskLevel)} · saved to History`
        });
      }
    } catch (e: unknown) {
      if (!alive.current) return;
      const described = describeError(e);
      setError(e instanceof ApiError ? { ...described, message: e.message, code: e.code } : described);
      setFailedAt("model");
      setPhase("error");
    }
  }

  const run = () => void runWith(null);

  async function loadAndRunSample(sample: SampleImage) {
    const url = sample.url;
    clearTimers();
    setError(null);
    setInputError(null);
    setResult(null);
    setCarePlan(null);
    setActiveSample(url);
    setPhase("sample");
    let payload: ImagePayload;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const bytes = new Uint8Array(await (await res.blob()).arrayBuffer());
      payload = {
        imageBase64: toBase64(bytes),
        // The file's real type (a PNG sample is sent as image/png; the API checks the bytes).
        imageMimeType: sampleMimeType(bytes, url),
        imageByteLength: bytes.byteLength,
        fileName: url.split("/").pop() ?? "sample"
      };
    } catch {
      if (!alive.current) return;
      setError({ message: "Could not load that sample image." });
      setFailedAt("input");
      setPhase("error");
      return;
    }
    if (!alive.current) return;
    setImage(payload);
    setPreviewSrc(url);
    await runWith(payload, `${sampleLabel(sample, samples)} · held-out example`);
  }

  // Deep link from the Test Lab: /diseases/{slug}?sample=N runs that image once.
  useEffect(() => {
    if (ranSampleRef.current || samples.length === 0 || notServed) return;
    const sp = searchParams?.get("sample");
    if (!sp) return;
    const n = Number.parseInt(sp, 10);
    if (Number.isFinite(n) && n >= 1 && n <= samples.length) {
      ranSampleRef.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- runs the ?sample= image once on arrival; the URL is the outside input this syncs from
      void loadAndRunSample(samples[n - 1]!);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, samples]);

  async function loadCarePlan() {
    setCarePlanLoading(true);
    setCarePlanError(null);
    try {
      const plan = await fetchCarePlan(disease.slug);
      if (!alive.current) return;
      setCarePlan(plan);
      requestAnimationFrame(() => carePlanRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" }));
    } catch (e: unknown) {
      if (alive.current) setCarePlanError(describeError(e).message || "Failed to load care plan.");
    } finally {
      if (alive.current) setCarePlanLoading(false);
    }
  }

  /* ---- Pipeline stages, driven only by real request state ---------------------------- */
  const stepStates = useMemo<Record<string, StepState>>(() => {
    const s: Record<string, StepState> = { input: "idle", model: "idle", score: "idle", plan: "idle" };
    if (phase === "sample") s.input = "active";
    if (phase === "model") {
      s.input = "done";
      s.model = "active";
    }
    if (phase === "scoring" || phase === "done") {
      s.input = "done";
      s.model = "done";
      s.score = phase === "done" || scoreStep >= 1 ? "done" : "active";
      s.plan = phase === "done" || scoreStep >= 2 ? "done" : scoreStep >= 1 ? "active" : "idle";
    }
    if (phase === "error") {
      if (failedAt === "input") s.input = "error";
      else {
        s.input = "done";
        s.model = "error";
      }
    }
    return s;
  }, [phase, scoreStep, failedAt]);

  const waitingLong = phase === "model" && liveMs > (isImage ? 6000 : 9000);
  const steps: StepDef[] = [
    {
      id: "input",
      icon: isImage ? "image" : "clipboard-list",
      label: phase === "sample" ? "Loading example image" : isImage ? "Image prepared" : "Clinical values prepared",
      description: phase === "sample" ? "Fetching the image from /disease-samples" : submitted || undefined
    },
    {
      id: "model",
      icon: "cpu",
      label: phase === "model" ? "Model analyzing" : "Model inference",
      description: waitingLong
        ? isImage
          ? "Imaging models can take up to a minute. The result appears here as soon as the API responds."
          : "Still waiting for the model service to respond…"
        : `POST /api/diseases/${disease.slug}/predict`,
      meta:
        phase === "model" ? (
          <span className="ds-num" aria-hidden>
            {(liveMs / 1000).toFixed(1)} s elapsed
          </span>
        ) : elapsedMs != null && (phase === "scoring" || phase === "done") ? (
          <span className="ds-num">Responded in {(elapsedMs / 1000).toFixed(1)} s</span>
        ) : undefined
    },
    // An image model's score is not a calibrated probability (lib/score.ts), so it is not called a confidence.
    { id: "score", icon: "gauge", label: isImage ? "Model score & risk band" : "Confidence & risk", description: "Returned with the model response" },
    { id: "plan", icon: "workflow", label: "Resolution & next steps", description: "Detection → resolution → solution" }
  ];

  const status: { tone: "neutral" | "ai" | "success" | "danger"; icon: IconName; label: string } =
    phase === "error"
      ? { tone: "danger", icon: "circle-x", label: "Failed" }
      : phase === "done"
        ? { tone: "success", icon: "circle-check", label: "Complete" }
        : busy
          ? { tone: "ai", icon: "loader-circle", label: "Analyzing" }
          : { tone: "neutral", icon: "clock", label: "Waiting for input" };

  const showResult = phase === "done" && result != null;
  const scanForVisual = isImage ? samples[0] : undefined;
  const scanCaption = scanForVisual ? `${sampleLabel(scanForVisual, samples)} · held-out example` : undefined;

  return (
    <div className="ds-detail">
      <Link href="/hub" className="ds-detail__back">
        <Icon name="arrow-left" size={15} /> Disease Hub
      </Link>

      {/* ---- Hero ------------------------------------------------------------------------ */}
      <header className="ds-detail__hero">
        <div className="ds-detail__intro">
          <span className="ds-eyebrow ds-eyebrow--brand">
            <Icon name={CATEGORY_META[disease.category].icon} size={13} /> {CATEGORY_META[disease.category].label} model ·{" "}
            {inputLabel(disease)}
          </span>
          <h1 className="ds-display ds-detail__title">
            <span className="ds-detail__title-ico" aria-hidden>
              <Icon name={diseaseIcon(disease.slug, disease.category)} size={24} />
            </span>
            {title}
          </h1>
          <p className="ds-detail__desc">{disease.description}</p>

          <dl className="ds-detail__facts">
            <div className={acc == null ? "ds-detail__fact--text" : undefined}>
              <dt>{heldOut ? "Held-out accuracy" : isImage ? "Status" : "Evaluation"}</dt>
              <dd className={heldOut || !isImage ? "ds-num" : undefined} title={evaluation.detail}>
                {heldOut ? `${(heldOut.accuracy * 100).toFixed(1)}%` : evaluation.headline}
              </dd>
            </div>
            {heldOut ? (
              <div className="ds-detail__fact--text">
                <dt>Test set</dt>
                <dd className="ds-num" title={accuracyCiLabel(heldOut)}>
                  n={heldOut.n} · CI {(heldOut.ci95[0] * 100).toFixed(1)}–{(heldOut.ci95[1] * 100).toFixed(1)}%
                </dd>
              </div>
            ) : null}
            {heldOut && auroc ? (
              <div className="ds-detail__fact--text">
                <dt>AUROC</dt>
                <dd className="ds-num" title={auroc}>
                  {heldOut.auroc!.toFixed(3)}
                  {heldOut.aurocCi95 ? ` · CI ${heldOut.aurocCi95[0].toFixed(2)}–${heldOut.aurocCi95[1].toFixed(2)}` : ""}
                </dd>
              </div>
            ) : null}
            <div className="ds-detail__fact--text">
              <dt>Model</dt>
              <dd title={modelKindLabel(disease.modelKind)}>
                {modelKindShort(disease.modelKind)}
                <span className={`ds-dcard__pill ds-dcard__pill--${pill.className}`}>{pill.label}</span>
              </dd>
            </div>
            <div>
              <dt>{isImage ? "Example images" : disease.category === "signal" ? "Signal inputs" : "Clinical inputs"}</dt>
              <dd className="ds-num">{isImage ? (loaded ? samples.length || "None staged" : "…") : fields.length}</dd>
            </div>
          </dl>
        </div>

        <DetailVisual
          organ={diseaseOrgan(disease.slug)}
          icon={diseaseIcon(disease.slug, disease.category)}
          scan={scanForVisual?.url}
          scanCaption={scanCaption}
          waitingForManifest={isImage && !loaded}
        />
      </header>

      <div className="ds-callout ds-callout--sage ds-detail__method">
        <Icon name="info" size={17} />
        <div>
          <strong>Method.</strong> {disease.modelNotes} ·{" "}
          {isImage ? "Upload only images without names, dates or other personal details." : "Synthetic / non-PHI only."}{" "}
          <Link className="ds-link" href="/hub">
            Disease Hub
          </Link>{" "}
          ·{" "}
          <Link className="ds-link" href="/report">
            Report Analyzer
          </Link>
        </div>
      </div>

      {notServed ? (
        <div className="ds-callout ds-callout--warning ds-detail__not-served" role="status" data-reason={disease.evaluation.kind === "not-served" ? disease.evaluation.notServedReason : undefined}>
          <Icon name="circle-x" size={17} />
          <div>
            {withdrawn ? (
              <>
                <strong>Not available while this model is retrained.</strong> {withdrawn.reason}
              </>
            ) : (
              <strong>{evaluation.detail}</strong>
            )}{" "}
            The run buttons are turned off; the API answers 503 instead of a guess.{" "}
            <Link className="ds-link" href="/ml/training-status">
              Model status
            </Link>
          </div>
        </div>
      ) : null}

      {/* ---- Workspace ------------------------------------------------------------------- */}
      <div className="ds-detail__work">
        <section className="ds-card ds-card--pad ds-detail__input" aria-labelledby="ds-input-h">
          <div className="ds-card__head">
            <div>
              <h2 id="ds-input-h" className="ds-card__title">
                Input
              </h2>
              <div className="ds-card__sub">
                {isImage
                  ? `${inputLabel(disease)} · ${samples.length ? "upload your own or run a held-out example" : "upload your own image"}`
                  : "Enter the values you have; leave unknown fields empty"}
              </div>
            </div>
            <Badge tone="outline" size="sm" icon={isImage ? "image" : "clipboard-list"}>
              {isImage ? acceptLabel(accepted) : `${fields.length} fields`}
            </Badge>
          </div>

          {isImage ? (
            image && preview ? (
              <div className="ds-detail__preview-wrap">
                <figure className="ds-detail__preview" data-analyzing={phase === "model" ? "true" : undefined}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview} alt={`Selected input: ${image.fileName}`} />
                  {phase === "model" ? <span className="ds-detail__scanline" aria-hidden /> : null}
                  {activeSampleItem ? (
                    <figcaption className="ds-detail__preview-cap">
                      <Icon name="flask-conical" size={13} /> {sampleLabel(activeSampleItem, samples)} · held-out example
                    </figcaption>
                  ) : null}
                </figure>
                <FileCard
                  name={image.fileName}
                  size={image.imageByteLength}
                  kind="image"
                  thumbUrl={null}
                  status={
                    <span className="ds-detail__file-status">
                      <Icon name="circle-check" size={13} /> Ready to analyze
                    </span>
                  }
                  onRemove={busy ? undefined : clearImage}
                  removeLabel="Clear image"
                />
                <UploadZone
                  compact
                  accept={accepted.join(",")}
                  onFile={(f) => void handleImage(f)}
                  title="Drop another image to replace"
                  hint="or click to browse"
                  icon="image-up"
                  disabled={busy}
                  id="ds-replace-zone"
                />
              </div>
            ) : (
              <UploadZone
                accept={accepted.join(",")}
                onFile={(f) => void handleImage(f)}
                title="Drop an image here"
                hint={
                  <>
                    or <span className="ds-upload__browse">browse your files</span> · {acceptLabel(accepted)}
                  </>
                }
                icon="image-up"
                disabled={busy}
                id="ds-upload-zone"
              />
            )
          ) : (
            <ClinicalFields fields={fields} onChange={setForm} disabled={busy} />
          )}

          {isImage && samples.length > 0 ? (
            <div className="ds-detail__samples">
              <div className="ds-detail__label">
                <Icon name="flask-conical" size={14} /> Held-out example images · {samples.length}
              </div>
              <div className="ds-detail__thumbs">
                {samples.map((s) => {
                  const label = sampleLabel(s, samples);
                  return (
                    <button
                      key={s.url}
                      type="button"
                      className="ds-detail__thumb"
                      data-active={activeSample === s.url ? "true" : undefined}
                      data-label={s.label}
                      onClick={() => void loadAndRunSample(s)}
                      disabled={busy || notServed}
                      aria-label={`Run the ${label} example image (the dataset labels it ${s.label})`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.url} alt="" loading="lazy" decoding="async" />
                      <span className="ds-detail__thumb-play" aria-hidden>
                        <Icon name="play" size={14} />
                      </span>
                      <span className="ds-detail__thumb-lbl">{label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="ds-detail__hint">
                {notServed
                  ? "These example images cannot be run while the model is not served."
                  : "Click any example to run the model. These images come from the model's held-out test set, and Positive or Negative is the dataset's label, so you can compare the answer with it. One image says little about accuracy."}
              </p>
            </div>
          ) : isImage && loaded ? (
            <p className="ds-detail__hint ds-detail__no-samples">
              <Icon name="info" size={14} /> {noSamplesText(disease.slug, skipped)}
            </p>
          ) : null}

          {!isImage && reports.length > 0 ? (
            <div className="ds-detail__samples">
              <div className="ds-detail__label">
                <Icon name="file-text" size={14} /> Sample lab reports for this disease · {reports.length}
              </div>
              <ul className="ds-detail__reports">
                {reports.map((rep) => {
                  const sev = SEVERITY_META[rep.severity] ?? { label: humanize(rep.severity), tone: "warning" as const, icon: "triangle-alert" as const };
                  return (
                    <li key={rep.id}>
                      <button
                        type="button"
                        className="ds-detail__report"
                        onClick={() => openReportInAnalyzer(rep, router.push)}
                        aria-label={`Open ${rep.title} in the Report Analyzer and analyze it`}
                      >
                        <span className="ds-detail__report-ico" aria-hidden>
                          <Icon name="file-text" size={16} />
                        </span>
                        <span className="ds-detail__report-name">{rep.title}</span>
                        <Badge tone={sev.tone} size="sm" icon={sev.icon}>
                          {sev.label}
                        </Badge>
                        <span className="ds-detail__report-go" aria-hidden>
                          Analyze <Icon name="arrow-right" size={14} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="ds-detail__hint">These lab reports open in the Report Analyzer and run automatically.</p>
            </div>
          ) : null}

          <div className="ds-detail__actions">
            <Button
              variant="primary"
              size="lg"
              iconLeft="scan-search"
              onClick={run}
              loading={busy}
              loadingLabel="Analyzing…"
              className="ds-detail__run"
              disabled={notServed}
              title={notServed ? "This model is not being served" : undefined}
            >
              Run detection
            </Button>
            {isImage && samples.length > 0 ? (
              <Button
                variant="secondary"
                size="lg"
                iconLeft="play"
                onClick={() => void loadAndRunSample(samples[0]!)}
                disabled={busy || notServed}
                title={notServed ? "This model is not being served" : "Load an example image and run the model"}
              >
                Run example
              </Button>
            ) : null}
          </div>
          {inputError ? (
            <p className="ds-field__error ds-detail__input-error" role="alert">
              <Icon name="circle-alert" size={14} /> {inputError}
            </p>
          ) : null}
        </section>

        <section ref={outputRef} className="ds-card ds-card--pad ds-detail__output" aria-labelledby="ds-output-h" aria-busy={busy || undefined}>
          <div className="ds-card__head">
            <div>
              <h2 id="ds-output-h" className="ds-card__title">
                Pipeline output
              </h2>
              <div className="ds-card__sub">Detection → resolution → solution</div>
            </div>
            <Badge tone={status.tone} icon={status.icon} size="sm" className={busy ? "ds-detail__status--busy" : undefined}>
              {status.label}
            </Badge>
          </div>

          <p className="ds-detail__acc">
            {evaluation.detail}
            {acc != null ? (
              isImage ? (
                <> The model score below is for this image only, and it is not a probability.</>
              ) : (
                <> The prediction confidence below is for these values only.</>
              )
            ) : null}
          </p>

          <div className="ds-visually-hidden" aria-live="polite">
            {phase === "sample"
              ? "Loading the example image."
              : phase === "model"
                ? "Model analysis in progress."
                : phase === "done"
                  ? "Analysis complete."
                  : phase === "error"
                    ? "Analysis failed."
                    : ""}
          </div>

          {showResult && result ? (
            <ResultView data={result} disease={disease} inputDescription={submitted} elapsedMs={elapsedMs} />
          ) : phase === "idle" ? (
            <PipelineIdle isImage={isImage} />
          ) : (
            <div className="ds-detail__running">
              <Steps steps={steps} states={stepStates} label="Detection pipeline progress" />
              {phase === "error" && error ? (
                <ErrorState
                  compact
                  title={
                    failedAt === "input"
                      ? "The sample didn’t load"
                      : error.code === "model_unavailable"
                        ? "This model is not being served"
                        : error.code === "invalid_input"
                          ? "Some input is missing or out of range"
                          : "The model didn’t return a result"
                  }
                  description={error.message}
                  detail={error.detail ?? (failedAt === "model" ? `POST /api/diseases/${disease.slug}/predict` : undefined)}
                  action={
                    <>
                      {/* A 503 from the evaluation gate is deterministic; retrying only repeats it. */}
                      {error.code !== "model_unavailable" ? (
                        <Button
                          variant="primary"
                          iconLeft="refresh-cw"
                          onClick={() => {
                            if (failedAt === "input" && activeSampleItem) void loadAndRunSample(activeSampleItem);
                            else run();
                          }}
                        >
                          Try again
                        </Button>
                      ) : null}
                      <Button variant={error.code === "model_unavailable" ? "primary" : "ghost"} href="/ml/training-status" iconLeft="cpu">
                        Model status
                      </Button>
                    </>
                  }
                />
              ) : null}
            </div>
          )}
        </section>
      </div>

      {/* ---- Next steps & care plan -------------------------------------------------------- */}
      {showResult && result ? (
        <section className="ds-section ds-detail__next" aria-labelledby="ds-next-h">
          <SectionHeader
            id="ds-next-h"
            eyebrow="Resolution → solution"
            title="What happens next"
            description="Risk-matched steps returned by the pipeline for this result. Educational guidance only — discuss any change with a clinician."
          />
          <NextSteps data={result} />
        </section>
      ) : null}

      {showResult && result && !carePlan ? (
        <div className="ds-card ds-card--pad ds-card--sage ds-detail__careload">
          <span className="ds-detail__careload-ico" aria-hidden>
            <Icon name="clipboard-list" size={20} />
          </span>
          <div className="ds-detail__careload-text">
            <div className="ds-card__title">Care plan</div>
            <p>
              No care plan was auto-attached (low/normal risk). Load the synthetic plan for <strong>{disease.name}</strong> on demand.
            </p>
            {carePlanError ? (
              <p className="ds-field__error" role="alert">
                <Icon name="circle-alert" size={14} /> {carePlanError}
              </p>
            ) : null}
          </div>
          <Button variant="secondary" iconLeft="clipboard-list" onClick={() => void loadCarePlan()} loading={carePlanLoading}>
            Load care plan
          </Button>
        </div>
      ) : null}

      {showResult && carePlan ? (
        <div ref={carePlanRef} className="ds-detail__careplan">
          <CarePlanView plan={carePlan} />
        </div>
      ) : null}
    </div>
  );
}

/* ---- Pieces ------------------------------------------------------------------------------ */

function DetailVisual({
  organ,
  icon,
  scan,
  scanCaption,
  waitingForManifest
}: {
  organ: OrganArt;
  icon: IconName;
  scan?: string;
  scanCaption?: string;
  waitingForManifest: boolean;
}) {
  if (waitingForManifest) {
    return <div className="ds-detail__visual ds-detail__visual--loading ds-skeleton" aria-hidden />;
  }
  if (scan) {
    return (
      <figure className="ds-detail__visual ds-detail__visual--scan">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={scan} alt="" decoding="async" />
        <span className="ds-detail__corner ds-detail__corner--tl" aria-hidden />
        <span className="ds-detail__corner ds-detail__corner--tr" aria-hidden />
        <span className="ds-detail__corner ds-detail__corner--bl" aria-hidden />
        <span className="ds-detail__corner ds-detail__corner--br" aria-hidden />
        <figcaption>
          <Icon name="scan-line" size={13} /> {scanCaption ?? "Held-out example"}
        </figcaption>
      </figure>
    );
  }
  return (
    <figure className="ds-detail__visual ds-detail__visual--organ" aria-hidden>
      <span className="ds-detail__halo" />
      <svg className="ds-detail__rings" viewBox="0 0 400 400">
        <circle cx="200" cy="200" r="186" />
        <circle cx="200" cy="200" r="150" strokeDasharray="2 7" />
      </svg>
      {/* Night Garden: luminous art · Still Water: lake-blue line art (icon if none) */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-when-dark" src={organArtUrl(organ)} alt="" decoding="async" loading="lazy" />
      {mistOrganUrl(organ) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ds-detail__mist ds-when-light" src={mistOrganUrl(organ)!} alt="" decoding="async" loading="lazy" />
      ) : (
        <span className="ds-detail__mist-icon ds-when-light">
          <Icon name={icon} size={72} strokeWidth={1.25} />
        </span>
      )}
    </figure>
  );
}

function PipelineIdle({ isImage }: { isImage: boolean }) {
  const nodes: Array<{ icon: IconName; k: string; v: string }> = [
    { icon: isImage ? "image-up" : "clipboard-list", k: "Input", v: isImage ? "Your scan" : "Your values" },
    { icon: "cpu", k: "Detection", v: "Model inference" },
    { icon: "gauge", k: "Resolution", v: "Risk-matched steps" },
    { icon: "clipboard-check", k: "Solution", v: "Actions & education" }
  ];
  return (
    <div className="ds-detail__idle">
      <ol className="ds-detail__diagram" aria-label="Pipeline stages">
        {nodes.map((n, i) => (
          <li key={n.k} style={{ ["--ds-i" as string]: i }}>
            <span className="ds-detail__node" aria-hidden>
              <Icon name={n.icon} size={18} />
            </span>
            <span className="ds-detail__node-k">{n.k}</span>
            <span className="ds-detail__node-v">{n.v}</span>
          </li>
        ))}
      </ol>
      <p className="ds-detail__idle-text">
        Provide input and run <strong>detection → resolution → solution</strong>. A synthetic care plan appears below when the
        model flags elevated risk.
      </p>
    </div>
  );
}

/** Shown when the slug isn't in the registry. */
export function UnknownDisease({ slug }: { slug: string }) {
  return (
    <EmptyState
      icon="search"
      title="We couldn’t find that model"
      description={`“${slug}” isn’t in the disease registry. It may have been renamed — browse every available detector in the Disease Hub.`}
      action={
        <Button variant="primary" href="/hub" iconLeft="arrow-left">
          Disease Hub
        </Button>
      }
    />
  );
}

/** Shown when /api/diseases didn't answer, so we can't tell whether the slug exists. */
export function RegistryUnavailable() {
  const router = useRouter();
  return (
    <ErrorState
      title="The model registry didn’t load"
      description="The medical API didn’t respond, so this detector can’t be shown yet. Check that the backend is running, then try again."
      detail="GET /api/diseases"
      action={
        <>
          <Button variant="primary" iconLeft="refresh-cw" onClick={() => router.refresh()}>
            Try again
          </Button>
          <Button variant="ghost" href="/hub" iconLeft="arrow-left">
            Disease Hub
          </Button>
        </>
      }
    />
  );
}
