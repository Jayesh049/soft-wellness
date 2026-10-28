"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, analyzeReportText, cancelReportJob, fetchCarePlan, pollReportJob, startReportJob } from "../../lib/api";
import { demoReportResult } from "../../lib/report-demo";
import { loadReportOrganSession, saveReportOrganSession, type ReportOrganSession } from "../../lib/report-organ-session";
import type { CarePlan, DiseaseHit, ReportAnalysisResult, ReportJobProgress } from "../../lib/types";
import { PageHeader, SectionHeader } from "../ds/PageHeader";
import { Badge } from "../ds/Badge";
import { Button } from "../ds/Button";
import { Steps, type StepDef, type StepState } from "../ds/Steps";
import { FileCard, UploadZone } from "../ds/UploadZone";
import { ErrorState, describeError } from "../ds/States";
import { Icon } from "../ds/icons";
import { formatBytes, timeAgo } from "../ds/format";
import { useElapsed, useMediaQuery } from "../ds/hooks";
import { CarePlanView } from "../disease/CarePlanView";
import { SEVERITY_META, SEVERITY_ORDER, useSampleManifests, type ReportSample } from "../hub/useSampleManifests";
import { ReportAccuracyBanner } from "../report/ReportAccuracyBanner";

/**
 * idle → reading (check the file / fetch sample) → analyzing (a background job,
 * POST /api/report/jobs, polled for "Reading page N of M"; a text sample goes to
 * POST /api/report/analyze)
 *      → opening (organ map saved, navigating to the Health Journal)
 *      → check (read from a scan: some value lines need checking before opening)
 *      → nomap (the API answered but no organ had a value)
 *      → cancelled (the reader stopped the job)
 * error at any network step.
 */
type Phase = "idle" | "reading" | "analyzing" | "opening" | "check" | "nomap" | "cancelled" | "error";

type Source = { kind: "upload" } | { kind: "sample"; rep: ReportSample } | { kind: "preload"; src: string; name?: string };

/** The job being followed, kept for this tab so polling resumes after moving to another page and back. */
const ACTIVE_JOB_KEY = "report_active_job";

/** A scroll the page starts itself: instant when the reader asks for reduced motion. */
function scrollBehavior(): ScrollBehavior {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
type ActiveJob = { jobId: string; filename: string; size: number; startedAt: number };

function readActiveJob(): ActiveJob | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_JOB_KEY);
    const parsed = raw ? (JSON.parse(raw) as ActiveJob) : null;
    return parsed?.jobId ? parsed : null;
  } catch {
    return null;
  }
}

function rememberActiveJob(job: ActiveJob | null) {
  try {
    if (job) sessionStorage.setItem(ACTIVE_JOB_KEY, JSON.stringify(job));
    else sessionStorage.removeItem(ACTIVE_JOB_KEY);
  } catch {
    /* storage blocked: polling still works on this page */
  }
}

/** A PDF starts with "%PDF-": checked in the browser from 5 bytes, so nothing is encoded or uploaded first. */
async function looksLikePdf(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return String.fromCharCode(...head) === "%PDF-";
}

/** One plain message each: a file that is not a PDF, and a file with nothing in it (it used to read "not a PDF"). */
const NOT_PDF_MESSAGE = "Only PDF files can be uploaded.";
const EMPTY_FILE_MESSAGE = "This file is empty. Choose your lab report PDF.";

/** Organs with at least one value: the organ list itself always names every organ. */
function organsWithData(data: ReportAnalysisResult): number {
  return data.organReport?.organsWithData ?? data.organReport?.organs?.filter((o) => o.hasData).length ?? 0;
}

function persistOrganSession(data: ReportAnalysisResult, filename?: string) {
  if (data.organReport && organsWithData(data) > 0) {
    saveReportOrganSession({
      organReport: data.organReport,
      labCatalog: data.labCatalog,
      filename,
      analyzedAt: Date.now(),
      detectedDiseases: data.detectedDiseases,
      medicalAnalysis: data.medicalAnalysis,
      yogaRecommendation: data.yogaRecommendation ?? null,
      carePlan: data.carePlan ?? null,
      analysisResult: data
    });
  }
}

async function fileFromUrl(src: string, fallbackName: string, pdf: boolean): Promise<File> {
  const res = await fetch(src);
  if (!res.ok) throw new Error("The sample report could not be loaded. Try again.");
  const blob = await res.blob();
  const fname = src.split("/").pop() ?? fallbackName;
  return new File([blob], fname, { type: pdf ? "application/pdf" : "text/plain" });
}

