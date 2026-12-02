"use client";

/**
 * Lab results: one card per test, and a dialog with the details of the
 * selected test (focus moves into it and returns to the card on close).
 */
import { useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { nutritionForElement, type ResolvedElementFix } from "../../../lib/nutrition-elements";
import { isChildPatient, patientAgeText } from "../../../lib/nutrition-kb";
import { nutritionContextFor, splitHowToFix, type NutritionContext } from "../../../lib/nutrition-context";
import type { ElementOrganAnalysis, LabCatalogRow, ReportPatient } from "../../../lib/types";
import { HelpChip, resultSteps, systemNameOf } from "../ElementFoods";
import { useModalA11y } from "../../../lib/use-modal-a11y";
import { noDashes, plainRange } from "./plain-copy";
import { findingText } from "./nutrition-view-model";
import {
  JournalBadge,
  JournalEmptyState,
  SegmentedControl,
  formatValue,
  isAbnormal,
  isInformational,
  statusPhrase,
  statusTone
} from "./shared";

type TabId = "needs" | "normal" | "all";

function parseRange(text?: string): { low?: number; high?: number; kind: "between" | "atLeast" | "atMost" } | null {
  if (!text) return null;
  let cleaned = text.replace(/,/g, "").trim();
  cleaned = cleaned.replace(/^-?\d+(?:\.\d+)?\s*[a-zµ/%²³^\d.]*\s*(?=(?:<=|≥|>=|≤|<|>))/i, "").trim();
  // "70 to under 100" is a range whose upper limit is not itself in range (fasting glucose).
  const between = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to(?:\s+under)?)\s*(-?\d+(?:\.\d+)?)/i);
  if (between) {
    const low = Number(between[1]);
    const high = Number(between[2]);
    if (Number.isFinite(low) && Number.isFinite(high) && high > low) return { low, high, kind: "between" };
  }
  const atLeast = cleaned.match(/(?:≥|>=|>|at\s*least|min\.?)\s*(-?\d+(?:\.\d+)?)/i);
  if (atLeast && Number.isFinite(Number(atLeast[1]))) return { low: Number(atLeast[1]), kind: "atLeast" };
  const atMost = cleaned.match(/(?:≤|<=|at\s*most|max\.?|up\s*to|<)\s*(-?\d+(?:\.\d+)?)/i);
  if (atMost && Number.isFinite(Number(atMost[1]))) return { high: Number(atMost[1]), kind: "atMost" };
  return null;
}

/**
 * The range to show next to a value. For a child the lab's printed range comes
 * first: it is set for the child's age and is the one the verdict used, where
 * the standard range is an adult one.
 */
function rangeText(a: ElementOrganAnalysis, child = false): string | undefined {
  // A dash ("\u2014") is the analyzer's "no printed range" placeholder.
  const printed = a.printedRange && a.printedRange !== "\u2014" ? a.printedRange : undefined;
  const correct = a.referenceText;
  if (child && printed && parseRange(printed)) return printed;
  if (correct && parseRange(correct)) return correct;
  if (printed && parseRange(printed)) return printed;
  return correct || printed;
}

/**
 * Names the range shown next to a value with the journal's words: the range
 * printed on the report is "Your lab's range"; any other is the "Standard range".
 */
function rangeLine(a: ElementOrganAnalysis, child: boolean): string {
  const shown = rangeText(a, child);
  if (!shown || shown === "\u2014") return "No range on the report";
  const printed = a.printedRange && a.printedRange !== "\u2014" ? a.printedRange : undefined;
  return `${shown === printed ? "Your lab's range" : "Standard range"}: ${plainRange(shown)}`;
}

/**
 * The range printed on the report, when the line above shows the standard range
 * instead and the two differ: the lab may call a value normal that the standard
 * range does not, and the patient should see both.
 */
