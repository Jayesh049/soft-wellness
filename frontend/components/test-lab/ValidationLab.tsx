"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { diseaseIcon, diseaseTitle, inputLabel, modelKindLabel } from "../../lib/ds/disease-visuals";
import { accuracyPercent, evaluationOf } from "../../lib/evaluation";
import { PageHeader } from "../ds/PageHeader";
import { Badge } from "../ds/Badge";
import { Button } from "../ds/Button";
import { MetricCard } from "../ds/Metric";
import { Segmented } from "../ds/Segmented";
import { TabPanel, Tabs } from "../ds/Segmented";
import { EmptyState, Skeleton } from "../ds/States";
import { Icon } from "../ds/icons";
import { humanize } from "../ds/format";
import {
  SEVERITY_META,
  SEVERITY_ORDER,
  noSamplesText,
  openReportInAnalyzer,
  sampleLabel,
  useSampleManifests,
  type ReportSample
} from "../hub/useSampleManifests";
import { SampleLightbox } from "./SampleLightbox";

type Tab = "imaging" | "reports";
type SevFilter = "all" | "minor" | "average" | "combined" | "severe";

function sevMeta(sev: string) {
  return SEVERITY_META[sev] ?? { label: humanize(sev), tone: "warning" as const, icon: "triangle-alert" as const };
}

