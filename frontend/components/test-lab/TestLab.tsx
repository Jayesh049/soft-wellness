"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { diseaseIcon } from "../../lib/disease-icons";
import { Icon } from "../ui/Icon";
import type { DiseaseSummary } from "../../lib/types";

type ReportSample = {
  id: string;
  file: string;
  pdf?: string;
  title: string;
  severity: string;
  targetSlugs: string[];
  bytes: number;
};

const SEVERITY_ORDER = ["minor", "average", "combined", "severe"];
const SEVERITY_LABEL: Record<string, string> = {
  minor: "🟢 Minor / borderline",
  average: "🟡 Moderate",
  combined: "🧩 Combined panel",
  severe: "🔴 Severe"
};

function thumbLabel(i: number, total: number) {
  return i === total - 1 ? "Healthy" : `Case ${i + 1}`;
}

export function TestLab({ diseases }: { diseases: DiseaseSummary[] }) {
  const router = useRouter();
  const [imgManifest, setImgManifest] = useState<Record<string, string[]>>({});
  const [reports, setReports] = useState<ReportSample[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    void fetch("/disease-samples/manifest.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((m: Record<string, string[]>) => {
        if (!cancelled) setImgManifest(m ?? {});
      })
      .catch(() => {});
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

  // Pull the first few non-empty lines of each report for an at-a-glance preview.
  useEffect(() => {
    let cancelled = false;
    reports.forEach((rep) => {
      void fetch(rep.file)
        .then((r) => (r.ok ? r.text() : ""))
        .then((t) => {
          if (cancelled || !t) return;
          const lines = t
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 6)
            .join("\n");
          setPreviews((p) => (p[rep.id] ? p : { ...p, [rep.id]: lines }));
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [reports]);

  const nameForSlug = useMemo(() => {
    const m: Record<string, string> = {};
    for (const d of diseases) m[d.slug] = d.name;
    return m;
  }, [diseases]);

  const imaging = useMemo(() => diseases.filter((d) => d.category === "imaging"), [diseases]);

  const grouped = useMemo(() => {
    const g: Record<string, ReportSample[]> = {};
    for (const r of reports) (g[r.severity] ??= []).push(r);
    return g;
  }, [reports]);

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
          <div className="sec-title">🧪 Test Lab</div>
          <div className="sec-sub">
            The exact images and lab reports we test every disease model with — open any one to run it live and see the
            prediction against the model&apos;s accuracy.
          </div>
        </div>
      </div>

      {/* ---------- Imaging tests ---------- */}
      <div className="tl-sec-lbl">🔬 Imaging tests · {imaging.length} diseases</div>
      <div className="tl-grid">
        {imaging.map((d) => {
          const samples = imgManifest[d.slug] ?? [];
          const accPct = d.accuracy != null ? Math.round(d.accuracy * 100) : null;
          return (
            <div className="tl-card" key={d.slug}>
              <div className="tl-card-h">
                <span className="tl-ico"><Icon name={diseaseIcon(d.slug, d.category)} /></span>
                <Link href={`/diseases/${d.slug}`} className="tl-card-name">
                  {d.name}
                </Link>
                {accPct != null ? (
                  <span className="tl-acc" title={d.cvAuc != null ? `CV ROC-AUC ${d.cvAuc.toFixed(2)}` : undefined}>
                    🎯 {accPct}%
                  </span>
                ) : null}
              </div>
              {samples.length > 0 ? (
                <>
                  <div className="tl-thumbs">
                    {samples.map((s, i) => (
                      <button
                        key={s}
                        type="button"
                        className="tl-thumb"
                        onClick={() => router.push(`/diseases/${d.slug}?sample=${i + 1}`)}
                        title={`Run ${thumbLabel(i, samples.length)} in the detector`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={s} alt={`${d.name} ${thumbLabel(i, samples.length)}`} loading="lazy" />
                        <span className="tl-thumb-lbl">{thumbLabel(i, samples.length)}</span>
                      </button>
                    ))}
                  </div>
                  <div className="tl-card-f">
                    <span className="tl-count">{samples.length} test images</span>
                    <Link href={`/diseases/${d.slug}`} className="tl-go">
                      Open detector →
                    </Link>
                  </div>
                </>
              ) : (
                <div className="tl-empty">
                  No image set staged yet — this model is validated via lab reports.{" "}
                  <Link href={`/diseases/${d.slug}`} className="tl-go">
                    Open →
                  </Link>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ---------- Report tests ---------- */}
      <div className="tl-sec-lbl" style={{ marginTop: 26 }}>
        🧾 Lab-report tests · {reports.length} reports
      </div>
      <p className="tl-note">
        Clinical diseases are tested with real-shaped lab reports. Click <strong>Analyze</strong> to load one straight
        into the Report Analyzer — it runs automatically.
      </p>
      {SEVERITY_ORDER.filter((sev) => grouped[sev]?.length).map((sev) => (
        <div key={sev} className="tl-repgroup">
          <div className="tl-repgroup-h">{SEVERITY_LABEL[sev] ?? sev}</div>
          <div className="tl-grid">
            {(grouped[sev] ?? []).map((rep) => (
              <div className="tl-repcard" key={rep.id}>
                <div className="tl-repcard-h">
                  <span className="tl-repname">{rep.title}</span>
                  <span className={`tl-sev tl-sev-${rep.severity}`}>{rep.severity}</span>
                </div>
                <div className="tl-tags">
                  {rep.targetSlugs.length > 0 ? (
                    rep.targetSlugs.map((slug) => (
                      <Link key={slug} href={`/diseases/${slug}`} className="tl-tag">
                        {nameForSlug[slug] ?? slug}
                      </Link>
                    ))
                  ) : (
                    <span className="tl-tag tl-tag-dim">general panel</span>
                  )}
                </div>
                <pre className="tl-preview">{previews[rep.id] ?? "Loading preview…"}</pre>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {rep.pdf ? (
                    <a className="tl-go" href={rep.pdf} target="_blank" rel="noreferrer">
                      View PDF
                    </a>
                  ) : null}
                  <button type="button" className="tl-analyze" onClick={() => openReportInAnalyzer(rep)}>
                    Analyze in Report Analyzer →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
