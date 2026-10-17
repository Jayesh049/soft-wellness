"use client";

/**
 * Shared pieces for the My Health Journal views — marker card (with the
 * veg/non-veg food split and classical-text passages), decorative marks and
 * status helpers. Extracted from HealthJournalResults.tsx.
 */
import { createContext, useContext, useEffect, useState } from "react";
import { apiUrl } from "../../../lib/api-base";
import { nutritionForElement } from "../../../lib/nutrition-elements";
import { sourceLabel, isVegFood, isChildPatient, type FoodItem } from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis, ReportPatient } from "../../../lib/types";
import { CalmInlineLoader } from "../../ui/CalmLoader";

/**
 * Opens the whole-journal print view, every section one after another
 * (HealthJournalShell provides it). Outside the shell it prints the page.
 */
export const PrintAllContext = createContext<() => void>(() => {
  if (typeof window !== "undefined") window.print();
});

/** "Download Report": prints every journal section, not only the one open. */
export function DownloadReportButton() {
  const printAll = useContext(PrintAllContext);
  return (
    <button type="button" className="hj-download" onClick={printAll}>
      <i className="ti ti-download" aria-hidden />
      Download Report
    </button>
  );
}

export type NavId =
  | "overview"
  | "labs"
  | "bodymap"
  | "evidence"
  | "journal"
  | "nutrition"
  | "lifestyle"
  | "plan"
  | "reference"
  | "resources"
  | "trends"
  | "notes"
  | "reminders";

/**
 * "informational" markers have no reference range at all (Non-Motile Sperm,
 * Non-Progressive Motility). They are never an issue — counting them inflated
 * the organ's issue count and badged them "Out Of Range".
 */
export function isInformational(a: ElementOrganAnalysis): boolean {
  return a.status === "informational";
}

export function isAbnormal(a: ElementOrganAnalysis): boolean {
  if (isInformational(a)) return false;
  return (
    a.flag === "H" ||
    a.flag === "L" ||
    a.status === "low" ||
    a.status === "high" ||
    a.status === "abnormal"
  );
}

export function statusPhrase(a: ElementOrganAnalysis): string {
  if (isInformational(a)) return a.notJudged ? "Not judged" : "Reference only";
  if (a.flag === "H" || a.status === "high") return "High";
  if (a.flag === "L" || a.status === "low") return "Low";
  if (a.status === "abnormal") return "Out of range";
  return "Normal";
}

export function formatValue(a: ElementOrganAnalysis): string {
  if (a.measuredValue === undefined) return "—";
  const unit = a.measuredUnit ? ` ${a.measuredUnit}` : "";
  return `${a.measuredValue}${unit}`;
}

export function formatCardDate(ts: number | string): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  } catch {
    return "—";
  }
}

export function Sprig({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 120" fill="none" aria-hidden>
      <path d="M32 112 C32 80 28 58 32 28" stroke="#5B7052" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M32 88 C18 78 12 62 16 48" stroke="#5B7052" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M32 72 C46 64 52 50 48 36" stroke="#5B7052" strokeWidth="1.2" strokeLinecap="round" />
      <ellipse cx="14" cy="46" rx="9" ry="14" transform="rotate(-28 14 46)" fill="#8FA882" opacity="0.55" />
      <ellipse cx="50" cy="34" rx="8" ry="13" transform="rotate(24 50 34)" fill="#A8C09A" opacity="0.5" />
      <ellipse cx="28" cy="38" rx="7" ry="12" transform="rotate(-8 28 38)" fill="#6F8B66" opacity="0.45" />
      <ellipse cx="36" cy="24" rx="6" ry="10" transform="rotate(12 36 24)" fill="#9BB38E" opacity="0.5" />
    </svg>
  );
}

