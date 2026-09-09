"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { analyzeReportPdf, fetchCarePlan } from "../../lib/api";
import { demoReportResult } from "../../lib/report-demo";
import { saveReportOrganSession } from "../../lib/report-organ-session";
import { ReportAccuracyBanner } from "../report/ReportAccuracyBanner";
import type { CarePlan, DiseaseHit, ReportAnalysisResult } from "../../lib/types";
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

type NavId = "home" | "how" | "check" | "privacy";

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

export function StunningReportAnalyzer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [b64, setB64] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reports, setReports] = useState<ReportSample[]>([]);
  const [nav, setNav] = useState<NavId>("home");
  const [infoOpen, setInfoOpen] = useState<Exclude<NavId, "home"> | null>(null);
  const navBtnRefs = useRef<Partial<Record<NavId, HTMLButtonElement | null>>>({});

  const closeInfo = useCallback(() => {
    const was = infoOpen;
    setInfoOpen(null);
    setNav("home");
    if (was) {
      queueMicrotask(() => navBtnRefs.current[was]?.focus());
    }
  }, [infoOpen]);

  useEffect(() => {
    if (!infoOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeInfo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [infoOpen, closeInfo]);

  const goToResults = useCallback(() => {
    router.push("/report/results/overview");
  }, [router]);

  /** Persist analysis and open the Health Journal results page when organs exist. */
  const applyResult = useCallback(
    (data: ReportAnalysisResult, filename?: string) => {
      setError(null);
      persistOrganSession(data, filename);
      if (data.organReport?.organs?.length) {
        goToResults();
      }
    },
    [goToResults]
  );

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
          applyResult({
            extracted: { charCount: 0, textPreview: "" },
            detectedDiseases: parsed.hits,
            primaryDisease: parsed.hits[0] ?? null,
            carePlan: parsed.plan,
            notes: []
          });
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
        applyResult({
          extracted: { charCount: 0, textPreview: "" },
          detectedDiseases: [hit],
          primaryDisease: hit,
          carePlan: plan,
          notes: []
        });
      });
    }
  }, [searchParams, applyResult]);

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

  // Manifest only for Demo — sample list UI is hidden.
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
    try {
      const data = await analyzeReportPdf({
        pdfBase64: b64,
        pdfFilename: file?.name
      });
      applyResult(data, file?.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed.");
      let data = demoReportResult();
      try {
        const plan = await fetchCarePlan("liver-disease");
        data = { ...data, carePlan: plan };
      } catch {
        /* demo without plan */
      }
      applyResult(data, file?.name);
    } finally {
      setLoading(false);
    }
  }

  async function runSample(rep: ReportSample) {
    const src = rep.pdf ?? rep.file;
    setLoading(true);
    setError(null);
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
      applyResult(demoReportResult(), rep.id);
    } finally {
      setLoading(false);
    }
  }

  async function runDemo() {
    const demo = reports.find((r) => r.id === "cbc-lipid-lft-diabetes") ?? reports[0];
    if (demo) {
      await runSample(demo);
      return;
    }
    setLoading(true);
    setError(null);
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
  const step = b64 ? 2 : 1;

  function goSection(id: NavId) {
    setNav(id);
    if (id === "home") {
      setInfoOpen(null);
      document.getElementById("wr-home")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setInfoOpen(id);
  }

  const infoTitle =
    infoOpen === "how"
      ? "How it works"
      : infoOpen === "check"
        ? "What we check"
        : infoOpen === "privacy"
          ? "Privacy"
          : "";

  return (
    <div className="willow-report">
      <aside className="wr-sidebar" aria-label="Report helper">
        <div className="wr-brand">
          <div className="wr-leaf" aria-hidden>
            🌿
          </div>
          <div>
            <strong>WILLOW</strong>
            <span>FOREST · SAGE</span>
          </div>
        </div>
        <nav className="wr-nav">
          {(
            [
              ["home", "⌂", "Home"],
              ["how", "?", "How it works"],
              ["check", "♥", "What we check"],
              ["privacy", "🛡", "Privacy"]
            ] as const
          ).map(([id, icon, label]) => (
            <button
              key={id}
              type="button"
              ref={(el) => {
                navBtnRefs.current[id] = el;
              }}
              className={`wr-nav-item${nav === id ? " on" : ""}`}
              onClick={() => goSection(id)}
            >
              <span className="wr-nav-ico">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        <div className="wr-support">
          <span className="wr-support-ico">♡</span>
          <p>Your health journey, supported.</p>
        </div>
        <div className="wr-plant" aria-hidden>
          <div className="wr-plant-pot" />
          <div className="wr-plant-leaf wr-plant-leaf-a" />
          <div className="wr-plant-leaf wr-plant-leaf-b" />
        </div>
      </aside>

      <div className="wr-main">
        <header className="wr-topbar">
          <div className="wr-topbar-brand">
            <span className="wr-topbar-seal">🌿</span>
            <div>
              <strong>WILLOW</strong>
              <span>FOREST · SAGE</span>
            </div>
          </div>
          <p className="wr-topbar-tag">Whole-person care, rooted in nature.</p>
        </header>

        <div className="wr-stage" id="wr-home">
          <div className="wr-hero-icon" aria-hidden>
            ⌇
          </div>
          <h1 className="wr-title">Lab report helper</h1>
          <p className="wr-sub">
            Upload a de-identified PDF — we highlight what looks high or low.
          </p>

          {organMapMissing ? (
            <p className="wr-warn">Analyze a report first, then open the Body Health Map.</p>
          ) : null}

          <div className="wr-card">
            <div
              className={`wr-drop${file ? " has" : ""}`}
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
              <div className="wr-drop-ico">⬆</div>
              <div className="wr-drop-t">
                {file ? file.name : "Upload your de-identified lab report (PDF)"}
              </div>
              <div className="wr-drop-h">
                {file
                  ? `${(file.size / 1024).toFixed(0)} KB selected`
                  : "Drag and drop your file here, or click to browse."}
              </div>
              <span className="wr-choose">Choose file</span>
            </div>

            <div className="wr-privacy-pill">
              <span>🛡</span>
              Your privacy matters. We analyze in session — educational use only.{" "}
              <button type="button" className="wr-link" onClick={() => goSection("privacy")}>
                Learn more
              </button>
            </div>

            <div className="wr-actions">
              <button
                type="button"
                className="wr-btn-primary"
                disabled={!b64 || loading}
                onClick={() => void analyze()}
              >
                {loading ? <InlineLoader /> : <span aria-hidden>✦</span>}
                Analyze report
              </button>
              <button
                type="button"
                className="wr-btn-ghost"
                disabled={loading}
                onClick={() => void runDemo()}
              >
                <span aria-hidden>⚗</span>
                Try a demo
              </button>
            </div>
            {error ? <p className="wr-warn">{error}</p> : null}
          </div>

          <div className="wr-steps" aria-label="Progress">
            <div className={`wr-step${step >= 1 ? " on" : ""}`}>
              <span>1</span>
              Upload
            </div>
            <div className="wr-step-line" />
            <div className={`wr-step${step >= 2 ? " on" : ""}`}>
              <span>2</span>
              Analyze
            </div>
            <div className="wr-step-line" />
            <div className={`wr-step${step >= 3 ? " on" : ""}`}>
              <span>3</span>
              Results
            </div>
          </div>

          <footer className="wr-footer">
            <p>
              <span aria-hidden>♡</span> Built to be simple, clear, and supportive.
            </p>
            <p className="wr-disclaimer">
              This tool is for informational purposes only and not a substitute for professional
              medical advice.
            </p>
          </footer>
        </div>
      </div>

      {infoOpen ? (
        <>
          <div className="wr-dialog-backdrop" onClick={closeInfo} aria-hidden />
          <div
            className="wr-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wr-dialog-title"
          >
            <header className="wr-dialog-hd">
              <h2 id="wr-dialog-title">{infoTitle}</h2>
              <button type="button" className="wr-dialog-close" onClick={closeInfo} aria-label="Close">
                ×
              </button>
            </header>
            <div className="wr-dialog-body">
              {infoOpen === "how" ? (
                <ol>
                  <li>Choose a de-identified lab PDF (no patient name or phone).</li>
                  <li>We read values and compare them to reference ranges.</li>
                  <li>You get a clear view of what looks high, low, or normal.</li>
                </ol>
              ) : null}
              {infoOpen === "check" ? (
                <>
                  <p>
                    Common blood panels, lipids, liver and kidney markers, and more — explained in
                    plain language. This is educational support, not a diagnosis.
                  </p>
                  <div className="wr-accuracy">
                    <ReportAccuracyBanner />
                  </div>
                </>
              ) : null}
              {infoOpen === "privacy" ? (
                <p>
                  Prefer de-identified reports only. Do not upload documents with names, addresses,
                  or phone numbers. Results stay in your browser session for this tool.
                </p>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
