"use client";

import { nutritionForElement } from "../../lib/nutrition-elements";
import { sourceLabel, type FoodItem } from "../../lib/nutrition-kb";

function Chip({ f, easy }: { f: FoodItem; easy?: boolean }) {
  return (
    <span className={`nutri-chip${easy ? " easy" : ""}`} title={f.why}>
      <span className="nutri-emoji" aria-hidden>{f.emoji}</span>
      {f.name}
    </span>
  );
}

/**
 * Per-marker strip shown under each lab row. Flagged markers get the researched
 * "why" + corrective foods + go-easy + sources; normal markers get a compact
 * "keep it here with…" note.
 */
export function ElementFoods({
  elementKey,
  status
}: {
  elementKey: string;
  status: "low" | "normal" | "high" | "abnormal" | "informational" | "not-found";
}) {
  const fix = nutritionForElement(elementKey, status);
  if (!fix) return null;

  // Normal → one compact maintain line.
  if (fix.direction === "maintain") {
    if (fix.eat.length === 0) return null;
    return (
      <div className="el-foods">
        <span className="el-foods-lbl ok">✅ Keep it here with</span>
        <div className="nutri-chiprow">
          {fix.eat.slice(0, 3).map((f) => (
            <Chip key={f.name} f={f} />
          ))}
        </div>
      </div>
    );
  }

  const verb = fix.direction === "low" ? "Raise it with" : "Lower it with";
  return (
    <div className="el-foods flag">
      <div className="el-why">
        <span className="el-why-tag">🔎 Why it&apos;s {fix.direction}</span> {fix.why}
      </div>
      {fix.eat.length > 0 && (
        <>
          <span className="el-foods-lbl">🍎 {verb}</span>
          <div className="nutri-chiprow">
            {fix.eat.map((f) => (
              <Chip key={f.name} f={f} />
            ))}
          </div>
        </>
      )}
      {fix.goEasy && fix.goEasy.length > 0 && (
        <>
          <span className="el-foods-lbl">Go easy on</span>
          <div className="nutri-chiprow">
            {fix.goEasy.map((f) => (
              <Chip key={f.name} f={f} easy />
            ))}
          </div>
        </>
      )}
      {fix.note && <div className="el-foods-note">⚕️ {fix.note}</div>}
      {fix.sources && fix.sources.length > 0 && (
        <div className="nutri-srcs">
          <span className="nutri-srcs-lbl">Sources</span>
          {fix.sources.map((s) => (
            <span className="nutri-src" key={s}>{sourceLabel(s)}</span>
          ))}
        </div>
      )}
    </div>
  );
}
