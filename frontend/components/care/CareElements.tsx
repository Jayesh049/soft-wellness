"use client";

/**
 * Care · Test details: every lab value read from the report with its status,
 * range and plain-language meaning; open one for "what it means / what may
 * help / sources". Driven by the report's medicalAnalysis (or organReport
 * elements) + the curated per-element nutrition KB.
 */
import { useEffect, useMemo, useState } from "react";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { nutritionForElement } from "../../lib/nutrition-elements";
import { sourceLabel } from "../../lib/nutrition-kb";
import type { OrganReport, ElementOrganAnalysis, ElementStatus, ReportPatient } from "../../lib/types";
import { PageHeader } from "../ds/PageHeader";
import { Button } from "../ds/Button";
import { EmptyState, Skeleton } from "../ds/States";
import { Icon, type IconName } from "../ds/icons";
import { plainDashes } from "./plain-dashes";
import { plainRange } from "../report/journal/plain-copy";

/** hi / lo / out: needs attention. ok: in range. ref: shown for reference, not judged against a range. */
type Flag = "hi" | "lo" | "out" | "ok" | "ref";
const FLAG_META: Record<Flag, { label: string; color: string; soft: string; icon: IconName }> = {
  hi: { label: "High", color: "var(--ds-danger-ink)", soft: "var(--ds-danger-soft)", icon: "circle-alert" },
  lo: { label: "Low", color: "var(--ds-warning-ink)", soft: "var(--ds-warning-soft)", icon: "circle-alert" },
  out: { label: "Out of range", color: "var(--ds-danger-ink)", soft: "var(--ds-danger-soft)", icon: "circle-alert" },
  ok: { label: "In range", color: "var(--ds-success-ink)", soft: "var(--ds-success-soft)", icon: "check" },
  ref: { label: "Reference only", color: "var(--ds-text-2)", soft: "var(--ds-surface-sunken)", icon: "info" }
};
function toFlag(s: ElementOrganAnalysis["status"] | ElementStatus): Flag {
  if (s === "high") return "hi";
  if (s === "low") return "lo";
  if (s === "abnormal") return "out";
  if (s === "informational" || s === "not-found") return "ref";
  return "ok";
}
const needsAttention = (f: Flag) => f === "hi" || f === "lo" || f === "out";

type Row = {
  id: string;
  name: string;
  panel: string;
  value: string;
  unit: string;
  ref: string;
  /** The journal's words for the range: the one printed on the report, or the standard one. */
  refLabel: "Your lab's range" | "Standard range";
  flag: Flag;
  /** Why a value was not judged (a child's value with no printed range). */
  notJudged?: string;
  status: "low" | "normal" | "high" | "abnormal" | "informational";
  why: string;
  fix: string;
  src: string[];
};

function rowsFromSession(report: OrganReport, analysis?: ElementOrganAnalysis[]): Row[] {
  // Foods follow the report's patient (milk only under 6 months; no honey, nuts, tea for young children).
  const patient: ReportPatient | null = report.patient ?? null;
  const fix = (key: string, status: Row["status"], fallback: string) => {
    const n = nutritionForElement(key, status, patient);
    if (!n) return fallback;
    const foods = n.eat.slice(0, 4).map((f) => f.name).join(", ");
    return `${n.why}${foods ? ` Try: ${foods}.` : ""}`;
  };
  const srcOf = (key: string, status: Row["status"]) =>
    (nutritionForElement(key, status, patient)?.sources ?? []).map(sourceLabel);

  if (analysis && analysis.length) {
    return analysis.map((a) => {
      const status = a.status;
      return {
        id: a.elementKey,
        name: a.elementName,
        panel: a.organName,
        value: a.measuredValue != null ? String(a.measuredValue) : "—",
        unit: a.measuredUnit ?? "",
        ref: a.referenceText ?? "—",
        refLabel: a.referenceText && a.referenceText === a.printedRange ? "Your lab's range" : "Standard range",
        flag: toFlag(status),
        notJudged: a.notJudged,
        status,
        why: a.whatItMeans,
        // Each step reads as its own sentence (the steps come without closing stops).
        fix: a.howToFix.length ? a.howToFix.map((s) => s.trim()).filter(Boolean).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(" ") : fix(a.elementKey, status, ""),
        src: srcOf(a.elementKey, status)
      };
    });
  }
  // fallback: organReport elements with a measured value
  const out: Row[] = [];
  for (const o of report.organs) {
    for (const e of o.elements) {
      if (e.measuredValue === undefined) continue;
      out.push({
        id: `${o.organSlug}-${e.key}`,
        name: e.name,
        panel: o.organName,
        value: String(e.measuredValue),
        unit: e.measuredUnit ?? e.unit,
        ref: e.normalText,
        refLabel: "Standard range",
        flag: toFlag(e.status),
        notJudged: e.status === "not-found" ? "no range to compare with" : undefined,
        status: e.status === "not-found" ? "normal" : e.status,
        why: e.whyNormalMatters,
        fix: fix(e.key, e.status === "not-found" ? "normal" : e.status, e.fixes.join(" ")),
        src: srcOf(e.key, e.status === "not-found" ? "normal" : e.status)
      });
    }
  }
  return out;
}

