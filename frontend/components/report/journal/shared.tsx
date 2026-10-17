"use client";

/**
 * Shared pieces for the My Health Journal views — marker card (with the
 * veg/non-veg food split and classical-text passages), decorative marks and
 * status helpers. Extracted from HealthJournalResults.tsx.
 */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode
} from "react";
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

/** What "Download Report" really does, shown next to it. */
export const DOWNLOAD_HINT = "Opens print, where you can save it as a PDF.";

/**
 * "Download Report": prints every journal section, not only the one open.
 * `describedBy` points at the visible hint (JournalHeader renders it).
 */
export function DownloadReportButton({ describedBy }: { describedBy?: string } = {}) {
  const printAll = useContext(PrintAllContext);
  return (
    <button type="button" className="hj-download" onClick={printAll} aria-describedby={describedBy}>
      <i className="ti ti-download" aria-hidden />
      Download Report
    </button>
  );
}

/* ---------------------------------------------------------------------------
   Journal primitives: one header, card, badge, segmented control, button set,
   empty and error states and one date formatter for every section.
   Styles: the "Shared journal primitives" block in styles/health-journal.css.
   ------------------------------------------------------------------------- */

/**
 * One date format for the whole journal ("Oct 17, 2026", in the reader's own
 * locale), with the time when `time` is set ("Oct 17, 2026, 3:40 PM").
 * An unreadable date shows the journal's empty-value placeholder.
 */
export function formatJournalDate(ts: number | string | Date, opts: { time?: boolean } = {}): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return d.toLocaleString(
      undefined,
      opts.time
        ? { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }
        : { month: "short", day: "numeric", year: "numeric" }
    );
  } catch {
    return "—";
  }
}

