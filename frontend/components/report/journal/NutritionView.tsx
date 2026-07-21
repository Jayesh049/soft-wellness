"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { apiUrl } from "../../../lib/api-base";
import { foodImage } from "../../../lib/food-images";
import { nutritionForElement, type ResolvedElementFix } from "../../../lib/nutrition-elements";
import { isVegFood, sourceLabel, type FoodItem } from "../../../lib/nutrition-kb";
import type { ElementOrganAnalysis } from "../../../lib/types";
import { passageProvenance, type ClassicalPassage } from "./shared";

type Passage = ClassicalPassage & { kind?: "food" | "yoga" };
type EvidencePack = { organ: string; label?: string; food: Passage[]; yoga: Passage[] };
type SupportSection = "foods" | "7-day" | "21-day";

type OrganGroup = {
  slug: string;
  name: string;
  analyses: ElementOrganAnalysis[];
  eat: FoodItem[];
  limit: FoodItem[];
};

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MEAL_SLOTS = ["Breakfast", "Lunch", "Dinner"];

function dedupeFoods(foods: FoodItem[]): FoodItem[] {
  return foods.filter((food, index) => foods.findIndex((candidate) => candidate.name === food.name) === index);
}

function groupByOrgan(needs: ElementOrganAnalysis[]): OrganGroup[] {
  const groups = new Map<string, OrganGroup>();
  for (const analysis of needs.filter((item) => item.status !== "normal")) {
    const slug = analysis.organSlug || "general";
    const group = groups.get(slug) ?? {
      slug,
      name: analysis.organName || slug,
      analyses: [],
      eat: [],
      limit: []
    };
    group.analyses.push(analysis);
    const fix = nutritionForElement(analysis.elementKey, analysis.status);
    if (fix) {
      group.eat.push(...fix.eat);
      group.limit.push(...(fix.goEasy ?? []));
    }
    groups.set(slug, group);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    eat: dedupeFoods(group.eat),
    limit: dedupeFoods(group.limit)
  }));
}

function matchPassages(food: FoodItem, pool: Passage[]): Passage[] {
  const words = food.name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 4 && !["with", "high", "rich", "good", "seed", "seeds"].includes(word));
  if (!words.length) return [];
  return pool.filter((passage) => words.some((word) => passage.quote.toLowerCase().includes(word)));
}

