"use client";

/**
 * Care · Foods and nutrition: per detected condition / organ, a 2-column
 * "Eat more / Go easy on" card with a tip + sources. Driven by the analyzed
 * report (loadReportOrganSession) + the curated nutrition KB, through the same
 * report context as the Health Journal, so an organ's foods match its Nutrition
 * group. An organ card first says how much diet can help each of its results.
 * A plan whose food lists are the same as an earlier one is listed once and
 * pointed to.
 */
import { useEffect, useMemo, useState } from "react";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import {
  nutritionForReport,
  entrySourceRefs,
  sourceLabel,
  ageMonthsOf,
  isChildPatient,
  patientAgeText,
  CHILD_PORTION_NOTE,
  ORGAN_SYSTEM_NAME,
  type NutritionEntry
} from "../../lib/nutrition-kb";
import type { NutritionContext } from "../../lib/nutrition-context";
import type { OrganReport, DiseaseHit } from "../../lib/types";
import { DietMark, HelpChip, reportNutritionContext } from "../report/ElementFoods";
import { PageHeader } from "../ds/PageHeader";
import { Button } from "../ds/Button";
import { EmptyState, Skeleton } from "../ds/States";
import { Reveal } from "../ds/Reveal";
import { Icon, type IconName } from "../ds/icons";
import { plainDashes } from "./plain-dashes";

/** Line icons in place of the emoji titles, by organ or condition. */
const ICON: Record<string, IconName> = {
  liver: "leaf", "liver-disease": "leaf",
  kidney: "droplets", "kidney-disease": "droplets",
  heart: "heart-pulse", "heart-disease": "heart-pulse", hypertension: "heart-pulse",
  pancreas: "droplet", diabetes: "droplet",
  thyroid: "activity", blood: "droplet", lungs: "lungs", bone: "bone",
  immune: "shield-check", brain: "brain", stroke: "brain",
  reproductive: "flower-2", "for-age": "sprout"
};
const iconFor = (key: string): IconName => ICON[key] ?? "salad";

type Card = { id: string; name: string; icon: IconName; entry: NutritionEntry; sub?: string; organSlug?: string };

/** Two plans with the same foods to eat and to go easy on are one list (compared by food id). */
function foodsKey(entry: NutritionEntry): string {
  return `${entry.eat.map((f) => f.id).join("|")}#${entry.goEasy.map((f) => f.id).join("|")}`;
}

