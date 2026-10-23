"use client";

import { nutritionForElement, ELEMENT_ORGAN, type ResolvedElementFix } from "../../lib/nutrition-elements";
import {
  foodDiet,
  helpText,
  sourceLabel,
  sourceMeta,
  ORGAN_SYSTEM_NAME,
  type FoodItem,
  type HelpInfo
} from "../../lib/nutrition-kb";
import { nutritionContextFor, splitHowToFix, type NutritionContext, type NutritionContextRow } from "../../lib/nutrition-context";
import type { ElementOrganAnalysis, OrganReport, ReportPatient } from "../../lib/types";
import { Icon } from "../ds/icons";
import { plainDashes } from "../care/plain-dashes";

/* ── shared by every food surface (DESIGN section 7) ─────────────────────────
   One report context per page and one doctor message per result, so the Lab
   results dialog, /care/foods, /care/elements, Body Health Lab, the organ steps
   and the consult share agree with the Health Journal for the same result. */

/**
 * The rows a report's food context is built from, the same on every page: the analyzed
 * results (what the Health Journal reads), else the organ report's measured values.
 */
export function nutritionRowsOf(
  medicalAnalysis?: readonly ElementOrganAnalysis[] | null,
  organReport?: Pick<OrganReport, "organs"> | null
): NutritionContextRow[] {
  if (medicalAnalysis?.length) return [...medicalAnalysis];
  return (organReport?.organs ?? []).flatMap((o) => o.elements.filter((e) => e.measuredValue !== undefined));
}

/** The report's food context (age, sex, pregnancy, kidneys, potassium, sodium, iron, warfarin, diabetes), built once per page. */
export function reportNutritionContext(
  session?: { organReport?: OrganReport | null; medicalAnalysis?: readonly ElementOrganAnalysis[] | null } | null
): NutritionContext {
  return nutritionContextFor(nutritionRowsOf(session?.medicalAnalysis, session?.organReport), session?.organReport?.patient ?? null);
}

