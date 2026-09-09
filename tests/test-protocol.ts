/**
 * Protocol + practice-registry checks — run without any server or DB.
 *   npm run test:protocol
 */
import { buildProtocol } from "../src/lifestyle/buildProtocol.js";
import { PRACTICES, practicesForOrgan } from "../src/lifestyle/practiceRegistry.js";
import { ORGAN_PANELS } from "../src/report/organPanels.js";

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    process.stdout.write(`  ✓ ${name}\n`);
  } else {
    fail++;
    process.stdout.write(`  ✗ ${name}${detail ? ` — ${detail}` : ""}\n`);
  }
}

process.stdout.write("\nRegistry\n");
check("34 practices registered", PRACTICES.length === 34, `got ${PRACTICES.length}`);
check("every id is unique", new Set(PRACTICES.map((p) => p.id)).size === PRACTICES.length);
check(
  "every practice cites at least one text",
  PRACTICES.every((p) => p.sources.length > 0)
);
check(
  "every practice has a positive minutes value (needed for scheduling)",
  PRACTICES.every((p) => p.minutes > 0)
);

// Every organ panel must have practices, or a flagged marker there yields nothing.
const panelSlugs = ORGAN_PANELS.map((o) => o.organSlug);
const orphan = panelSlugs.filter((s) => practicesForOrgan(s).length === 0);
check("every organ panel has practices", orphan.length === 0, `no practices for: ${orphan.join(", ")}`);

const noAsana = panelSlugs.filter((s) => practicesForOrgan(s, "asana").length === 0);
const noPranayama = panelSlugs.filter((s) => practicesForOrgan(s, "pranayama").length === 0);
check("every organ has at least one asana", noAsana.length === 0, noAsana.join(", "));
check("every organ has at least one pranayama", noPranayama.length === 0, noPranayama.join(", "));

// Practices may only reference organ slugs that actually exist.
const badOrgan = PRACTICES.flatMap((p) => p.organs.filter((o) => !panelSlugs.includes(o)));
check("no practice references an unknown organ", badOrgan.length === 0, [...new Set(badOrgan)].join(", "));

// Breath patterns drive the pacer animation — they must be coherent.
for (const p of PRACTICES.filter((x) => x.breath)) {
  const b = p.breath!;
  check(
    `${p.id}: breath pattern is usable`,
    b.rounds > 0 && b.inhale + b.exhale > 0 && [b.inhale, b.holdIn, b.exhale, b.holdOut].every((n) => n >= 0)
  );
}

process.stdout.write("\nProtocol shape\n");
for (const days of [7, 14, 21] as const) {
  const p = buildProtocol({ organs: ["liver", "pancreas"], days });
  check(`${days}-day: schedule has ${days} entries`, p.schedule.length === days, `got ${p.schedule.length}`);
  check(`${days}-day: every day has a morning block`, p.schedule.every((d) => d.blocks.some((b) => b.slot === "morning")));
  check(`${days}-day: no day is empty`, p.schedule.every((d) => d.minutes > 0));
  check(
    `${days}-day: every 7th day is a recovery day`,
    p.schedule.filter((d) => d.day % 7 === 0).every((d) => d.intensity === "recovery")
  );
  check(
    `${days}-day: scheduled ids all resolve to a real practice`,
    p.schedule
      .flatMap((d) => d.blocks.flatMap((b) => b.items))
      .every((i) => PRACTICES.some((x) => x.id === i.practiceId))
  );
  check(
    `${days}-day: no practice repeats inside one block`,
    p.schedule.every((d) =>
      d.blocks.every((b) => new Set(b.items.map((i) => i.practiceId)).size === b.items.length)
    )
  );
  check(`${days}-day: phases match week count`, p.phases.length === Math.ceil(days / 7));
}

