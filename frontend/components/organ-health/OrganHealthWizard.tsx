"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { CorpusOrganAggregate, OrganReport } from "../../lib/types";
import { apiUrl } from "../../lib/api-base";
import { demoOrganReport } from "../../lib/report-demo";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { BodyDiagramCorpusStep } from "./BodyDiagramCorpusStep";
import { BodyDiagramStep } from "./BodyDiagramStep";
import { OrganCorpusDetailStep } from "./OrganCorpusDetailStep";
import { OrganElementsStep } from "./OrganElementsStep";
import { OrganExtractStep } from "./OrganExtractStep";
import { WIZARD_STEPS, type WizardStep } from "./organHealthShared";
import { InlineLoader } from "../ui/Loader";
import { PageHeader } from "../ds/PageHeader";
import { Button } from "../ds/Button";
import { ErrorState } from "../ds/States";

type Props = {
  demoMode?: boolean;
  filename?: string;
};

type ViewMode = "myreport" | "corpus";

const DEMO_REPORT_TEXT =
  "LIVER FUNCTION TEST. ALT 78 U/L. AST 60 U/L. Total Bilirubin 0.9 mg/dL. HbA1c: 6.4 %. Creatinine 1.0 mg/dL. Hemoglobin 11.2 g/dL. TSH 2.1 mIU/L. LDL 110 mg/dL. SpO2 98 %. Findings impression diagnosis labs.";

function parseStep(raw: string | null): WizardStep {
  if (raw === "organ" || raw === "elements") return raw;
  return "body";
}

function parseMode(raw: string | null): ViewMode {
  return raw === "corpus" ? "corpus" : "myreport";
}