const sentence = (s: string): string => {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

/** The plain line when neither the analyzer nor the app has a doctor line but the analyzer says it matters. */
export const GENERIC_DOCTOR_LINE = {
  urgent: "This result needs a doctor's review today.",
  soon: "Show this result to your doctor soon."
} as const;

/**
 * The ONE doctor message of a result (DESIGN 3, step 15): the analyzer's "When to see a doctor"
 * timing followed by the app's own doctor line. With neither, an urgent verdict (or a soon one,
 * unless the result is usually not a concern) gets one plain line.
 */
export function doctorMessage(
  timing: string | undefined,
  fix: ResolvedElementFix | null | undefined,
  urgency?: "routine" | "soon" | "urgent"
): string | undefined {
  const parts = [timing, fix?.doctor?.text].filter((s): s is string => Boolean(s?.trim())).map(sentence);
  if (parts.length) return parts.join(" ");
  if (urgency === "urgent") return GENERIC_DOCTOR_LINE.urgent;
  if (urgency === "soon" && fix?.help?.level !== "not-a-concern") return GENERIC_DOCTOR_LINE.soon;
  return undefined;
}

export type ResultSteps = {
  /** The analyzer's care steps (tests, causes, activity, smoking, alcohol). */
  care: string[];
  /** The analyzer's food, drink and supplement steps, set aside for the app's own foods (A11). */
  setAside: string[];
  /** The one doctor message. */
  doctor?: string;
};

/** The analyzer's steps for a result next to the app's foods: care steps kept, food steps set aside, one doctor message. */
export function resultSteps(
  howToFix: readonly string[] | undefined,
  fix: ResolvedElementFix | null | undefined,
  urgency?: "routine" | "soon" | "urgent"
): ResultSteps {
  const split = splitHowToFix(howToFix ?? []);
  const doctor = doctorMessage(split.doctorTiming, fix, urgency);
  return { care: split.care, setAside: split.food, ...(doctor ? { doctor } : {}) };
}

/**
 * The /care/elements text for a result that needs attention: the analyzer's care steps, how
 * much diet can help, "Try:" and the first foods (named as everyday foods for the body system
 * when diet has little effect, A5), the report's safety lines, then one doctor message. The
 * analyzer's food steps are never printed next to the app's foods.
 */
export function resultFixText(
  howToFix: readonly string[] | undefined,
  fix: ResolvedElementFix | null | undefined,
  urgency?: "routine" | "soon" | "urgent",
  systemName?: string
): string {
  if (!fix) return (howToFix ?? []).filter((s) => s.trim()).map(sentence).join(" ");
  if (fix.informational) return fix.why;
  const steps = resultSteps(howToFix, fix, urgency);
  const foods = fix.eat.slice(0, 4).map((f) => f.name).join(", ");
  const foodsLine = fix.supportOnly && systemName ? `Everyday foods for your ${systemName}: ${foods}.` : `Try: ${foods}.`;
  return [
    ...steps.care.map(sentence),
    ...(fix.help ? [sentence(helpText(fix.help))] : []),
    ...(foods ? [foodsLine] : []),
    ...fix.warnings.map(sentence),
    ...(steps.doctor ? [steps.doctor] : [])
  ].join(" ");
}

/* ── small shared pieces ─────────────────────────────────────────────────── */
const DIET_WORD = { veg: "Veg", egg: "Egg", nonveg: "Non-veg" } as const;

/** Veg, Egg or Non-veg on a food to eat (decision D6); habits, actions and plain drinks (water, milk) carry none. */
export function DietMark({ f }: { f: FoodItem }) {
  const diet = foodDiet(f);
  if (f.role === "habit" || f.role === "action" || (f.role === "drink" && diet === "veg")) return null;
  return <span className={`nutri-diet is-${diet}`}>{DIET_WORD[diet]}</span>;
}

/** How much diet can help this result, with its source (a link where the source has one). */
export function HelpChip({ help, className }: { help: HelpInfo; className?: string }) {
  return (
    <div className={`nutri-help is-${help.level}${className ? ` ${className}` : ""}`}>
      <span className="nutri-help-text">{plainDashes(helpText(help))}</span>
      {help.sourceRefs.length > 0 && (
        <span className="nutri-help-src">
          Source:{" "}
          {help.sourceRefs.map((id, i) => {
            const url = sourceMeta(id)?.url;
            const label = plainDashes(sourceLabel(id));
            return (
              <span key={id}>
                {i > 0 ? ", " : ""}
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    {label}
                  </a>
                ) : (
                  label
                )}
              </span>
            );
          })}
        </span>
      )}
    </div>
  );
}

/** The body system's name for the "Everyday foods for your ..." title. */
export function systemNameOf(elementKey: string, organSlug?: string): string {
  return ORGAN_SYSTEM_NAME[organSlug ?? ELEMENT_ORGAN[elementKey] ?? ""] ?? "body";
}

function Chip({ f, easy }: { f: FoodItem; easy?: boolean }) {
  return (
    <span className={`nutri-chip${easy ? " easy" : ""}`} title={plainDashes(f.why)}>
      <span className="nutri-emoji" aria-hidden>{f.emoji}</span>
      {plainDashes(f.name)}
      {easy ? null : <DietMark f={f} />}
    </span>
  );
}

/**
 * Per-result strip shown under each lab row. A result that needs attention gets its why, how
 * much diet can help, the foods (titled by the help level), go-easy, the report's safety lines,
 * one doctor line and sources; an in-range result gets a compact "keep it in range with" line.
 * Foods in `alreadyShown` (ids of the organ's own list just above) are not repeated here. The
 * child's age note is shown once by the organ's list (NutritionCard), not under every result.
 */
