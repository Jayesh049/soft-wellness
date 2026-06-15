"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { analyzeReportPdf, fetchCarePlan } from "../../lib/api";
import { demoReportResult } from "../../lib/report-demo";
import { saveReportOrganSession } from "../../lib/report-organ-session";
import type { CarePlan, DiseaseHit, ReportAnalysisResult } from "../../lib/types";
import { ClinicalReport } from "../report/ClinicalReport";
import { InlineLoader } from "../ui/Loader";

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
      analyzedAt: Date.now()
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

  const applyResult = useCallback(
    (data: ReportAnalysisResult, filename?: string) => {
      setResult(data);
      setError(null);
      persistOrganSession(data, filename);
    },
    []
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

  async function runDemo() {
    setLoading(true);
    setError(null);
    try {
      const demo = demoReportResult();
      const plan = await fetchCarePlan("liver-disease");
      applyResult({ ...demo, carePlan: plan });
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
          <span className="src-pill">📄 pdf-parse · local</span>
          <span className="src-pill">Educational · no PHI</span>
        </div>
      </div>

      {organMapMissing ? (
        <p style={{ color: "var(--risk-high)", fontSize: 12, marginBottom: 12 }}>
          Pehle report analyze karein, phir Body Health Map khol sakte hain.
        </p>
      ) : null}

      <div style={{ maxWidth: 560 }}>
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
          <div className="up-icon">📋</div>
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
            ▶ Demo data
          </button>
        </div>
        {error ? <p style={{ color: "var(--risk-high)", fontSize: 12, marginTop: 8 }}>{error}</p> : null}
      </div>

      {result ? (
        <ClinicalReport result={result} onOpenBodyMap={() => router.push("/report/organs")} />
      ) : null}
    </>
  );
}
