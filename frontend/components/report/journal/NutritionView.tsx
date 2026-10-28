"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { apiUrl } from "../../../lib/api-base";
import { FoodIcon } from "../../../lib/food-icon";
import type { DoctorLine, ResolvedFood } from "../../../lib/nutrition-elements";
import { foodsForContext } from "../../../lib/nutrition-context";
import {
  FIRST_FOODS,
  ageMonthsOf,
  helpText,
  isChildPatient,
  organSupportFor,
  patientAgeText,
  sourceLabel,
  sourceMeta,
  ageNoteFor,
  type FoodItem,
  type HelpInfo,
  type HelpLevel
} from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis, LabCatalogRow, ReportPatient } from "../../../lib/types";
import {
  JournalBadge,
  JournalEmptyState,
  SegmentedControl,
  passageProvenance,
  statusPhrase,
  statusTone,
  type ClassicalPassage
} from "./shared";
import { clipText, plainDashes } from "./plain-text";
import { plainRange } from "./plain-copy";
import {
  LAB_RANGE,
  STANDARD_RANGE,
  bandLabel,
  buildMarkerScale,
  buildMealPlan,
  buildNutritionGroups,
  displayRangeText,
  findingText,
  formatValue,
  matchPassages,
  mealRoleOf,
  parseRange,
  rangeName,
  sameRange,
  type MarkerScale,
  type NormalsSplit,
  type NutritionGroup,
  type NutritionResult
} from "./nutrition-view-model";

type Passage = ClassicalPassage & { kind?: "food" | "yoga" };
type EvidencePack = { organ: string; label?: string; food: Passage[]; yoga: Passage[] };
type SupportSection = "foods" | "7-day" | "21-day";

const SUPPORT_SECTIONS: ReadonlyArray<{ value: SupportSection; label: string }> = [
  { value: "foods", label: "All foods for this system" },
  { value: "7-day", label: "7-day plan" },
  { value: "21-day", label: "21-day plan" }
];

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Rows a phone shows before "Show all N foods". */
const PHONE_ROWS = 5;

const HELP_ICON: Record<HelpLevel, string> = {
  "a-lot": "ti-leaf",
  "a-little": "ti-plant-2",
  "little-effect": "ti-stethoscope",
  "not-a-concern": "ti-circle-check"
};

