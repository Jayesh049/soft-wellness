"use client";

import { nutritionForElement } from "../../lib/nutrition-elements";
import { sourceLabel, type FoodItem } from "../../lib/nutrition-kb";
import type { ReportPatient } from "../../lib/types";
import { Icon } from "../ds/icons";
import { plainDashes } from "../care/plain-dashes";

/** "Leafy greens (spinach, methi)" and "Leafy greens" are the same food: compare the base name. */
function baseName(name: string): string {
  return name.split(/[(/]/)[0]!.trim().toLowerCase();
}

/**
 * True when a list above already names this food, in any of its parts: "Moong dal"
 * is in "Green gram / moong dal", and "Sugar" in "Refined sugar & sweets". Each
 * side is compared only with the same side, so a food to go easy on is never
 * hidden because a food to eat has a similar name.
 */
function listedIn(name: string, shown: readonly string[]): boolean {
  const base = baseName(name);
  if (!base) return false;
  const word = new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
  return shown.some((s) =>
    s
      .toLowerCase()
      .split(/[()/&,]/)
      .map((part) => part.trim())
      .some((part) => part === base || word.test(part))
  );
}

function Chip({ f, easy }: { f: FoodItem; easy?: boolean }) {
  return (
    <span className={`nutri-chip${easy ? " easy" : ""}`} title={plainDashes(f.why)}>
      <span className="nutri-emoji" aria-hidden>{f.emoji}</span>
      {plainDashes(f.name)}
    </span>
  );
}

/**
 * Per-marker strip shown under each lab row. Flagged markers get the researched
 * "why" + corrective foods + go-easy + sources; normal markers get a compact
 * "keep it here with…" note. Foods named in `alreadyShown` (the organ's own
 * list just above) are not repeated here.
 */
export function ElementFoods({
  elementKey,
  status,
  patient,
  alreadyShown,
  alreadyCited
}: {
  elementKey: string;
  status: "low" | "normal" | "high" | "abnormal" | "informational" | "not-found";
  /** The report's patient: the foods follow the age (milk only under 6 months). */
  patient?: ReportPatient | null;
  /** Food names already listed on the page for this organ, by side: left out here so a list is shown once. */
  alreadyShown?: { eat: string[]; goEasy: string[] };
  /** Source ids already cited just above: only new ones are listed here. */
  alreadyCited?: string[];
}) {
  const fix = nutritionForElement(elementKey, status, patient);
  if (!fix) return null;
  const outOfRange = status === "low" || status === "high" || status === "abnormal";
  const shownEat = alreadyShown?.eat ?? [];
  const shownEasy = alreadyShown?.goEasy ?? [];
  const anyShown = shownEat.length + shownEasy.length > 0;
  const eat = fix.eat.filter((f) => !listedIn(f.name, shownEat));
  const goEasy = (fix.goEasy ?? []).filter((f) => !listedIn(f.name, shownEasy));
  const cited = new Set(alreadyCited ?? []);
  const sources = (fix.sources ?? []).filter((s) => !cited.has(s));

  // In range → one compact maintain line. An out-of-range marker with no plan
  // of its own is not "kept here": it shows its why and note below instead.
  if (fix.direction === "maintain" && !outOfRange) {
    if (eat.length === 0) return null;
    return (
      <div className="el-foods">
        <span className="el-foods-lbl ok">
          <Icon name="circle-check" size={13} /> Keep it in range with
        </span>
        <div className="nutri-chiprow">
          {eat.slice(0, 3).map((f) => (
            <Chip key={f.name} f={f} />
          ))}
        </div>
      </div>
    );
  }

  const verb = fix.direction === "low" ? "Raise it with" : fix.direction === "high" ? "Lower it with" : "A balanced plate";
  const whyTag = fix.direction === "maintain" ? "Out of range" : `Why it's ${fix.direction}`;
  return (
    <div className="el-foods flag">
      <div className="el-why">
        <span className="el-why-tag">{whyTag}:</span> {plainDashes(fix.why)}
      </div>
      {eat.length > 0 && (
        <>
          <span className="el-foods-lbl">
            {anyShown && fix.direction !== "maintain" ? "Other foods that may help" : verb}
          </span>
          <div className="nutri-chiprow">
            {eat.map((f) => (
              <Chip key={f.name} f={f} />
            ))}
          </div>
        </>
      )}
      {goEasy.length > 0 && (
        <>
          <span className="el-foods-lbl">{anyShown ? "Also go easy on" : "Go easy on"}</span>
          <div className="nutri-chiprow">
            {goEasy.map((f) => (
              <Chip key={f.name} f={f} easy />
            ))}
          </div>
        </>
      )}
      {fix.note && (
        <div className="el-foods-note">
          <Icon name="info" size={13} /> {plainDashes(fix.note)}
        </div>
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