export function ValidationLab({ diseases }: { diseases: DiseaseSummary[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const { samples, skipped, reports, loaded } = useSampleManifests();
  const [tab, setTab] = useState<Tab>(params?.get("tab") === "reports" ? "reports" : "imaging");
  const [sev, setSev] = useState<SevFilter>("all");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [lb, setLb] = useState<{ slug: string; index: number; origin: DOMRect | null } | null>(null);
  const [lbOpen, setLbOpen] = useState(false);

  const imaging = useMemo(() => diseases.filter((d) => d.category === "imaging"), [diseases]);
  const bySlug = useMemo(() => new Map(diseases.map((d) => [d.slug, d])), [diseases]);
  const withSets = imaging.filter((d) => (samples[d.slug]?.length ?? 0) > 0);
  const totalImages = imaging.reduce((n, d) => n + (samples[d.slug]?.length ?? 0), 0);
  const covered = useMemo(() => new Set(reports.flatMap((r) => r.targetSlugs)).size, [reports]);

  const sevCount = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of reports) c[r.severity] = (c[r.severity] ?? 0) + 1;
    return c;
  }, [reports]);

  const groups = useMemo(() => {
    const g: Record<string, ReportSample[]> = {};
    for (const r of reports) (g[r.severity] ??= []).push(r);
    const order = [...SEVERITY_ORDER, ...Object.keys(g).filter((k) => !SEVERITY_ORDER.includes(k))];
    return order.filter((k) => g[k]?.length && (sev === "all" || sev === k)).map((k) => ({ sev: k, items: g[k]! }));
  }, [reports, sev]);

  // First few non-empty lines of each report, for an at-a-glance preview (same as before).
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

  function changeTab(t: Tab) {
    setTab(t);
    const sp = new URLSearchParams(params?.toString() ?? "");
    if (t === "imaging") sp.delete("tab");
    else sp.set("tab", t);
    router.replace(`/test-lab${sp.toString() ? `?${sp}` : ""}`, { scroll: false });
  }

  function openSample(e: MouseEvent<HTMLButtonElement>, slug: string, index: number) {
    setLb({ slug, index, origin: e.currentTarget.getBoundingClientRect() });
    setLbOpen(true);
  }

  const closeLb = useCallback(() => setLbOpen(false), []);
  const setLbIndex = useCallback((i: number) => setLb((cur) => (cur ? { ...cur, index: i } : cur)), []);

  const lbDisease = lb ? bySlug.get(lb.slug) ?? null : null;
  const lbSamples = lb ? samples[lb.slug] ?? [] : [];

  return (
    <div className="ds-tl">
      <PageHeader
        eyebrow="Test Lab"
        title="Model Validation Lab"
        description="Example images and lab reports for every disease model. Open any one to run it live. The images come from each model's held-out test set with the dataset's label, so you can compare an answer with it; a single prediction still says little about accuracy."
        aside={
          <>
            <Badge tone="outline" icon="images" size="lg">
              {loaded ? totalImages : "…"} example images
            </Badge>
            <Badge tone="outline" icon="file-text" size="lg">
              {loaded ? reports.length : "…"} lab reports
            </Badge>
          </>
        }
      />

      <div className="ds-tl__metrics">
        <MetricCard
          value={imaging.length}
          label="Imaging models"
          caption={loaded ? `${withSets.length} with held-out example images` : "Loading test sets…"}
          icon="scan-line"
        />
        <MetricCard value={totalImages} label="Example images" caption="From the held-out test sets · labelled positive or negative" icon="images" tone="ai" />
        <MetricCard
          value={reports.length}
          label="Lab-report tests"
          caption={SEVERITY_ORDER.filter((k) => sevCount[k]).map((k) => `${sevCount[k]} ${sevMeta(k).label.split(" ")[0]!.toLowerCase()}`).join(" · ") || "—"}
          icon="file-text"
        />
        <MetricCard value={covered} label="Diseases covered" caption="By at least one lab report" icon="stethoscope" tone="warning" />
      </div>

      <div className="ds-callout ds-callout--sage ds-tl__note">
        <Icon name="shield-check" size={17} />
        <div>
          <strong>Held-out examples.</strong> Up to four positive and four negative images from each model&apos;s held-out test set
          (data/imaging-test), never from its training images. Segmentation masks are left out, and so is any image that matches a
          training image byte for byte or looks like a resized, flipped or rotated copy of one when small thumbnails are compared.
          That comparison can miss a copy that was cropped or edited more heavily. One prediction neither confirms nor contradicts
          the held-out accuracy, and no result here is a diagnosis.
        </div>
      </div>

      <Tabs<Tab>
        idBase="ds-tl"
        label="Test type"
        value={tab}
        onChange={changeTab}
        tabs={[
          { id: "imaging", label: "Imaging tests", icon: "scan-line", count: imaging.length },
          { id: "reports", label: "Lab-report tests", icon: "file-text", count: reports.length }
        ]}
      />

      <TabPanel idBase="ds-tl" id="imaging" active={tab === "imaging"}>
        <h2 className="ds-visually-hidden">Imaging tests</h2>
        <p className="ds-tl__lede">
          Click any image to expand it, then run it in its detector. Each image carries the dataset&apos;s label: Positive shows
          the condition, Negative does not.
        </p>
        <div className="ds-tl__grid ds-stagger">
          {imaging.map((d, i) => {
            const set = samples[d.slug] ?? [];
            const acc = accuracyPercent(d);
            const evaluation = evaluationOf(d);
            return (
              <article key={d.slug} className="ds-tl-card" style={{ ["--ds-i" as string]: Math.min(i, 10) }} aria-labelledby={`tl-${d.slug}`} data-glow="">
                <header className="ds-tl-card__head">
                  <span className="ds-tl-card__ico" aria-hidden>
                    <Icon name={diseaseIcon(d.slug, d.category)} size={17} />
                  </span>
                  <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                    <h3 id={`tl-${d.slug}`} className="ds-tl-card__title">
                      <Link href={`/diseases/${d.slug}`}>{diseaseTitle(d)}</Link>
                    </h3>
                    <div className="ds-tl-card__sub">
                      {inputLabel(d)} · {modelKindLabel(d.modelKind)}
                    </div>
                  </div>
                  {acc != null ? (
                    <Badge tone="forest" size="sm" icon="target" title={evaluation.detail}>
                      {acc}%
                    </Badge>
                  ) : (
                    <Badge tone="outline" size="sm" icon={evaluation.servable ? "chart-line" : "circle-x"} title={evaluation.detail}>
                      {evaluation.headline}
                    </Badge>
                  )}
                </header>

                {!loaded ? (
                  <div className="ds-tl-card__thumbs" aria-hidden>
                    {[0, 1, 2, 3, 4].map((k) => (
                      <Skeleton key={k} h="100%" style={{ aspectRatio: "1", borderRadius: 10 }} />
                    ))}
                  </div>
                ) : set.length ? (
                  <div className="ds-tl-card__thumbs">
                    {set.map((s, k) => {
                      const label = sampleLabel(s, set);
                      return (
                        <button
                          key={s.url}
                          type="button"
                          className="ds-tl-thumb"
                          data-label={s.label}
                          onClick={(e) => openSample(e, d.slug, k)}
                          aria-label={`Preview ${diseaseTitle(d)} ${label}`}
                          aria-haspopup="dialog"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={s.url} alt="" loading="lazy" decoding="async" />
                          <span className="ds-tl-thumb__zoom" aria-hidden>
                            <Icon name="maximize-2" size={13} />
                          </span>
                          <span className="ds-tl-thumb__lbl">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="ds-tl-card__empty">
                    <Icon name="info" size={14} /> {noSamplesText(d.slug, skipped)}
                  </p>
                )}

                <footer className="ds-tl-card__foot">
                  <span className="ds-tl-card__count">
                    {set.length
                      ? `${set.filter((s) => s.label === "positive").length} positive · ${set.filter((s) => s.label === "negative").length} negative`
                      : "No example images"}
                  </span>
                  <Link href={`/diseases/${d.slug}`} className="ds-tl-card__go">
                    Open detector <Icon name="arrow-right" size={14} />
                  </Link>
                </footer>
              </article>
            );
          })}
        </div>
      </TabPanel>

      <TabPanel idBase="ds-tl" id="reports" active={tab === "reports"}>
        <h2 className="ds-visually-hidden">Lab-report tests</h2>
        <div className="ds-tl__toolbar">
          <p className="ds-tl__lede" style={{ margin: 0 }}>
            Clinical diseases are tested with real-shaped lab reports. <strong>Analyze</strong> loads one straight into the
            Report Analyzer — it runs automatically.
          </p>
          <Segmented<SevFilter>
            label="Filter by severity"
            size="sm"
            value={sev}
            onChange={setSev}
            options={[
              { value: "all", label: "All", count: reports.length },
              ...SEVERITY_ORDER.filter((k) => sevCount[k]).map((k) => ({
                value: k as SevFilter,
                label: sevMeta(k).label.split(" ")[0]!,
                count: sevCount[k]
              }))
            ]}
          />
        </div>

        {loaded && reports.length === 0 ? (
          <EmptyState
            icon="file-x"
            title="No lab-report tests found"
            description="/test-reports/manifest.json didn’t list any reports. Re-run the report generator to stage them."
          />
        ) : null}

        {groups.map((g) => {
          const meta = sevMeta(g.sev);
          return (
            <section key={g.sev} className="ds-tl-group" aria-labelledby={`tl-sev-${g.sev}`}>
              <h3 id={`tl-sev-${g.sev}`} className="ds-tl-group__h">
                <Badge tone={meta.tone} icon={meta.icon}>
                  {meta.label}
                </Badge>
                <span className="ds-tl-group__n">
                  {g.items.length} report{g.items.length === 1 ? "" : "s"}
                </span>
              </h3>
              <div className="ds-tl__grid ds-tl__grid--reports ds-stagger">
                {g.items.map((rep, i) => (
                  <article key={rep.id} className="ds-tl-rep" style={{ ["--ds-i" as string]: Math.min(i, 8) }}>
                    <div className="ds-tl-rep__head">
                      <span className="ds-tl-rep__ico" aria-hidden>
                        <Icon name="file-text" size={17} />
                      </span>
                      <h4 className="ds-tl-rep__title">{rep.title}</h4>
                    </div>
                    <div className="ds-tl-rep__tags">
                      {rep.targetSlugs.length ? (
                        rep.targetSlugs.map((slug) => (
                          <Link key={slug} href={`/diseases/${slug}`} className="ds-chip ds-tl-rep__tag">
                            <Icon name={diseaseIcon(slug, bySlug.get(slug)?.category)} size={12} />
                            {bySlug.get(slug) ? diseaseTitle(bySlug.get(slug)!) : humanize(slug)}
                          </Link>
                        ))
                      ) : (
                        <span className="ds-chip ds-tl-rep__tag ds-tl-rep__tag--dim">General panel</span>
                      )}
                    </div>
                    <div className="ds-tl-rep__preview">
                      {previews[rep.id] ? (
                        <pre>{previews[rep.id]}</pre>
                      ) : (
                        <div className="ds-stack" style={{ ["--ds-gap" as string]: "7px" }} aria-label="Loading preview">
                          <Skeleton h={10} w="70%" />
                          <Skeleton h={10} w="88%" />
                          <Skeleton h={10} w="54%" />
                          <Skeleton h={10} w="76%" />
                        </div>
                      )}
                    </div>
                    <div className="ds-tl-rep__foot">
                      {rep.pdf ? (
                        <Button variant="ghost" size="sm" href={rep.pdf} external iconLeft="external-link" aria-label={`View ${rep.title} PDF (opens in a new tab)`}>
                          View PDF
                        </Button>
                      ) : (
                        <span />
                      )}
                      <Button variant="primary" size="sm" iconRight="arrow-right" onClick={() => openReportInAnalyzer(rep, router.push)}>
                        Analyze
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </TabPanel>

      <SampleLightbox
        open={lbOpen}
        disease={lbDisease}
        samples={lbSamples}
        index={lb?.index ?? 0}
        origin={lb?.origin ?? null}
        onIndex={setLbIndex}
        onClose={closeLb}
      />
    </div>
  );
}
