"use client";

import { useEffect, useState } from "react";

export type ReportSample = {
  id: string;
  file: string;
  pdf?: string;
  title: string;
  severity: string;
  targetSlugs: string[];
  bytes: number;
};

/** Static validation manifests served from /public (same files the Test Lab uses). */
export function useSampleManifests() {
  const [samples, setSamples] = useState<Record<string, string[]>>({});
  const [reports, setReports] = useState<ReportSample[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetch("/disease-samples/manifest.json")
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
      fetch("/test-reports/manifest.json")
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => [])
    ]).then(([m, rep]) => {
      if (cancelled) return;
      setSamples((m as Record<string, string[]>) ?? {});
      setReports((rep as ReportSample[]) ?? []);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return { samples, reports, loaded };
}

/** Same preload contract as before: the Report Analyzer picks this up and runs it. */
export function openReportInAnalyzer(rep: Pick<ReportSample, "pdf" | "file" | "title">, push: (href: string) => void) {
  try {
    sessionStorage.setItem("report_preload", JSON.stringify({ pdf: rep.pdf, file: rep.file, name: rep.title }));
  } catch {
    /* ignore storage errors */
  }
  push("/report?preload=1");
}

export const SEVERITY_META: Record<string, { label: string; tone: "success" | "warning" | "ai" | "danger"; icon: "circle-check" | "triangle-alert" | "layers" | "circle-alert" }> = {
  minor: { label: "Minor / borderline", tone: "success", icon: "circle-check" },
  average: { label: "Moderate", tone: "warning", icon: "triangle-alert" },
  combined: { label: "Combined panel", tone: "ai", icon: "layers" },
  severe: { label: "Severe", tone: "danger", icon: "circle-alert" }
};

export const SEVERITY_ORDER = ["minor", "average", "combined", "severe"];

export function sampleLabel(i: number, total: number) {
  return i === total - 1 ? "Healthy" : `Case ${i + 1}`;
}
