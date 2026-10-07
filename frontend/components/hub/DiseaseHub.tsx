"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { fetchCarePlan } from "../../lib/api";
import { CATEGORY_META, diseaseTitle } from "../../lib/ds/disease-visuals";
import { PageHeader } from "../ds/PageHeader";
import { Badge } from "../ds/Badge";
import { MetricCard } from "../ds/Metric";
import { Segmented } from "../ds/Segmented";
import { Icon } from "../ds/icons";
import { EmptyState } from "../ds/States";
import { Button } from "../ds/Button";
import { useToast } from "../ds/Toast";
import { DiseaseCard } from "./DiseaseCard";
import { useSampleManifests } from "./useSampleManifests";

type Filter = "all" | DiseaseSummary["category"];
type Sort = "registry" | "accuracy" | "name";

function isFilter(v: string | null): v is Filter {
  return v === "all" || v === "imaging" || v === "clinical" || v === "signal";
}

export function DiseaseHub({ diseases }: { diseases: DiseaseSummary[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const { toast } = useToast();
  const { samples, reports } = useSampleManifests();
  const initial = params?.get("category") ?? null;
  const [filter, setFilter] = useState<Filter>(isFilter(initial) ? initial : "all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("registry");
  const [busySlug, setBusySlug] = useState<string | null>(null);

  const imaging = diseases.filter((d) => d.category === "imaging");
  const clinical = diseases.filter((d) => d.category === "clinical");
  const signal = diseases.filter((d) => d.category === "signal");
  const realFormulas = clinical.filter((d) => d.modelKind === "rule-based").length;
  const trainedImaging = imaging.filter((d) => d.accuracy != null).length;

  const reportCount = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of reports) for (const s of r.targetSlugs) m[s] = (m[s] ?? 0) + 1;
    return m;
  }, [reports]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = diseases.filter((d) => filter === "all" || d.category === filter);
    if (q) {
      list = list.filter((d) =>
        `${d.name} ${d.slug} ${d.category} ${d.modality} ${d.description} ${d.modelNotes}`.toLowerCase().includes(q)
      );
    }
    if (sort === "accuracy") list = [...list].sort((a, b) => (b.accuracy ?? -1) - (a.accuracy ?? -1));
    if (sort === "name") list = [...list].sort((a, b) => diseaseTitle(a).localeCompare(diseaseTitle(b)));
    return list;
  }, [diseases, filter, query, sort]);

  /** Preserved behaviour: load the synthetic care plan and open it in the Report Analyzer. */
  async function openCarePlan(d: DiseaseSummary) {
    setBusySlug(d.slug);
    try {
      const plan = await fetchCarePlan(d.slug);
      sessionStorage.setItem(
        "stunning_hub_pick",
        JSON.stringify({
          slug: d.slug,
          name: d.name,
          plan,
          hits: [{ slug: d.slug, name: d.name, score: 1, evidence: ["Loaded from disease hub"], evidenceSnippets: [] }]
        })
      );
      router.push("/report?from=hub");
    } catch {
      toast({ tone: "info", title: "Opening the analyzer instead", description: "The care plan didn’t load here — the analyzer will try again." });
      router.push(`/report?slug=${encodeURIComponent(d.slug)}`);
    } finally {
      setBusySlug(null);
    }
  }

  function changeFilter(f: Filter) {
    setFilter(f);
    const sp = new URLSearchParams(params?.toString() ?? "");
    if (f === "all") sp.delete("category");
    else sp.set("category", f);
    router.replace(`/hub${sp.toString() ? `?${sp}` : ""}`, { scroll: false });
  }

  return (
    <div className="ds-hub">
      <PageHeader
        eyebrow="Disease Hub"
        title="Explore AI models"
        description={`Browse and run detection models across ${diseases.length} diseases. Every model shows its input, how it is scored, example images and — where measured on a held-out set — its accuracy.`}
        aside={
          <>
            <Badge tone="ai" icon="zap" size="lg">
              Live registry · /api/diseases
            </Badge>
          </>
        }
      />

      <div className="ds-hub__metrics">
        <MetricCard
          value={diseases.length}
          label="Total diseases"
          caption={`${imaging.length} imaging · ${clinical.length} clinical · ${signal.length} signal`}
          icon="layout-grid"
        />
        <MetricCard value={realFormulas} label="Published formulas" caption="ADA · Framingham · CKD-EPI · NAFLD · ACC/AHA · CHA₂DS₂-VASc" icon="stethoscope" />
        <MetricCard value={trainedImaging} label="Served imaging models" caption={`of ${imaging.length} · passed the held-out evaluation gate`} icon="scan-line" tone="ai" />
        <MetricCard value="Daily" label="Care plan refresh" caption="Synthetic plans, date-seeded" icon="calendar-days" tone="warning" />
      </div>

      <div className="ds-hub__toolbar" role="search">
        <Segmented<Filter>
          label="Filter by category"
          value={filter}
          onChange={changeFilter}
          options={[
            { value: "all", label: "All", count: diseases.length },
            { value: "imaging", label: "Imaging", count: imaging.length, icon: "scan-line" },
            { value: "clinical", label: "Clinical", count: clinical.length, icon: "stethoscope" },
            { value: "signal", label: "Signal", count: signal.length, icon: "activity" }
          ]}
        />
        <div className="ds-hub__tools">
          <div className="ds-input-wrap ds-hub__search">
            <Icon name="search" size={16} />
            <input
              className="ds-input"
              type="search"
              placeholder="Search disease, modality or method…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search disease models"
            />
          </div>
          <label className="ds-visually-hidden" htmlFor="ds-hub-sort">
            Sort models
          </label>
          <select id="ds-hub-sort" className="ds-select ds-hub__sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="registry">Registry order</option>
            <option value="accuracy">Highest accuracy</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
      </div>

      <p className="ds-hub__count" aria-live="polite">
        Showing <b>{visible.length}</b> {filter === "all" ? "models" : `${CATEGORY_META[filter].label.toLowerCase()} models`}
        {query ? (
          <>
            {" "}
            matching “{query}”
          </>
        ) : null}
      </p>

      {visible.length === 0 ? (
        <EmptyState
          icon="search"
          title="No models match that search"
          description="Try a disease name (pneumonia), an organ (retina, kidney) or a modality (MRI, X-ray)."
          action={
            <Button variant="secondary" onClick={() => setQuery("")} iconLeft="x">
              Clear search
            </Button>
          }
        />
      ) : (
        <>
        <h2 className="ds-visually-hidden">Disease models</h2>
        <div className="ds-hub__grid ds-stagger" key={`${filter}-${sort}`}>
          {visible.map((d, i) => (
            <DiseaseCard
              key={d.slug}
              d={d}
              index={Math.min(i, 12)}
              samples={samples}
              reportCount={reportCount[d.slug] ?? 0}
              onCarePlan={(x) => void openCarePlan(x)}
              carePlanBusy={busySlug === d.slug}
            />
          ))}
        </div>
        </>
      )}

      <div className="ds-hub__notes">
        <div className="ds-callout ds-callout--info">
          <Icon name="scan-line" size={17} />
          <div>
            <strong>Imaging models.</strong> Image predictions come only from the TorchScript sidecar (
            <code className="ds-inline-code">IMAGING_ML_URL</code>), and only for models that pass the evaluation gate: measured on
            held-out images, not withdrawn, no shortcut leakage, and no test image that also sits in the training set. A model
            marked Withdrawn, Not served, Not evaluated or No model answers 503 instead of a guess and shows no accuracy. Retrain with{" "}
            <code className="ds-inline-code">npm run imaging:pipeline</code>. See{" "}
            <a className="ds-link" href="/about#credentials">
              About &amp; Sources
            </a>{" "}
            for setup.
          </div>
        </div>
        <div className="ds-callout ds-callout--sage">
          <Icon name="stethoscope" size={17} />
          <div>
            <strong>Clinical &amp; signal models</strong> use validated scoring formulas and hand-tuned rules — not trained on
            PHI. Open any detector for the full detection → resolution → solution pipeline.
          </div>
        </div>
      </div>
    </div>
  );
}
