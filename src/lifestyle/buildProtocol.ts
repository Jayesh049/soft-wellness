/**
 * 7 / 14 / 21-day practice protocol builder.
 *
 * Takes the organs flagged by the report and composes a day-by-day schedule
 * from the named practices in practiceRegistry.ts.
 *
 * Design rules (all deterministic — same input always gives the same plan):
 *  1. Progression by week
 *       Week 1  Foundation   — beginner practices only, short holds.
 *       Week 2  Build        — intermediate practices unlock, an exercise block
 *                              is added, rounds go up.
 *       Week 3  Consolidate  — full sequence plus a weekly restorative session.
 *  2. Every 7th day is a lighter recovery day (restorative + breath only).
 *     Classical texts and modern training science agree on this.
 *  3. Safety first — a practice is dropped when its own cautions conflict with
 *     a flagged organ (e.g. Kapalabhati is excluded when the heart panel is
 *     flagged, because its caution names high blood pressure / heart disease).
 *  4. Shavasana always closes the morning block.
 */
import { PRACTICES, practicesForOrgan, type Practice, type PracticeKind } from "./practiceRegistry.js";

export type ProtocolLength = 7 | 14 | 21;

export type ScheduledItem = {
  practiceId: string;
  name: string;
  english: string;
  kind: PracticeKind;
  durationText: string;
  minutes: number;
  /** Why this practice is in *this* plan — the organ it was selected for. */
  forOrgan: string;
};

export type ScheduleBlock = {
  slot: "morning" | "evening";
  title: string;
  items: ScheduledItem[];
  minutes: number;
};

export type ProtocolDay = {
  day: number;
  week: 1 | 2 | 3;
  phase: string;
  /** "recovery" days are deliberately light. */
  intensity: "build" | "recovery";
  focus: string;
  blocks: ScheduleBlock[];
  minutes: number;
};

export type Protocol = {
  days: ProtocolLength;
  organs: string[];
  /** Practices excluded for safety, with the reason — shown in the UI. */
  excluded: Array<{ name: string; reason: string }>;
  phases: Array<{ week: number; name: string; goal: string }>;
  schedule: ProtocolDay[];
  /** Distinct practices used, so the UI can render one card per practice. */
  practiceIds: string[];
  totalMinutes: number;
};

/**
 * Organ → caution keywords that make a practice unsafe to auto-schedule.
 * Kept conservative: we only exclude when the practice's own caution text
 * names the risk.
 */
/** "Avoid ... in pregnancy" or "... in late pregnancy" in a practice's cautions, never "Gentle in pregnancy". */
const PREGNANCY_CAUTION = /\bavoid\b[^.;]*\bpregnancy\b/i;

const ORGAN_CONTRAINDICATIONS: Record<string, RegExp> = {
  heart: /high blood pressure|hypertension|heart disease/i,
  brain: /glaucoma|epilepsy/i,
  lungs: /asthma|respiratory infection/i,
  // Not an organ: a report that states a pregnancy (review 2026-10-24). The registry's own
  // "Avoid ... in pregnancy" cautions: lying on the belly, deep twists, pressure on the abdomen,
  // forceful breathing. /care/yoga and the Ayurveda card read it; no report organ is "pregnancy".
  pregnancy: PREGNANCY_CAUTION
};

/** Letters only, without "a", as frontend/lib/practice-safety.ts matches names ("Kapalabhati", "Kapalbhati"). */
const practiceNameKey = (text: string): string => text.toLowerCase().replace(/[^a-z]/g, "").replace(/a/g, "");

/**
 * True when a free-text practice name ("Mandukasana (Frog Pose)") is a registry practice whose
 * caution says to avoid it in pregnancy: the Ayurveda card leaves it out for a pregnancy.
 */
export function avoidInPregnancy(practiceName: string): boolean {
  const key = practiceNameKey(practiceName);
  if (!key) return false;
  return PRACTICES.some(
    (p) =>
      PREGNANCY_CAUTION.test(p.cautions.join(" ")) &&
      [...p.name.split("/"), p.english]
        .map(practiceNameKey)
        .filter((k) => k.length >= 4)
        .some((k) => key.includes(k))
  );
}

const PHASES = [
  { week: 1, name: "Foundation", goal: "Build the habit. Gentle practices, short holds, no strain." },
  { week: 2, name: "Build", goal: "Add load — longer holds, stronger breath work, a movement block." },
  { week: 3, name: "Consolidate", goal: "Full sequence plus deep rest. This is the pattern you keep." }
];