function ElCard({ r, open, onToggle }: { r: Row; open: boolean; onToggle: () => void }) {
  const f = FLAG_META[r.flag];
  const label = r.flag === "ref" && r.notJudged ? "Not judged" : f.label;
  const bodyId = `el-body-${r.id}`;
  return (
    <div className={`el-card${needsAttention(r.flag) ? " flagged" : ""}${open ? " open" : ""}`}>
      <button type="button" className="el-top" onClick={onToggle} aria-expanded={open} aria-controls={bodyId}>
        <div className="el-flag" style={{ background: f.soft, color: f.color }}>
          <Icon name={f.icon} size={16} />
          <b>{label}</b>
        </div>
        <div className="el-name"><b>{plainDashes(r.name)}</b><span>{plainDashes(r.panel)}</span></div>
        <div className="el-vals">
          <div className="val" style={{ color: f.color }}>{r.value} <span className="unit">{r.unit}</span></div>
          <div className="ref">{r.ref === "—" ? "No range on the report" : `${r.refLabel}: ${plainRange(r.ref)}`}</div>
        </div>
        <span className="el-chev" aria-hidden>
          <Icon name="chevron-right" size={16} />
        </span>
      </button>
      <div className="el-body" id={bodyId}>
        <div className="el-clip">
          <div className="el-inner">
            <div className="el-row">
              <span className="ic" aria-hidden><Icon name="info" size={15} /></span>
              <div className="tx"><b>What it means</b><span>{plainDashes(r.why)}</span></div>
            </div>
            {r.fix && (
              <div className="el-row">
                <span className="ic" aria-hidden><Icon name={r.flag === "ok" ? "circle-check" : "sprout"} size={15} /></span>
                <div className="tx">
                  <b>{r.flag === "hi" ? "How to lower it" : r.flag === "lo" ? "How to raise it" : r.flag === "ok" ? "Keep it here" : "What may help"}</b>
                  <span>{plainDashes(r.fix)}</span>
                </div>
              </div>
            )}
            {r.src.length > 0 && (
              <div className="aa-srcs">
                <span className="lbl">Sources</span>
                {r.src.map((s) => <span key={s} className="aa-chip src">{plainDashes(s)}</span>)}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function CareHeader({ total, attention }: { total?: number; attention?: number }) {
  return (
    <>
      <a className="cp-back" href="/report">
        <Icon name="arrow-left" size={15} /> Report Analyzer
      </a>
      <PageHeader
        eyebrow="Care"
        title="Test details"
        description="Each test result from your report with its value, range and status. Open one to see what it means and what may help."
        aside={
          total ? (
            <span className="care-count">
              {total === 1 ? "1 result" : `${total} results`}
              {attention ? `, ${attention} ${attention === 1 ? "needs" : "need"} attention` : ""}
            </span>
          ) : undefined
        }
      />
    </>
  );
}

export function CareElements() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ready, setReady] = useState(false);
  const [filter, setFilter] = useState<"all" | "flagged" | "normal">("all");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const s = loadReportOrganSession();
    if (s?.organReport?.organs?.length) {
      const r = rowsFromSession(s.organReport, s.medicalAnalysis);
      setRows(r);
      const firstFlagged = r.find((x) => needsAttention(x.flag));
      setOpen((firstFlagged ?? r[0])?.id ?? null);
    }
    setReady(true);
  }, []);

  const counts = useMemo(() => {
    const all = rows ?? [];
    return { all: all.length, flagged: all.filter((e) => needsAttention(e.flag)).length, normal: all.filter((e) => e.flag === "ok").length };
  }, [rows]);

  if (!ready)
    return (
      <div className="aa-wrap care-page ds-stack" aria-label="Loading your test details">
        <Skeleton h={40} w="40%" />
        <Skeleton h={320} r={18} />
      </div>
    );

  if (!rows || rows.length === 0) {
    return (
      <div className="aa-wrap care-page">
        <CareHeader />
        <EmptyState
          icon="test-tubes"
          title="No test results yet"
          description="Analyze a lab report first. Every result read from it is explained here."
          action={
            <Button variant="primary" href="/report" iconRight="arrow-right">
              Open Report Analyzer
            </Button>
          }
        />
      </div>
    );
  }

  const list = rows.filter((e) => (filter === "all" ? true : filter === "flagged" ? needsAttention(e.flag) : e.flag === "ok"));

  return (
    <div className="aa-wrap care-page">
      <CareHeader total={counts.all} attention={counts.flagged} />
      <div className="el-filter" role="group" aria-label="Show results">
        <button type="button" className={`el-fl${filter === "all" ? " on" : ""}`} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All ({counts.all})</button>
        <button type="button" className={`el-fl${filter === "flagged" ? " on" : ""}`} aria-pressed={filter === "flagged"} onClick={() => setFilter("flagged")}>Needs attention ({counts.flagged})</button>
        <button type="button" className={`el-fl${filter === "normal" ? " on" : ""}`} aria-pressed={filter === "normal"} onClick={() => setFilter("normal")}>In range ({counts.normal})</button>
      </div>
      <div className="el-list">
        {list.map((r) => <ElCard key={r.id} r={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} />)}
      </div>
      <p className="aa-disc">Ranges differ between labs and people. Talk through your results with your doctor.</p>
    </div>
  );
}