/** ISO string for a `<time dateTime>`; empty when the date cannot be read. */
function isoOrEmpty(ts: number | string | Date): string {
  const d = ts instanceof Date ? ts : new Date(ts);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/**
 * The page header every section uses: leaf and title on one baseline, the
 * subtitle on the same left edge, and an actions column with "Download Report",
 * what it does, and the date the report was analyzed.
 */
export function JournalHeader({
  title,
  subtitle,
  kicker,
  actions,
  analyzedAt,
  download = true,
  leaf = true,
  titleId,
  className,
  children
}: {
  /** The section's name, one h1 per page. */
  title: ReactNode;
  /** One or two plain sentences on what the page is for. */
  subtitle?: ReactNode;
  /** A short line above the title (for example "Male body"). */
  kicker?: ReactNode;
  /** Extra controls placed before "Download Report" (for example the veg toggle). */
  actions?: ReactNode;
  /** When the report was analyzed; shows "Analyzed {date}". */
  analyzedAt?: number;
  /** Show "Download Report" and its hint (default true). */
  download?: boolean;
  /** Show the leaf before the title (default true). */
  leaf?: boolean;
  /** Optional id for the h1 (for aria-labelledby). */
  titleId?: string;
  className?: string;
  /** Anything that belongs under the subtitle (chips, a filter row). */
  children?: ReactNode;
}) {
  const hintId = useId();
  const hasActions = download || actions != null || analyzedAt != null;
  return (
    <header className={`hj-top hj-jheader${className ? ` ${className}` : ""}`}>
      <div className="hj-jheader-text">
        {kicker ? <p className="hj-jheader-kicker">{kicker}</p> : null}
        <h1 className="hj-jheader-title" id={titleId}>
          {leaf ? <LeafMark className="hj-title-leaf" /> : null}
          <span>{title}</span>
        </h1>
        {subtitle ? <p className="hj-sub">{subtitle}</p> : null}
        {children}
      </div>
      {hasActions ? (
        <div className="hj-top-actions">
          {actions != null || download ? (
            <div className="hj-top-actions-row">
              {actions}
              {download ? <DownloadReportButton describedBy={hintId} /> : null}
            </div>
          ) : null}
          {download ? (
            <p className="hj-print-hint" id={hintId}>
              {DOWNLOAD_HINT}
            </p>
          ) : null}
          {analyzedAt != null ? (
            <p className="hj-updated">
              Analyzed <time dateTime={isoOrEmpty(analyzedAt)}>{formatJournalDate(analyzedAt)}</time>
            </p>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}

/**
 * A journal card. `interactive` adds the gentle hover lift (use it when the
 * whole card opens something); `reveal` fades it up as it scrolls into view.
 */
export function JournalCard({
  as: Tag = "div",
  title,
  titleAs: TitleTag = "h3",
  tone = "default",
  padding = "md",
  interactive = false,
  reveal = false,
  className,
  children,
  ...rest
}: {
  as?: "div" | "article" | "section" | "li";
  title?: ReactNode;
  titleAs?: "h2" | "h3" | "h4";
  tone?: "default" | "attention" | "good";
  padding?: "md" | "compact" | "flush";
  interactive?: boolean;
  reveal?: boolean;
  className?: string;
  children?: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "title">) {
  const classes = [
    "hj-jcard",
    tone !== "default" ? `hj-jcard--${tone}` : "",
    padding !== "md" ? `hj-jcard--${padding}` : "",
    interactive ? "hj-lift" : "",
    reveal ? "hj-reveal" : "",
    className ?? ""
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Tag className={classes} {...rest}>
      {title ? <TitleTag className="hj-jcard-title">{title}</TitleTag> : null}
      {children}
    </Tag>
  );
}

export type JournalTone = "good" | "warn" | "crit" | "info" | "neutral";

/**
 * A status badge: the words carry the meaning, the colour repeats it.
 * `icon` is a Tabler class such as "ti-alert-triangle".
 */
export function JournalBadge({
  tone = "neutral",
  icon,
  className,
  children
}: {
  tone?: JournalTone;
  icon?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={`hj-jbadge${tone !== "neutral" ? ` hj-jbadge--${tone}` : ""}${className ? ` ${className}` : ""}`}>
      {icon ? <i className={`ti ${icon}`} aria-hidden /> : null}
      {children}
    </span>
  );
}

/**
 * The badge tone for a result: in range is good, high, low and out of range
 * need attention, and a test with no range to judge it by is neutral.
 */
export function statusTone(a: ElementOrganAnalysis): JournalTone {
  if (isInformational(a)) return "neutral";
  return isAbnormal(a) ? "crit" : "good";
}

/**
 * A segmented control: a row of buttons with aria-pressed, one pressed at a
 * time. Buttons keep role "button", so tests and screen readers find each
 * option by its label.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className
}: {
  options: ReadonlyArray<{ value: T; label: ReactNode; icon?: string; count?: number }>;
  value: T;
  onChange: (value: T) => void;
  /** Names the group for screen readers. */
  label: string;
  className?: string;
}) {
  return (
    <div className={`hj-seg${className ? ` ${className}` : ""}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="hj-seg-btn"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.icon ? <i className={`ti ${o.icon}`} aria-hidden /> : null}
          {o.label}
          {o.count != null ? <span className="hj-seg-count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export type JournalButtonVariant = "primary" | "outline" | "ghost" | "link";

/** The button classes, for a Next `<Link>` that should look like a button. */
export function journalButtonClass(variant: JournalButtonVariant = "primary", size: "md" | "sm" = "md"): string {
  return `hj-jbtn hj-jbtn--${variant}${size === "sm" ? " hj-jbtn--sm" : ""}`;
}

/** A journal button. Use it for actions; use a Link with journalButtonClass for navigation. */
export function JournalButton({
  variant = "primary",
  size = "md",
  icon,
  iconAfter,
  className,
  type = "button",
  children,
  ...rest
}: {
  variant?: JournalButtonVariant;
  size?: "md" | "sm";
  /** Tabler class shown before the label, for example "ti-plus". */
  icon?: string;
  /** Tabler class shown after the label, for example "ti-arrow-right". */
  iconAfter?: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={`${journalButtonClass(variant, size)}${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {icon ? <i className={`ti ${icon}`} aria-hidden /> : null}
      {children}
      {iconAfter ? <i className={`ti ${iconAfter}`} aria-hidden /> : null}
    </button>
  );
}

/** Nothing to show yet: a calm line, and an action when there is a next step. */
export function JournalEmptyState({
  title,
  icon = "ti-leaf",
  action,
  className,
  children
}: {
  title: ReactNode;
  /** Tabler class for the round icon. */
  icon?: string;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`hj-state${className ? ` ${className}` : ""}`}>
      <span className="hj-state-icon" aria-hidden>
        <i className={`ti ${icon}`} />
      </span>
      <p className="hj-state-title">{title}</p>
      {children ? <div className="hj-state-body">{children}</div> : null}
      {action ? <div className="hj-state-actions">{action}</div> : null}
    </div>
  );
}

/**
 * Something did not load: a plain message and, when it can help, a retry.
 * Never shows technical detail (status codes, server names, commands).
 */
export function JournalErrorState({
  title = "This part did not load",
  message = "Check your connection and try again.",
  onRetry,
  retryLabel = "Try again",
  className
}: {
  title?: ReactNode;
  message?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div className={`hj-state hj-state--error${className ? ` ${className}` : ""}`} role="alert">
      <span className="hj-state-icon" aria-hidden>
        <i className="ti ti-cloud-off" />
      </span>
      <p className="hj-state-title">{title}</p>
      {message ? <div className="hj-state-body">{message}</div> : null}
      {onRetry ? (
        <div className="hj-state-actions">
          <JournalButton variant="outline" size="sm" icon="ti-refresh" onClick={onRetry}>
            {retryLabel}
          </JournalButton>
        </div>
      ) : null}
    </div>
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
  return "In range";
}

export function formatValue(a: ElementOrganAnalysis): string {
  if (a.measuredValue === undefined) return "—";
  const unit = a.measuredUnit ? ` ${a.measuredUnit}` : "";
  return `${a.measuredValue}${unit}`;
}

/** Kept for the views that already call it: the journal's one date format. */
export function formatCardDate(ts: number | string): string {
  return formatJournalDate(ts);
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

/** "lines 1,234 to 1,260 · match 78%" provenance line for a passage. */
export function passageProvenance(p: ClassicalPassage): string {
  const parts: string[] = [];
  if (p.lineStart != null) {
    parts.push(
      p.lineEnd && p.lineEnd !== p.lineStart
        ? `lines ${p.lineStart.toLocaleString()} to ${p.lineEnd.toLocaleString()}`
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
      title={`Compared with ${pct.total.toLocaleString()} de-identified lab reports`}
    >
      <i className="ti ti-chart-bar" aria-hidden /> Higher than {pct.percentile}% of {pct.total.toLocaleString()} reports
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