function PassageList({ items }: { items: Passage[] }) {
  return (
    <>
      {items.map((passage, index) => (
        <blockquote className="hj-passage" key={`${passage.sourceId}-${passage.lineStart}-${index}`}>
          <p>“{passage.quote}”</p>
          <cite>
            {passage.sourceTitle.replace(/\s*\(.*$/, "")}
            {passageProvenance(passage) ? ` · ${passageProvenance(passage)}` : ""}
            {passage.url ? (
              <>
                {" · "}
                <a
                  href={passage.url.replace(/\/download\//, "/details/").replace(/\/[^/]+_djvu\.txt$/, "")}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  archive ↗
                </a>
              </>
            ) : null}
          </cite>
        </blockquote>
      ))}
    </>
  );
}

function FoodPhoto({ food, compact = false }: { food: FoodItem; compact?: boolean }) {
  const image = foodImage(food.name, food.group);
  return (
    <a
      className={`hj-food-photo${compact ? " compact" : ""}`}
      href={image.attributionUrl}
      target="_blank"
      rel="noopener noreferrer"
      title={image.attribution}
      aria-label={`${food.name}: ${image.attribution}`}
    >
      <span aria-hidden>{food.emoji}</span>
      <img
        src={image.url}
        alt={food.name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={(event) => {
          event.currentTarget.style.display = "none";
        }}
      />
    </a>
  );
}

function FoodCard({ food, passages }: { food: FoodItem; passages: Passage[] }) {
  const diet = food.diet ?? "veg";
  const badge = diet === "veg" ? "Veg" : diet === "egg" ? "Egg" : "Non-veg";
  return (
    <article className="hj-foodcard">
      <div className="hj-foodcard-head">
        <FoodPhoto food={food} />
        <div>
          <strong className="hj-foodcard-name">{food.name}</strong>
          <span className={`hj-diet-badge d-${diet}`}>{badge}</span>
        </div>
      </div>
      <p className="hj-foodcard-why">{food.why}</p>
      {food.howToEat ? (
        <p className="hj-howto">
          <span className="hj-howto-lbl">Suggested use</span>
          {food.howToEat}
        </p>
      ) : null}
      <div className="hj-foodcard-srcs">
        {food.sourceRefs.map((source) => sourceLabel(source)).join(" · ")}
        <span> · Photo: Pexels</span>
      </div>
      {passages.length ? (
        <details className="hj-classical hj-food-texts">
          <summary>Evidence in the indexed books ({passages.length})</summary>
          <PassageList items={passages} />
        </details>
      ) : null}
    </article>
  );
}

function parseRange(text?: string): { low: number; high: number } | null {
  if (!text) return null;
  const match = text.replace(/,/g, "").match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (!match) return null;
  const low = Number(match[1]);
  const high = Number(match[2]);
  return Number.isFinite(low) && Number.isFinite(high) && high > low ? { low, high } : null;
}

function RangeGauge({ analysis }: { analysis: ElementOrganAnalysis }) {
  const range = parseRange(analysis.referenceText ?? analysis.printedRange);
  const value = analysis.measuredValue;
  if (!range || value === undefined) {
    return <p className="hj-nut-range-fallback">A numeric range was not available for this marker.</p>;
  }
  const span = range.high - range.low;
  const scaleMin = Math.min(0, range.low - span * 0.6, value);
  const scaleMax = Math.max(range.high + span * 0.6, value);
  const position = Math.max(2, Math.min(98, ((value - scaleMin) / (scaleMax - scaleMin)) * 100));
  const lowPosition = ((range.low - scaleMin) / (scaleMax - scaleMin)) * 100;
  const highPosition = ((range.high - scaleMin) / (scaleMax - scaleMin)) * 100;
  const style = {
    "--marker-position": `${position}%`,
    "--range-start": `${lowPosition}%`,
    "--range-end": `${highPosition}%`
  } as CSSProperties;

  return (
    <div className="hj-nut-gauge" style={style}>
      <div className="hj-nut-gauge-track">
        <span className="hj-nut-gauge-normal" />
        <i />
      </div>
      <div className="hj-nut-gauge-labels">
        <span>{range.low}</span>
        <strong>{value}</strong>
        <span>{range.high}</span>
      </div>
    </div>
  );
}

function formatValue(analysis: ElementOrganAnalysis): string {
  if (analysis.measuredValue === undefined) return "Not available";
  return `${analysis.measuredValue}${analysis.measuredUnit ? ` ${analysis.measuredUnit}` : ""}`;
}

function MarkerList({
  group,
  selectedKey,
  onSelect
}: {
  group: OrganGroup;
  selectedKey: string;
  onSelect: (key: string) => void;
}) {
  return (
    <section className="hj-nut-panel hj-nut-markers">
      <header>
        <strong>Disturbed markers</strong>
        <span>Abnormal results only</span>
      </header>
      <div className="hj-nut-marker-list">
        {group.analyses.map((analysis) => (
          <button
            type="button"
            key={`${analysis.elementKey}-${analysis.organSlug}`}
            className={selectedKey === analysis.elementKey ? "active" : ""}
            onClick={() => onSelect(analysis.elementKey)}
          >
            <i className={`s-${analysis.status}`} />
            <span>
              <strong>{analysis.elementName}</strong>
              <small>Report range: {analysis.referenceText ?? analysis.printedRange ?? "Not provided"}</small>
            </span>
            <b className={`s-${analysis.status}`}>{analysis.status}</b>
            <em>{formatValue(analysis)}</em>
          </button>
        ))}
      </div>
    </section>
  );
}

function SelectedMarker({ analysis, fix }: { analysis: ElementOrganAnalysis; fix: ResolvedElementFix | null }) {
  return (
    <section className="hj-nut-panel hj-nut-selected">
      <header>
        <span>Selected marker</span>
        <b className={`s-${analysis.status}`}>{analysis.status}</b>
      </header>
      <h2>{analysis.elementName}</h2>
      <div className="hj-nut-stat-grid">
        <div><span>Your value</span><strong>{formatValue(analysis)}</strong></div>
        <div><span>Report range</span><strong>{analysis.referenceText ?? analysis.printedRange ?? "Not provided"}</strong></div>
        <div><span>Status</span><strong className={`s-${analysis.status}`}>{analysis.band ?? analysis.status}</strong></div>
      </div>
      <RangeGauge analysis={analysis} />
      <p className="hj-nut-explanation">{fix?.why ?? analysis.whatItMeans}</p>
      {fix?.note ? <p className="hj-nut-medical-note">{fix.note}</p> : null}
    </section>
  );
}

function CorrectiveTable({ foods }: { foods: FoodItem[] }) {
  return (
    <section className="hj-nut-panel hj-nut-corrective">
      <header>
        <strong>Corrective nutrition support</strong>
        <span>{foods.length} relevant foods</span>
      </header>
      {foods.length ? (
        <div className="hj-nut-food-table">
          <div className="hj-nut-food-table-head">
            <span>Food</span><span>Why it may help</span><span>Suggested use</span><span>Evidence</span>
          </div>
          {foods.map((food) => (
            <div className="hj-nut-food-row" key={food.name}>
              <div><FoodPhoto food={food} compact /><strong>{food.name}</strong></div>
              <p>{food.why}</p>
              <p>{food.howToEat ?? "Include it as part of a balanced meal."}</p>
              <small>{food.sourceRefs.map((source) => sourceLabel(source)).join(", ")}</small>
            </div>
          ))}
        </div>
      ) : (
        <p className="hj-nut-no-foods">This marker needs medical review; a food-based correction is not appropriate.</p>
      )}
    </section>
  );
}

function MealPlan({
  days,
  marker,
  foods,
  sources
}: {
  days: 7 | 21;
  marker: ElementOrganAnalysis;
  foods: FoodItem[];
  sources: string[];
}) {
  const schedule = Array.from({ length: days }, (_, dayIndex) => ({
    day: dayIndex + 1,
    foods: MEAL_SLOTS.map((slot, slotIndex) => ({
      slot,
      food: foods[(dayIndex * MEAL_SLOTS.length + slotIndex) % Math.max(foods.length, 1)]
    })).filter((entry) => entry.food)
  }));

  if (!foods.length) {
    return <p className="hj-nut-no-foods">A meal plan is not generated because this marker requires medical management.</p>;
  }

  return (
    <div className="hj-nut-plan">
      <div className="hj-nut-plan-intro">
        <div>
          <span>{days}-day nutritional support plan</span>
          <strong>{marker.elementName} · {marker.status}</strong>
          <p>Built from foods linked to this disturbed marker and rotated for variety. It supports care; it does not guarantee normalization.</p>
        </div>
        <div className="hj-nut-plan-basis">
          <span>Plan evidence</span>
          <p>{sources.length ? sources.join(" · ") : "Relevant indexed nutrition sources"}</p>
        </div>
      </div>
      <div className="hj-nut-plan-grid">
        {schedule.map((day) => (
          <article key={day.day}>
            <header><span>Day {day.day}</span><small>{DAY_NAMES[(day.day - 1) % 7]}</small></header>
            {day.foods.map(({ slot, food }) => (
              <div className="hj-nut-plan-meal" key={`${day.day}-${slot}`}>
                <FoodPhoto food={food} compact />
                <div><small>{slot}</small><strong>{food.name}</strong></div>
              </div>
            ))}
          </article>
        ))}
      </div>
    </div>
  );
}

export function NutritionView({ needs, vegOnly }: { needs: ElementOrganAnalysis[]; vegOnly: boolean }) {
  const groups = useMemo(() => groupByOrgan(needs), [needs]);
  const [activeOrgan, setActiveOrgan] = useState(groups[0]?.slug ?? "");
  const [selectedKey, setSelectedKey] = useState(groups[0]?.analyses[0]?.elementKey ?? "");
  const [section, setSection] = useState<SupportSection>("foods");
  const [pack, setPack] = useState<EvidencePack | null>(null);

  const group = groups.find((item) => item.slug === activeOrgan) ?? groups[0];
  const selected = group?.analyses.find((item) => item.elementKey === selectedKey) ?? group?.analyses[0];
  const selectedFix = selected ? nutritionForElement(selected.elementKey, selected.status) : null;
  const selectedFoods = useMemo(() => {
    if (!selectedFix) return [];
    return vegOnly ? selectedFix.eat.filter(isVegFood) : selectedFix.eat;
  }, [selectedFix, vegOnly]);
  const allFoods = useMemo(() => {
    if (!group) return [];
    return vegOnly ? group.eat.filter(isVegFood) : group.eat;
  }, [group, vegOnly]);

  useEffect(() => {
    if (!group) return;
    if (!group.analyses.some((item) => item.elementKey === selectedKey)) {
      setSelectedKey(group.analyses[0]?.elementKey ?? "");
    }
  }, [group, selectedKey]);

  useEffect(() => {
    if (!group) return;
    let cancelled = false;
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

  if (!group || !selected) {
    return (
      <section className="hj-view">
        <p className="hj-empty">No disturbed nutrition markers were found in this report.</p>
      </section>
    );
  }

  const planSources = [
    ...(selectedFix?.sources ?? []).map(sourceLabel),
    ...(pack?.food ?? []).map((passage) => passage.sourceTitle.replace(/\s*\(.*$/, ""))
  ].filter((source, index, list) => list.indexOf(source) === index);

  return (
    <section className="hj-view hj-nutrition-v2">
      <nav className="hj-nut-organ-tabs" aria-label="Disturbed marker systems">
        {groups.map((item) => (
          <button
            type="button"
            key={item.slug}
            className={item.slug === group.slug ? "active" : ""}
            onClick={() => {
              setActiveOrgan(item.slug);
              setSelectedKey(item.analyses[0]?.elementKey ?? "");
              setSection("foods");
            }}
          >
            <span>{item.name}</span><b>{item.analyses.length} {item.analyses.length === 1 ? "issue" : "issues"}</b>
          </button>
        ))}
      </nav>

      <div className="hj-nut-primary">
        <MarkerList group={group} selectedKey={selected.elementKey} onSelect={setSelectedKey} />
        <SelectedMarker analysis={selected} fix={selectedFix} />
        <CorrectiveTable foods={selectedFoods} />
      </div>

      <section className="hj-nut-support">
        <header className="hj-nut-support-head">
          <div>
            <span>Nutrition support for {group.name}</span>
            <p>Choose the full food library or a marker-specific plan.</p>
          </div>
          <nav aria-label="Nutrition support sections">
            <button type="button" className={section === "foods" ? "active" : ""} onClick={() => setSection("foods")}>All foods for this system</button>
            <button type="button" className={section === "7-day" ? "active" : ""} onClick={() => setSection("7-day")}>7-day plan</button>
            <button type="button" className={section === "21-day" ? "active" : ""} onClick={() => setSection("21-day")}>21-day plan</button>
          </nav>
        </header>

        {section === "foods" ? (
          <>
            <div className="hj-foodcards">
              {allFoods.map((food) => (
                <FoodCard key={food.name} food={food} passages={matchPassages(food, pack?.food ?? []).slice(0, 3)} />
              ))}
            </div>
            {group.limit.length ? (
              <details className="hj-nut-limit">
                <summary>Foods and habits to limit ({group.limit.length})</summary>
                <div className="hj-foodcards">
                  {group.limit.map((food) => <FoodCard key={food.name} food={food} passages={[]} />)}
                </div>
              </details>
            ) : null}
          </>
        ) : null}
        {section === "7-day" ? <MealPlan days={7} marker={selected} foods={selectedFoods} sources={planSources} /> : null}
        {section === "21-day" ? <MealPlan days={21} marker={selected} foods={selectedFoods} sources={planSources} /> : null}

        <p className="hj-nut-disclaimer">
          Educational nutrition support only. High or low laboratory values can have causes that food alone cannot correct; review the result with a qualified clinician.
        </p>
      </section>
    </section>
  );
}