process.stdout.write("\nProgression\n");
const p21 = buildProtocol({ organs: ["bone", "pancreas"], days: 21 });
const week1Ids = new Set(
  p21.schedule.filter((d) => d.week === 1 && d.intensity === "build").flatMap((d) => d.blocks.flatMap((b) => b.items.map((i) => i.practiceId)))
);
const intermediateInWeek1 = [...week1Ids].filter(
  (id) => PRACTICES.find((p) => p.id === id)?.level === "intermediate"
);
check(
  "week 1 uses beginner practices only",
  intermediateInWeek1.length === 0,
  `found: ${intermediateInWeek1.join(", ")}`
);
const w1 = p21.schedule.filter((d) => d.week === 1 && d.intensity === "build");
const w2 = p21.schedule.filter((d) => d.week === 2 && d.intensity === "build");
const avg = (l: typeof w1) => l.reduce((n, d) => n + d.minutes, 0) / Math.max(l.length, 1);
check("week 2 is longer than week 1 (load goes up)", avg(w2) > avg(w1), `w1=${avg(w1).toFixed(0)} w2=${avg(w2).toFixed(0)}`);
check(
  "recovery days are lighter than build days",
  avg(p21.schedule.filter((d) => d.intensity === "recovery") as typeof w1) < avg(w2)
);

process.stdout.write("\nSafety\n");
const heart = buildProtocol({ organs: ["heart"], days: 7 });
const heartIds = new Set(heart.schedule.flatMap((d) => d.blocks.flatMap((b) => b.items.map((i) => i.practiceId))));
check("heart plan excludes Kapalabhati (its caution names heart disease/BP)", !heartIds.has("kapalabhati"));
check("heart plan excludes Bhastrika", !heartIds.has("bhastrika"));
check("heart plan records why they were excluded", heart.excluded.length > 0);
check("heart plan is still non-empty after exclusions", heartIds.size >= 4, `${heartIds.size} practices`);

// Liver has no conflicting caution, so Kapalabhati must not be *excluded* —
// but it is intermediate, so it only appears once week 2 unlocks it. A 7-day
// plan is entirely week 1 and correctly contains no intermediate practice.
const liver7 = buildProtocol({ organs: ["liver"], days: 7 });
const liver7Ids = new Set(liver7.schedule.flatMap((d) => d.blocks.flatMap((b) => b.items.map((i) => i.practiceId))));
check(
  "liver plan does not safety-exclude Kapalabhati",
  !liver7.excluded.some((e) => /kapalabhati/i.test(e.name))
);
check("7-day liver plan holds it back (week 1 is beginner-only)", !liver7Ids.has("kapalabhati"));

const liver14 = buildProtocol({ organs: ["liver"], days: 14 });
const liver14Ids = new Set(liver14.schedule.flatMap((d) => d.blocks.flatMap((b) => b.items.map((i) => i.practiceId))));
check("14-day liver plan unlocks Kapalabhati in week 2", liver14Ids.has("kapalabhati"));

process.stdout.write("\nEdge cases\n");
const empty = buildProtocol({ organs: [], days: 7 });
check("no flagged organs still produces a full plan", empty.schedule.length === 7 && empty.practiceIds.length > 0);
const junk = buildProtocol({ organs: ["not-an-organ"], days: 7 });
check("unknown organ does not crash", junk.schedule.length === 7);
const many = buildProtocol({ organs: ["liver", "heart", "bone", "brain", "lungs", "kidney"], days: 14 });
check("many organs are capped at 4", many.organs.length === 4, `got ${many.organs.length}`);
check("every scheduled item names the organ it was picked for", many.schedule.every((d) => d.blocks.every((b) => b.items.every((i) => i.forOrgan))));

const a = JSON.stringify(buildProtocol({ organs: ["liver", "heart"], days: 14 }));
const b = JSON.stringify(buildProtocol({ organs: ["liver", "heart"], days: 14 }));
check("protocol is deterministic (same input → same plan)", a === b);

process.stdout.write(`\n${fail === 0 ? "ALL PASS" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