/** Plain names for the shipped sample reports (their titles come from file ids, like "CKD Stage2"). */
const SAMPLE_NAME: Record<string, string> = {
  "minor-elevated-ldl": "High LDL cholesterol",
  "minor-mild-anemia": "Mild anemia",
  "minor-prediabetes": "Prediabetes",
  "minor-stage1-hypertension": "High blood pressure, stage 1",
  "minor-thyroid": "Thyroid check",
  "average-ckd-stage2": "Kidney disease, stage 2",
  "average-controlled-diabetes": "Controlled diabetes",
  "average-hypertension": "High blood pressure",
  "average-nafld": "Fatty liver",
  "average-tb-recovery": "TB recovery",
  "cbc-lipid-lft-diabetes": "Blood count, lipids, liver and sugar",
  "severe-diabetes": "Diabetes",
  "severe-heart-disease": "Heart disease",
  "severe-kidney-failure": "Kidney failure",
  "severe-liver-cirrhosis": "Liver cirrhosis",
  "severe-stroke-risk": "Stroke risk"
};

/** How serious each sample is, in plain words (the hub's labels read "Minor / borderline", "Combined panel"). */
const SAMPLE_KIND: Record<string, string> = {
  minor: "Mild or borderline",
  average: "Moderate",
  combined: "Several panels",
  severe: "Severe"
};

/** A network failure reads as plain words here, never as a port or service name. */
function readableError(e: unknown): { message: string } {
  const { message, detail } = describeError(e);
  return { message: detail ? "The analyzer could not be reached. Check your connection and try again." : message };
}

