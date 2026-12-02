/**
 * /care/yoga leaves out the same practices as the 7, 14 or 21-day plan
 * (Part 2 report UI review, correctness).
 *
 * Before: the plan removed Kapalabhati and Viparita Karani for a report whose
 * heart results needed attention, while /care/yoga still recommended both
 * (its liver, diabetes and kidney cards, and the Ayurveda card). The plan also
 * read only the first four flagged organs, so a fifth flagged heart did not
 * rule Kapalabhati out.
 *
 * No DB, no browser. Run: npx tsx tests/test-yoga-safety.ts
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { avoidInPregnancy, buildProtocol, practiceSafetyExport } from "../src/lifestyle/buildProtocol.js";
import { getInstantYogaRecommendation, PREGNANCY_YOGA_LINE } from "../src/ayurveda/recommend.js";
import { PRACTICES } from "../src/lifestyle/practiceRegistry.js";
import { analyzeReportText } from "../src/report/analyzeReport.js";
import type { OrganReportEntry } from "../frontend/lib/types.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const load = async (p: string) => {
  const m = (await import(p)) as Record<string, unknown>;
  return (m.default ?? m) as Record<string, any>;
};
const { leftOutFor } = await load("../frontend/lib/practice-safety.js");
const { countNeedsAttention } = await load("../frontend/lib/needs-attention.js");

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg, got === undefined ? "" : `(got ${JSON.stringify(got)})`);
    failed++;
  }
}

const exported = practiceSafetyExport();

console.log("\n1) the frontend reads the plan's own rule");
{
  const json = JSON.parse(readFileSync(join(ROOT, "frontend", "lib", "practice-safety.json"), "utf8"));
  check(
    JSON.stringify(json) === JSON.stringify(exported),
    "frontend/lib/practice-safety.json matches src/lifestyle/buildProtocol.ts (run: npx tsx scripts/export-practice-safety.ts)"
  );
  for (const organ of Object.keys(exported.byOrgan)) {
    const ids = new Set(exported.byOrgan[organ]!.map((p) => p.id));
    const plan = new Set(buildProtocol({ organs: [organ], days: 21 }).excluded.map((e) => e.name));
    const named = PRACTICES.filter((p) => ids.has(p.id)).map((p) => `${p.name} (${p.english})`);
    check(named.length === plan.size && named.every((n) => plan.has(n)), `${organ}: the export lists exactly what the plan leaves out`, { named, plan: [...plan] });
  }
}

console.log("\n2) names are matched the way the care page writes them");
{
  // Every registry practice is found by its own name only for the organs whose rule rules it out.
  for (const organ of Object.keys(exported.byOrgan)) {
    const ids = new Set(exported.byOrgan[organ]!.map((p) => p.id));
    const wrong = PRACTICES.filter((p) => Boolean(leftOutFor(p.name, [organ])) !== ids.has(p.id)).map((p) => p.id);
    check(wrong.length === 0, `${organ}: no registry practice is left out by mistake, none is missed`, wrong);
  }
  // The names /care/yoga's fixed cards use (frontend/components/care/CareYoga.tsx).
  for (const name of ["Kapalbhati (gentle)", "Viparita Karani", "Kapalabhati Pranayama", "Sun Salutation (Surya Namaskar)", "Sarvangasana (shoulder stand)"]) {
    check(Boolean(leftOutFor(name, ["heart"])), `"${name}" is left out when the heart results need attention`);
  }
  for (const name of [
    "Shavasana", "Setu Bandha (supported)", "Cat-Cow (Marjari)", "Anulom-Vilom", "Bhramari", "Brisk walk",
    "Sukhasana with breath", "Swimming", "Bhujangasana (cobra)", "Ardha Matsyendrasana", "Walk after meals", "Light walk",
    "Supported seated poses", "Assisted walking", "Vrksasana (tree)", "Daily walk"
  ]) {
    check(!leftOutFor(name, ["heart", "brain", "lungs"]), `"${name}" stays`);
  }
  check(!leftOutFor("Kapalbhati (gentle)", []), "nothing is left out when no organ is flagged");
  check(!leftOutFor("Kapalbhati (gentle)", ["liver", "pancreas"]), "Kapalbhati stays for a liver or sugar result alone, as in the plan");
  check(Boolean(leftOutFor("Sitali", ["lungs"])) && Boolean(leftOutFor("Sitkari", ["lungs"])), "both names of Sitali / Sitkari are found");
}

console.log("\n3) the plan reads every flagged organ, not only the first four");
{
  const p = buildProtocol({ organs: ["liver", "kidney", "pancreas", "thyroid", "heart"], days: 21 });
  const scheduled = new Set(p.schedule.flatMap((d) => d.blocks.flatMap((b) => b.items.map((i) => i.practiceId))));
  check(p.organs.length === 4, "the plan is still built around four organs", p.organs);
  check(!scheduled.has("kapalabhati"), "a fifth flagged heart still keeps Kapalabhati out of the schedule", [...scheduled]);
  check(p.excluded.some((e) => /Kapalabhati/.test(e.name)), "and it is listed as left out for safety", p.excluded.map((e) => e.name));
  const liver = buildProtocol({ organs: ["liver", "pancreas"], days: 21 });
  check(liver.practiceIds.includes("kapalabhati"), "without a heart result Kapalabhati is in the plan (the rule is what removes it)", liver.practiceIds);
}

console.log("\n4) the shipped sample: the plan and /care/yoga leave out the same practices");
{
  const sample = readFileSync(join(ROOT, "frontend", "public", "test-reports", "samples", "cbc-lipid-lft-diabetes.txt"), "utf8");
  const a = analyzeReportText(sample);
  const flagged = countNeedsAttention(a.organReport.organs as unknown as OrganReportEntry[]).organs.map((o: { slug: string }) => o.slug);
  check(flagged.includes("heart"), "the sample's heart results need attention", flagged);
  const plan = buildProtocol({ organs: flagged, days: 21 });
  const planOut = new Set(plan.excluded.map((e) => e.name));
  const careOut = PRACTICES.filter((p) => leftOutFor(p.name, flagged)).map((p) => `${p.name} (${p.english})`);
  check(careOut.length === planOut.size && careOut.every((n) => planOut.has(n)), "the same practices on both pages", { careOut, plan: [...planOut] });
  check(Boolean(leftOutFor("Kapalbhati (gentle)", flagged)) && Boolean(leftOutFor("Viparita Karani", flagged)), "Kapalbhati and Viparita Karani are left out on /care/yoga");
}

console.log("\n5) a report that states a pregnancy: no practice the registry says to avoid in pregnancy (review 2026-10-24)");
{
  const pregnant = { sex: "F" as const, age: 30, pregnant: true, trimester: 2 as const };
  const card = getInstantYogaRecommendation("diabetes", pregnant as never);
  const shown = [...(card?.asanas ?? []), ...(card?.pranayama ?? [])].map((p) => p.name);
  check(Boolean(card) && shown.every((n) => !avoidInPregnancy(n)), "the Ayurveda card keeps no pose or breath to avoid in pregnancy", shown);
  check(card?.contraindications[0] === PREGNANCY_YOGA_LINE, "its first caution is the pregnancy line", card?.contraindications[0]);
  check(!(card?.contraindications ?? []).some((c) => /Kapalabhati if|Mandukasana avoided/.test(c)), "no caution about a practice that is left out", card?.contraindications);
  const notPregnant = getInstantYogaRecommendation("diabetes", { sex: "F", age: 30 } as never);
  check((notPregnant?.asanas.length ?? 0) > 0 && notPregnant?.contraindications[0] !== PREGNANCY_YOGA_LINE, "without a pregnancy the card is unchanged", notPregnant?.asanas.map((a) => a.name));
  // /care/yoga's fixed cards (CareYoga.tsx) by the same rule.
  for (const name of ["Bhujangasana (cobra)", "Ardha Matsyendrasana", "Kapalbhati (gentle)", "Mandukasana (Frog Pose)", "Dhanurasana (Bow Pose)"]) {
    check(Boolean(leftOutFor(name, ["pregnancy"])), `"${name}" is left out in pregnancy on /care/yoga`);
  }
  for (const name of ["Shavasana", "Anulom-Vilom", "Bhramari", "Brisk walk", "Setu Bandha (supported)", "Cat-Cow (Marjari)", "Pawanmuktasana", "Balasana"]) {
    check(!leftOutFor(name, ["pregnancy"]), `"${name}" stays in pregnancy`);
  }
}

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all yoga-safety checks passed");