/** "How much diet can help" each result behind an organ card, with its one doctor line. */
function ResultsHelp({ entry }: { entry: NutritionEntry }) {
  const results = entry.results ?? [];
  if (!results.length) return null;
  return (
    <div className="fd-results">
      <div className="lbl">
        <Icon name="info" size={16} /> How much diet can help
      </div>
      <ul>
        {results.map((r) => (
          <li key={r.key}>
            <span className="fd-result-name">
              <b>{plainDashes(r.name)}</b> <span className={`fd-dir is-${r.direction}`}>{r.direction === "low" ? "Low" : "High"}</span>
            </span>
            <HelpChip help={r.help} className="fd-help" />
            {r.doctor ? (
              <span className="fd-doctor">
                <Icon name="stethoscope" size={14} /> {plainDashes(r.doctor.text)}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CareHeader({ count }: { count?: number }) {
  return (
    <>
      <a className="cp-back" href="/report">
        <Icon name="arrow-left" size={15} /> Report Analyzer
      </a>
      <PageHeader
        eyebrow="Care"
        title="Foods and nutrition"
        description="Foods that may help, and foods to go easy on, for what your report found. Clinical nutrition and Ayurveda together."
        aside={count ? <span className="care-count">{count === 1 ? "1 food plan" : `${count} food plans`}</span> : undefined}
      />
    </>
  );
}

function FoodCard({ c, index, child }: { c: Card; index: number; child: boolean }) {
  const srcs = entrySourceRefs(c.entry);
  // For a child the page says once, above the cards, that the pediatrician sets portions.
  const note = child ? c.entry.note?.replace(CHILD_PORTION_NOTE, "").trim() : c.entry.note;
  // Diet has little effect on every result of this organ: everyday foods, never "foods that treat it".
  const system = c.organSlug ? ORGAN_SYSTEM_NAME[c.organSlug] : undefined;
  const support = Boolean(c.entry.supportOnly && system);
  return (
    <Reveal as="article" className="aa-card fd-card" id={c.id} index={index % 3} aria-labelledby={`${c.id}-h`}>
      <div className="fd-head">
        <span className="care-ico" aria-hidden>
          <Icon name={c.icon} size={22} />
        </span>
        <div>
          <h2 id={`${c.id}-h`}>{plainDashes(c.name)}</h2>
          <span>{c.sub ?? "Based on your report"}</span>
        </div>
      </div>
      <ResultsHelp entry={c.entry} />
      <div className="fd-cols">
        <div className="fd-col">
          <div className="lbl eat">
            <Icon name="circle-check" size={16} /> {support ? `Everyday foods for your ${system}` : "Eat more"}
          </div>
          {support && (c.entry.results?.length ?? 0) > 0 ? (
            <p className="fd-support">
              They support your {system}; they do not treat {(c.entry.results?.length ?? 0) === 1 ? "this result" : "these results"}.
            </p>
          ) : null}
          <div className="fd-items">
            {c.entry.eat.map((it) => (
              <div className="fd-item eat" key={it.id}>
                <span className="em" aria-hidden>{it.emoji}</span>
                <div>
                  <b>{plainDashes(it.name)}</b> <DietMark f={it} />
                  <span>{plainDashes(it.why)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        {/* No "Go easy on" heading over an empty column. */}
        {c.entry.goEasy.length ? (
          <div className="fd-col">
            <div className="lbl avoid">
              <Icon name="triangle-alert" size={16} /> Go easy on
            </div>
            <div className="fd-items">
              {c.entry.goEasy.map((it) => (
                <div className="fd-item avoid" key={it.id}>
                  <span className="em" aria-hidden>{it.emoji}</span>
                  <div><b>{plainDashes(it.name)}</b><span>{plainDashes(it.why)}</span></div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      {note && (
        <div className="fd-tip">
          <Icon name="lightbulb" size={17} />
          <div>{plainDashes(note)}</div>
        </div>
      )}
      {srcs.length > 0 && (
        <div className="aa-srcs">
          <span className="lbl">Sources</span>
          {srcs.map((s) => <span key={s} className="aa-chip src">{plainDashes(sourceLabel(s))}</span>)}
        </div>
      )}
    </Reveal>
  );
}

/** A plan with the same foods as one above: named here, the list shown once. */
function SameFoodsCard({ c, same, index }: { c: Card; same: Card; index: number }) {
  return (
    <Reveal as="article" className="aa-card fd-card fd-card--same" id={c.id} index={index % 3} aria-labelledby={`${c.id}-h`}>
      <div className="fd-head">
        <span className="care-ico" aria-hidden>
          <Icon name={c.icon} size={22} />
        </span>
        <div>
          <h2 id={`${c.id}-h`}>{plainDashes(c.name)}</h2>
          <span>
            Same foods as <a href={`#${same.id}`}>{plainDashes(same.name)}</a>, listed once above.
          </span>
        </div>
      </div>
      <ResultsHelp entry={c.entry} />
    </Reveal>
  );
}

export function CareFoods() {
  const [report, setReport] = useState<OrganReport | null>(null);
  const [diseases, setDiseases] = useState<DiseaseHit[] | null>(null);
  // The report's food context, built from the same rows as the Health Journal's.
  const [ctx, setCtx] = useState<NutritionContext | undefined>(undefined);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const s = loadReportOrganSession();
    if (s?.organReport?.organs?.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the saved report from sessionStorage after mount; the server render has none
      setReport(s.organReport);
      setDiseases(s.detectedDiseases ?? null);
      setCtx(reportNutritionContext(s));
    }
    setReady(true);
  }, []);

  const food = useMemo(() => (report ? nutritionForReport(report, diseases, { ctx }) : null), [report, diseases, ctx]);

  const cards = useMemo<Card[]>(() => {
    if (!food) return [];
    const seen = new Set<string>();
    const out: Card[] = [];
    // A baby's feeding for the age comes first (milk only under 6 months).
    if (food.forAge) {
      out.push({ id: "for-age", name: food.forAge.title, icon: iconFor("for-age"), entry: food.forAge.entry, sub: "For the baby's age (WHO)" });
    }
    for (const d of food.byDisease) {
      if (seen.has(d.slug)) continue;
      seen.add(d.slug);
      out.push({ id: d.slug, name: d.name, icon: iconFor(d.slug), entry: d.entry });
    }
    for (const o of food.byOrgan) {
      if (seen.has(o.organSlug)) continue;
      seen.add(o.organSlug);
      out.push({ id: o.organSlug, name: o.organName, icon: iconFor(o.organSlug), entry: o.entry, organSlug: o.organSlug });
    }
    return out;
  }, [food]);

  /** For each card, the earlier card with the same food lists, if any. */
  const sameAs = useMemo(() => {
    const first = new Map<string, Card>();
    return cards.map((c) => {
      const key = foodsKey(c.entry);
      const earlier = first.get(key);
      if (!earlier) first.set(key, c);
      return earlier ?? null;
    });
  }, [cards]);

  if (!ready)
    return (
      <div className="aa-wrap care-page ds-stack" aria-label="Loading your food plan">
        <Skeleton h={40} w="40%" />
        <Skeleton h={320} r={18} />
      </div>
    );

  if (!report) {
    return (
      <div className="aa-wrap care-page">
        <CareHeader />
        <EmptyState
          icon="salad"
          title="No food plan yet"
          description="Analyze a lab report first. Your food plan then appears here."
          action={
            <Button variant="primary" href="/report" iconRight="arrow-right">
              Open Report Analyzer
            </Button>
          }
        />
      </div>
    );
  }

  // A report was analysed but no value is out of range: say so, never "analyze a report first".
  if (cards.length === 0) {
    const nothingRead = report.organsWithData === 0;
    return (
      <div className="aa-wrap care-page">
        <CareHeader />
        <EmptyState
          icon="salad"
          title={nothingRead ? "No values read" : "No food changes needed"}
          description={
            nothingRead
              ? "No lab values were read from this report, so there is no food plan. Upload the lab's original PDF or a clearer scan."
              : "Every value we read on this report is in range, so there is no food plan for it. Keep a balanced plate."
          }
          action={
            <Button variant="primary" href="/report" iconRight="arrow-right">
              Open Report Analyzer
            </Button>
          }
        />
      </div>
    );
  }

  const patient = report.patient ?? null;
  const ageText = patientAgeText(patient);
  const ageCaption = isChildPatient(patient)
    ? `Shown for a child of ${ageText ?? "the age on the report"}: foods that do not suit this age are left out, and portions are set by the pediatrician.`
    : ageMonthsOf(patient) === null
      ? "The report does not show an age, so these are adult food lists. If this report is for a child, follow the pediatrician's advice instead."
      : null;

  return (
    <div className="aa-wrap care-page">
      {/* Plans that repeat another's foods are not counted twice. */}
      <CareHeader count={sameAs.filter((same) => !same).length} />
      {ageCaption ? (
        <p className="care-note fd-age-note">
          <Icon name="info" size={16} />
          <span>{ageCaption}</span>
        </p>
      ) : null}
      {/* Report-level lines (pregnancy, warfarin) are said once, here, not on every card. */}
      {(food?.notes ?? []).map((n) => (
        <p className="care-note fd-report-note" key={n}>
          <Icon name="info" size={16} />
          <span>{plainDashes(n)}</span>
        </p>
      ))}
      <nav className="cp-jump" aria-label="Jump to a food plan">
        {cards.map((c) => (
          <a key={c.id} href={`#${c.id}`}>
            <Icon name={c.icon} size={14} /> {plainDashes(c.name)}
          </a>
        ))}
      </nav>
      {cards.map((c, i) => {
        const same = sameAs[i];
        return same ? (
          <SameFoodsCard key={c.id} c={c} same={same} index={i} />
        ) : (
          <FoodCard key={c.id} c={c} index={i} child={isChildPatient(patient)} />
        );
      })}
      <p className="aa-disc">
        Educational guidance only. Check any major change to what you eat with your doctor or dietitian, especially if you have
        allergies or take medication.
      </p>
    </div>
  );
}
