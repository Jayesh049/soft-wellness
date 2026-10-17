"use client";

/**
 * Care · Foods & Nutrition — per detected condition / organ, a 2-column
 * "Eat more / Go easy on" card with a tip + sources. Driven by the analyzed
 * report (loadReportOrganSession) + the curated nutrition KB.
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
  type NutritionEntry
} from "../../lib/nutrition-kb";
import type { OrganReport, DiseaseHit } from "../../lib/types";
import { LeafLoader } from "../ui/LeafLoader";

const EMOJI: Record<string, string> = {
  liver: "🍃", "liver-disease": "🍃",
  kidney: "💧", "kidney-disease": "💧",
  heart: "🫀", "heart-disease": "🫀", hypertension: "🫀",
  pancreas: "🩸", diabetes: "🩸",
  thyroid: "🦋", blood: "🩸", lungs: "🫁", bone: "🦴",
  immune: "🛡️", brain: "🧠", stroke: "🧠",
  reproductive: "🧬", "for-age": "🍼"
};
const emojiFor = (key: string) => EMOJI[key] ?? "🍽️";

type Card = { id: string; name: string; em: string; entry: NutritionEntry; sub?: string };

function FoodCard({ c }: { c: Card }) {
  const srcs = entrySourceRefs(c.entry);
  return (
    <div className="aa-card fd-card" id={c.id}>
      <div className="fd-head">
        <span className="em">{c.em}</span>
        <div>
          <h3>{c.name}</h3>
          <span>{c.sub ?? "Personalised from your report findings"}</span>
        </div>
      </div>
      <div className="fd-cols">
        <div className="fd-col">
          <div className="lbl eat">✅ Eat more</div>
          <div className="fd-items">
            {c.entry.eat.map((it) => (
              <div className="fd-item eat" key={it.name}>
                <span className="em">{it.emoji}</span>
                <div><b>{it.name}</b><span>{it.why}</span></div>
              </div>
            ))}
          </div>
        </div>
        <div className="fd-col">
          <div className="lbl avoid">⚠️ Go easy on</div>
          <div className="fd-items">
            {c.entry.goEasy.map((it) => (
              <div className="fd-item avoid" key={it.name}>
                <span className="em">{it.emoji}</span>
                <div><b>{it.name}</b><span>{it.why}</span></div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {c.entry.note && (
        <div className="fd-tip"><span className="em">💡</span><div>{c.entry.note}</div></div>
      )}
      {srcs.length > 0 && (
        <div className="aa-srcs">
          <span className="lbl">Sources</span>
          {srcs.map((s) => <span key={s} className="aa-chip src">{sourceLabel(s)}</span>)}
        </div>
      )}
    </div>
  );
}

export function CareFoods() {
  const [report, setReport] = useState<OrganReport | null>(null);
  const [diseases, setDiseases] = useState<DiseaseHit[] | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const s = loadReportOrganSession();
    if (s?.organReport?.organs?.length) {
      setReport(s.organReport);
      setDiseases(s.detectedDiseases ?? null);
    }
    setReady(true);
  }, []);

  const cards = useMemo<Card[]>(() => {
    if (!report) return [];
    const food = nutritionForReport(report, diseases);
    const seen = new Set<string>();
    const out: Card[] = [];
    // A baby's feeding for the age comes first (milk only under 6 months).
    if (food.forAge) {
      out.push({ id: "for-age", name: food.forAge.title, em: emojiFor("for-age"), entry: food.forAge.entry, sub: "For the baby's age (WHO)" });
    }
    for (const d of food.byDisease) {
      if (seen.has(d.slug)) continue;
      seen.add(d.slug);
      out.push({ id: d.slug, name: d.name, em: emojiFor(d.slug), entry: d.entry });
    }
    for (const o of food.byOrgan) {
      if (seen.has(o.organSlug)) continue;
      seen.add(o.organSlug);
      out.push({ id: o.organSlug, name: o.organName, em: emojiFor(o.organSlug), entry: o.entry });
    }
    return out;
  }, [report, diseases]);

  if (!ready)
    return (
      <div className="aa-wrap">
        <LeafLoader overlay label="Loading…" sub="Nutrition" />
      </div>
    );

  if (!report) {
    return (
      <div className="care-empty">
        <div className="care-empty-card">
          <div className="care-empty-emoji">🥗</div>
          <h2>No food plan yet</h2>
          <p>Analyze a lab report first — then your personalised foods plan appears here.</p>
          <a className="aa-btn aa-btn-pri" href="/report">Open Report Analyzer →</a>
        </div>
      </div>
    );
  }

  // A report was analysed but no value is out of range: say so, never "analyze a report first".
  if (cards.length === 0) {
    const nothingRead = report.organsWithData === 0;
    return (
      <div className="care-empty">
        <div className="care-empty-card">
          <div className="care-empty-emoji">🥗</div>
          <h2>{nothingRead ? "No values read" : "No food changes needed"}</h2>
          <p>
            {nothingRead
              ? "No lab values were read from this report, so there is no food plan. Upload the lab's original PDF or a clearer scan."
              : "Every value we read on this report is in range, so there is no personalised food plan. Keep a balanced plate."}
          </p>
          <a className="aa-btn aa-btn-pri" href="/report">Back to report →</a>
        </div>
      </div>
    );
  }

  const patient = report.patient ?? null;
  const ageText = patientAgeText(patient);
  const ageCaption = isChildPatient(patient)
    ? `Shown for a child of ${ageText ?? "the age on the report"}: foods that do not suit this age are left out, and portions are set by the paediatrician.`
    : ageMonthsOf(patient) === null
      ? "The report does not show an age, so these are adult food lists. If this report is for a child, follow the paediatrician's advice instead."
      : null;

  return (
    <div className="aa-scroll">
      <div className="aa-wrap">
        <a className="cp-back" href="/report">← Back to report</a>
        <div className="aa-pagehead">
          <div>
            <h2>Foods &amp; Nutrition 🥗</h2>
            <p className="sub">Diet guidance tailored to your results — which foods help, which to limit, and how to take them. Combines clinical nutrition with Ayurvedic wisdom.</p>
          </div>
          <div className="aa-tags">
            <span className="aa-pill">🍎 {cards.length} plans</span>
            <span className="aa-pill amber">🌿 Ayurveda + clinical</span>
          </div>
        </div>
        {ageCaption ? <p className="aa-disc fd-age-note">{ageCaption}</p> : null}
        <div className="cp-jump">
          {cards.map((c) => <a key={c.id} href={`#${c.id}`}>{c.em} {c.name}</a>)}
        </div>
        {cards.map((c) => <FoodCard key={c.id} c={c} />)}
        <p className="aa-disc">Educational guidance only — confirm any major dietary change with your doctor or dietitian, especially if you have allergies or take medication.</p>
      </div>
    </div>
  );
}