function safetyFilter(organs: string[]): { keep: (p: Practice) => boolean; excluded: Protocol["excluded"] } {
  const excluded: Protocol["excluded"] = [];
  const rules = organs.map((o) => ORGAN_CONTRAINDICATIONS[o]).filter(Boolean) as RegExp[];
  const blocked = new Set<string>();
  if (rules.length) {
    for (const p of PRACTICES) {
      const cautionText = p.cautions.join(" ");
      const hit = rules.find((r) => r.test(cautionText));
      if (hit) {
        blocked.add(p.id);
        excluded.push({
          name: `${p.name} (${p.english})`,
          reason: `Excluded because its caution conflicts with your flagged panel — "${
            p.cautions.find((c) => hit.test(c)) ?? p.cautions[0]
          }"`
        });
      }
    }
  }
  return { keep: (p) => !blocked.has(p.id), excluded };
}

/**
 * The practices safetyFilter leaves out for each organ it has a rule for, with
 * the caution that rules each one out. scripts/export-practice-safety.ts writes
 * this to frontend/lib/practice-safety.json, so /care/yoga leaves out the same
 * practices as the plan (tests/test-yoga-safety.ts fails when the two differ).
 */
export function practiceSafetyExport(): {
  generatedBy: string;
  byOrgan: Record<string, Array<{ id: string; name: string; english: string; caution: string }>>;
} {
  const byOrgan: Record<string, Array<{ id: string; name: string; english: string; caution: string }>> = {};
  for (const [organ, rule] of Object.entries(ORGAN_CONTRAINDICATIONS)) {
    byOrgan[organ] = PRACTICES.filter((p) => rule.test(p.cautions.join(" "))).map((p) => ({
      id: p.id,
      name: p.name,
      english: p.english,
      caution: p.cautions.find((c) => rule.test(c)) ?? p.cautions[0] ?? ""
    }));
  }
  return { generatedBy: "scripts/export-practice-safety.ts from src/lifestyle/buildProtocol.ts", byOrgan };
}

/** Round-robin pick across organs so no single organ dominates the plan. */
function poolFor(organs: string[], kind: PracticeKind, keep: (p: Practice) => boolean): ScheduledItem[] {
  const perOrgan = organs.map((o) => practicesForOrgan(o, kind).filter(keep));
  const out: ScheduledItem[] = [];
  const used = new Set<string>();
  let i = 0;
  while (out.length < 40 && perOrgan.some((list) => i < list.length)) {
    for (let o = 0; o < perOrgan.length; o++) {
      const p = perOrgan[o]?.[i];
      if (!p || used.has(p.id)) continue;
      used.add(p.id);
      out.push({
        practiceId: p.id,
        name: p.name,
        english: p.english,
        kind: p.kind,
        durationText: p.durationText,
        minutes: p.minutes,
        forOrgan: organs[o]!
      });
    }
    i++;
  }
  return out;
}

function levelOf(id: string): Practice["level"] {
  return PRACTICES.find((p) => p.id === id)?.level ?? "beginner";
}

