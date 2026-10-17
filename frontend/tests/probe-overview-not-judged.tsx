/**
 * SSR render probe for the journal Overview: a child's values that could not be
 * judged (no printed range) are counted and named, never shown as an all-clear
 * (Phase 5b review, decision 6). No dev server, browser or DB.
 *
 *   node scripts/run-env-cmd.mjs npx tsx frontend/tests/probe-overview-not-judged.tsx
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ElementOrganAnalysis } from "../lib/types";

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

const NOT_JUDGED = "could not be judged for a child without the lab's own range";
const row = (key: string, name: string, status: ElementOrganAnalysis["status"], notJudged?: string): ElementOrganAnalysis => ({
  elementKey: key,
  elementName: name,
  organSlug: "liver",
  organName: "Liver",
  organMechanism: "",
  status,
  whatItMeans: "",
  howToFix: status === "normal" || status === "informational" ? [] : ["Discuss this result with the child's paediatrician."],
  urgency: "routine",
  citations: [],
  ...(notJudged ? { notJudged } : {})
});

async function main() {
const { OverviewView } = await import("../components/report/journal/OverviewView.js");
const { statusPhrase } = await import("../components/report/journal/shared.js");
const render = (analyses: ElementOrganAnalysis[], needs: ElementOrganAnalysis[]) =>
  renderToStaticMarkup(<OverviewView analyses={analyses} needs={needs} analyzedAt={0} onNav={() => undefined} result={null} />).replace(/&#x27;/g, "'");

console.log("\nOverview with values that could not be judged");
{
  const alt = row("alt", "ALT (SGPT)", "informational", NOT_JUDGED);
  const creat = row("creatinine", "Creatinine", "informational", NOT_JUDGED);
  const html = render([alt, creat], []);
  check("the hero does not say the markers look steady", !/look steady/.test(html) && /Some values could not be judged/.test(html), html.slice(0, 300));
  check("never 'every value we read is within its range'", !/within its range/.test(html) && !/Everything in this report is within range/.test(html));
  check("the count and the names are shown", /2 values could not be judged for a child without the lab's own range: ALT \(SGPT\), Creatinine/.test(html));
  check("the marker reads 'Not judged', not 'Reference only'", statusPhrase(alt) === "Not judged");
}
{
  const hb = row("hemoglobin", "Hemoglobin", "low");
  const alt = row("alt", "ALT (SGPT)", "informational", NOT_JUDGED);
  const html = render([hb, alt], [hb]);
  check("with a value out of range too, the not-judged count is still said", /needs care in 1 place/.test(html) && /1 value could not be judged/.test(html));
}
{
  const html = render([row("ldl", "LDL", "normal"), row("hdl", "HDL", "normal")], []);
  check("an adult report with every value in range keeps its all-clear", /look steady/.test(html) && /Every value we read is within its range/.test(html));
  const semen = row("non-motile", "Non-Motile Sperm", "informational");
  check("a marker that is informational by nature still reads 'Reference only'", statusPhrase(semen) === "Reference only");
}

if (fail) {
  console.log(`\n✗ ${fail} overview check(s) failed`);
  process.exit(1);
}
console.log("\n✓ overview not-judged checks passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
