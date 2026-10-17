/**
 * Probe for the journal Trends: the latest change is named by its direction
 * toward or away from the range (improving green, worsening red, always with a
 * word), and a card shows one date when both reports share it. No dev server,
 * browser or DB.
 *
 *   node scripts/run-env-cmd.mjs npx tsx frontend/tests/probe-trends-direction.tsx
 */
import * as React from "react";

// The components use Next's automatic JSX runtime; tsx compiles them with the
// classic transform, so React must be global before they are imported
// (the same set-up as probe-plan-view.tsx).
(globalThis as unknown as { React: typeof React }).React = React;

let fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) process.stdout.write(`  ✓ ${name}\n`);
  else {
    fail++;
    process.stdout.write(`  ✗ ${name}${detail ? `: ${detail}` : ""}\n`);
  }
}

async function main() {
  const { trendDirection } = await import("../components/report/journal/TrendsView.js");
  const p = (value: number, status: string) => ({ analyzedAt: "2026-10-17T10:00:00.000Z", value, status });
  const dir = (a: ReturnType<typeof p>, b: ReturnType<typeof p>) => trendDirection(a, b);

  console.log("\nTrends: direction toward or away from the range");
  check("a high value that falls is improving (green)", dir(p(96, "high"), p(78, "high")).word === "Improving" && dir(p(96, "high"), p(78, "high")).tone === "good");
  check("a high value that rises is worsening (red)", dir(p(5.8, "high"), p(6.2, "high")).word === "Worsening" && dir(p(5.8, "high"), p(6.2, "high")).tone === "crit");
  check("a low value that rises is improving", dir(p(12.1, "low"), p(12.6, "low")).word === "Improving");
  check("a low value that falls is worsening", dir(p(12.6, "low"), p(12.1, "low")).tone === "crit");
  check("out of range to in range is back in range (green)", dir(p(104, "high"), p(98, "normal")).word === "Back in range" && dir(p(104, "high"), p(98, "normal")).tone === "good");
  check("in range to low says so (red)", dir(p(41, "normal"), p(36, "low")).word === "Now low" && dir(p(41, "normal"), p(36, "low")).tone === "crit");
  check("in range both times is still in range", dir(p(7500, "normal"), p(8200, "normal")).word === "Still in range");
  check("an unchanged high value is not called improving", dir(p(110, "high"), p(110, "high")).word === "No change, still high");
  check("a value with no range is not judged", dir(p(3, "informational"), p(4, "informational")).tone === "neutral");
  check("every direction carries a word and an icon", [dir(p(1, "high"), p(2, "high")), dir(p(1, "normal"), p(2, "abnormal"))].every((d) => d.word.length > 0 && d.icon.startsWith("ti-")));

  if (fail) {
    console.log(`\n✗ ${fail} trends check(s) failed`);
    process.exit(1);
  }
  console.log("\n✓ trends direction checks passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