function archiveHref(url: string): string {
  return url.replace(/\/download\//, "/details/").replace(/\/[^/]+_djvu\.txt$/, "");
}

/** Habits and first-aid steps are not plate foods, so they carry no Veg, Egg or Non-veg mark. */
function showsDiet(food: FoodItem): boolean {
  const role = mealRoleOf(food);
  return role !== "habit" && role !== "action";
}

function DietBadge({ food }: { food: FoodItem }) {
  const diet = food.diet ?? "veg";
  const label = diet === "veg" ? "Veg" : diet === "egg" ? "Egg" : "Non-veg";
  return <span className={`hj-diet-badge d-${diet}`}>{label}</span>;
}

/** Source names, each linked to its page when it has one (clinical reasoning is said in words). */
function SourceLinks({ refs }: { refs: readonly string[] }) {
  const unique = refs.filter((id, i) => refs.indexOf(id) === i);
  return (
    <>
      {unique.map((id, i) => {
        const meta = sourceMeta(id);
        const label = sourceLabel(id);
        return (
          <span key={id}>
            {i > 0 ? ", " : ""}
            {meta?.url ? (
              <a href={meta.url} target="_blank" rel="noopener noreferrer">
                {label}
              </a>
            ) : (
              label
            )}
          </span>
        );
      })}
    </>
  );
}

function PassageList({ items }: { items: Passage[] }) {
  return (
    <>
      {items.map((passage, index) => (
        <blockquote className="hj-passage" key={`${passage.sourceId}-${passage.lineStart}-${index}`}>
          <p>“{plainDashes(passage.quote)}”</p>
          <cite>
            {passage.sourceTitle.replace(/\s*\(.*$/, "")}
            {passageProvenance(passage) ? ` · ${passageProvenance(passage)}` : ""}
            {passage.url ? (
              <>
                {" · "}
                <a href={archiveHref(passage.url)} target="_blank" rel="noopener noreferrer">
                  Read on archive.org
                  <i className="ti ti-external-link" aria-hidden />
                </a>
              </>
            ) : null}
          </cite>
        </blockquote>
      ))}
    </>
  );
}

function FoodCard({
  food,
  passages,
  inTable = false,
  isLimit = false
}: {
  food: FoodItem;
  passages: Passage[];
  inTable?: boolean;
  /** A "go easy" item: not a plate food, so no diet mark. */
  isLimit?: boolean;
}) {
  // A food the table above already explains keeps its why here; its suggested use stays in the table.
  return (
    <article className={`hj-foodcard hj-lift${inTable ? " is-in-table" : ""}`}>
      <div className="hj-foodcard-head">
        <FoodIcon name={food.name} group={food.group} decorative />
        <div>
          <strong className="hj-foodcard-name">{food.name}</strong>
          {!isLimit && showsDiet(food) ? <DietBadge food={food} /> : null}
        </div>
      </div>
      <p className="hj-foodcard-why">{plainDashes(food.why)}</p>
      {food.howToEat && !inTable ? (
        <p className="hj-howto">
          <span className="hj-howto-lbl">{isLimit ? "What to do" : "Suggested use"}</span>
          {plainDashes(food.howToEat)}
        </p>
      ) : null}
      {food.traditionalUse ? (
        <p className="hj-nut-trad">
          <span>Traditional use</span>
          {plainDashes(food.traditionalUse.text)} (<SourceLinks refs={food.traditionalUse.sourceRefs} />)
        </p>
      ) : null}
      <div className="hj-foodcard-srcs">
        <SourceLinks refs={food.sourceRefs} />
      </div>
      {passages.length ? (
        <details className="hj-classical hj-food-texts">
          <summary>
            <i className="ti ti-book" aria-hidden />
            Where this is written ({passages.length} {passages.length === 1 ? "passage" : "passages"})
            <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
          </summary>
          <PassageList items={passages} />
        </details>
      ) : null}
    </article>
  );
}

/** The words the lab printed for results with no number, by test (findingText). */
type Findings = ReadonlyMap<string, string>;

function MarkerList({
  results,
  selectedKey,
  onSelect,
  findings
}: {
  results: NutritionResult[];
  selectedKey: string;
  onSelect: (key: string) => void;
  findings: Findings;
}) {
  const count = results.length;
  return (
    <section className="hj-nut-panel hj-nut-markers" aria-label="Results that need attention">
      <header>
        <strong>Needs attention</strong>
        <span>
          {count} {count === 1 ? "result" : "results"}
        </span>
      </header>
      <div className="hj-nut-marker-list">
        {results.map(({ analysis }) => (
          <button
            type="button"
            key={`${analysis.elementKey}-${analysis.organSlug}`}
            className={selectedKey === analysis.elementKey ? "active" : ""}
            aria-pressed={selectedKey === analysis.elementKey}
            onClick={() => onSelect(analysis.elementKey)}
          >
            <i className={`s-${analysis.status}`} aria-hidden />
            <strong className="hj-nut-marker-name">{analysis.elementName}</strong>
            <JournalBadge tone={statusTone(analysis)} className="hj-nut-marker-badge">
              {statusPhrase(analysis)}
            </JournalBadge>
            <em>{formatValue(analysis, findings.get(analysis.elementKey))}</em>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * The range as a rail: the range's ends are ticks labelled below it, "You" is the only dot and is
 * labelled above it, so no two labels can meet. A value far outside sits at the edge with an arrow.
 */
function MarkerScaleRail({ scale }: { scale: MarkerScale }) {
  const outside = scale.gapSide !== "inside";
  return (
    <>
      <div
        className={`hj-mc-scale gap-${scale.gapSide} kind-${scale.kind}${scale.clamped ? ` is-clamped-${scale.clamped}` : ""}`}
        style={scale.styleVars as CSSProperties}
        aria-hidden
      >
        <div className="hj-mc-scale-labels is-above">
          <div className="you">
            <strong>You</strong>
          </div>
        </div>
        <div className="hj-mc-rail">
          <span className="hj-mc-rail-base" />
          <span className="hj-mc-rail-band" />
          {outside ? <span className="hj-mc-rail-gap" /> : null}
          {scale.ticks.map((tick) => (
            <span key={tick.side} className={`hj-mc-tick ${tick.side}`} style={{ left: `${tick.at}%` }} />
          ))}
          {scale.clamped ? <span className={`hj-mc-rail-arrow is-${scale.clamped}`} /> : null}
          <i className="dot you" />
        </div>
        <div className="hj-mc-scale-labels">
          {scale.ticks.map((tick) => (
            <div key={tick.side} className={tick.side} style={{ left: `${tick.at}%` }}>
              <strong>{tick.label}</strong>
            </div>
          ))}
        </div>
      </div>
      {scale.clamped ? <p className="sr-only">Your value is far {scale.clamped} the range.</p> : null}
    </>
  );
}

function DoctorBox({ doctor, questions, open }: { doctor: DoctorLine | null; questions: readonly string[]; open: boolean }) {
  if (!doctor && !questions.length) return null;
  const list = questions.length ? (
    <details className="hj-nut-questions" open={open || undefined}>
      <summary>
        <i className="ti ti-message-question" aria-hidden />
        Questions for your doctor ({questions.length})
        <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
      </summary>
      <ul>
        {questions.map((q) => (
          <li key={q}>{plainDashes(q)}</li>
        ))}
      </ul>
    </details>
  ) : null;
  if (!doctor) return <div className="hj-nut-questions-only">{list}</div>;
  const urgency = doctor.urgency ?? "routine";
  return (
    <aside className={`hj-nut-doctor is-${urgency}`} aria-label="When to see a doctor">
      <p>
        <i className={`ti ${urgency === "urgent" ? "ti-alert-triangle" : "ti-stethoscope"}`} aria-hidden />
        <span>{plainDashes(doctor.text)}</span>
      </p>
      {list}
    </aside>
  );
}

function SelectedMarker({
  result,
  groupName,
  finding,
  printing,
  headingRef
}: {
  result: NutritionResult;
  /** The body system the page shows this result under (decision D7 can move iron studies to Blood). */
  groupName: string;
  /** The lab's printed words for a result with no number. */
  finding?: string;
  printing: boolean;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const { analysis, fix, doctor } = result;
  const scale = buildMarkerScale(analysis);
  const why = fix?.why ?? analysis.whatItMeans;
  const band = bandLabel(analysis.band, statusPhrase(analysis));

  // One range is shown: the one the verdict used, named by where it came from.
  const shownRange = scale ? scale.rangeText : displayRangeText(analysis);
  const rangeLabel = scale?.rangeLabel ?? rangeName(analysis, shownRange);
  const rangeValue = scale?.bandLabel ?? (shownRange ? plainRange(shownRange) : "Not printed on the report");
  const labPrinted =
    rangeLabel === STANDARD_RANGE && analysis.printedRange && !sameRange(shownRange, analysis.printedRange) && parseRange(analysis.printedRange)
      ? analysis.printedRange
      : null;

  return (
    <section className={`hj-nut-panel hj-nut-selected hj-marker-card s-${analysis.status}`}>
      <div className="hj-mc-head">
        <div className="hj-mc-title">
          <span className="hj-mc-icon" aria-hidden>
            <i className="ti ti-droplet" />
          </span>
          <div>
            <h2 ref={headingRef} tabIndex={-1}>
              {analysis.elementName}
            </h2>
            <p>
              {groupName}
              {band ? ` · ${band}` : ""}
            </p>
          </div>
        </div>
        <JournalBadge tone={statusTone(analysis)} className="hj-mc-badge">
          {statusPhrase(analysis)}
        </JournalBadge>
      </div>

      <div className="hj-mc-compare">
        <article>
          <header>
            <i className="ti ti-user" aria-hidden />
            Your value
          </header>
          <strong className={`s-${analysis.status}${finding ? " is-finding" : ""}`}>{formatValue(analysis, finding)}</strong>
          <small>{scale?.gapText ?? "From your report"}</small>
        </article>
        <article>
          <header>
            <i className="ti ti-ruler-2" aria-hidden />
            {rangeLabel}
          </header>
          <strong className="ok">{rangeValue}</strong>
          <small>
            {labPrinted
              ? `Your lab printed: ${plainRange(labPrinted)}`
              : rangeLabel === LAB_RANGE
                ? "As printed on your report"
                : "The range this app used to judge the result"}
          </small>
        </article>
      </div>

      {scale ? (
        <MarkerScaleRail scale={scale} />
      ) : (
        <p className="hj-nut-range-fallback">
          No scale is drawn for this test because its value and range cannot be compared directly. Lab results has the
          full detail.
        </p>
      )}

      {why ? (
        <footer className="hj-mc-foot">
          <p>
            <i className="ti ti-info-circle" aria-hidden />
            {plainDashes(why)}
          </p>
        </footer>
      ) : null}
      <DoctorBox doctor={doctor} questions={fix?.askDoctor ?? []} open={printing} />
    </section>
  );
}

function FoodEvidenceCell({ food, packFood }: { food: FoodItem; packFood: Passage[] }) {
  const passage = matchPassages(food, packFood)[0];
  return (
    <div className="hj-nut-evidence">
      {food.sourceRefs.length ? (
        <span className="hj-nut-guideline">
          <SourceLinks refs={food.sourceRefs} />
        </span>
      ) : null}
      {passage ? (
        <a
          className="hj-nut-book"
          href={archiveHref(passage.url || "")}
          target="_blank"
          rel="noopener noreferrer"
          title={`“${clipText(plainDashes(passage.quote), 180)}”`}
        >
          <i className="ti ti-book" aria-hidden />
          {passage.sourceTitle.replace(/\s*\(.*$/, "")}
          {passage.lineStart ? ` · line ${passage.lineStart.toLocaleString()}` : ""}
        </a>
      ) : null}
    </div>
  );
}

/** How much diet can help this result, once, right above its food list, with its source. */
function HelpChip({ help }: { help: HelpInfo }) {
  return (
    <div className={`hj-nut-help is-${help.level}`}>
      <i className={`ti ${HELP_ICON[help.level]}`} aria-hidden />
      <p>
        <span className="hj-nut-help-text">{helpText(help)}</span>
        {help.sourceRefs.length ? (
          <span className="hj-nut-help-src">
            Source: <SourceLinks refs={help.sourceRefs} />
          </span>
        ) : null}
      </p>
    </div>
  );
}

function FoodsPanel({
  result,
  systemName,
  packFood,
  printing
}: {
  result: NutritionResult;
  systemName: string;
  packFood: Passage[];
  printing: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const fix = result.fix;
  if (!fix || fix.informational) return null;
  const foods: ResolvedFood[] = fix.eat;
  const supportOnly = fix.supportOnly;
  const title = supportOnly ? `Everyday foods for your ${systemName}` : "Foods that may help";
  const count = foods.length;
  const extra = count - PHONE_ROWS;

  return (
    <section className="hj-nut-panel hj-nut-corrective" aria-label={title}>
      <header>
        <strong>{title}</strong>
        <span>
          {count} {count === 1 ? "food" : "foods"}
        </span>
      </header>
      {fix.help ? (
        <div className="hj-nut-foods-intro">
          <HelpChip help={fix.help} />
          {supportOnly ? (
            <p className="hj-nut-support-line">
              They support your {systemName}; they do not treat this result.
            </p>
          ) : null}
        </div>
      ) : null}
      <div
        className={`hj-nut-food-table${expanded || printing ? " is-expanded" : ""}`}
        role="region"
        aria-label={`${title}, as a table`}
      >
        <div className="hj-nut-food-table-head">
          <span>Food</span>
          <span>{supportOnly ? "Why it is listed" : "Why it may help"}</span>
          <span>Suggested use</span>
          <span>Source</span>
        </div>
        {foods.map((food, index) => (
          <div className={`hj-nut-food-row${index >= PHONE_ROWS ? " is-extra" : ""}`} key={food.id || food.name}>
            <div className="hj-nut-food-name">
              <FoodIcon name={food.name} group={food.group} size={34} className="compact" decorative />
              <strong>{food.name}</strong>
            </div>
            <p className="hj-nut-food-why" data-label="Why">
              {plainDashes(food.why)}
              {food.traditionalUse ? (
                <span className="hj-nut-trad">
                  <span>Traditional use</span> {plainDashes(food.traditionalUse.text)} (
                  <SourceLinks refs={food.traditionalUse.sourceRefs} />)
                </span>
              ) : null}
              {(food.contextNotes ?? []).map((note) => (
                <span className="hj-nut-food-note" key={note}>
                  {plainDashes(note)}
                </span>
              ))}
            </p>
            <p className="hj-nut-food-how" data-label="Suggested use">
              {plainDashes(food.howToEat ?? "As part of your usual meals.")}
            </p>
            <FoodEvidenceCell food={food} packFood={packFood} />
          </div>
        ))}
      </div>
      {extra > 0 ? (
        <button type="button" className="hj-nut-food-more" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          <i className={`ti ${expanded ? "ti-chevron-up" : "ti-chevron-down"}`} aria-hidden />
          {expanded ? "Show fewer foods" : `Show all ${count} foods`}
        </button>
      ) : null}

      <div className="hj-nut-food-after">
        {fix.vegHidden > 0 ? (
          <p className="hj-nut-veg-line">
            <i className="ti ti-leaf" aria-hidden />
            {fix.vegHidden} egg or non-vegetarian {fix.vegHidden === 1 ? "food is" : "foods are"} hidden (Veg only is on).
          </p>
        ) : null}
        {fix.vegNote ? <p className="hj-nut-veg-line">{plainDashes(fix.vegNote)}</p> : null}
        {fix.warnings.map((line) => (
          <p className="hj-nut-warning" key={line}>
            <i className="ti ti-alert-circle" aria-hidden />
            {plainDashes(line)}
          </p>
        ))}
        {fix.note ? (
          <p className="hj-nut-diet-note">
            {plainDashes(fix.note)}
            {fix.noteSources?.length ? (
              <span className="hj-nut-note-src">
                {" "}
                (Source: <SourceLinks refs={fix.noteSources} />)
              </span>
            ) : null}
          </p>
        ) : null}
        {fix.goEasy.length ? (
          <div className="hj-nut-goeasy">
            <span className="hj-nut-goeasy-label">
              <i className="ti ti-hand-stop" aria-hidden />
              Go easy on
            </span>
            <ul>
              {fix.goEasy.map((item) => (
                <li key={item.id || item.name} title={plainDashes(item.why)}>
                  {item.name}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {fix.leftOut.length ? (
          <details className="hj-nut-leftout" open={printing || undefined}>
            <summary>
              <i className="ti ti-shield-check" aria-hidden />
              Left out for your safety ({fix.leftOut.length})
              <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
            </summary>
            <ul>
              {fix.leftOut.map((item) => (
                <li key={`${item.foodName}-${item.reason}`}>{plainDashes(item.text)}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  );
}

function MealPlan({
  days,
  result,
  foods,
  topUp,
  systemName,
  sources,
  ageMonths
}: {
  days: 7 | 21;
  result: NutritionResult;
  foods: readonly FoodItem[];
  /** The body system's everyday foods, already passed through the report's limits. */
  topUp: readonly FoodItem[];
  systemName: string;
  sources: string[];
  /** The patient's age in months; null when the report shows none. */
  ageMonths: number | null;
}) {
  const marker = result.analysis;
  if (ageMonths !== null && ageMonths < 6) {
    return (
      <p className="hj-nut-no-foods">
        A meal plan is not made for a baby under 6 months: breast milk or infant formula only (WHO). The pediatrician
        decides the next step for this result.
      </p>
    );
  }
  const plan = buildMealPlan(foods, days, { topUp });
  if (!plan.enough) {
    return (
      <p className="hj-nut-no-foods">
        A meal plan needs at least 3 foods that make a meal, and the foods for {marker.elementName} give{" "}
        {plan.mealFoodCount === 0 ? "none" : plan.mealFoodCount}. Use the foods above in your usual meals.
      </p>
    );
  }
  const span = days === 7 ? "the week" : "the three weeks";
  // With few foods every day can come out the same: one card then, not one card per day.
  const dayKey = (d: (typeof plan.days)[number]) => d.meals.map((m) => m.food.id || m.food.name).join("|");
  const sameEveryDay = plan.days.every((d) => dayKey(d) === dayKey(plan.days[0]!));
  const shownDays = sameEveryDay ? plan.days.slice(0, 1) : plan.days;
  return (
    <div className="hj-nut-plan">
      <div className="hj-nut-plan-intro">
        <div>
          <span>{days}-day meal plan</span>
          <strong>
            {marker.elementName}: {statusPhrase(marker)}
          </strong>
          <p>
            {plan.rotated
              ? "Built from the foods for this result and rotated for variety."
              : `Built from the foods for this result: ${plan.distinct} foods repeated across ${span}.`}
            {plan.toppedUp ? ` Also uses everyday foods for your ${systemName}.` : ""}
            {sameEveryDay ? ` These foods make the same day each time, so one day is shown for all of ${span}.` : ""} It supports
            your care and cannot promise a change in the result.
          </p>
        </div>
        <div className="hj-nut-plan-basis">
          <span>Sources</span>
          <p>{sources.length ? sources.join(" · ") : "The nutrition sources in this journal"}</p>
        </div>
      </div>
      <div className="hj-nut-plan-grid">
        {shownDays.map((day) => (
          <article key={day.day}>
            <header>
              <span>{sameEveryDay ? "Every day" : `Day ${day.day}`}</span>
              {sameEveryDay ? null : <small>{DAY_NAMES[(day.day - 1) % 7]}</small>}
            </header>
            {day.meals.map(({ slot, food }) => (
              <div className="hj-nut-plan-meal" key={`${day.day}-${slot}`}>
                <FoodIcon name={food.name} group={food.group} size={30} className="compact" decorative />
                <div>
                  <small>{slot}</small>
                  <strong>{food.name}</strong>
                </div>
              </div>
            ))}
          </article>
        ))}
      </div>
      {plan.everyDay.length ? (
        <div className="hj-nut-plan-everyday">
          <span>Every day</span>
          <ul>
            {plan.everyDay.map((food) => (
              <li key={food.id || food.name}>{food.name}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** The judged in-range results (and those outside the lab's own print, marked), folded away. */
function NormalMarkers({ split, open, findings }: { split: NormalsSplit; open: boolean; findings: Findings }) {
  const rows = [...split.inRange, ...split.outsidePrinted].sort((a, b) => a.elementName.localeCompare(b.elementName));
  if (rows.length === 0) return null;
  const outside = new Set(split.outsidePrinted.map((a) => a.elementKey));
  return (
    <details className="hj-nut-normal" open={open || undefined}>
      <summary>
        <span className="hj-nut-normal-tick" aria-hidden>
          <i className="ti ti-check" />
        </span>
        <span>
          In range ({rows.length})<em>No action needed</em>
        </span>
        <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
      </summary>
      <div className="hj-nut-normal-grid">
        {rows.map((a) => {
          const range = displayRangeText(a);
          const isOutside = outside.has(a.elementKey);
          return (
            <div className={`hj-nut-normal-row${isOutside ? " is-outside-print" : ""}`} key={a.elementKey}>
              <strong>{a.elementName}</strong>
              <span>{formatValue(a, findings.get(a.elementKey))}</span>
              <small>{range ? `${rangeName(a, range)}: ${plainRange(range)}` : "—"}</small>
              {isOutside ? (
                <>
                  <JournalBadge tone="crit" className="hj-nut-normal-badge">
                    Outside your lab&apos;s printed range
                  </JournalBadge>
                  <small className="hj-nut-outside-line">
                    Outside your lab&apos;s printed range ({plainRange(a.printedRange ?? "")}); judged in range by the
                    standard range ({plainRange(range ?? "")}). Ask your doctor which applies.
                  </small>
                </>
              ) : (
                <JournalBadge tone={statusTone(a)} className="hj-nut-normal-badge">
                  {statusPhrase(a)}
                </JournalBadge>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}

/** Results with no range to judge them by, with the reason: never counted as in range. */
function NotJudgedMarkers({ rows, open, findings }: { rows: ElementOrganAnalysis[]; open: boolean; findings: Findings }) {
  if (!rows.length) return null;
  return (
    <details className="hj-nut-normal hj-nut-notjudged" open={open || undefined}>
      <summary>
        <span className="hj-nut-normal-tick" aria-hidden>
          <i className="ti ti-help" />
        </span>
        <span>
          Not judged ({rows.length})<em>No range to judge these by</em>
        </span>
        <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
      </summary>
      <div className="hj-nut-normal-grid">
        {rows.map((a) => (
          <div className="hj-nut-normal-row" key={a.elementKey}>
            <strong>{a.elementName}</strong>
            <span>{formatValue(a, findings.get(a.elementKey))}</span>
            <small>
              {plainDashes(a.notJudged ?? "This test has no reference range on the report, so it cannot be labeled low or high.")}
            </small>
            <JournalBadge tone={statusTone(a)} className="hj-nut-normal-badge">
              {statusPhrase(a)}
            </JournalBadge>
          </div>
        ))}
      </div>
    </details>
  );
}

/** Says whose foods these are (a child's age band, a pregnancy, or no age), and the report-level notes, once. */
function AgeNote({ patient, reportNotes }: { patient?: ReportPatient | null; reportNotes: readonly string[] }) {
  const months = ageMonthsOf(patient);
  const age = patientAgeText(patient);
  const parts: string[] = [];
  if (isChildPatient(patient)) {
    const who = months !== null && months >= 144 ? "a teenager" : "a child";
    parts.push(`Shown for ${who} of ${age ?? "the age on the report"}: ${ageNoteFor(months) ?? ""}`.trim());
  } else if (months === null) {
    parts.push(
      "The report does not show an age, so these are adult food lists. If this report is for a child, follow the pediatrician's advice instead."
    );
  }
  if (patient?.pregnant) {
    parts.push(
      `Shown for a pregnancy${patient.trimester ? ` (trimester ${patient.trimester})` : ""}: liver and herbal preparations are left out of the food lists, and fish carries the low-mercury advice.`
    );
  }
  parts.push(...reportNotes);
  if (!parts.length) return null;
  return <p className="hj-nut-age-note">{parts.map(plainDashes).join(" ")}</p>;
}

/** One body system as a heading (never a lone stretched tab). */
function GroupHead({ group }: { group: NutritionGroup }) {
  const n = group.results.length;
  return (
    <header className="hj-nut-organ-head">
      <h2>{group.name}</h2>
      <span>
        {n} {n === 1 ? "result needs" : "results need"} attention
      </span>
    </header>
  );
}

function GroupDetail({
  group,
  result,
  packFood,
  printing,
  findings,
  headingRef
}: {
  group: NutritionGroup;
  result: NutritionResult;
  packFood: Passage[];
  printing: boolean;
  findings: Findings;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <div className="hj-nut-detail" key={result.analysis.elementKey}>
      <SelectedMarker
        result={result}
        groupName={group.name}
        finding={findings.get(result.analysis.elementKey)}
        printing={printing}
        headingRef={headingRef}
      />
      <FoodsPanel result={result} systemName={group.systemName} packFood={packFood} printing={printing} />
    </div>
  );
}

export function NutritionView({
  needs,
  normals = [],
  vegOnly,
  patient,
  labCatalog
}: {
  needs: ElementOrganAnalysis[];
  normals?: ElementOrganAnalysis[];
  vegOnly: boolean;
  /** The report's patient: every list follows the age (milk only under 6 months). */
  patient?: ReportPatient | null;
  /** The report's lab rows: the printed words of a result with no number (a urine dipstick). */
  labCatalog?: readonly LabCatalogRow[] | null;
}) {
  const page = useMemo(() => buildNutritionGroups(needs, normals, patient, { vegOnly }), [needs, normals, patient, vegOnly]);
  const findings = useMemo<Findings>(() => {
    const out = new Map<string, string>();
    for (const a of [...needs, ...normals]) {
      const words = findingText(a, labCatalog);
      if (words) out.set(a.elementKey, words);
    }
    return out;
  }, [needs, normals, labCatalog]);
  const { groups, ctx, reportNotes } = page;
  const ageMonths = ageMonthsOf(patient);
  const [activeOrgan, setActiveOrgan] = useState(groups[0]?.slug ?? "");
  const [selectedKey, setSelectedKey] = useState(groups[0]?.results[0]?.analysis.elementKey ?? "");
  const [section, setSection] = useState<SupportSection>("foods");
  const [pack, setPack] = useState<EvidencePack | null>(null);
  const [printing, setPrinting] = useState(false);
  const rootRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);
  const userPicked = useRef(false);

  const group = groups.find((item) => item.slug === activeOrgan) ?? groups[0];
  const selected = group?.results.find((item) => item.analysis.elementKey === selectedKey) ?? group?.results[0];

  // "Download Report" mounts the whole journal in .hj-print-all: there every group and list prints open.
  useEffect(() => {
    setPrinting(Boolean(rootRef.current?.closest(".hj-print-all")));
  }, []);

  useEffect(() => {
    if (!group) return;
    if (!group.results.some((item) => item.analysis.elementKey === selectedKey)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a new organ group moves the picked result to its first one; the reader picks others by hand
      setSelectedKey(group.results[0]?.analysis.elementKey ?? "");
    }
  }, [group, selectedKey]);

  // On a narrow screen the detail sits under the list: bring it into view and move focus to its heading.
  const showDetail = useCallback(() => {
    if (typeof window === "undefined" || !window.matchMedia("(max-width: 850px)").matches) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    detailRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!userPicked.current) return;
    userPicked.current = false;
    showDetail();
  }, [selectedKey, showDetail]);

  useEffect(() => {
    if (!group) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the last organ's evidence as this effect fetches the new organ's
    setPack(null);
    void fetch(apiUrl(`/api/nutrition/organ-evidence?organ=${encodeURIComponent(group.slug)}`))
      .then((response) => (response.ok ? response.json() : null))
      .then((data: EvidencePack | null) => {
        if (!cancelled) {
          setPack(data ? { organ: group.slug, food: data.food ?? [], yoga: data.yoga ?? [], label: data.label } : { organ: group.slug, food: [], yoga: [] });
        }
      })
      .catch(() => {
        if (!cancelled) setPack({ organ: group.slug, food: [], yoga: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [group]);

  const planFoods = useMemo(() => {
    if (!selected?.fix) return [];
    // From 6 to 11 months the plan is made of first foods, passed through the report's limits.
    if (ageMonths !== null && ageMonths >= 6 && ageMonths < 12) return foodsForContext(FIRST_FOODS.eat, "eat", ctx, { vegOnly });
    return selected.fix.eat;
  }, [selected, ageMonths, ctx, vegOnly]);
  const planTopUp = useMemo(
    () => (group ? foodsForContext(organSupportFor(group.slug, ctx.sex).eat, "eat", ctx, { vegOnly }) : []),
    [group, ctx, vegOnly]
  );

  if (!group || !selected) {
    // "Nothing was read" is not "everything is in range": never an all-clear for an unread report.
    const nothingRead = needs.length === 0 && normals.length === 0;
    const { notJudged, outsidePrinted } = page.normals;
    let title = "No results need attention";
    const body: string[] = [];
    if (nothingRead) {
      title = "No lab values were read from this report";
      body.push("So there is no food plan yet. Upload the lab's original PDF or a clearer scan.");
    } else if (notJudged.length || outsidePrinted.length) {
      title = outsidePrinted.length
        ? "No result is out of range by this app's standard ranges"
        : "No result we read is out of range";
      if (outsidePrinted.length) {
        body.push(
          `But your lab printed ${outsidePrinted.length} of them outside its own range; they are marked in the In range list below.`
        );
      }
      if (notJudged.length) {
        body.push(
          `${notJudged.length} ${notJudged.length === 1 ? "result" : "results"} could not be judged: ${notJudged
            .map((a) => a.elementName)
            .join(", ")}.`
        );
      }
    } else {
      body.push("Every value we read is in range, so no result needs a food change. Keep your usual balanced plate.");
    }
    if (!nothingRead) body.push("Tests this app does not read yet are not checked here.");
    return (
      <section className="hj-view hj-nutrition-v2" ref={rootRef}>
        <AgeNote patient={patient} reportNotes={reportNotes} />
        <JournalEmptyState title={title} icon={nothingRead ? "ti-file-search" : "ti-circle-check"}>
          {body.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </JournalEmptyState>
        <NormalMarkers split={page.normals} open={printing} findings={findings} />
        <NotJudgedMarkers rows={page.normals.notJudged} open={printing} findings={findings} />
      </section>
    );
  }

  const planSources = [
    ...(selected.fix?.sources ?? []).map(sourceLabel),
    ...(pack?.food ?? []).map((passage) => passage.sourceTitle.replace(/\s*\(.*$/, ""))
  ].filter((source, index, list) => list.indexOf(source) === index);
  const packFood = pack?.food ?? [];
  const tableIds = new Set((selected.fix?.eat ?? []).map((food) => food.id || food.name));
  const groupFoods = group.plan.eat;
  const limits = group.plan.goEasy;

  const pick = (key: string) => {
    // The result already shown (the first of every group starts selected) keeps its key, so it is brought into view here.
    if (key === selected.analysis.elementKey) {
      showDetail();
      return;
    }
    userPicked.current = true;
    setSelectedKey(key);
  };

  return (
    <section className="hj-view hj-nutrition-v2" ref={rootRef}>
      <AgeNote patient={patient} reportNotes={reportNotes} />

      {printing ? (
        // On paper: every body system with every result that needs attention, each with its first result's foods.
        groups.map((item) => (
          <div className="hj-nut-print-group" key={item.slug}>
            <GroupHead group={item} />
            <div className="hj-nut-primary">
              <MarkerList results={item.results} selectedKey={item.results[0].analysis.elementKey} onSelect={() => undefined} findings={findings} />
              <GroupDetail group={item} result={item.results[0]} packFood={item.slug === group.slug ? packFood : []} printing findings={findings} />
            </div>
          </div>
        ))
      ) : (
        <>
          {groups.length === 1 ? (
            <GroupHead group={group} />
          ) : (
            <nav className="hj-nut-organ-tabs" aria-label="Body systems with results that need attention">
              {groups.map((item) => {
                const count = item.results.length;
                const on = item.slug === group.slug;
                return (
                  <button
                    type="button"
                    key={item.slug}
                    className={on ? "active" : ""}
                    aria-pressed={on}
                    onClick={() => {
                      setActiveOrgan(item.slug);
                      setSelectedKey(item.results[0]?.analysis.elementKey ?? "");
                      setSection("foods");
                    }}
                  >
                    <span>{item.name}</span>
                    <b>
                      {count}
                      <span className="sr-only"> {count === 1 ? "result needs" : "results need"} attention</span>
                    </b>
                  </button>
                );
              })}
            </nav>
          )}

          <div className="hj-nut-primary">
            <MarkerList results={group.results} selectedKey={selected.analysis.elementKey} onSelect={pick} findings={findings} />
            <div className="hj-nut-detail-wrap" ref={detailRef}>
              <GroupDetail group={group} result={selected} packFood={packFood} printing={false} findings={findings} headingRef={headingRef} />
            </div>
          </div>
        </>
      )}

      <section className="hj-nut-support">
        <header className="hj-nut-support-head">
          <div>
            <h2>Nutrition support for {group.name}</h2>
            <p>Every food for this body system, or a 7 or 21-day meal plan for {selected.analysis.elementName}.</p>
          </div>
          <SegmentedControl
            options={SUPPORT_SECTIONS}
            value={section}
            onChange={setSection}
            label="Nutrition support sections"
          />
        </header>

        {section === "foods" ? (
          <>
            {group.notes.map((note) => (
              <p className="hj-nut-group-note" key={note}>
                <i className="ti ti-notes" aria-hidden />
                <span>{plainDashes(note)}</span>
              </p>
            ))}
            {groupFoods.some((food) => tableIds.has(food.id || food.name)) ? (
              <p className="hj-foodcard-ref">
                <i className="ti ti-table" aria-hidden />
                Foods already in the table above show their suggested use there.
              </p>
            ) : null}
            <div className="hj-foodcards">
              {groupFoods.map((food) => (
                <FoodCard
                  key={food.id || food.name}
                  food={food}
                  passages={matchPassages(food, packFood).slice(0, 3)}
                  inTable={tableIds.has(food.id || food.name)}
                />
              ))}
            </div>
            {limits.length ? (
              <details className="hj-nut-limit" open={printing || undefined}>
                <summary>
                  <i className="ti ti-hand-stop" aria-hidden />
                  Foods and habits to limit ({limits.length})
                  <i className="ti ti-chevron-down hj-classical-chev" aria-hidden />
                </summary>
                <div className="hj-foodcards">
                  {limits.map((food) => (
                    <FoodCard key={food.id || food.name} food={food} passages={[]} isLimit />
                  ))}
                </div>
              </details>
            ) : null}
          </>
        ) : null}
        {section === "7-day" || section === "21-day" ? (
          <MealPlan
            days={section === "7-day" ? 7 : 21}
            result={selected}
            foods={planFoods}
            topUp={planTopUp}
            systemName={group.systemName}
            sources={planSources}
            ageMonths={ageMonths}
          />
        ) : null}

        <p className="hj-nut-disclaimer">
          Educational nutrition support only. High or low lab values can have causes that food alone cannot correct;
          review the result with a qualified clinician.
        </p>
      </section>

      <NormalMarkers split={page.normals} open={printing} findings={findings} />
      <NotJudgedMarkers rows={page.normals.notJudged} open={printing} findings={findings} />
    </section>
  );
}
