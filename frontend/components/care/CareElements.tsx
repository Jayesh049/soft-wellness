"use client";

/**
 * Care · Element Details — every parsed lab value with its flag, reference and
 * plain-language meaning; tap to expand "what it means / how to fix it / sources".
 * Driven by the report's medicalAnalysis (or organReport elements) + the curated
 * per-element nutrition KB.
 */
import { useEffect, useMemo, useState } from "react";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { nutritionForElement } from "../../lib/nutrition-elements";
import { sourceLabel } from "../../lib/nutrition-kb";
import type { OrganReport, ElementOrganAnalysis, ElementStatus, ReportPatient } from "../../lib/types";
import { LeafLoader } from "../ui/LeafLoader";

type Flag = "hi" | "lo" | "ok";
const FLAG_META: Record<Flag, { label: string; color: string; soft: string; v: string }> = {
  hi: { label: "High", color: "var(--risk-high)", soft: "color-mix(in srgb, var(--risk-high) 12%, transparent)", v: "▲" },
  lo: { label: "Low", color: "var(--risk-med)", soft: "color-mix(in srgb, var(--risk-med) 12%, transparent)", v: "▼" },
  ok: { label: "Normal", color: "var(--risk-low)", soft: "color-mix(in srgb, var(--risk-low) 12%, transparent)", v: "✓" }
};
function toFlag(s: ElementOrganAnalysis["status"] | ElementStatus): Flag {
  if (s === "high" || s === "abnormal") return "hi";
  if (s === "low") return "lo";
  return "ok";
}

type Row = {
  id: string;
  name: string;
  panel: string;
  value: string;
  unit: string;
  ref: string;
  flag: Flag;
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
        flag: toFlag(status),
        status,
        why: a.whatItMeans,
        fix: a.howToFix.length ? a.howToFix.join(" ") : fix(a.elementKey, status, ""),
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
        flag: toFlag(e.status),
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
  return (
    <div className={`el-card${r.flag !== "ok" ? " flagged" : ""}${open ? " open" : ""}`}>
      <button type="button" className="el-top" onClick={onToggle} aria-expanded={open}>
        <div className="el-flag" style={{ background: f.soft, color: f.color }}>
          <b>{f.label}</b><span className="v">{f.v}</span>
        </div>
        <div className="el-name"><b>{r.name}</b><span>{r.panel}</span></div>
        <div className="el-vals">
          <div className="val" style={{ color: f.color }}>{r.value} <span style={{ fontSize: 12, color: "var(--txt3)" }}>{r.unit}</span></div>
          <div className="ref">ref {r.ref}</div>
        </div>
        <span className="el-chev">▸</span>
      </button>
      <div className="el-body">
        <div className="el-inner">
          <div className="el-row">
            <span className="ic">❓</span>
            <div className="tx"><b>What it means</b><span>{r.why}</span></div>
          </div>
          {r.fix && (
            <div className="el-row">
              <span className="ic">{r.flag === "ok" ? "✅" : "🛠️"}</span>
              <div className="tx">
                <b>{r.flag === "hi" ? "How to lower it" : r.flag === "lo" ? "How to raise it" : "Keep it here"}</b>
                <span>{r.fix}</span>
              </div>
            </div>
          )}
          {r.src.length > 0 && (
            <div className="aa-srcs">
              <span className="lbl">Sources</span>
              {r.src.map((s) => <span key={s} className="aa-chip src">{s}</span>)}
            </div>
          )}
        </div>
      </div>
    </div>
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
      const firstFlagged = r.find((x) => x.flag !== "ok");
      setOpen((firstFlagged ?? r[0])?.id ?? null);
    }
    setReady(true);
  }, []);

  const counts = useMemo(() => {
    const all = rows ?? [];
    return { all: all.length, flagged: all.filter((e) => e.flag !== "ok").length, normal: all.filter((e) => e.flag === "ok").length };
  }, [rows]);

  if (!ready)
    return (
      <div className="aa-wrap">
        <LeafLoader overlay label="Loading…" sub="Care plan" />
      </div>
    );

  if (!rows || rows.length === 0) {
    return (
      <div className="care-empty">
        <div className="care-empty-card">
          <div className="care-empty-emoji">🔬</div>
          <h2>No elements yet</h2>
          <p>Analyze a lab report first — every parsed value will be explained here.</p>
          <a className="aa-btn aa-btn-pri" href="/report">Open Report Analyzer →</a>
        </div>
      </div>
    );
  }

  const list = rows.filter((e) => (filter === "all" ? true : filter === "flagged" ? e.flag !== "ok" : e.flag === "ok"));

  return (
    <div className="aa-scroll">
      <div className="aa-wrap">
        <a className="cp-back" href="/report">← Back to report</a>
        <div className="aa-pagehead">
          <div>
            <h2>Element Details 🔬</h2>
            <p className="sub">Each parsed lab element with its value, reference range and flag — tap any to learn what it means, why it&apos;s high or low, and exactly how to improve it.</p>
          </div>
          <div className="aa-tags">
            <span className="aa-pill">🔬 {counts.all} parsed</span>
            <span className="aa-pill amber">📋 {counts.flagged} need attention</span>
          </div>
        </div>
        <div className="el-filter">
          <button className={`el-fl${filter === "all" ? " on" : ""}`} onClick={() => setFilter("all")}>All ({counts.all})</button>
          <button className={`el-fl${filter === "flagged" ? " on" : ""}`} onClick={() => setFilter("flagged")}>Needs attention ({counts.flagged})</button>
          <button className={`el-fl${filter === "normal" ? " on" : ""}`} onClick={() => setFilter("normal")}>Normal ({counts.normal})</button>
        </div>
        <div className="el-list">
          {list.map((r) => <ElCard key={r.id} r={r} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} />)}
        </div>
        <p className="aa-disc">Reference ranges vary by lab and individual — always interpret results with your doctor.</p>
      </div>
    </div>
  );
}