export function ReportAnalyzer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const narrow = useMediaQuery("(max-width: 900px)");
  const { reports } = useSampleManifests();

  const [file, setFile] = useState<File | null>(null);
  /** The file passed the browser's "%PDF-" check (or is a text sample). */
  const [fileOk, setFileOk] = useState(false);
  /** Name and size of a job resumed after navigation (the File itself is not kept). */
  const [resumed, setResumed] = useState<{ name: string; size: number } | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);
  const [lastSource, setLastSource] = useState<Source>({ kind: "upload" });
  const [result, setResult] = useState<ReportAnalysisResult | null>(null);
  const [hubPick, setHubPick] = useState<{ name: string; plan: CarePlan; hits: DiseaseHit[] } | null>(null);
  const [previous, setPrevious] = useState<ReportOrganSession | null>(null);
  const [elapsedAtResponse, setElapsedAtResponse] = useState<number | null>(null);
  const [progress, setProgress] = useState<ReportJobProgress | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const t0 = useRef(0);
  /** Stops polling (on leaving the page, or a new upload); the job itself keeps running. */
  const pollRef = useRef<AbortController | null>(null);
  const carePlanRef = useRef<HTMLDivElement>(null);
  const pipelineRef = useRef<HTMLElement>(null);

  const liveMs = useElapsed(phase === "analyzing");
  const busy = phase === "reading" || phase === "analyzing" || phase === "opening";
  const shownFile = file ? { name: file.name, size: file.size } : resumed;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved report from sessionStorage after mount; the server render has none
    setPrevious(loadReportOrganSession());
  }, []);

  /**
   * Persist the analysis; open the Health Journal when an organ has a value.
   * A scan with value lines read below the clarity threshold waits on this
   * page first, so the reader can check those lines against the paper report.
   */
  const applyResult = useCallback(
    (data: ReportAnalysisResult, filename?: string) => {
      setError(null);
      setResult(data);
      persistOrganSession(data, filename);
      if (organsWithData(data) === 0) {
        setPhase("nomap");
      } else if (data.input?.ocr?.lowConfidenceLines?.length) {
        setPhase("check");
      } else {
        setPhase("opening");
        router.push("/report/results/overview");
      }
    },
    [router]
  );

  const startTimer = useCallback((startedAt = performance.now()) => {
    setPhase("analyzing");
    // On stacked layouts, keep the timeline in view while the work runs.
    requestAnimationFrame(() => {
      const el = pipelineRef.current;
      if (!el || !window.matchMedia("(max-width: 1100px)").matches) return;
      const r = el.getBoundingClientRect();
      if (r.top > window.innerHeight * 0.7 || r.bottom < 80) el.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
    });
    t0.current = startedAt;
    setElapsedAtResponse(null);
  }, []);

  /**
   * Follow a background job to its end. Leaving the page stops the polling, not
   * the job: the job id stays in this tab, and coming back resumes it.
   */
  const followJob = useCallback(
    async (id: string, filename: string) => {
      pollRef.current?.abort();
      const poll = new AbortController();
      pollRef.current = poll;
      setJobId(id);
      try {
        const data = await pollReportJob(id, { signal: poll.signal, onProgress: (p) => setProgress(p) });
        rememberActiveJob(null);
        setElapsedAtResponse(performance.now() - t0.current);
        // The file name never went to the server (names often carry the patient's); it is added back here.
        applyResult({ ...data, input: { ...data.input, kind: "pdf", filename } }, filename);
      } catch (e) {
        if (poll.signal.aborted) return; // left the page or started another upload: the job carries on
        rememberActiveJob(null);
        if (e instanceof ApiError && e.code === "cancelled") {
          setPhase("cancelled");
          return;
        }
        throw e;
      } finally {
        if (pollRef.current === poll) {
          pollRef.current = null;
          setJobId(null);
        }
      }
    },
    [applyResult]
  );

  /** A PDF of any size goes to the job route as the raw file; a text sample goes to the synchronous route. */
  const runFile = useCallback(
    async (f: File) => {
      setProgress(null);
      setResumed(null);
      if (!(await looksLikePdf(f))) {
        if (f.type.startsWith("text/")) {
          setFileOk(true);
          startTimer();
          const data = await analyzeReportText(await f.text(), f.name);
          setElapsedAtResponse(performance.now() - t0.current);
          applyResult(data, f.name);
          return;
        }
        setFileOk(false);
        throw new Error(f.size === 0 ? EMPTY_FILE_MESSAGE : NOT_PDF_MESSAGE);
      }
      setFileOk(true);
      startTimer();
      // The upload itself can take a while for a big file, so Cancel works during it too.
      pollRef.current?.abort();
      const upload = new AbortController();
      pollRef.current = upload;
      setUploading(true);
      let job: Awaited<ReturnType<typeof startReportJob>>;
      try {
        job = await startReportJob(f, upload.signal);
      } catch (e) {
        if (upload.signal.aborted) return; // cancelled while sending
        throw e;
      } finally {
        setUploading(false);
      }
      rememberActiveJob({ jobId: job.jobId, filename: f.name, size: f.size, startedAt: Date.now() });
      setProgress(job.progress);
      await followJob(job.jobId, f.name);
    },
    [applyResult, followJob, startTimer]
  );

  const failWith = useCallback((e: unknown) => {
    setError(readableError(e));
    setPhase("error");
  }, []);

  // Coming back to this page while a job runs: pick it up where it is. Leaving stops the polling only.
  useEffect(() => {
    const saved = readActiveJob();
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- picks up a running job saved in sessionStorage after mount, then polls it
      setResumed({ name: saved.filename, size: saved.size });
      setFileOk(true);
      startTimer(performance.now() - Math.max(0, Date.now() - saved.startedAt));
      followJob(saved.jobId, saved.filename).catch(failWith);
    }
    return () => pollRef.current?.abort();
  }, [followJob, failWith, startTimer]);

  async function cancelJob() {
    const id = jobId;
    pollRef.current?.abort();
    rememberActiveJob(null);
    setProgress(null);
    setPhase("cancelled");
    if (id) {
      try {
        await cancelReportJob(id);
      } catch (e) {
        failWith(e);
      }
    }
  }

  /* ---- Entry points (same contracts as before) -------------------------------------- */

  // From the Disease Hub: a care plan the hub already loaded, or a slug to load here.
  useEffect(() => {
    const from = searchParams.get("from");
    const slug = searchParams.get("slug");
    if (from === "hub") {
      try {
        const raw = sessionStorage.getItem("stunning_hub_pick");
        if (raw) {
          const parsed = JSON.parse(raw) as { slug: string; name: string; plan: CarePlan; hits: DiseaseHit[] };
          sessionStorage.removeItem("stunning_hub_pick");
          // eslint-disable-next-line react-hooks/set-state-in-effect -- takes the Disease Hub's pick from sessionStorage once, after mount
          setHubPick({ name: parsed.name, plan: parsed.plan, hits: parsed.hits });
          return;
        }
      } catch {
        /* ignore */
      }
    }
    if (slug) {
      void fetchCarePlan(slug)
        .then((plan) => {
          setHubPick({
            name: plan.diseaseName,
            plan,
            hits: [{ slug, name: plan.diseaseName, score: 1, evidence: ["Loaded from disease hub"], evidenceSnippets: [] }]
          });
        })
        .catch(() => {});
    }
  }, [searchParams]);

  useEffect(() => {
    if (hubPick) requestAnimationFrame(() => carePlanRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" }));
  }, [hubPick]);

  // From the Test Lab / disease pages: a staged sample that runs automatically.
  const preloadRan = useRef(false);
  useEffect(() => {
    if (preloadRan.current || searchParams.get("preload") !== "1") return;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem("report_preload");
      sessionStorage.removeItem("report_preload");
    } catch {
      raw = null;
    }
    if (!raw) return;
    let parsed: { pdf?: string; file?: string; name?: string } | null = null;
    try {
      parsed = JSON.parse(raw) as { pdf?: string; file?: string; name?: string };
    } catch {
      parsed = null;
    }
    const src = parsed?.pdf ?? parsed?.file;
    if (!src) return;
    preloadRan.current = true;
    void runPreload(src, parsed?.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  async function runPreload(src: string, name?: string) {
    setLastSource({ kind: "preload", src, name });
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      const f = await fileFromUrl(src, "report.pdf", src.endsWith(".pdf"));
      setFile(f);
      await runFile(f);
    } catch (e) {
      failWith(e);
    }
  }

  async function onFile(f: File) {
    pollRef.current?.abort();
    setFile(f);
    setFileOk(false);
    setResumed(null);
    setProgress(null);
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      if (f.size === 0) throw new Error(EMPTY_FILE_MESSAGE);
      if (!(await looksLikePdf(f))) throw new Error(NOT_PDF_MESSAGE);
      setFileOk(true);
      setPhase("idle");
    } catch (e) {
      failWith(e);
    }
  }

  async function analyze() {
    if (!fileOk || !file) return;
    setLastSource({ kind: "upload" });
    setError(null);
    setResult(null);
    try {
      await runFile(file);
    } catch (e) {
      failWith(e);
    }
  }

  async function runSample(rep: ReportSample) {
    pollRef.current?.abort();
    setLastSource({ kind: "sample", rep });
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      const src = rep.pdf ?? rep.file;
      const f = await fileFromUrl(src, `${rep.id}.pdf`, Boolean(rep.pdf));
      setFile(f);
      await runFile(f);
    } catch (e) {
      failWith(e);
    }
  }

  async function runDemo() {
    const demo = reports.find((r) => r.id === "cbc-lipid-lft-diabetes") ?? reports[0];
    if (demo) {
      await runSample(demo);
      return;
    }
    await openDemoResults();
  }

  /** Explicit offline demo (labelled sample data) — never applied silently. */
  async function openDemoResults() {
    setPhase("reading");
    let data = demoReportResult();
    try {
      const plan = await fetchCarePlan("liver-disease");
      data = { ...data, carePlan: plan };
    } catch {
      /* demo without plan */
    }
    applyResult(data, "demo-report.pdf");
  }

  function retry() {
    if (lastSource.kind === "sample") void runSample(lastSource.rep);
    else if (lastSource.kind === "preload") void runPreload(lastSource.src, lastSource.name);
    else void analyze();
  }

  function clearFile() {
    setFile(null);
    setFileOk(false);
    setResult(null);
    setError(null);
    setProgress(null);
    setPhase("idle");
  }

  /* ---- Pipeline (real state only) ---------------------------------------------------- */
  const organCount = result ? organsWithData(result) : 0;
  const measured = result?.organReport?.totalMeasured ?? result?.labCatalog?.length ?? 0;
  const answered = phase === "opening" || phase === "check" || phase === "nomap";
  const ocr = result?.input?.ocr;
  const checkLines = ocr?.lowConfidenceLines ?? [];

  const hasFile = shownFile !== null;
  const states = useMemo<Record<string, StepState>>(() => {
    const s: Record<string, StepState> = { upload: "idle", read: "idle", analyze: "idle", map: "idle", results: "idle" };
    if (hasFile) s.upload = "done";
    if (phase === "reading") s.read = "active";
    if (fileOk) s.read = "done";
    if (phase === "analyzing") s.analyze = "active";
    if (answered) {
      s.upload = s.read = s.analyze = "done";
      s.map = phase === "nomap" ? "error" : "done";
      s.results = phase === "opening" ? "active" : "idle";
    }
    if (phase === "error") {
      if (!fileOk) s.read = "error";
      else s.analyze = "error";
    }
    return s;
  }, [phase, hasFile, fileOk, answered]);

  /** "page 37 of 150 · 2 skipped" while a job runs. */
  const pageCounter =
    progress?.pagesTotal && (progress.phase === "ocr" || progress.phase === "reading")
      ? `${progress.phase === "ocr" ? `page ${progress.page ?? progress.pagesRead} of ${progress.pagesTotal}` : `${progress.pagesTotal} pages`}${
          progress.pagesSkipped ? ` · ${progress.pagesSkipped} skipped` : ""
        }`
      : null;
  /** What was read, once the answer is in. */
  const readSummary = !result
    ? null
    : ocr
      ? `Read from a scan: ${ocr.pagesRead} page${ocr.pagesRead === 1 ? "" : "s"}${ocr.pagesSkipped ? `, ${ocr.pagesSkipped} skipped (blank or unreadable)` : ""}`
      : result.extracted.pages
        ? `${result.extracted.pages} page${result.extracted.pages === 1 ? "" : "s"} read`
        : null;

  const steps: StepDef[] = [
    {
      id: "upload",
      label: "Upload",
      icon: "upload",
      description: shownFile ? shownFile.name : "Choose your lab report as a PDF",
      meta: shownFile ? formatBytes(shownFile.size) : undefined
    },
    { id: "read", label: "Read file", icon: "file-search", description: "Checked in your browser" },
    {
      id: "analyze",
      label: phase === "analyzing" ? "Analyzing values" : "Analyze",
      icon: "cpu",
      description:
        phase === "analyzing"
          ? (progress?.message ?? "Sending the report")
          : answered && readSummary
            ? readSummary
            : "Each test result is read from the report",
      meta:
        phase === "analyzing" ? (
          <span className="ds-num" aria-hidden>
            {(liveMs / 1000).toFixed(1)} s elapsed{pageCounter ? ` · ${pageCounter}` : ""}
          </span>
        ) : elapsedAtResponse != null && answered ? (
          <span className="ds-num">Responded in {(elapsedAtResponse / 1000).toFixed(1)} s</span>
        ) : undefined
    },
    {
      id: "map",
      label: "Body map",
      icon: "network",
      description:
        phase === "opening" || phase === "check"
          ? `${organCount} organ${organCount === 1 ? "" : "s"} · ${measured} value${measured === 1 ? "" : "s"} matched`
          : phase === "nomap"
            ? "No test results recognized in this file"
            : "Results compared with their ranges and matched to organs"
    },
    {
      id: "results",
      label: "Results",
      icon: "book-open-text",
      description:
        phase === "opening" ? "Opening your Health Journal…" : phase === "check" ? "Opens once you have checked the lines below" : "Opens in your Health Journal"
    }
  ];

  const featured = useMemo(() => {
    const out: ReportSample[] = [];
    for (const sev of SEVERITY_ORDER) {
      const r = reports.find((x) => x.severity === sev);
      if (r) out.push(r);
    }
    return out;
  }, [reports]);

  const organMapMissing = searchParams.get("organMap") === "missing";

  return (
    <div className="ds-ra">
      <PageHeader
        eyebrow="Report Analyzer"
        title="Understand your lab report"
        description="Upload your lab report as a PDF. Each test result is read, compared with its range and matched to the organ it describes. Your results then open in your Health Journal."
      />

      {organMapMissing ? (
        <div className="ds-callout ds-callout--warning ds-ra__notice">
          <Icon name="triangle-alert" size={17} />
          <div>Analyze a report first, then open the Body Health Lab.</div>
        </div>
      ) : null}

      {previous && phase === "idle" && !file ? (
        <div className="ds-card ds-card--pad-sm ds-ra__resume">
          <span className="ds-ra__resume-ico" aria-hidden>
            <Icon name="history" size={18} />
          </span>
          <div className="ds-ra__resume-text">
            <div className="ds-ra__resume-title">Your last analysis is still here</div>
            <div className="ds-tiny">
              {previous.filename ?? "Lab report"} · {previous.organReport.organs.filter((o) => o.hasData).length} organs ·{" "}
              {timeAgo(previous.analyzedAt)}
            </div>
          </div>
          <Button variant="secondary" size="sm" href="/report/results/overview" iconRight="arrow-right">
            Open results
          </Button>
        </div>
      ) : null}

      <div className="ds-ra__work">
        <section className="ds-card ds-card--pad ds-ra__upload" aria-labelledby="ds-ra-upload-h">
          <div className="ds-card__head">
            <div>
              <h2 id="ds-ra-upload-h" className="ds-card__title">
                Your lab report
              </h2>
              <div className="ds-card__sub">PDF · CBC, lipids, liver, kidney, thyroid, diabetes panels and more</div>
            </div>
          </div>

          {shownFile ? (
            <div className="ds-ra__file">
              <FileCard
                name={shownFile.name}
                size={shownFile.size}
                kind="pdf"
                status={
                  phase === "analyzing" ? (
                    <span className="ds-faint">{progress?.message ?? "Sending…"}</span>
                  ) : fileOk ? (
                    <span className="ds-ra__ready">
                      <Icon name="circle-check" size={13} /> Ready to analyze
                    </span>
                  ) : (
                    <span className="ds-faint">Checking…</span>
                  )
                }
                onRemove={busy || !file ? undefined : clearFile}
                removeLabel="Remove report"
              />
              <UploadZone
                compact
                accept=".pdf,application/pdf"
                onFile={(f) => void onFile(f)}
                title="Drop another PDF to replace"
                hint="or click to browse"
                icon="file-up"
                disabled={busy}
                id="ds-ra-replace"
              />
            </div>
          ) : (
            <UploadZone
              accept=".pdf,application/pdf"
              onFile={(f) => void onFile(f)}
              title="Drop your lab report here"
              hint={
                <>
                  or <span className="ds-upload__browse">choose a PDF</span> from your computer
                </>
              }
              icon="file-up"
              disabled={busy}
              id="ds-ra-upload"
            />
          )}

          <p className="ds-ra__privacy">
            <Icon name="shield-check" size={15} />
            <span>
              Remove names, phone numbers and addresses before you upload.{" "}
              <a className="ds-link" href="#privacy">
                Where your results are kept
              </a>
            </span>
          </p>

          <div className="ds-ra__actions">
            <Button
              variant="primary"
              size="lg"
              iconLeft="sparkles"
              onClick={() => void analyze()}
              disabled={!fileOk || !file || busy}
              loading={phase === "analyzing" && lastSource.kind === "upload"}
              loadingLabel="Analyzing…"
              aria-describedby={!file && !busy ? "ds-ra-analyze-hint" : undefined}
            >
              Analyze report
            </Button>
            {phase === "analyzing" && (jobId || uploading) ? (
              <Button variant="secondary" size="lg" iconLeft="x" onClick={() => void cancelJob()}>
                Cancel
              </Button>
            ) : (
              <Button variant="secondary" size="lg" iconLeft="flask-conical" onClick={() => void runDemo()} disabled={busy}>
                Try a demo
              </Button>
            )}
          </div>
          {!file && !busy ? (
            <p id="ds-ra-analyze-hint" className="ds-ra__hint">
              Choose a PDF to turn on Analyze report, or run a sample report.
            </p>
          ) : null}

          {phase === "cancelled" ? (
            <div className="ds-callout ds-callout--info ds-ra__notice" role="status">
              <Icon name="info" size={17} />
              <div>Cancelled. Nothing was saved.</div>
            </div>
          ) : null}

          {phase === "error" && error ? (
            <ErrorState
              compact
              title="We couldn’t analyze this report"
              description={error.message}
              action={
                <>
                  <Button variant="primary" iconLeft="refresh-cw" onClick={retry}>
                    Try again
                  </Button>
                  <Button variant="ghost" iconLeft="flask-conical" onClick={() => void openDemoResults()}>
                    Open demo results
                  </Button>
                </>
              }
            />
          ) : null}
        </section>

        <section ref={pipelineRef} className="ds-card ds-card--pad ds-ra__pipeline" aria-labelledby="ds-ra-pipe-h" aria-busy={busy || undefined}>
          <div className="ds-card__head">
            <div>
              <h2 id="ds-ra-pipe-h" className="ds-card__title">
                Processing timeline
              </h2>
              <div className="ds-card__sub">Each step updates only when the work behind it is done</div>
            </div>
            <Badge
              size="sm"
              tone={phase === "error" ? "danger" : phase === "opening" ? "success" : busy ? "ai" : phase === "nomap" || phase === "check" ? "warning" : "neutral"}
              icon={phase === "error" ? "circle-x" : phase === "opening" ? "circle-check" : busy ? "loader-circle" : phase === "nomap" || phase === "check" ? "triangle-alert" : "clock"}
              className={busy ? "ds-detail__status--busy" : undefined}
            >
              {phase === "error"
                ? "Failed"
                : phase === "opening"
                  ? "Complete"
                  : busy
                    ? "Working"
                    : phase === "nomap"
                      ? "No body map"
                      : phase === "check"
                        ? "Check lines"
                        : phase === "cancelled"
                          ? "Cancelled"
                          : file
                            ? "Ready"
                            : "Waiting"}
            </Badge>
          </div>
          <Steps steps={steps} states={states} orientation={narrow ? "horizontal" : "vertical"} label="Report processing progress" />
          <div className="ds-visually-hidden" aria-live="polite">
            {phase === "analyzing"
              ? "Analyzing the report."
              : phase === "opening"
                ? "Analysis complete. Opening results."
                : phase === "check"
                  ? "Analysis complete. Some lines read from the scan need checking."
                  : phase === "cancelled"
                    ? "Cancelled."
                    : phase === "error"
                      ? "Analysis failed."
                      : ""}
          </div>
        </section>
      </div>

      {phase === "check" && result ? (
        <section className="ds-section ds-ra__summary" aria-labelledby="ds-ra-check-h">
          <SectionHeader
            id="ds-ra-check-h"
            eyebrow="Before you open the results"
            title="Check these lines against your paper report"
            description={`This report was read from a scan. ${checkLines.length === 1 ? "One line with a lab value was" : `${checkLines.length} lines with lab values were`} read less clearly than the rest, so a number in ${checkLines.length === 1 ? "it" : "them"} may be wrong.`}
          />
          {/* One list of these lines, on the Overview: this step only points to it. */}
          <div className="ds-callout ds-callout--warning ds-ra__gap-sm" data-testid="ra-check-pointer">
            <Icon name="triangle-alert" size={17} />
            <div>
              {checkLines.length === 1 ? "That line is" : `Those ${checkLines.length} lines are`} listed on the Overview page of your
              results, under this same heading. Compare {checkLines.length === 1 ? "it" : "each one"} with your paper report before
              relying on the values read from {checkLines.length === 1 ? "it" : "them"}.
            </div>
          </div>
          <div className="ds-ra__actions ds-ra__gap-md">
            <Button variant="primary" size="lg" iconRight="arrow-right" onClick={() => router.push("/report/results/overview")}>
              Open results
            </Button>
          </div>
        </section>
      ) : null}

      {phase === "nomap" && result ? (
        <section className="ds-section ds-ra__summary" aria-labelledby="ds-ra-sum-h">
          <SectionHeader
            id="ds-ra-sum-h"
            eyebrow="Analysis summary"
            title="No test results recognized"
            description="We read this file but could not match its values to organs, so there is no Health Journal to open. Here is what we found."
          />
          <div className="ds-ra__sum-grid">
            <div className="ds-card ds-card--pad-sm">
              <div className="ds-eyebrow">Text read</div>
              <div className="ds-ra__sum-v ds-num">{result.extracted.charCount.toLocaleString()}</div>
              <div className="ds-tiny">characters{result.extracted.pages ? ` · ${result.extracted.pages} pages` : ""}</div>
            </div>
            <div className="ds-card ds-card--pad-sm ds-ra__sum-wide">
              <div className="ds-eyebrow">Possible conditions</div>
              {result.detectedDiseases.length ? (
                <ul className="ds-ra__hits">
                  {result.detectedDiseases.map((h) => (
                    <li key={h.slug}>
                      {/* A lab-defined finding has no disease page, so it is plain text, not a link. */}
                      {h.kind === "lab-defined" ? (
                        <span>{h.name}</span>
                      ) : (
                        <Link href={`/diseases/${h.slug}`} className="ds-link">
                          {h.name}
                        </Link>
                      )}
                      {h.tier === "risk" ? <span className="ds-tiny"> (risk range, not a diagnosis)</span> : null}
                      {h.evidence.length ? <span className="ds-tiny">: {h.evidence.slice(0, 2).join(" · ")}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ds-tiny ds-ra__gap-xs">None found.</p>
              )}
            </div>
            {result.reproductiveFindings?.length ? (
              <div className="ds-card ds-card--pad-sm ds-ra__sum-full">
                <div className="ds-eyebrow">Named findings</div>
                <ul className="ds-ra__hits">
                  {result.reproductiveFindings.map((f) => (
                    <li key={f.key}>
                      <span>{f.label}</span>
                      {f.detail ? <span className="ds-tiny">: {f.detail}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
          {checkLines.length ? (
            <div className="ds-ra__gap-md">
              <div className="ds-eyebrow">Read from a scan: check these lines against your paper report</div>
              <OcrCheckLines lines={checkLines} />
            </div>
          ) : null}
          {result.notes.length ? (
            <div className="ds-callout ds-callout--info ds-ra__gap-md">
              <Icon name="info" size={17} />
              <ul className="ds-ra__notes">
                {result.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.carePlan ? (
            <div className="ds-ra__gap-lg">
              <CarePlanView plan={result.carePlan} />
            </div>
          ) : null}
        </section>
      ) : null}

      {hubPick ? (
        <div ref={carePlanRef} className="ds-ra__hub">
          <div className="ds-callout ds-callout--sage">
            <Icon name="layout-grid" size={17} />
            <div>
              <strong>Opened from the Disease Hub.</strong> Here is an example care plan for {hubPick.name}. Upload a lab report
              above to see your own values.
            </div>
          </div>
          <CarePlanView plan={hubPick.plan} />
        </div>
      ) : null}

      {featured.length ? (
        <section className="ds-card ds-card--pad ds-ra__samples" aria-labelledby="ds-ra-samples-h">
          <div className="ds-card__head">
            <div>
              <h2 id="ds-ra-samples-h" className="ds-card__title">
                Or run a sample report
              </h2>
              <div className="ds-card__sub">See how the analyzer works without uploading your own</div>
            </div>
          </div>
          <div className="ds-ra__sample-row">
            {featured.map((rep) => {
              const sev = SEVERITY_META[rep.severity];
              return (
                <button key={rep.id} type="button" className="ds-ra__sample" onClick={() => void runSample(rep)} disabled={busy}>
                  <span className={`ds-ra__sev ds-ra__sev--${sev?.tone ?? "warning"}`} aria-hidden>
                    <Icon name={sev?.icon ?? "triangle-alert"} size={13} />
                  </span>
                  <span className="ds-ra__sample-t">{SAMPLE_NAME[rep.id] ?? rep.title}</span>
                  <span className="ds-ra__sample-k">{SAMPLE_KIND[rep.severity] ?? sev?.label ?? rep.severity}</span>
                </button>
              );
            })}
          </div>
          <Link href="/test-lab?tab=reports" className="ds-ra__all">
            All {reports.length} sample reports in the Test Lab <Icon name="arrow-right" size={13} />
          </Link>
        </section>
      ) : null}

      <section className="ds-section ds-ra__info" aria-label="About the analyzer">
        <article id="how" className="ds-card ds-card--pad ds-ra__info-card">
          <span className="ds-ra__info-ico" aria-hidden>
            <Icon name="workflow" size={18} />
          </span>
          <h2>How it works</h2>
          <ol>
            <li>Choose your lab report as a PDF.</li>
            <li>We read each test result and compare it with its range.</li>
            <li>You see which results are high, low or in range, organ by organ.</li>
          </ol>
        </article>
        <article id="check" className="ds-card ds-card--pad ds-ra__info-card">
          <span className="ds-ra__info-ico" aria-hidden>
            <Icon name="heart-pulse" size={18} />
          </span>
          <h2>What we check</h2>
          <p>Common blood panels, lipids, liver and kidney tests and more, explained in plain language.</p>
          <ReportAccuracyBanner />
        </article>
        <article id="privacy" className="ds-card ds-card--pad ds-ra__info-card">
          <span className="ds-ra__info-ico" aria-hidden>
            <Icon name="lock" size={18} />
          </span>
          <h2>Where your results are kept</h2>
          <p>
            Your full results stay in this browser tab. The test values are also saved to your Health Journal: on this device, or in
            your account when you are signed in.
          </p>
        </article>
      </section>

      <p className="ds-ra__disclaimer">This is educational support, not a diagnosis or a substitute for advice from your doctor.</p>
    </div>
  );
}

/**
 * The value lines OCR read below its clarity threshold, as read, for the reader
 * to compare with the paper. Shown only when no organ marker was recognised:
 * the results (and the Overview's list of these lines) do not open then, so
 * this is the only list.
 */
function OcrCheckLines({ lines }: { lines: string[] }) {
  const shown = lines.slice(0, 50);
  return (
    <div className="ds-callout ds-callout--warning ds-ra__gap-sm">
      <Icon name="triangle-alert" size={17} />
      <div>
        <ul className="ds-ra__notes">
          {shown.map((line, i) => (
            <li key={`${i}-${line}`}>
              <code>{line}</code>
            </li>
          ))}
        </ul>
        {lines.length > shown.length ? <div className="ds-tiny">and {lines.length - shown.length} more lines like these</div> : null}
      </div>
    </div>
  );
}
