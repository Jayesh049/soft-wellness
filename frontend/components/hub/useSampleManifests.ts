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

/**
 * One example image from a model's held-out test set (data/imaging-test), with
 * the label the dataset gives it. Written by scripts/stage-disease-samples.mjs.
 */
export type SampleImage = {
  url: string;
  label: "positive" | "negative";
  sourceFile: string;
  sha256: string;
};

export type SampleManifest = Record<string, SampleImage[]>;

function isSample(v: unknown): v is SampleImage {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return typeof s.url === "string" && (s.label === "positive" || s.label === "negative") && typeof s.sourceFile === "string" && typeof s.sha256 === "string";
}

/** Keeps only well-formed entries, so a stale or hand-edited manifest never shows an image without its label. */
export function parseSampleManifest(raw: unknown): SampleManifest {
  const out: SampleManifest = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [slug, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const items = list.filter(isSample);
    if (items.length) out[slug] = items;
  }
  return out;
}

function parseSkipped(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [slug, why] of Object.entries(raw as Record<string, unknown>)) if (typeof why === "string") out[slug] = why;
  return out;
}

/** Static manifests served from /public (same files the Test Lab uses). */
export function useSampleManifests() {
  const [samples, setSamples] = useState<SampleManifest>({});
  const [skipped, setSkipped] = useState<Record<string, string>>({});
  const [reports, setReports] = useState<ReportSample[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetch("/disease-samples/manifest.json")
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
      fetch("/disease-samples/skipped.json")
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
      fetch("/test-reports/manifest.json")
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => [])
    ]).then(([m, s, rep]) => {
      if (cancelled) return;
      setSamples(parseSampleManifest(m));
      setSkipped(parseSkipped(s));
      setReports((rep as ReportSample[]) ?? []);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return { samples, skipped, reports, loaded };
}

/** Why a model has no example images, for the places that would show them. */
export function noSamplesText(slug: string, skipped: Record<string, string>): string {
  return skipped[slug] ?? "No held-out example images are staged for this model.";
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

/**
 * "Positive 2" or "Negative 1": the dataset's label for the image and its place
 * among the images with that label. Positive means the dataset labels the image
 * as showing the condition; negative means it labels it as not showing it.
 */
export function sampleLabel(sample: SampleImage, all: SampleImage[]): string {
  const same = all.filter((s) => s.label === sample.label);
  const k = same.indexOf(sample) + 1;
  return `${sample.label === "positive" ? "Positive" : "Negative"} ${k > 0 ? k : 1}`;
}

/** MIME type of a sample from its first bytes, falling back to its extension. */
export function sampleMimeType(bytes: Uint8Array, url: string): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") {
    return "image/webp";
  }
  const ext = url.split(".").pop()?.toLowerCase();
  return ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
}