function labRangeLine(a: ElementOrganAnalysis, child: boolean): string | null {
  const printed = a.printedRange && a.printedRange !== "\u2014" ? a.printedRange : undefined;
  const shown = rangeText(a, child);
  if (!printed || !shown || shown === printed || !parseRange(printed)) return null;
  if (plainRange(printed) === plainRange(shown)) return null;
  return `Your lab's range: ${plainRange(printed)}`;
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** A line icon (Tabler, like the nav) for the kind of test. */
function markerIcon(a: ElementOrganAnalysis): string {
  const k = `${a.elementKey} ${a.elementName}`.toLowerCase();
  if (/hemoglobin|haemoglobin|hematocrit|rbc|blood|ferritin|iron|rdw|mch|mcv/.test(k)) return "ti-droplet";
  if (/ldl|hdl|cholesterol|trigly|lipid|apo/.test(k)) return "ti-heart";
  if (/glucose|hba1c|sugar|insulin/.test(k)) return "ti-droplet-half-2";
  if (/vitamin|b12|folate|d\b/.test(k)) return "ti-sun";
  if (/tsh|t3|t4|thyroid/.test(k)) return "ti-butterfly";
  if (/liver|alt|ast|bilirubin|ggt/.test(k)) return "ti-leaf";
  if (/kidney|creatinine|urea|egfr/.test(k)) return "ti-droplet";
  return "ti-microscope";
}

function CompareGauge({ a, child }: { a: ElementOrganAnalysis; child: boolean }) {
  const range = parseRange(rangeText(a, child));
  const value = a.measuredValue;
  if (!range || value === undefined) return null;

  let scaleMin: number;
  let scaleMax: number;
  let bandStart: number;
  let bandEnd: number;
  if (range.kind === "between" && range.low != null && range.high != null) {
    const span = Math.max(range.high - range.low, 1e-6);
    const pad = Math.max(span * 0.55, Math.abs(value - range.low) * 1.35, Math.abs(value - range.high) * 1.35);
    scaleMin = Math.min(range.low - pad, value - pad * 0.15);
    scaleMax = Math.max(range.high + pad, value + pad * 0.15);
    bandStart = range.low;
    bandEnd = range.high;
  } else if (range.kind === "atMost" && range.high != null) {
    scaleMin = 0;
    scaleMax = Math.max(range.high * 1.4, value * 1.15);
    bandStart = 0;
    bandEnd = range.high;
  } else if (range.kind === "atLeast" && range.low != null) {
    scaleMin = Math.min(0, value);
    scaleMax = Math.max(range.low * 1.7, value * 1.15);
    bandStart = range.low;
    bandEnd = scaleMax;
  } else {
    return null;
  }

  const denom = scaleMax - scaleMin || 1;
  const pct = (n: number) => Math.max(3, Math.min(97, ((n - scaleMin) / denom) * 100));
  const style = {
    "--marker-position": String(pct(value)),
    "--range-start": String(pct(bandStart)),
    "--range-end": String(pct(bandEnd))
  } as CSSProperties;

  const lowLabel =
    range.kind === "between" && range.low != null
      ? formatNum(range.low)
      : range.kind === "atMost"
        ? "0"
        : range.low != null
          ? formatNum(range.low)
          : "";
  const highLabel =
    range.kind === "between" && range.high != null
      ? formatNum(range.high)
      : range.kind === "atMost" && range.high != null
        ? formatNum(range.high)
        : "";

  return (
    <div className={`hj-lab-compare s-${a.status}`} style={style}>
      <span className="hj-lab-compare-title">Where your result sits in the range</span>
      <div className="hj-lab-compare-track" aria-hidden>
        <span className="zone lo" />
        <span className="zone ok" />
        <span className="zone hi" />
        <i className="pin">
          <b>{formatNum(value)}</b>
        </i>
      </div>
      <div className="hj-lab-compare-ticks">
        <span style={{ left: `calc(var(--range-start) * 1%)` }}>{lowLabel}</span>
        {highLabel ? <span style={{ left: `calc(var(--range-end) * 1%)` }}>{highLabel}</span> : null}
      </div>
    </div>
  );
}

/**
 * The checklist key of one step: `elementKey:index` of the analyzer line it shows, the key Lifestyle
 * uses and the ticks saved in the browser hold, so a saved tick stays on the same step on both pages.
 * A care step written from a mixed line keeps that line's index; the doctor message takes the
 * "When to see a doctor" line's index. Steps that are no analyzer line (the pointer to the foods,
 * the app's own note) get a key no line can have.
 */
function stepKey(a: ElementOrganAnalysis, step: string, own: string): string {
  const lines = a.howToFix ?? [];
  let i = lines.findIndex((line) => line.trim() === step.trim());
  if (i < 0) i = lines.findIndex((line) => splitHowToFix([line]).care[0] === step);
  return i >= 0 ? `${a.elementKey}:${i}` : `${a.elementKey}:${own}`;
}

function SummaryCard({ a, child, finding, onSelect }: { a: ElementOrganAnalysis; child: boolean; finding?: string; onSelect: () => void }) {
  const phrase = statusPhrase(a);
  const unit = (a.measuredUnit ?? "").trim();
  // A finding with no number shows the lab's printed words ("Positive 1+"); "—" when the lab printed none.
  const value =
    a.measuredValue === undefined ? (finding ?? "—") : Number.isInteger(a.measuredValue) ? String(a.measuredValue) : String(a.measuredValue);

  const tone = statusTone(a);

  return (
    <button
      type="button"
      className={`hj-lab-card hj-lift hj-reveal tone-${tone}${isAbnormal(a) ? " needs" : ""}`}
      onClick={onSelect}
    >
      <span className="hj-lab-card-icon" aria-hidden>
        <i className={`ti ${markerIcon(a)}`} />
      </span>
      <strong className="hj-lab-card-name">{noDashes(a.elementName)}</strong>
      <JournalBadge tone={tone} className={`hj-lab-card-badge s-${a.status}`}>
        {phrase}
      </JournalBadge>
      <span className={`hj-lab-card-value s-${a.status}`}>
        {value}
        {unit ? (
          <>
            {/* A no-break space keeps the unit on the value's line. */}
            {"\u00a0"}
            <small>{unit}</small>
          </>
        ) : null}
      </span>
      <em>{rangeLine(a, child)}</em>
      <i className="ti ti-chevron-right hj-lab-card-chev" aria-hidden />
    </button>
  );
}

function DetailModal({
  a,
  finding,
  checked,
  onToggle,
  vegOnly,
  onClose,
  patient,
  ctx
}: {
  a: ElementOrganAnalysis;
  /** The lab's printed words for a result with no number. */
  finding?: string;
  checked: Set<string>;
  onToggle: (key: string) => void;
  vegOnly: boolean;
  onClose: () => void;
  patient?: ReportPatient | null;
  /** The report's food context, built once by LabsView: the same foods as the Nutrition page. */
  ctx: NutritionContext;
}) {
  const phrase = statusPhrase(a);
  const tone = statusTone(a);
  const child = isChildPatient(patient);
  const fix: ResolvedElementFix | null = nutritionForElement(a.elementKey, a.status, patient, { ctx, vegOnly });
  const helpFoods = (fix?.eat ?? []).slice(0, 6);
  const inRange = fix?.direction === "maintain";
  // The analyzer's care steps (at most 3, and the pediatrician's line for a child), a pointer to the
  // app's foods in place of its own food lines, then ONE doctor message (its timing and the app's
  // doctor line). Each step's checklist key names its own analyzer line (stepKey).
  const steps = resultSteps(a.howToFix, fix, a.urgency);
  const hasSteps = (a.howToFix?.length ?? 0) > 0;
  const doctorLine = (a.howToFix ?? []).findIndex((line) => splitHowToFix([line]).doctorTiming !== undefined);
  const actions: Array<{ key: string; step: string }> = [
    ...steps.care.filter((step, i) => i < 3 || /\bpediatrician\b/i.test(step)).map((step, i) => ({ key: stepKey(a, step, `care-${i}`), step })),
    ...(steps.setAside.length && helpFoods.length
      ? [{ key: `${a.elementKey}:foods`, step: inRange ? "Keep eating the foods listed below" : "Eat the foods listed below for this result" }]
      : []),
    ...(!hasSteps && fix?.note ? [{ key: `${a.elementKey}:note`, step: fix.note }] : []),
    ...(steps.doctor ? [{ key: doctorLine >= 0 ? `${a.elementKey}:${doctorLine}` : `${a.elementKey}:doctor`, step: steps.doctor }] : [])
  ];
  if (actions.length === 0) actions.push({ key: `${a.elementKey}:doctor`, step: "Talk to your doctor about this result" });
  const why =
    a.whatItMeans ||
    fix?.why ||
    "This test was read from your report. Ask your doctor what it means for you.";

  // Focus moves into the dialog, Tab stays inside it, Escape closes it, the
  // page behind does not scroll, and focus returns to the card on close.
  const boxRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalA11y(true, onClose, boxRef);

  return (
    <div className="hj-lab-modal-root" role="presentation" onClick={onClose}>
      <div
        ref={boxRef}
        className="hj-lab-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="hj-lab-modal-close" onClick={onClose} aria-label="Close">
          <i className="ti ti-x" aria-hidden />
        </button>

        <header className="hj-lab-modal-head">
          <span className={`hj-lab-modal-icon tone-${tone}`} aria-hidden>
            <i className={`ti ${markerIcon(a)}`} />
          </span>
          <div>
            <h2 id={titleId}>{noDashes(a.elementName)}</h2>
            <JournalBadge tone={tone} className={`s-${a.status}`}>
              {phrase}
            </JournalBadge>
          </div>
        </header>

        <div className="hj-lab-modal-result">
          <div className="hj-lab-your">
            <span>Your result</span>
            <strong className={`s-${a.status}`}>{finding ?? formatValue(a)}</strong>
            <small>{rangeLine(a, child)}</small>
            {labRangeLine(a, child) ? <small>{labRangeLine(a, child)}</small> : null}
            {child ? (
              <small className="hj-lab-child-range">
                For a child, the lab&apos;s printed range for the child&apos;s age is used, not an adult range.
              </small>
            ) : null}
          </div>
          <CompareGauge a={a} child={child} />
        </div>

        <section className="hj-lab-modal-block">
          <h3>
            <i className="ti ti-info-circle" aria-hidden /> Why it matters
          </h3>
          <p>{noDashes(why)}</p>
        </section>

        <section className="hj-lab-modal-block">
          <h3>
            <i className="ti ti-list-check" aria-hidden /> What you can do
          </h3>
          <ul>
            {actions.map(({ key, step }) => {
              const on = checked.has(key);
              return (
                <li key={key}>
                  <button type="button" className={on ? "on" : ""} onClick={() => onToggle(key)} aria-pressed={on}>
                    <i className={`ti ${on ? "ti-circle-check" : "ti-circle"}`} aria-hidden />
                    <span>{noDashes(step)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        {helpFoods.length ? (
          <section className="hj-lab-modal-block foods">
            <h3>
              <i className="ti ti-leaf" aria-hidden />{" "}
              {fix?.supportOnly && !inRange ? `Everyday foods for your ${systemNameOf(a.elementKey, a.organSlug)}` : "Foods that may help"}
            </h3>
            {/* How much diet can help, right above the foods (in-range results carry no level). */}
            {fix?.help && !inRange ? <HelpChip help={fix.help} /> : null}
            <div className="hj-lab-modal-foods">
              {helpFoods.map((food) => (
                <figure key={food.id}>
                  <span aria-hidden>{food.emoji || "🥗"}</span>
                  <figcaption>{noDashes(food.name)}</figcaption>
                </figure>
              ))}
            </div>
            {fix && !inRange
              ? [
                  ...(fix.supportOnly ? [`They support your ${systemNameOf(a.elementKey, a.organSlug)}; they do not treat this result.`] : []),
                  ...(vegOnly && fix.vegHidden > 0
                    ? [`${fix.vegHidden} egg or non-vegetarian ${fix.vegHidden === 1 ? "food is" : "foods are"} hidden (Veg only is on).`]
                    : []),
                  ...(fix.vegNote ? [fix.vegNote] : []),
                  ...fix.warnings,
                  ...(child && fix.ageNote ? [fix.ageNote] : [])
                ].map((line) => (
                  <div className="nutri-foodnote" key={line}>
                    {noDashes(line)}
                  </div>
                ))
              : null}
          </section>
        ) : null}

        <footer className="hj-lab-modal-foot">Educational support only, not a diagnosis.</footer>
      </div>
    </div>
  );
}

export function LabsView({
  analyses,
  analyzedAt: _analyzedAt,
  checked,
  onToggle,
  vegOnly,
  patient,
  labCatalog
}: {
  analyses: ElementOrganAnalysis[];
  analyzedAt: number;
  checked: Set<string>;
  onToggle: (key: string) => void;
  vegOnly: boolean;
  /** The report's patient: a child's ranges are the lab's printed ones, and foods follow the age. */
  patient?: ReportPatient | null;
  /** The report's lab rows: the printed words of a result with no number (a urine dipstick). */
  labCatalog?: readonly LabCatalogRow[] | null;
}) {
  const child = isChildPatient(patient);
  const ageText = patientAgeText(patient);
  const [tab, setTab] = useState<TabId>("needs");
  // One food context for the report (every row, in range or not), the one the Nutrition page uses.
  const foodCtx = useMemo(() => nutritionContextFor(analyses, patient), [analyses, patient]);
  const needs = useMemo(() => analyses.filter(isAbnormal), [analyses]);
  // "In range" holds only results judged in range; a test with no range to
  // judge it by ("Reference only", "Not judged") shows under "All results".
  const normals = useMemo(() => analyses.filter((a) => !isAbnormal(a) && !isInformational(a)), [analyses]);
  const visible = tab === "needs" ? needs : tab === "normal" ? normals : analyses;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const selected = selectedKey
    ? analyses.find((a) => a.elementKey === selectedKey) ?? null
    : null;

  return (
    <section className="hj-labs-v2 hj-labs-modal-ui">
      <div className="hj-labs-toolbar">
        <SegmentedControl<TabId>
          label="Show results"
          className="hj-labs-filter"
          value={tab}
          onChange={setTab}
          options={[
            { value: "all", label: "All results", count: analyses.length },
            { value: "needs", label: "Needs attention", count: needs.length },
            { value: "normal", label: "In range", count: normals.length }
          ]}
        />
      </div>

      {child ? (
        <p className="hj-lab-child-note">
          This report is for a child{ageText ? ` (${ageText})` : ""}. Each value is judged against the range the lab
          printed for the child&apos;s age. A value with no printed range is not marked high or low unless it reaches a
          danger level.
        </p>
      ) : null}

      <div className="hj-lab-card-grid">
        {visible.length === 0 ? (
          <JournalEmptyState
            className="hj-lab-empty"
            icon={analyses.length === 0 ? "ti-file-unknown" : "ti-leaf"}
            title={
              // With nothing read or judged, no tab may sound like an all-clear.
              analyses.length === 0
                ? "No test results were read from this report."
                : tab === "needs" && normals.length > 0
                  ? "No results need attention in this report."
                  : tab === "needs"
                    ? "None of these results could be judged against a range."
                    : "No results in range to show."
            }
          />
        ) : (
          visible.map((a) => (
            <SummaryCard
              key={`${a.elementKey}-${a.organSlug}`}
              a={a}
              child={child}
              finding={findingText(a, labCatalog)}
              onSelect={() => setSelectedKey(a.elementKey)}
            />
          ))
        )}
      </div>

      {selected ? (
        <DetailModal
          a={selected}
          finding={findingText(selected, labCatalog)}
          checked={checked}
          onToggle={onToggle}
          vegOnly={vegOnly}
          onClose={() => setSelectedKey(null)}
          patient={patient}
          ctx={foodCtx}
        />
      ) : null}
    </section>
  );
}
