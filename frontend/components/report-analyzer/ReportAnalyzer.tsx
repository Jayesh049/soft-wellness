"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeReportPdf, fetchCarePlan } from "../../lib/api";
import { demoReportResult } from "../../lib/report-demo";
import { loadReportOrganSession, saveReportOrganSession, type ReportOrganSession } from "../../lib/report-organ-session";
import type { CarePlan, DiseaseHit, ReportAnalysisResult } from "../../lib/types";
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
 * idle → reading (encode / fetch sample) → analyzing (POST /api/report/analyze)
 *      → opening (organ map saved, navigating to the Health Journal)
 *      → nomap (the API answered but found no organ markers)
 * error at any network step.
 */
type Phase = "idle" | "reading" | "analyzing" | "opening" | "nomap" | "error";

type Source = { kind: "upload" } | { kind: "sample"; rep: ReportSample } | { kind: "preload"; src: string; name?: string };

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.onload = () => {
      const res = reader.result;
      if (typeof res !== "string") return reject(new Error("Unexpected read result."));
      const idx = res.indexOf(",");
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.readAsDataURL(file);
  });
}

function persistOrganSession(data: ReportAnalysisResult, filename?: string) {
  if (data.organReport?.organs?.length) {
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
  if (!res.ok) throw new Error(`Couldn’t load the sample report (${res.status}).`);
  const blob = await res.blob();
  const fname = src.split("/").pop() ?? fallbackName;
  return new File([blob], fname, { type: pdf ? "application/pdf" : "text/plain" });
}

export function ReportAnalyzer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const narrow = useMediaQuery("(max-width: 900px)");
  const { reports } = useSampleManifests();

  const [file, setFile] = useState<File | null>(null);
  const [b64, setB64] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null);
  const [lastSource, setLastSource] = useState<Source>({ kind: "upload" });
  const [result, setResult] = useState<ReportAnalysisResult | null>(null);
  const [hubPick, setHubPick] = useState<{ name: string; plan: CarePlan; hits: DiseaseHit[] } | null>(null);
  const [previous, setPrevious] = useState<ReportOrganSession | null>(null);
  const [elapsedAtResponse, setElapsedAtResponse] = useState<number | null>(null);
  const t0 = useRef(0);
  const carePlanRef = useRef<HTMLDivElement>(null);
  const pipelineRef = useRef<HTMLElement>(null);

  const liveMs = useElapsed(phase === "analyzing");
  const busy = phase === "reading" || phase === "analyzing" || phase === "opening";

  useEffect(() => {
    setPrevious(loadReportOrganSession());
  }, []);

  /** Persist the analysis; open the Health Journal when organs were mapped. */
  const applyResult = useCallback(
    (data: ReportAnalysisResult, filename?: string) => {
      setError(null);
      setResult(data);
      persistOrganSession(data, filename);
      if (data.organReport?.organs?.length) {
        setPhase("opening");
        router.push("/report/results/overview");
      } else {
        setPhase("nomap");
      }
    },
    [router]
  );

  const runAnalysis = useCallback(
    async (f: File, base64: string) => {
      setPhase("analyzing");
      // On stacked layouts, keep the timeline in view while the request runs.
      requestAnimationFrame(() => {
        const el = pipelineRef.current;
        if (!el || !window.matchMedia("(max-width: 1100px)").matches) return;
        const r = el.getBoundingClientRect();
        if (r.top > window.innerHeight * 0.7 || r.bottom < 80) el.scrollIntoView({ behavior: "smooth", block: "center" });
      });
      t0.current = performance.now();
      setElapsedAtResponse(null);
      const data = await analyzeReportPdf({ pdfBase64: base64, pdfFilename: f.name });
      setElapsedAtResponse(performance.now() - t0.current);
      applyResult(data, f.name);
    },
    [applyResult]
  );

  const failWith = useCallback((e: unknown) => {
    setError(describeError(e));
    setPhase("error");
  }, []);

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
    if (hubPick) requestAnimationFrame(() => carePlanRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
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
      const b = await toBase64(f);
      setFile(f);
      setB64(b);
      await runAnalysis(f, b);
    } catch (e) {
      failWith(e);
    }
  }

  async function onFile(f: File) {
    setFile(f);
    setB64(null);
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      setB64(await toBase64(f));
      setPhase("idle");
    } catch (e) {
      failWith(e);
    }
  }

  async function analyze() {
    if (!b64 || !file) return;
    setLastSource({ kind: "upload" });
    setError(null);
    setResult(null);
    try {
      await runAnalysis(file, b64);
    } catch (e) {
      failWith(e);
    }
  }

  async function runSample(rep: ReportSample) {
    setLastSource({ kind: "sample", rep });
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      const src = rep.pdf ?? rep.file;
      const f = await fileFromUrl(src, `${rep.id}.pdf`, Boolean(rep.pdf));
      const b = await toBase64(f);
      setFile(f);
      setB64(b);
      await runAnalysis(f, b);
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
    setB64(null);
    setResult(null);
    setError(null);
    setPhase("idle");
  }

  /* ---- Pipeline (real state only) ---------------------------------------------------- */
  const organCount = result?.organReport?.organsWithData ?? result?.organReport?.organs?.filter((o) => o.hasData).length ?? 0;
  const measured = result?.organReport?.totalMeasured ?? result?.labCatalog?.length ?? 0;

  const states = useMemo<Record<string, StepState>>(() => {
    const s: Record<string, StepState> = { upload: "idle", read: "idle", analyze: "idle", map: "idle", results: "idle" };
    if (file) s.upload = "done";
    if (phase === "reading") s.read = "active";
    if (b64) s.read = "done";
    if (phase === "analyzing") s.analyze = "active";
    if (phase === "opening" || phase === "nomap") {
      s.upload = s.read = s.analyze = "done";
      s.map = phase === "opening" ? "done" : "error";
      s.results = phase === "opening" ? "active" : "idle";
    }
    if (phase === "error") {
      if (!b64) s.read = "error";
      else s.analyze = "error";
    }
    return s;
  }, [phase, file, b64]);

  const steps: StepDef[] = [
    {
      id: "upload",
      label: "Upload",
      icon: "upload",
      description: file ? `${file.name}` : "Choose a de-identified PDF",
      meta: file ? formatBytes(file.size) : undefined
    },
    { id: "read", label: "Read file", icon: "file-search", description: "Encoded in your browser for the request" },
    {
      id: "analyze",
      label: phase === "analyzing" ? "Analyzing values" : "Analyze",
      icon: "cpu",
      description:
        phase === "analyzing" && liveMs > 12000
          ? "Long reports take a little longer — results open as soon as the API responds."
          : "POST /api/report/analyze",
      meta:
        phase === "analyzing" ? (
          <span className="ds-num" aria-hidden>
            {(liveMs / 1000).toFixed(1)} s elapsed
          </span>
        ) : elapsedAtResponse != null && (phase === "opening" || phase === "nomap") ? (
          <span className="ds-num">Responded in {(elapsedAtResponse / 1000).toFixed(1)} s</span>
        ) : undefined
    },
    {
      id: "map",
      label: "Organ map",
      icon: "network",
      description:
        phase === "opening"
          ? `${organCount} organ${organCount === 1 ? "" : "s"} · ${measured} value${measured === 1 ? "" : "s"} matched`
          : phase === "nomap"
            ? "No organ markers recognised in this file"
            : "Values matched to reference ranges and organs"
    },
    { id: "results", label: "Results", icon: "book-open-text", description: phase === "opening" ? "Opening your Health Journal…" : "Opens in the Health Journal" }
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
        title="Lab Report Intelligence"
        description="Upload a de-identified lab report. Each value is read, compared with its reference range and mapped to the organ it describes — then your results open in the Health Journal."
        aside={
          <>
            <Badge tone="ai" icon="zap" size="lg">
              POST /api/report/analyze
            </Badge>
            <Badge tone="outline" icon="shield-check" size="lg">
              De-identified PDFs only
            </Badge>
          </>
        }
      />

      {organMapMissing ? (
        <div className="ds-callout ds-callout--warning ds-ra__notice">
          <Icon name="triangle-alert" size={17} />
          <div>Analyze a report first, then open the Body Health Map.</div>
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
              {timeAgo(previous.analyzedAt)} · this browser tab only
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

          {file ? (
            <div className="ds-ra__file">
              <FileCard
                name={file.name}
                size={file.size}
                kind="pdf"
                status={
                  b64 ? (
                    <span className="ds-ra__ready">
                      <Icon name="circle-check" size={13} /> Ready to analyze
                    </span>
                  ) : (
                    <span className="ds-faint">Reading…</span>
                  )
                }
                onRemove={busy ? undefined : clearFile}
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
              title="Drop your de-identified lab report here"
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
              Your privacy matters. Remove names, phone numbers and addresses first — results stay in this browser tab.{" "}
              <a className="ds-link" href="#privacy">
                Learn more
              </a>
            </span>
          </p>

          <div className="ds-ra__actions">
            <Button variant="primary" size="lg" iconLeft="sparkles" onClick={() => void analyze()} disabled={!b64 || busy} loading={phase === "analyzing" && lastSource.kind === "upload"} loadingLabel="Analyzing…">
              Analyze report
            </Button>
            <Button variant="secondary" size="lg" iconLeft="flask-conical" onClick={() => void runDemo()} disabled={busy}>
              Try a demo
            </Button>
          </div>

          {phase === "error" && error ? (
            <ErrorState
              compact
              title="We couldn’t analyze this report"
              description={error.message}
              detail={error.detail ?? "POST /api/report/analyze"}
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

          {featured.length ? (
            <div className="ds-ra__samples">
              <div className="ds-ra__label">
                <Icon name="file-text" size={14} /> Or run a sample report
              </div>
              <div className="ds-ra__sample-row">
                {featured.map((rep) => {
                  const sev = SEVERITY_META[rep.severity];
                  return (
                    <button key={rep.id} type="button" className="ds-ra__sample" onClick={() => void runSample(rep)} disabled={busy}>
                      <span className={`ds-ra__sev ds-ra__sev--${sev?.tone ?? "warning"}`} aria-hidden>
                        <Icon name={sev?.icon ?? "triangle-alert"} size={13} />
                      </span>
                      <span className="ds-ra__sample-t">{rep.title}</span>
                      <span className="ds-ra__sample-k">{sev?.label ?? rep.severity}</span>
                    </button>
                  );
                })}
              </div>
              <Link href="/test-lab?tab=reports" className="ds-ra__all">
                All {reports.length} lab-report tests in the Test Lab <Icon name="arrow-right" size={13} />
              </Link>
            </div>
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
              tone={phase === "error" ? "danger" : phase === "opening" ? "success" : busy ? "ai" : phase === "nomap" ? "warning" : "neutral"}
              icon={phase === "error" ? "circle-x" : phase === "opening" ? "circle-check" : busy ? "loader-circle" : phase === "nomap" ? "triangle-alert" : "clock"}
              className={busy ? "ds-detail__status--busy" : undefined}
            >
              {phase === "error" ? "Failed" : phase === "opening" ? "Complete" : busy ? "Working" : phase === "nomap" ? "No organ map" : file ? "Ready" : "Waiting"}
            </Badge>
          </div>
          <Steps steps={steps} states={states} orientation={narrow ? "horizontal" : "vertical"} label="Report processing progress" />
          <div className="ds-visually-hidden" aria-live="polite">
            {phase === "analyzing" ? "Analyzing the report." : phase === "opening" ? "Analysis complete. Opening results." : phase === "error" ? "Analysis failed." : ""}
          </div>
        </section>
      </div>

      {phase === "nomap" && result ? (
        <section className="ds-section ds-ra__summary" aria-labelledby="ds-ra-sum-h">
          <SectionHeader
            id="ds-ra-sum-h"
            eyebrow="Analysis summary"
            title="No organ markers recognised"
            description="The API read this file but couldn’t match its values to organs, so there’s no Health Journal to open. Here’s what it did find."
          />
          <div className="ds-ra__sum-grid">
            <div className="ds-card ds-card--pad-sm">
              <div className="ds-eyebrow">Extracted</div>
              <div className="ds-ra__sum-v ds-num">{result.extracted.charCount.toLocaleString()}</div>
              <div className="ds-tiny">characters{result.extracted.pages ? ` · ${result.extracted.pages} pages` : ""}</div>
            </div>
            <div className="ds-card ds-card--pad-sm" style={{ gridColumn: "span 2" }}>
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
                      {h.evidence.length ? <span className="ds-tiny"> — {h.evidence.slice(0, 2).join(" · ")}</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ds-tiny" style={{ marginTop: 6 }}>
                  None detected.
                </p>
              )}
            </div>
          </div>
          {result.notes.length ? (
            <div className="ds-callout ds-callout--info" style={{ marginTop: 14 }}>
              <Icon name="info" size={17} />
              <ul className="ds-ra__notes">
                {result.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.carePlan ? (
            <div style={{ marginTop: 28 }}>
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
              <strong>Opened from the Disease Hub.</strong> Here’s the synthetic care plan for {hubPick.name}. Upload a lab report
              above to see your own values.
            </div>
          </div>
          <CarePlanView plan={hubPick.plan} />
        </div>
      ) : null}

      <section className="ds-section ds-ra__info" aria-label="About the analyzer">
        <article id="how" className="ds-card ds-card--pad ds-ra__info-card">
          <span className="ds-ra__info-ico" aria-hidden>
            <Icon name="workflow" size={18} />
          </span>
          <h3>How it works</h3>
          <ol>
            <li>Choose a de-identified lab PDF (no patient name or phone).</li>
            <li>We read values and compare them to reference ranges.</li>
            <li>You get a clear view of what looks high, low, or normal — organ by organ.</li>
          </ol>
        </article>
        <article id="check" className="ds-card ds-card--pad ds-ra__info-card">
          <span className="ds-ra__info-ico" aria-hidden>
            <Icon name="heart-pulse" size={18} />
          </span>
          <h3>What we check</h3>
          <p>
            Common blood panels, lipids, liver and kidney markers, and more — explained in plain language. This is educational
            support, not a diagnosis.
          </p>
          <ReportAccuracyBanner />
        </article>
        <article id="privacy" className="ds-card ds-card--pad ds-ra__info-card">
          <span className="ds-ra__info-ico" aria-hidden>
            <Icon name="lock" size={18} />
          </span>
          <h3>Privacy</h3>
          <p>
            Prefer de-identified reports only. Do not upload documents with names, addresses, or phone numbers. Results stay in
            your browser session for this tool.
          </p>
        </article>
      </section>

      <p className="ds-ra__disclaimer">This tool is for informational purposes only and not a substitute for professional medical advice.</p>
    </div>
  );
}