export function LeafMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 28 28" fill="none" aria-hidden>
      <path
        d="M14 24C14 24 6 18 6 11C6 7 9.5 4 14 4C18.5 4 22 7 22 11C22 18 14 24 14 24Z"
        fill="#5B7052"
        opacity="0.85"
      />
      <path d="M14 22V8" stroke="#FCFAF4" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export function FoodGrid({ items, limit }: { items: FoodItem[]; limit?: boolean }) {
  const list = items.slice(0, limit ? 3 : 9);
  if (list.length === 0) {
    return <p className="hj-foods-empty">No specific foods listed.</p>;
  }
  return (
    <div className={`hj-food-grid${limit ? " limit" : ""}`}>
      {list.map((f) => (
        <div className="hj-food" key={f.name} title={f.why}>
          <span className="hj-food-bubble" aria-hidden>
            {f.emoji}
          </span>
          <span className="hj-food-name">{f.name.split(/[/(]/)[0]!.trim()}</span>
        </div>
      ))}
    </div>
  );
}

export type ClassicalPassage = {
  sourceId: string;
  sourceTitle: string;
  url?: string;
  quote: string;
  score?: number;
  lineStart?: number;
  lineEnd?: number;
  localPath?: string;
};

/** "lines 1,234–1,260 · match 78%" provenance line for a passage. */
export function passageProvenance(p: ClassicalPassage): string {
  const parts: string[] = [];
  if (p.lineStart != null) {
    parts.push(
      p.lineEnd && p.lineEnd !== p.lineStart
        ? `lines ${p.lineStart.toLocaleString()}–${p.lineEnd.toLocaleString()}`
        : `line ${p.lineStart.toLocaleString()}`
    );
  }
  if (typeof p.score === "number") parts.push(`match ${Math.round(p.score * 100)}%`);
  return parts.join(" · ");
}

/* Population percentile — tiny cached fetch per marker+value. */
const pctCache = new Map<string, Promise<{ available: boolean; total: number; percentile?: number }>>();
export function fetchPercentile(elementKey: string, value: number) {
  const key = `${elementKey}:${value}`;
  if (!pctCache.has(key)) {
    pctCache.set(
      key,
      fetch(apiUrl(`/api/report/corpus/percentile?element=${encodeURIComponent(elementKey)}&value=${value}`))
        .then((r) => (r.ok ? r.json() : { available: false, total: 0 }))
        .catch(() => ({ available: false, total: 0 }))
    );
  }
  return pctCache.get(key)!;
}

export function PercentilePill({ elementKey, value }: { elementKey: string; value?: number }) {
  const [pct, setPct] = useState<{ percentile: number; total: number } | null>(null);
  useEffect(() => {
    if (value == null || !Number.isFinite(value)) return;
    let cancelled = false;
    void fetchPercentile(elementKey, value).then((d) => {
      if (!cancelled && d.available && typeof d.percentile === "number") {
        setPct({ percentile: d.percentile, total: d.total });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [elementKey, value]);
  if (!pct) return null;
  return (
    <span
      className="hj-pct-pill"
      title={`${pct.total.toLocaleString()} real de-identified lab reports (NidaanKosha corpus)`}
    >
      📊 higher than {pct.percentile}% of {pct.total.toLocaleString()} reports
    </span>
  );
}

/**
 * Collapsible "From the classical texts" strip. Fetches on first open only —
 * best-effort: if the corpus is not trained or the API is down it shows a
 * gentle empty line, never an error.
 */
export function ClassicalTexts({ a, foods }: { a: ElementOrganAnalysis; foods: FoodItem[] }) {
  const [passages, setPassages] = useState<ClassicalPassage[] | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    if (passages !== null || loading) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (a.organSlug) params.set("organ", a.organSlug);
      if (a.elementName) params.set("element", a.elementName);
      const names = foods.slice(0, 6).map((f) => f.name.split(/[/(]/)[0]!.trim()).join(",");
      if (names) params.set("foods", names);
      const res = await fetch(apiUrl(`/api/nutrition/sources?${params.toString()}`));
      const data = res.ok ? ((await res.json()) as { passages?: ClassicalPassage[] }) : null;
      setPassages(data?.passages ?? []);
    } catch {
      setPassages([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <details className="hj-classical" onToggle={(e) => (e.target as HTMLDetailsElement).open && void load()}>
      <summary>
        <span aria-hidden>🕉</span> From the classical texts
      </summary>
      {loading ? (
        <p className="hj-classical-empty">
          <CalmInlineLoader label="Searching the shastras…" />
        </p>
      ) : null}
      {passages && passages.length === 0 && !loading ? (
        <p className="hj-classical-empty">
          No indexed passages yet — the Sanskrit corpus is still being trained.
        </p>
      ) : null}
      {(passages ?? []).map((p, i) => (
        <blockquote className="hj-passage" key={`${p.sourceId}-${i}`} title={p.localPath ? `Cross-check: ${p.localPath}` : undefined}>
          <p>“{p.quote}”</p>
          <cite>
            — {p.sourceTitle}
            {passageProvenance(p) ? <span className="hj-passage-prov"> · {passageProvenance(p)}</span> : null}
            {p.url ? (
              <>
                {" "}
                <a href={p.url.replace(/\/download\/([^/]+).*$/, "/details/$1")} target="_blank" rel="noopener noreferrer">
                  archive ↗
                </a>
              </>
            ) : null}
          </cite>
        </blockquote>
      ))}
    </details>
  );
}

export function MarkerCard({
  a,
  analyzedAt,
  checked,
  onToggle,
  vegOnly,
  patient
}: {
  a: ElementOrganAnalysis;
  analyzedAt: number;
  checked: Set<string>;
  onToggle: (key: string) => void;
  vegOnly: boolean;
  /** The report's patient: foods follow the age, and a child gets no adult percentile. */
  patient?: ReportPatient | null;
}) {
  const abnormal = isAbnormal(a);
  const phrase = statusPhrase(a);
  const fix = nutritionForElement(a.elementKey, a.status, patient);
  const actions = (a.howToFix?.length
    ? a.howToFix
    : fix?.note
      ? [fix.note]
      : [
          "Keep gentle daily movement",
          "Choose whole foods that support this marker",
          "Discuss this result with your clinician"
        ]
  ).slice(0, 4);

  const helpFoods = fix?.eat ?? [];
  const vegFoods = helpFoods.filter(isVegFood);
  const nonvegFoods = helpFoods.filter((f) => !isVegFood(f));
  const limitFoods = fix?.goEasy ?? [];
  const citeTitles = [
    ...(a.citations ?? []).map((c) => c.sourceTitle).filter(Boolean),
    ...(fix?.sources ?? []).map(sourceLabel)
  ];
  const uniqueCites = [...new Set(citeTitles)].slice(0, 4);

  return (
    <article className={`hj-card${abnormal ? " needs" : " ok"}`}>
      <header className="hj-card-head">
        <time className="hj-card-date" dateTime={new Date(analyzedAt).toISOString()}>
          <i className="ti ti-calendar" aria-hidden />
          {formatCardDate(analyzedAt)}
        </time>
        <span className={`hj-stamp${abnormal ? "" : " normal"}`}>
          {abnormal ? "NEEDS CARE" : "NORMAL"}
        </span>
      </header>

      <h3 className="hj-card-title">{a.elementName}</h3>
      <p className={`hj-result-line${abnormal ? " alert" : ""}`}>
        Your result:{" "}
        <strong>
          {formatValue(a)} ({phrase}
          {a.band && a.band.toLowerCase() !== phrase.toLowerCase() ? ` · ${a.band}` : ""})
        </strong>
      </p>
      {a.referenceText ? (
        <p className="hj-range-line">
          Correct range: {a.referenceText}
          {a.rangeSource ? (
            <span className="hj-range-src">
              {" "}· source:{" "}
              {a.rangeSource.url ? (
                <a href={a.rangeSource.url} target="_blank" rel="noopener noreferrer">
                  {a.rangeSource.org} ↗
                </a>
              ) : (
                a.rangeSource.org
              )}
              {a.rangeSource.guideline ? ` (${a.rangeSource.guideline})` : ""}
            </span>
          ) : null}
        </p>
      ) : null}
      {a.printedRange && a.printedRange !== "—" ? (
        <p className="hj-range-printed">Your lab printed: {a.printedRange}</p>
      ) : null}
      {a.measuredValue != null && !isChildPatient(patient) ? (
        <PercentilePill elementKey={a.elementKey} value={a.measuredValue} />
      ) : null}

      <p className="hj-explain">
        {a.whatItMeans ||
          fix?.why ||
          "This marker was read from your report. Review it with a clinician for personal advice."}
      </p>

      <div className="hj-actions-row">
        <div className="hj-actions">
          <h4>Actions to support this</h4>
          <ul>
            {actions.map((step, i) => {
              const key = `${a.elementKey}:${i}`;
              const on = checked.has(key);
              return (
                <li key={key}>
                  <button
                    type="button"
                    className={`hj-check${on ? " on" : ""}`}
                    onClick={() => onToggle(key)}
                    aria-pressed={on}
                  >
                    <span className="hj-box" aria-hidden>
                      {on ? "✓" : ""}
                    </span>
                    <span>{step}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <Sprig className="hj-card-sprig" />
      </div>

      <div className={`hj-foods${vegOnly || nonvegFoods.length === 0 ? "" : " three"}`}>
        <div className="hj-foods-col help">
          <h4>
            <span aria-hidden>🌱</span> Vegetarian — eat to heal
          </h4>
          <FoodGrid items={vegFoods} />
        </div>
        {!vegOnly && nonvegFoods.length > 0 ? (
          <>
            <div className="hj-foods-divider" aria-hidden />
            <div className="hj-foods-col help">
              <h4>
                <span aria-hidden>🍗</span> Non-veg options
              </h4>
              <FoodGrid items={nonvegFoods} limit />
            </div>
          </>
        ) : null}
        <div className="hj-foods-divider" aria-hidden />
        <div className="hj-foods-col limit">
          <h4>Foods to limit</h4>
          <FoodGrid items={limitFoods} limit />
        </div>
      </div>

      {helpFoods.length > 0 ? <ClassicalTexts a={a} foods={vegOnly ? vegFoods : helpFoods} /> : null}

      {uniqueCites.length > 0 ? (
        <footer className="hj-sources">
          <strong>Sources</strong>
          <ol>
            {uniqueCites.map((c, i) => (
              <li key={c}>
                <sup>{i + 1}</sup> {c}
              </li>
            ))}
          </ol>
        </footer>
      ) : null}
    </article>
  );
}
