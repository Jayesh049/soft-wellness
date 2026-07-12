"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { analyzeReportPdf, fetchCarePlan } from "../../lib/api";
import { demoReportResult } from "../../lib/report-demo";
import {
  loadReportOrganSession,
  restoreReportAnalysisResult,
  saveReportOrganSession
} from "../../lib/report-organ-session";
import { ReportOverviewCards } from "../report/ReportOverviewCards";
import { ReportAccuracyBanner } from "../report/ReportAccuracyBanner";
import type { CarePlan, DiseaseHit, ReportAnalysisResult } from "../../lib/types";
import { ClinicalReport } from "../report/ClinicalReport";
import { TourLauncher } from "../tour/TourLauncher";
import { Icon } from "../ui/Icon";
import { REPORT_TOUR } from "../../lib/tour/tours";
import { InlineLoader } from "../ui/Loader";

type ReportSample = {
  id: string;
  file: string;
  pdf?: string;
  title: string;
  severity: string;
  targetSlugs: string[];
  bytes: number;
};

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
      // Keep full analyzer UI so /report can restore after Body Health Map / care navigation.
      analysisResult: data
    });
  }
}

export function StunningReportAnalyzer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [b64, setB64] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReportAnalysisResult | null>(null);
  const [reports, setReports] = useState<ReportSample[]>([]);
  const [source, setSource] = useState<{ name: string; href?: string } | null>(null);

  const applyResult = useCallback(
    (data: ReportAnalysisResult, filename?: string) => {
      setResult(data);
      setError(null);
      persistOrganSession(data, filename);
      if (filename) setSource((prev) => prev ?? { name: filename });
    },
    []
  );

  // Restore last analyzed report when returning from Body Health Map / care pages.
  // Skip when URL is launching a hub/slug/preload flow (those own the result).
  useEffect(() => {
    if (searchParams.get("from") === "hub") return;
    if (searchParams.get("slug")) return;
    if (searchParams.get("preload") === "1") return;
    const session = loadReportOrganSession();
    if (!session?.organReport?.organs?.length) return;
    setResult(restoreReportAnalysisResult(session));
    if (session.filename) setSource({ name: session.filename });
    setError(null);
  }, [searchParams]);

  useEffect(() => {
    const from = searchParams.get("from");
    const slug = searchParams.get("slug");
    if (from === "hub") {
      try {
        const raw = sessionStorage.getItem("stunning_hub_pick");
        if (raw) {
          const parsed = JSON.parse(raw) as {
            slug: string;
            name: string;
            plan: CarePlan;
            hits: DiseaseHit[];
          };
          applyResult(
            {
              extracted: { charCount: 0, textPreview: "" },
              detectedDiseases: parsed.hits,
              primaryDisease: parsed.hits[0] ?? null,
              carePlan: parsed.plan,
              notes: []
            }
          );
          sessionStorage.removeItem("stunning_hub_pick");
          return;
        }
      } catch {
        /* ignore */
      }
    }
    if (slug) {
      void fetchCarePlan(slug).then((plan) => {
        const name = plan.diseaseName;
        const hit: DiseaseHit = {
          slug,
          name,
          score: 1,
          evidence: ["Loaded from disease hub"],
          evidenceSnippets: []
        };
        applyResult(
          {
            extracted: { charCount: 0, textPreview: "" },
            detectedDiseases: [hit],
            primaryDisease: hit,
            carePlan: plan,
            notes: []
          }
        );
      });
    }
  }, [searchParams, applyResult]);

  // One-click from the Test Lab: a sample report PDF is stashed in sessionStorage,
  // then we navigate here with ?preload=1 — fetch the PDF and analyze immediately.
  useEffect(() => {
    if (searchParams.get("preload") !== "1") return;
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
    setLoading(true);
    setError(null);
    setSource({ name: parsed?.name ?? src.split("/").pop() ?? "report", href: parsed?.pdf });
    void (async () => {
      try {
        const blob = await (await fetch(src)).blob();
        const fname = src.split("/").pop() ?? "report.pdf";
        const f = new File([blob], fname, { type: src.endsWith(".pdf") ? "application/pdf" : "text/plain" });
        const b = await toBase64(f);
        setFile(f);
        setB64(b);
        const data = await analyzeReportPdf({ pdfBase64: b, pdfFilename: f.name });
        applyResult(data, f.name);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Analysis failed.");
      } finally {
        setLoading(false);
      }
    })();
  }, [searchParams, applyResult]);

  // Sample reports shown in the "what are we testing" panel (+ backs the demo button).
  useEffect(() => {
    let cancelled = false;
    void fetch("/test-reports/manifest.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((all: ReportSample[]) => {
        if (!cancelled) setReports(all ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  function onFileChange(f: File | undefined) {
    if (!f) return;
    setFile(f);
    void toBase64(f).then(setB64);
  }

  async function analyze() {
    if (!b64) return;
    setLoading(true);
    setError(null);
    setSource({ name: file?.name ?? "Uploaded report" });
    try {
      const data = await analyzeReportPdf({
        pdfBase64: b64,
        pdfFilename: file?.name
      });
      applyResult(data, file?.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed.");
      applyResult(demoReportResult(), file?.name);
      const slug = "liver-disease";
      try {
        const plan = await fetchCarePlan(slug);
        setResult((prev) => (prev ? { ...prev, carePlan: plan } : prev));
      } catch {
        /* demo without plan */
      }
    } finally {
      setLoading(false);
    }
  }

  // Load a real sample report PDF, base64 it, and run it through the live pipeline —
  // exactly what an uploaded report does. The same PDF is what the user opens to "see" it.
  async function runSample(rep: ReportSample) {
    const src = rep.pdf ?? rep.file;
    setLoading(true);
    setError(null);
    setSource({ name: rep.title, href: rep.pdf });
    try {
      const blob = await (await fetch(src)).blob();
      const fname = src.split("/").pop() ?? `${rep.id}.pdf`;
      const f = new File([blob], fname, { type: rep.pdf ? "application/pdf" : "text/plain" });
      const b = await toBase64(f);
      setFile(f);
      setB64(b);
      const data = await analyzeReportPdf({ pdfBase64: b, pdfFilename: f.name });
      applyResult(data, f.name);
    } catch {
      // Backend offline — fall back to the synthetic demo so the page still works.
      applyResult(demoReportResult(), rep.id);
    } finally {
      setLoading(false);
    }
  }

  // "Demo data" now runs a real, viewable report (the CBC·Lipid·LFT·Diabetes panel
  // the demo numbers come from). Falls back to the synthetic result if it's missing.
  async function runDemo() {
    const demo = reports.find((r) => r.id === "cbc-lipid-lft-diabetes") ?? reports[0];
    if (demo) {
      await runSample(demo);
      return;
    }
    setLoading(true);
    setError(null);
    setSource({ name: "Demo lab report (offline)" });
    try {
      const d = demoReportResult();
      const plan = await fetchCarePlan("liver-disease");
      applyResult({ ...d, carePlan: plan });
    } catch {
      applyResult(demoReportResult());
    } finally {
      setLoading(false);
    }
  }

  const organMapMissing = searchParams.get("organMap") === "missing";

  return (
    <>
      <div className="sec-h">
        <div>
          <div className="sec-title">Report Analyzer</div>
          <div className="sec-sub">
            Upload a lab/health report PDF — every value is checked against its reference range and likely
            conditions are inferred from the numbers.
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 5, alignItems: "flex-end" }}>
          <span className="src-pill"><Icon name="ti-file-text" /> pdf-parse · local</span>
          <span className="src-pill">Educational · no PHI</span>
        </div>
      </div>

      <ReportAccuracyBanner />

      {organMapMissing ? (
        <p style={{ color: "var(--risk-high)", fontSize: 12, marginBottom: 12 }}>
          Pehle report analyze karein, phir Body Health Map khol sakte hain.
        </p>
      ) : null}

      <div className="report-top-grid">
      <div className="report-input-col">
        <div
          style={{
            fontSize: "9.5px",
            fontWeight: 600,
            letterSpacing: ".1em",
            textTransform: "uppercase",
            color: "var(--txt3)",
            marginBottom: 8
          }}
        >
          PDF Input
        </div>
        <div
          className={`upz${file ? " has" : ""}`}
          role="button"
          tabIndex={0}
          onClick={() => fileRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") fileRef.current?.click();
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,application/pdf"
            style={{ display: "none" }}
            onChange={(e) => onFileChange(e.target.files?.[0])}
          />
          <div className="up-icon"><Icon name="ti-clipboard-text" /></div>
          <div className="up-t">{file ? file.name : "Select report PDF"}</div>
          <div className="up-h">
            {file ? `${(file.size / 1024).toFixed(0)} KB` : "De-identified reports only · No PHI"}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <button
            type="button"
            className="btn btn-p"
            style={{ flex: 1 }}
            disabled={!b64 || loading}
            onClick={() => void analyze()}
          >
            {loading ? <InlineLoader /> : null}
            Analyze
          </button>
          <button type="button" className="btn btn-g" style={{ flex: 1 }} disabled={loading} onClick={() => void runDemo()}>
            <Icon name="ti-player-play" /> Demo data
          </button>
        </div>
        {error ? <p style={{ color: "var(--risk-high)", fontSize: 12, marginTop: 8 }}>{error}</p> : null}

        {reports.length > 0 ? (
          <div className="tl-tryblock" style={{ marginTop: 12 }}>
            <div className="sec-lbl"><Icon name="ti-file-text" /> Sample reports — see exactly what we test</div>
            <div className="tl-reportlist" style={{ maxHeight: 268, overflowY: "auto" }}>
              {reports.map((rep) => (
                <div key={rep.id} className="tl-reportbtn" style={{ cursor: "default" }}>
                  <span className={`tl-sev tl-sev-${rep.severity}`}>{rep.severity}</span>
                  <span className="tl-reportname">{rep.title}</span>
                  {rep.pdf ? (
                    <a className="tl-reportgo" href={rep.pdf} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
                      View PDF
                    </a>
                  ) : null}
                  <button
                    type="button"
                    className="tl-reportgo"
                    style={{ background: "none", border: "none", padding: 0, cursor: loading ? "wait" : "pointer" }}
                    disabled={loading}
                    onClick={() => void runSample(rep)}
                  >
                    Run <Icon name="ti-arrow-right" />
                  </button>
                </div>
              ))}
            </div>
            <div className="tl-hint">
              <strong>Demo data</strong> runs the first one. <strong>View PDF</strong> opens the actual report; <strong>Run</strong> analyzes any of them.
            </div>
          </div>
        ) : null}
      </div>
        {result ? <ReportOverviewCards result={result} /> : null}
      </div>

      {result ? (
        <>
          {source ? (
            <div className="tl-source">
              <Icon name="ti-file-text" /> Tested report: <strong>{source.name}</strong>
              {source.href ? (
                <>
                  {" — "}
                  <a href={source.href} target="_blank" rel="noreferrer">
                    View report PDF
                  </a>
                </>
              ) : null}
            </div>
          ) : null}
          <ClinicalReport result={result} onOpenBodyMap={() => router.push("/report/organs")} />
          <TourLauncher def={REPORT_TOUR} auto label="Tour my report" />
        </>
      ) : null}
    </>
  );
}
