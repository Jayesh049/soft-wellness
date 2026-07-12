"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ClinicalForm } from "../ClinicalForm";
import { fetchCarePlan, predictDisease } from "../../lib/api";
import { diseaseIcon } from "../../lib/disease-icons";
import { Icon } from "../ui/Icon";
import { appendHistory } from "../../lib/history";
import type { CarePlan, DiseasePipelineResult, DiseaseSummary } from "../../lib/types";
import { StunningCarePlan } from "./StunningCarePlan";
import { InlineLoader } from "../ui/Loader";
import { StunningResultPanels } from "./StunningResultPanels";

type ImagePayload = {
  imageBase64: string;
  imageMimeType: string;
  imageByteLength: number;
  fileName: string;
};

type ReportSample = {
  id: string;
  file: string;
  pdf?: string;
  title: string;
  severity: string;
  targetSlugs: string[];
  bytes: number;
};

const SAMPLE_LABEL = (i: number, total: number) => (i === total - 1 ? "Healthy" : `Case ${i + 1}`);

export function StunningDiseaseDetector({ disease }: { disease: DiseaseSummary }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fileRef = useRef<HTMLInputElement>(null);
  const ranSampleRef = useRef(false);
  const [image, setImage] = useState<ImagePayload | null>(null);
  const [fileLabel, setFileLabel] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string | number | boolean>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiseasePipelineResult | null>(null);
  const [carePlan, setCarePlan] = useState<CarePlan | null>(null);
  const [carePlanLoading, setCarePlanLoading] = useState(false);
  const [samples, setSamples] = useState<string[]>([]);
  const [reports, setReports] = useState<ReportSample[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/disease-samples/manifest.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((m: Record<string, string[]>) => {
        if (!cancelled) setSamples(m[disease.slug] ?? []);
      })
      .catch(() => {});
    void fetch("/test-reports/manifest.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((all: ReportSample[]) => {
        if (!cancelled) setReports((all ?? []).filter((rep) => rep.targetSlugs.includes(disease.slug)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [disease.slug]);

  async function handleImage(file: File) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    setFileLabel(file.name);
    setImage({
      imageBase64: btoa(binary),
      imageMimeType: file.type,
      imageByteLength: file.size,
      fileName: file.name
    });
  }

  async function runWith(override: ImagePayload | null) {
    setLoading(true);
    setError(null);
    setResult(null);
    setCarePlan(null);
    try {
      const img = override ?? image;
      const body =
        disease.inputSpec.kind === "image"
          ? img
            ? { imageBase64: img.imageBase64, imageMimeType: img.imageMimeType, imageByteLength: img.imageByteLength }
            : null
          : { form };

      if (!body) {
        setError("Please upload an image first.");
        setLoading(false);
        return;
      }

      const r = await predictDisease(disease.slug, body);
      setResult(r);
      setCarePlan(r.carePlan ?? null);
      appendHistory(r);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setLoading(false);
    }
  }

  const run = () => runWith(null);

  async function loadAndRunSample(url: string) {
    setError(null);
    try {
      const res = await fetch(url);
      const bytes = new Uint8Array(await (await res.blob()).arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const payload: ImagePayload = {
        imageBase64: btoa(binary),
        imageMimeType: "image/jpeg",
        imageByteLength: bytes.byteLength,
        fileName: url.split("/").pop() ?? "sample.jpg"
      };
      setImage(payload);
      setFileLabel(payload.fileName);
      await runWith(payload);
    } catch {
      setError("Could not load that sample image.");
    }
  }

  // Deep-link from the Test Lab: /diseases/{slug}?sample=N auto-runs that image once.
  useEffect(() => {
    if (ranSampleRef.current || samples.length === 0) return;
    const sp = searchParams?.get("sample");
    if (!sp) return;
    const n = Number.parseInt(sp, 10);
    if (Number.isFinite(n) && n >= 1 && n <= samples.length) {
      ranSampleRef.current = true;
      void loadAndRunSample(samples[n - 1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, samples]);

  function openReportInAnalyzer(rep: ReportSample) {
    try {
      sessionStorage.setItem("report_preload", JSON.stringify({ pdf: rep.pdf, file: rep.file, name: rep.title }));
    } catch {
      /* ignore storage errors */
    }
    router.push("/report?preload=1");
  }

  return (
    <>
      <div className="sec-h">
        <div>
          <div className="sec-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Icon name={diseaseIcon(disease.slug, disease.category)} size={22} style={{ color: "var(--acc)" }} />
            {disease.name}
          </div>
          <div className="sec-sub">{disease.description}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
          {disease.accuracy != null ? (
            <span
              className="src-pill"
              style={{ color: "var(--acc)", borderColor: "color-mix(in srgb, var(--acc) 45%, transparent)" }}
              title={disease.cvAuc != null ? `Cross-validated ROC-AUC ${disease.cvAuc.toFixed(2)}` : undefined}
            >
              <Icon name="ti-target-arrow" /> {Math.round(disease.accuracy * 100)}% accuracy
            </span>
          ) : null}
          <span className="src-pill">{disease.modality}</span>
          <span className="src-pill dim">{disease.modelKind}</span>
        </div>
      </div>

      <p className="disc" style={{ marginTop: 0, marginBottom: 18 }}>
        {disease.modelNotes} · Synthetic / non-PHI only.{" "}
        <Link href="/hub" style={{ color: "var(--acc)" }}>
          <Icon name="ti-arrow-left" /> Disease hub
        </Link>{" "}
        ·{" "}
        <Link href="/report" style={{ color: "var(--acc)" }}>
          Report analyzer
        </Link>
      </p>

      <div className="two-col">
        <div>
          <div className="sec-lbl">Input</div>
          {disease.inputSpec.kind === "image" ? (
            <>
              <div
                className={`upz${fileLabel ? " has" : ""}`}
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
                  accept={disease.inputSpec.acceptedMimeTypes.join(",")}
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImage(f);
                  }}
                />
                <div className="up-icon"><Icon name="ti-photo-up" /></div>
                <div className="up-t">{fileLabel ?? "Upload imaging sample"}</div>
                <div className="up-h">
                  {fileLabel
                    ? "Click to replace"
                    : `Accepted: ${disease.inputSpec.acceptedMimeTypes.join(", ")}`}
                </div>
              </div>
              {fileLabel ? (
                <button
                  type="button"
                  className="btn btn-g"
                  style={{ marginTop: 8 }}
                  onClick={() => {
                    setImage(null);
                    setFileLabel(null);
                    if (fileRef.current) fileRef.current.value = "";
                  }}
                >
                  Clear image
                </button>
              ) : null}
            </>
          ) : (
            <ClinicalForm fields={disease.inputSpec.fields} onChange={setForm} variant="stunning" />
          )}

          {disease.inputSpec.kind === "image" && samples.length > 0 ? (
            <div className="tl-tryblock">
              <div className="sec-lbl"><Icon name="ti-flask" /> Test samples we validate this model with · {samples.length}</div>
              <div className="tl-thumbs">
                {samples.map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    className="tl-thumb"
                    onClick={() => void loadAndRunSample(s)}
                    disabled={loading}
                    title={`Run ${SAMPLE_LABEL(i, samples.length)}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s} alt={SAMPLE_LABEL(i, samples.length)} loading="lazy" />
                    <span className="tl-thumb-lbl">{SAMPLE_LABEL(i, samples.length)}</span>
                  </button>
                ))}
              </div>
              <div className="tl-hint">
                Click any sample to run the model instantly
                {disease.accuracy != null ? ` — it scores ${Math.round(disease.accuracy * 100)}% on held-out tests` : ""}.
              </div>
            </div>
          ) : null}

          {disease.inputSpec.kind === "form" && reports.length > 0 ? (
            <div className="tl-tryblock">
              <div className="sec-lbl"><Icon name="ti-file-text" /> Sample test reports for this disease · {reports.length}</div>
              <div className="tl-reportlist">
                {reports.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    className="tl-reportbtn"
                    onClick={() => void openReportInAnalyzer(rep)}
                    title="Open in the Report Analyzer and analyze"
                  >
                    <span className={`tl-sev tl-sev-${rep.severity}`}>{rep.severity}</span>
                    <span className="tl-reportname">{rep.title}</span>
                    <span className="tl-reportgo">Analyze <Icon name="ti-arrow-right" /></span>
                  </button>
                ))}
              </div>
              <div className="tl-hint">These lab reports open in the Report Analyzer and run automatically.</div>
            </div>
          ) : null}

          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button type="button" className="btn btn-p" style={{ flex: 1 }} onClick={() => void run()} disabled={loading}>
              {loading ? <InlineLoader /> : null}
              Run detection
            </button>
            {disease.inputSpec.kind === "image" && samples.length > 0 ? (
              <button
                type="button"
                className="btn btn-g"
                style={{ flex: 1 }}
                onClick={() => void loadAndRunSample(samples[0])}
                disabled={loading}
                title="Load a real sample X-ray/scan and run the model"
              >
                ▶ Run demo X-ray
              </button>
            ) : null}
          </div>
          {error ? <p style={{ color: "var(--rose)", fontSize: 12, marginTop: 10 }}>{error}</p> : null}
        </div>

        <div>
          <div className="sec-lbl">Pipeline output</div>
          {disease.accuracy != null ? (
            <div style={{ fontSize: 11.5, color: "var(--txt2)", marginBottom: 8 }}>
              Model test accuracy: <strong style={{ color: "var(--acc)" }}>{Math.round(disease.accuracy * 100)}%</strong>
              {disease.cvAuc != null ? ` · CV ROC-AUC ${disease.cvAuc.toFixed(2)}` : ""} — the prediction confidence below is for this image.
            </div>
          ) : null}
          {result ? (
            <StunningResultPanels data={result} />
          ) : (
            <div className="pipe-card">
              <p style={{ fontSize: 12, color: "var(--txt3)", lineHeight: 1.6, margin: 0 }}>
                Provide input and run <strong style={{ color: "var(--txt2)" }}>detection → resolution → solution</strong>.
                A synthetic care plan appears below when the model flags elevated risk.
              </p>
            </div>
          )}
        </div>
      </div>

      {result && !carePlan ? (
        <div className="pipe-card" style={{ marginBottom: 16 }}>
          <div className="sec-lbl">Care plan</div>
          <p style={{ fontSize: 12, color: "var(--txt3)", marginBottom: 10 }}>
            No care plan was auto-attached (low/normal risk). Load the synthetic plan for{" "}
            <strong style={{ color: "var(--txt)" }}>{disease.name}</strong> on demand.
          </p>
          <button
            type="button"
            className="btn btn-g"
            disabled={carePlanLoading}
            onClick={async () => {
              setCarePlanLoading(true);
              try {
                const plan = await fetchCarePlan(disease.slug);
                setCarePlan(plan);
              } catch (e: unknown) {
                setError(e instanceof Error ? e.message : "Failed to load care plan.");
              } finally {
                setCarePlanLoading(false);
              }
            }}
          >
            {carePlanLoading ? <InlineLoader /> : null}
            Load care plan
          </button>
        </div>
      ) : null}

      {carePlan ? <StunningCarePlan plan={carePlan} /> : null}
    </>
  );
}
