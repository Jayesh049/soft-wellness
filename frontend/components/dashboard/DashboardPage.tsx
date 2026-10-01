"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { CATEGORY_META, diseaseTitle, averageAccuracy } from "../../lib/ds/disease-visuals";
import { Icon, type IconName } from "../ds/icons";
import { Card } from "../ds/Card";
import { Badge, LiveDot, StatusBadge } from "../ds/Badge";
import { MetricCard, ProgressRing } from "../ds/Metric";
import { SectionHeader } from "../ds/PageHeader";
import { Reveal } from "../ds/Reveal";
import { Skeleton } from "../ds/States";
import { Button } from "../ds/Button";
import { timeAgo } from "../ds/format";
import { useRecentActivity, useSessionUser, useSharedSystemHealth, type ActivityItem } from "../shell/hooks";
import { DailyHeroEngine, HeroPlaceholder } from "./DailyHero";
import type { HeroStats } from "./HeroVisuals";

type ReportSample = { id: string; severity: string; targetSlugs: string[] };

function useManifests() {
  const [samples, setSamples] = useState<Record<string, string[]>>({});
  const [reports, setReports] = useState<ReportSample[]>([]);
  useEffect(() => {
    let cancelled = false;
    void fetch("/disease-samples/manifest.json")
      .then((r) => (r.ok ? r.json() : {}))
      .then((m: Record<string, string[]>) => !cancelled && setSamples(m ?? {}))
      .catch(() => {});
    void fetch("/test-reports/manifest.json")
      .then((r) => (r.ok ? r.json() : []))
      .then((m: ReportSample[]) => !cancelled && setReports(m ?? []))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return { samples, reports };
}

const MODULES: Array<{ href: string; title: string; body: string; icon: IconName; art: string; tone?: "ai" }> = [
  {
    href: "/hub",
    title: "Disease Hub",
    body: "Browse every detection and risk model — inputs, training status and measured accuracy.",
    icon: "layout-grid",
    art: "/ds/organs/line/brain.webp"
  },
  {
    href: "/test-lab",
    title: "Test Lab",
    body: "The exact images and lab reports each model is validated with. Run any of them live.",
    icon: "flask-conical",
    art: "/ds/organs/line/eyes.webp"
  },
  {
    href: "/chat",
    title: "Patient Chat",
    body: "Plain-language answers from the care assistant, with tips tailored to your health card.",
    icon: "message-circle",
    art: "/ds/organs/line/heart.webp",
    tone: "ai"
  },
  {
    href: "/report",
    title: "Report Analyzer",
    body: "Upload a de-identified lab PDF and see what looks high, low or normal — organ by organ.",
    icon: "file-search",
    art: "/ds/organs/line/kidney.webp"
  }
];

function ActivityIcon({ kind }: { kind: ActivityItem["kind"] }) {
  const name: IconName = kind === "chat" ? "message-circle" : kind === "imaging" ? "scan-line" : kind === "report" ? "file-text" : "stethoscope";
  return (
    <span className={`ds-activity__ico${kind === "chat" ? " ds-activity__ico--ai" : ""}`} aria-hidden>
      <Icon name={name} size={16} />
    </span>
  );
}

export function DashboardPage({ diseases }: { diseases: DiseaseSummary[] }) {
  const { user } = useSessionUser();
  const health = useSharedSystemHealth();
  const { samples, reports } = useManifests();
  const bySlug = useMemo(() => new Map(diseases.map((d) => [d.slug, d])), [diseases]);
  const categoryOf = useCallback((slug: string) => bySlug.get(slug)?.category, [bySlug]);
  const activity = useRecentActivity(categoryOf, 6);

  const imaging = diseases.filter((d) => d.category === "imaging");
  const clinical = diseases.filter((d) => d.category === "clinical");
  const signal = diseases.filter((d) => d.category === "signal");
  const imagingAcc = averageAccuracy(imaging);
  const sampleCount = Object.values(samples).reduce((n, list) => n + list.length, 0);
  const measured = diseases
    .filter((d) => typeof d.accuracy === "number")
    .map((d) => ({ d, acc: d.accuracy as number }))
    .sort((a, b) => b.acc - a.acc);

  const stats: HeroStats = {
    modelCount: diseases.length,
    imagingCount: imaging.length,
    clinicalCount: clinical.length,
    signalCount: signal.length,
    sampleCount,
    avgImagingAccuracy: imagingAcc.avg,
    measuredImaging: imagingAcc.n,
    imagingAccuracies: imaging
      .filter((d) => typeof d.accuracy === "number")
      .map((d) => ({ name: diseaseTitle(d), acc: d.accuracy as number }))
      .sort((a, b) => b.acc - a.acc),
    topAccuracy: imaging.reduce<number | null>((m, d) => (typeof d.accuracy === "number" && (m == null || d.accuracy > m) ? d.accuracy : m), null)
  };

  const statusTone = health.state === "online" ? "success" : health.state === "degraded" ? "warning" : health.state === "offline" ? "danger" : "idle";

  return (
    <div className="ds-dash">
      <Suspense fallback={<HeroPlaceholder />}>
          <DailyHeroEngine
            userName={user?.name}
            stats={stats}
            activity={activity.items}
            scanAccuracyFor={(slug) => bySlug.get(slug)?.accuracy}
          />
      </Suspense>

      <div className="ds-dash__row">
          <Card className="ds-dash-status" aria-labelledby="ds-status-h">
            <div className="ds-row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
              <h2 id="ds-status-h" className="ds-h4">
                System status
              </h2>
              <span className="ds-row" style={{ gap: 8, fontSize: 12.5, fontWeight: 550, color: "var(--ds-text-2)" }}>
                <LiveDot tone={statusTone} still={health.state === "checking"} />
                {health.state === "online" ? "Operational" : health.state === "degraded" ? "Degraded" : health.state === "offline" ? "Offline" : "Checking"}
              </span>
            </div>
            <div className="ds-dash-status__body">
              <ProgressRing
                value={imagingAcc.avg ?? 0}
                size={92}
                stroke={8}
                label={imagingAcc.avg != null ? `Mean imaging accuracy ${Math.round(imagingAcc.avg * 100)} percent` : "Imaging accuracy not reported"}
              >
                {imagingAcc.avg != null ? `${Math.round(imagingAcc.avg * 100)}%` : "—"}
              </ProgressRing>
              <div style={{ minWidth: 0 }}>
                <div className="ds-dash-status__k">Mean imaging accuracy</div>
                <div className="ds-tiny">
                  Held-out tests · {imagingAcc.n} of {imaging.length} models report a score
                </div>
                <div className="ds-dash-spark" aria-hidden>
                  {stats.imagingAccuracies.map((r, n) => (
                    <span key={r.name} style={{ ["--v" as string]: r.acc, ["--ds-i" as string]: n }} title={`${r.name} ${Math.round(r.acc * 100)}%`} />
                  ))}
                </div>
              </div>
            </div>
            <ul className="ds-dash-status__rows">
              <li>
                <Icon name="server" size={15} /> API
                <StatusBadge size="sm" status={health.api == null ? "checking" : health.api ? "online" : "offline"} />
              </li>
              <li>
                <Icon name="database" size={15} /> Database
                <StatusBadge size="sm" status={health.db == null ? (health.api === false ? "offline" : "checking") : health.db ? "online" : "offline"} />
              </li>
              <li>
                <Icon name="bot" size={15} /> Chat model
                {health.llmProvider ? (
                  <StatusBadge size="sm" status="online" label={health.llmProvider[0]!.toUpperCase() + health.llmProvider.slice(1)} />
                ) : (
                  <StatusBadge size="sm" status={health.state === "checking" ? "checking" : "optional"} label={health.state === "checking" ? undefined : "Not set"} />
                )}
              </li>
            </ul>
          </Card>

          <Card className="ds-dash-activity" aria-labelledby="ds-activity-h">
            <div className="ds-row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
              <h2 id="ds-activity-h" className="ds-h4">
                Recent activity
              </h2>
              <Link href="/history" className="ds-link" style={{ fontSize: 13 }}>
                View all
              </Link>
            </div>
            {activity.loading && activity.items.length === 0 ? (
              <div style={{ display: "grid", gap: 14, paddingTop: 8 }}>
                {[0, 1, 2].map((n) => (
                  <div key={n} className="ds-row" style={{ gap: 12 }}>
                    <Skeleton w={32} h={32} r={8} />
                    <div style={{ flex: 1, display: "grid", gap: 6 }}>
                      <Skeleton h={11} />
                      <Skeleton w="45%" h={10} />
                    </div>
                  </div>
                ))}
              </div>
            ) : activity.items.length === 0 ? (
              <div className="ds-dash-activity__empty">
                <Icon name="sprout" size={20} />
                <p>Your detections, reports and questions will gather here.</p>
                <Button size="sm" variant="subtle" href="/test-lab" iconRight="arrow-right">
                  Run your first test
                </Button>
              </div>
            ) : (
              <ul className="ds-dash-activity__list">
                {activity.items.slice(0, 4).map((a, n) => (
                  <li key={a.id} style={{ ["--ds-i" as string]: n }}>
                    <Link href={a.href} className="ds-activity__item">
                      <ActivityIcon kind={a.kind} />
                      <span style={{ minWidth: 0 }}>
                        <span className="ds-activity__title">{a.title}</span>
                        <span className="ds-activity__meta" style={{ display: "block" }}>
                          {timeAgo(a.at)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

        <div className="ds-dash__metrics">
        <MetricCard value={diseases.length} label="Disease models" caption={`${imaging.length} imaging · ${clinical.length} clinical · ${signal.length} signal`} icon="layout-grid" />
        <MetricCard
          value={imaging.length}
          label="Imaging models"
          caption={`${imaging.filter((d) => d.modelKind === "self-trained").length} self-trained · ${imaging.filter((d) => d.modelKind === "open-source-pretrained").length} pretrained`}
          icon="scan-line"
          tone="ai"
        />
        <MetricCard value={clinical.length + signal.length} label="Clinical & signal scoring" caption="Framingham · CKD-EPI · NAFLD · STOP-BANG" icon="stethoscope" />
        <MetricCard
          value={sampleCount + reports.length}
          label="Validation samples"
          caption={sampleCount ? `${sampleCount} images · ${reports.length} lab reports` : "Loading the Test Lab…"}
          icon="flask-conical"
          tone="warning"
        />
        </div>
      </div>

      <section className="ds-section" aria-labelledby="ds-explore-h">
        <SectionHeader
          id="ds-explore-h"
          eyebrow="Workspace"
          title="Everything you need, one calm place"
          serif
          description="Four connected tools — each labeled with where its data comes from."
        />
        <div className="ds-dash-modules ds-stagger">
          {MODULES.map((m, n) => (
            <Link key={m.href} href={m.href} className="ds-dash-module" style={{ ["--ds-i" as string]: n }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="ds-dash-module__art" src={m.art} alt="" width={180} height={180} loading="lazy" decoding="async" />
              <span className={`ds-dash-module__ico${m.tone === "ai" ? " ds-dash-module__ico--ai" : ""}`} aria-hidden>
                <Icon name={m.icon} size={20} />
              </span>
              <span className="ds-dash-module__title">{m.title}</span>
              <span className="ds-dash-module__body">{m.body}</span>
              <span className="ds-dash-module__go">
                Open <Icon name="arrow-right" size={15} />
              </span>
            </Link>
          ))}
        </div>
      </section>

      <Reveal as="section" className="ds-section" aria-labelledby="ds-perf-h">
        <SectionHeader
          id="ds-perf-h"
          eyebrow="Model performance"
          title="Measured on held-out tests"
          serif
          description="Only models that report a held-out score are shown. Rule-based models are scored on synthetic cases, so 100% reflects formula agreement — not clinical accuracy."
          action={
            <Button variant="secondary" href="/test-lab" iconRight="arrow-right">
              Validate in Test Lab
            </Button>
          }
        />
        <div className="ds-dash-perf">
          <Card className="ds-dash-perf__chart">
            <ul className="ds-perf-bars">
              {measured.map(({ d, acc }, n) => (
                <li key={d.slug} style={{ ["--ds-i" as string]: n }}>
                  <Link href={`/diseases/${d.slug}`} className="ds-perf-bar">
                    <span className="ds-perf-bar__name">
                      <Icon name={CATEGORY_META[d.category].icon} size={14} />
                      {diseaseTitle(d)}
                    </span>
                    <span className="ds-perf-bar__track" aria-hidden>
                      <span className={`ds-perf-bar__fill ds-perf-bar__fill--${d.category}`} style={{ ["--v" as string]: acc }} />
                    </span>
                    <span className="ds-perf-bar__v">{Math.round(acc * 100)}%</span>
                  </Link>
                </li>
              ))}
            </ul>
            {measured.length === 0 ? <p className="ds-small">No model currently reports a held-out score.</p> : null}
          </Card>
          <div className="ds-dash-cats">
            {(["imaging", "clinical", "signal"] as const).map((c) => {
              const list = c === "imaging" ? imaging : c === "clinical" ? clinical : signal;
              const withAcc = list.filter((d) => typeof d.accuracy === "number").length;
              return (
                <Link key={c} href={`/hub?category=${c}`} className="ds-dash-cat">
                  <span className="ds-dash-cat__ico" aria-hidden>
                    <Icon name={CATEGORY_META[c].icon} size={18} />
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span className="ds-dash-cat__t">
                      {CATEGORY_META[c].label} <b>{list.length}</b>
                    </span>
                    <span className="ds-dash-cat__d">{CATEGORY_META[c].description}</span>
                  </span>
                  <Badge tone="outline" size="sm">
                    {withAcc}/{list.length} scored
                  </Badge>
                </Link>
              );
            })}
          </div>
        </div>
      </Reveal>

      <Reveal as="section" className="ds-section ds-dash-story" aria-labelledby="ds-story-h">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ds-dash-story__vine" src="/ds/botany/vine-tr.webp" alt="" width={1400} height={933} loading="lazy" decoding="async" />
        <div className="ds-dash-story__copy">
          <span className="ds-eyebrow" style={{ color: "#c9d8c7" }}>
            Responsible AI
          </span>
          <h2 id="ds-story-h" className="ds-dash-story__title">
            Technology meets compassion.
          </h2>
          <p>Because every scan, every question and every report represents a real human story — we label every source, keep data synthetic, and never present education as diagnosis.</p>
          <div className="ds-row ds-row--wrap" style={{ gap: 10, marginTop: 8 }}>
            <Button href="/about" variant="subtle" pill iconRight="arrow-right">
              Trust &amp; transparency
            </Button>
          </div>
        </div>
        <ul className="ds-dash-story__points">
          <li>
            <Icon name="shield-check" size={18} /> <span><b>Synthetic, non-PHI data</b> across every model and report.</span>
          </li>
          <li>
            <Icon name="book-open-text" size={18} /> <span><b>Every source labeled</b> — registry, RAG, formulas and providers.</span>
          </li>
          <li>
            <Icon name="hand-heart" size={18} /> <span><b>Education, not diagnosis</b> — always talk to a clinician.</span>
          </li>
        </ul>
      </Reveal>
    </div>
  );
}
