/**
 * SSR render probe for the journal Overview: a child's values that could not be
 * judged (no printed range) are counted and named, never shown as an all-clear
 * (Phase 5b review, decision 6). No dev server, browser or DB.
 *
 *   node scripts/run-env-cmd.mjs npx tsx frontend/tests/probe-overview-not-judged.tsx
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ElementOrganAnalysis, ReportAnalysisResult } from "../lib/types";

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
  // Wording from the Part 2 copy pass: "result" for a value, no "steady" all-clear.
  check(
    "the hero is not the all-clear",
    !/All the results we read are in range/.test(html) && /Some results could not be judged/.test(html),
    html.slice(0, 300)
  );
  check("never 'every result in this report is in range'", !/Every result in this report is in range/.test(html));
  check("the count and the names are shown", /2 results could not be judged for a child without the lab's own range: ALT \(SGPT\), Creatinine/.test(html));
  check("the marker reads 'Not judged', not 'Reference only'", statusPhrase(alt) === "Not judged");
}
{
  const hb = row("hemoglobin", "Hemoglobin", "low");
  const alt = row("alt", "ALT (SGPT)", "informational", NOT_JUDGED);
  const html = render([hb, alt], [hb]);
  check(
    "with a value out of range too, the not-judged count is still said",
    /Your report has 1 result that needs attention/.test(html) && /1 result could not be judged/.test(html)
  );
}
{
  const html = render([row("ldl", "LDL", "normal"), row("hdl", "HDL", "normal")], []);
  check(
    "an adult report with every value in range keeps its all-clear",
    /All the results we read are in range/.test(html) && /Every result in this report is in range/.test(html)
  );
  const semen = row("non-motile", "Non-Motile Sperm", "informational");
  check("a marker that is informational by nature still reads 'Reference only'", statusPhrase(semen) === "Reference only");
}

console.log("\nThe organ count is the shared one (lib/needs-attention.ts), as on Body map and Body Health Lab");
{
  const alt = row("alt", "ALT (SGPT)", "high");
  const el = (key: string, status: string) => ({ key, name: key, unit: "", normalText: "", whyNormalMatters: "", fixes: [], statusNote: "", status, measuredValue: 1 });
  const organ = (slug: string, name: string, elements: unknown[]) => ({ organSlug: slug, organName: name, bodyRegion: "chest", summary: "", elements, hasData: true, overallStatus: "high" });
  const organReport = {
    organs: [organ("liver", "Liver", [el("alt", "high")]), organ("immune", "Immune System", [el("crp", "high")]), organ("blood", "Blood", [el("wbc", "normal")])],
    organsWithData: 3,
    totalMeasured: 3
  };
  const html = renderToStaticMarkup(
    <OverviewView analyses={[alt]} needs={[alt]} analyzedAt={0} onNav={() => undefined} result={{ organReport } as unknown as ReportAnalysisResult} />
  );
  check(
    "the organs come from the report's organs, each with a result out of range",
    /<strong>2<\/strong><span>Organs involved<\/span><small>Liver, Immune System<\/small>/.test(html),
    html.match(/<strong>\d+<\/strong><span>Organs? involved<\/span><small>[^<]*<\/small>/)?.[0] ?? "no organ figure"
  );
}

console.log("\nNotes from the analysis, in plain words");
{
  const hb = row("hemoglobin", "Hemoglobin", "low");
  // The analyzer's own wording (src/report/analyzeReport.ts), as it arrives.
  const notes = [
    "Framingham 10-year risk not computed from this report: Systolic blood pressure is required.",
    "Lab values are judged against this app's sourced reference ranges, and the range printed on your report is shown beside each value; for a child, and for troponin, the printed range decides. Disease detection combines lab values with keyword matching.",
    "Educational only — flags are not a diagnosis. Do not upload PHI; use de-identified reports.",
    "Set REPORT_STRICT_GATE=0 to disable blocking.",
    "Haemoglobin is printed more than once with different values (11.2 and 12.6 g/dL). Check the others against your paper report; ask the paediatrician."
  ];
  const html = renderToStaticMarkup(
    <OverviewView analyses={[hb]} needs={[hb]} analyzedAt={0} onNav={() => undefined} result={{ notes } as ReportAnalysisResult} />
  ).replace(/&#x27;/g, "'");
  check("no form or developer wording", !/is required|keyword matching|\bPHI\b|REPORT_STRICT_GATE|sourced reference/.test(html));
  check("no em or en dash", !/[–—]/.test(html));
  check(
    "the facts stay",
    /The 10-year heart risk estimate \(Framingham score\) was not worked out from this report, because the report does not show the systolic blood pressure\./.test(html) &&
      /your lab's range decides/.test(html) &&
      /A flagged result is not a diagnosis\./.test(html) &&
      /remove names and other personal details/.test(html)
  );
  check("US spelling", /Hemoglobin is printed more than once/.test(html) && /pediatrician/.test(html) && !/haemoglobin|paediatrician/i.test(html));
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