export function buildProtocol(opts: { organs: string[]; days: ProtocolLength }): Protocol {
  // De-dupe, keep report order, and always fall back to a whole-body plan.
  const flagged = [...new Set(opts.organs.filter(Boolean))];
  const organs = flagged.slice(0, 4);
  if (organs.length === 0) organs.push("heart", "brain");

  // Safety reads every flagged organ, not only the four the plan is built
  // around: a fifth flagged heart still rules out Kapalabhati for the liver.
  const { keep, excluded } = safetyFilter([...new Set([...organs, ...flagged])]);
  const asanas = poolFor(organs, "asana", keep);
  const pranayamas = poolFor(organs, "pranayama", keep);
  const exercises = poolFor(organs, "exercise", keep);

  const isBeginner = (i: ScheduledItem) => levelOf(i.practiceId) === "beginner";
  const beginnerAsanas = asanas.filter(isBeginner);
  // Week 1 is beginner-only across *all three* kinds. Gating just the asana
  // pool let Kapalabhati (intermediate, and forceful) into day 1.
  const beginnerPranayamas = pranayamas.filter(isBeginner);
  const beginnerExercises = exercises.filter(isBeginner);
  const restorative = asanas.filter((a) => ["shavasana", "yoga-nidra", "viparita-karani", "balasana", "supta-baddha-konasana", "makarasana"].includes(a.practiceId));
  const activeAsanas = asanas.filter((a) => !restorative.some((r) => r.practiceId === a.practiceId));
  const activeBeginner = beginnerAsanas.filter((a) => !restorative.some((r) => r.practiceId === a.practiceId));

  const shavasana = asanas.find((a) => a.practiceId === "shavasana") ?? {
    practiceId: "shavasana",
    name: "Shavasana",
    english: "Corpse Pose",
    kind: "asana" as const,
    durationText: "10 minutes",
    minutes: 10,
    forOrgan: organs[0]!
  };

  const schedule: ProtocolDay[] = [];
  const usedIds = new Set<string>();

  for (let day = 1; day <= opts.days; day++) {
    const week = (Math.ceil(day / 7) as 1 | 2 | 3);
    const phase = PHASES[week - 1]!;
    const isRecovery = day % 7 === 0;
    // Which pools this week draws from — intermediate unlocks in week 2.
    // Each falls back to the full pool when the beginner-only subset is empty,
    // so a plan never loses a whole category.
    const asanaPool = week === 1 && activeBeginner.length ? activeBeginner : activeAsanas;
    const pranayamaPool =
      week === 1 && beginnerPranayamas.length ? beginnerPranayamas : pranayamas;
    const exercisePool = week === 1 && beginnerExercises.length ? beginnerExercises : exercises;
    const asanaCount = isRecovery ? 0 : week === 1 ? 2 : week === 2 ? 3 : 3;
    const rotate = day - 1;

    const morning: ScheduledItem[] = [];
    for (let k = 0; k < asanaCount && asanaPool.length; k++) {
      morning.push(asanaPool[(rotate * asanaCount + k) % asanaPool.length]!);
    }
    if (pranayamaPool.length) {
      morning.push(pranayamaPool[rotate % pranayamaPool.length]!);
    }
    // Week 2+ adds a movement block; recovery days skip it.
    if (!isRecovery && week >= 2 && exercisePool.length) {
      morning.push(exercisePool[rotate % exercisePool.length]!);
    }
    morning.push(shavasana);

    const evening: ScheduledItem[] = [];
    if (isRecovery) {
      // Recovery day — restorative only.
      for (const r of restorative.slice(0, 2)) evening.push(r);
      if (pranayamaPool.length) evening.push(pranayamaPool[(rotate + 1) % pranayamaPool.length]!);
    } else {
      if (restorative.length) evening.push(restorative[rotate % restorative.length]!);
      if (pranayamaPool.length > 1) evening.push(pranayamaPool[(rotate + 1) % pranayamaPool.length]!);
      // Week 3 adds a weekly deep-rest session.
      if (week === 3 && day % 3 === 0) {
        const nidra = asanas.find((a) => a.practiceId === "yoga-nidra");
        if (nidra && !evening.some((e) => e.practiceId === nidra.practiceId)) evening.push(nidra);
      }
    }

    const dedupe = (list: ScheduledItem[]) => {
      const seen = new Set<string>();
      return list.filter((i) => (seen.has(i.practiceId) ? false : (seen.add(i.practiceId), true)));
    };
    const mBlock = dedupe(morning);
    const eBlock = dedupe(evening);
    for (const i of [...mBlock, ...eBlock]) usedIds.add(i.practiceId);

    const sum = (l: ScheduledItem[]) => l.reduce((n, i) => n + i.minutes, 0);
    const blocks: ScheduleBlock[] = [
      { slot: "morning", title: "Morning (empty stomach)", items: mBlock, minutes: sum(mBlock) }
    ];
    if (eBlock.length) {
      blocks.push({ slot: "evening", title: "Evening / before sleep", items: eBlock, minutes: sum(eBlock) });
    }

    schedule.push({
      day,
      week,
      phase: phase.name,
      intensity: isRecovery ? "recovery" : "build",
      focus: isRecovery
        ? "Recovery day — rest and breath only. That matters as much as practice."
        : phase.goal,
      blocks,
      minutes: blocks.reduce((n, b) => n + b.minutes, 0)
    });
  }

  return {
    days: opts.days,
    organs,
    excluded,
    phases: PHASES.slice(0, Math.ceil(opts.days / 7)),
    schedule,
    practiceIds: [...usedIds],
    totalMinutes: schedule.reduce((n, d) => n + d.minutes, 0)
  };
}