export function OrganHealthWizard({ demoMode, filename }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [report, setReport] = useState<OrganReport | null>(null);
  const [labCatalog, setLabCatalog] = useState(loadReportOrganSession()?.labCatalog);
  const [corpus, setCorpus] = useState<CorpusOrganAggregate | null>(null);
  const [corpusError, setCorpusError] = useState<string | null>(null);
  const [corpusLoading, setCorpusLoading] = useState(false);
  const [ready, setReady] = useState(false);

  const mode = parseMode(searchParams.get("mode"));
  const step = parseStep(searchParams.get("step"));
  const organSlug = searchParams.get("organ");

  const organ = useMemo(
    () => report?.organs.find((o) => o.organSlug === organSlug) ?? null,
    [report, organSlug]
  );

  const corpusOrgan = useMemo(
    () => corpus?.organs.find((o) => o.organSlug === organSlug) ?? null,
    [corpus, organSlug]
  );

  useEffect(() => {
    if (demoMode) {
      void (async () => {
        try {
          const res = await fetch(apiUrl("/api/report/analyze"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pdfText: DEMO_REPORT_TEXT })
          });
          if (res.ok) {
            const data = (await res.json()) as { organReport?: OrganReport };
            if (data.organReport?.organs?.length) {
              setReport(data.organReport);
              setReady(true);
              return;
            }
          }
        } catch {
          /* fallback */
        }
        setReport(demoOrganReport());
        setReady(true);
      })();
      return;
    }
    const session = loadReportOrganSession();
    if (!session && mode === "myreport") {
      router.replace("/report?organMap=missing");
      return;
    }
    if (session) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved report from sessionStorage after mount; the server render has none
      setReport(session.organReport);
      setLabCatalog(session.labCatalog);
    }
    setReady(true);
  }, [demoMode, router, mode]);

  useEffect(() => {
    if (mode !== "corpus") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- marks the corpus request this effect starts as loading
    setCorpusLoading(true);
    setCorpusError(null);
    void (async () => {
      try {
        const res = await fetch(apiUrl("/api/report/corpus/aggregate"));
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setCorpusError(err.error ?? `HTTP ${res.status}`);
          setCorpus(null);
          return;
        }
        const data = (await res.json()) as { aggregate: CorpusOrganAggregate };
        setCorpus(data.aggregate);
      } catch (e) {
        setCorpusError(e instanceof Error ? e.message : "Failed to load corpus");
      } finally {
        setCorpusLoading(false);
      }
    })();
  }, [mode]);

  useEffect(() => {
    if (!ready) return;
    if (mode === "corpus") {
      if ((step === "organ" || step === "elements") && (!organSlug || !corpusOrgan)) {
        const params = new URLSearchParams();
        params.set("mode", "corpus");
        params.set("step", "body");
        if (demoMode) params.set("demo", "1");
        router.replace(`/report/organs?${params.toString()}`);
      }
      return;
    }
    if (!report) return;
    if ((step === "organ" || step === "elements") && (!organSlug || !organ)) {
      const params = new URLSearchParams();
      if (demoMode) params.set("demo", "1");
      params.set("step", "body");
      router.replace(`/report/organs?${params.toString()}`);
    }
  }, [ready, report, step, organSlug, organ, corpusOrgan, demoMode, router, mode]);

  const setMode = useCallback(
    (next: ViewMode) => {
      const params = new URLSearchParams();
      params.set("mode", next);
      params.set("step", "body");
      if (demoMode) params.set("demo", "1");
      router.push(`/report/organs?${params.toString()}`);
    },
    [router, demoMode]
  );

  const pushStep = useCallback(
    (nextStep: WizardStep, slug?: string) => {
      const params = new URLSearchParams();
      params.set("mode", mode);
      if (demoMode) params.set("demo", "1");
      params.set("step", nextStep);
      if (slug) params.set("organ", slug);
      router.push(`/report/organs?${params.toString()}`);
    },
    [router, demoMode, mode]
  );

  const onSelectOrgan = useCallback((slug: string) => pushStep("organ", slug), [pushStep]);

  if (!ready || (mode === "myreport" && !report)) {
    return (
      <div className="oh-loading">
        <InlineLoader />Loading the Body Health Lab…
      </div>
    );
  }

  if (mode === "corpus" && corpusLoading) {
    return (
      <div className="oh-loading">
        <InlineLoader />Loading the report library…
      </div>
    );
  }

  if (mode === "corpus" && (corpusError || !corpus)) {
    return (
      <div className="organ-wizard-root">
        <PageHeader eyebrow="Report Analyzer" title="Body Health Lab" description="The report library, across many reports." />
        <ErrorState
          title="The report library did not load"
          description="It is not available right now. Your own report is still here."
          action={
            <Button variant="secondary" iconLeft="arrow-left" onClick={() => setMode("myreport")}>
              Back to my report
            </Button>
          }
        />
      </div>
    );
  }

  if ((step === "organ" || step === "elements") && mode === "myreport" && (!organSlug || !organ)) {
    return (
      <div className="oh-loading">
        <InlineLoader />Loading…
      </div>
    );
  }

  // One line for the page; each step says what it shows in its own heading.
  const headerLine =
    mode === "corpus"
      ? "The report library: what many lab reports showed, organ by organ."
      : "Your results step by step: the body, one organ, then each of its tests.";

  const sessionFilename = filename ?? loadReportOrganSession()?.filename;

  return (
    <div className="organ-wizard-root">
      <PageHeader
        eyebrow="Report Analyzer"
        title="Body Health Lab"
        description={
          <>
            {headerLine}
            {mode === "myreport" && sessionFilename ? <span className="oh-head-meta">Report: {sessionFilename}</span> : null}
            {mode === "corpus" && corpus ? (
              <span className="oh-head-meta">
                Report library: {corpus.totalReports.toLocaleString()} reports · {corpus.sources[0] ?? "NidaanKosha"}
              </span>
            ) : null}
          </>
        }
        aside={
          <Button variant="secondary" size="sm" href="/report" iconLeft="arrow-left">
            Report Analyzer
          </Button>
        }
      />

      <div className="oh-mode-toggle" role="tablist" aria-label="View mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "myreport"}
          className={`oh-mode-btn${mode === "myreport" ? " active" : ""}`}
          onClick={() => setMode("myreport")}
        >
          My report
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "corpus"}
          className={`oh-mode-btn${mode === "corpus" ? " active" : ""}`}
          onClick={() => setMode("corpus")}
        >
          Report library{corpus ? ` (${corpus.totalReports})` : ""}
        </button>
      </div>

      {mode === "myreport" ? (
        <nav className="oh-progress" aria-label="Steps">
          {WIZARD_STEPS.map((s, i) => {
            const active = s.id === step;
            const done =
              (s.id === "body" && (step === "organ" || step === "elements")) ||
              (s.id === "organ" && step === "elements");
            return (
              <button
                key={s.id}
                type="button"
                aria-current={active ? "step" : undefined}
                className={`oh-progress-item${active ? " active" : ""}${done ? " done" : ""}`}
                disabled={s.id === "organ" && !organSlug}
                onClick={() => {
                  if (s.id === "body") pushStep("body");
                  else if (s.id === "organ" && organSlug) pushStep("organ", organSlug);
                  else if (s.id === "elements" && organSlug) pushStep("elements", organSlug);
                }}
              >
                <span className="oh-progress-num">{i + 1}</span>
                <span className="oh-progress-label">{s.label}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      {mode === "myreport" && report && step === "body" && (
        <BodyDiagramStep report={report} onSelectOrgan={onSelectOrgan} />
      )}

      {mode === "corpus" && corpus && step === "body" && (
        <BodyDiagramCorpusStep aggregate={corpus} onSelectOrgan={onSelectOrgan} />
      )}

      {mode === "myreport" && step === "organ" && organ && (
        <OrganExtractStep
          organ={organ}
          labCatalog={labCatalog}
          onBack={() => pushStep("body")}
          onViewElements={() => pushStep("elements", organ.organSlug)}
        />
      )}

      {mode === "corpus" && step === "organ" && corpusOrgan && corpus && (
        <OrganCorpusDetailStep
          organ={corpusOrgan}
          totalReports={corpus.totalReports}
          sources={corpus.sources}
          onBack={() => pushStep("body")}
        />
      )}

      {mode === "myreport" && step === "elements" && organ && (
        <OrganElementsStep
          organ={organ}
          onBackOrgan={() => pushStep("organ", organ.organSlug)}
          onBackBody={() => pushStep("body")}
        />
      )}
    </div>
  );
}