export function ElementFoods({
  elementKey,
  status,
  patient,
  ctx,
  alreadyShown,
  alreadyCited,
  alreadyNoted
}: {
  elementKey: string;
  status: "low" | "normal" | "high" | "abnormal" | "informational" | "not-found";
  /** The report's patient: the foods follow the age (milk only under 6 months). */
  patient?: ReportPatient | null;
  /** The report's food context (reportNutritionContext), the same one every surface passes. */
  ctx?: NutritionContext;
  /** Food ids already listed on the page for this organ, by side: left out here so a list is shown once. */
  alreadyShown?: { eat: string[]; goEasy: string[] };
  /** Source ids already cited just above: only new ones are listed here. */
  alreadyCited?: string[];
  /** The note of the organ's own list just above: a safety line it already says is not repeated here. */
  alreadyNoted?: string;
}) {
  const fix = nutritionForElement(elementKey, status, patient, ctx ? { ctx } : {});
  if (!fix || fix.informational) return null;
  const outOfRange = status === "low" || status === "high" || status === "abnormal";
  const shownEat = new Set(alreadyShown?.eat ?? []);
  const shownEasy = new Set(alreadyShown?.goEasy ?? []);
  const anyShown = shownEat.size + shownEasy.size > 0;
  const eat = fix.eat.filter((f) => !shownEat.has(f.id));
  const goEasy = fix.goEasy.filter((f) => !shownEasy.has(f.id));
  const cited = new Set(alreadyCited ?? []);
  const sources = fix.sources.filter((s) => !cited.has(s));

  // In range: one compact line.
  if (!outOfRange) {
    if (eat.length === 0) return null;
    return (
      <div className="el-foods">
        <span className="el-foods-lbl ok">
          <Icon name="circle-check" size={13} /> Keep it in range with
        </span>
        <div className="nutri-chiprow">
          {eat.slice(0, 3).map((f) => (
            <Chip key={f.id} f={f} />
          ))}
        </div>
      </div>
    );
  }

  const system = systemNameOf(elementKey);
  const support = fix.supportOnly;
  const title = support
    ? `${anyShown ? "Other everyday" : "Everyday"} foods for your ${system}`
    : anyShown
      ? "Other foods that may help"
      : "Foods that may help";
  const whyTag = fix.direction === "maintain" ? "Out of range" : `Why it's ${fix.direction}`;
  return (
    <div className="el-foods flag">
      <div className="el-why">
        <span className="el-why-tag">{whyTag}:</span> {plainDashes(fix.why)}
      </div>
      {fix.help && <HelpChip help={fix.help} />}
      {eat.length > 0 ? (
        <>
          <span className="el-foods-lbl">{title}</span>
          <div className="nutri-chiprow">
            {eat.map((f) => (
              <Chip key={f.id} f={f} />
            ))}
          </div>
          {support && (
            <p className="el-foods-note">
              They support your {system}; they do not treat this result.
            </p>
          )}
        </>
      ) : (
        <p className="el-foods-note">
          <Icon name="circle-check" size={13} /> The foods above cover this result.
        </p>
      )}
      {goEasy.length > 0 && (
        <>
          <span className="el-foods-lbl">{anyShown ? "Also go easy on" : "Go easy on"}</span>
          <div className="nutri-chiprow">
            {goEasy.map((f) => (
              <Chip key={f.id} f={f} easy />
            ))}
          </div>
        </>
      )}
      {[fix.note, ...fix.warnings].filter((n): n is string => typeof n === "string" && n.length > 0 && !(alreadyNoted ?? "").includes(n)).map((n) => (
        <div className="el-foods-note" key={n}>
          <Icon name="info" size={13} /> {plainDashes(n)}
        </div>
      ))}
      {fix.doctor && (
        <p className={`el-foods-doctor is-${fix.doctor.urgency ?? "routine"}`}>
          <Icon name="stethoscope" size={14} /> <span>{plainDashes(fix.doctor.text)}</span>
        </p>
      )}
      {sources.length > 0 && (
        <div className="nutri-srcs">
          <span className="nutri-srcs-lbl">{cited.size ? "More sources" : "Sources"}</span>
          {sources.map((s) => (
            <span className="nutri-src" key={s}>{plainDashes(sourceLabel(s))}</span>
          ))}
        </div>
      )}
    </div>
  );
}
