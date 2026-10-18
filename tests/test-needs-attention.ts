/**
 * One "needs attention" count on every report page, and no body system marked
 * from another system's tests (Part 2 report UI review, correctness).
 *
 * Before: one report read 4 organs on Overview, 7 systems "Needs care" on the
 * Body map and its own count on Body Health Lab; the Lungs showed "Needs care"
 * from a low haemoglobin and the Eyes from a high HbA1c.
 *
 * No DB, no browser. Run: npx tsx tests/test-needs-attention.ts
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeReportText } from "../src/report/analyzeReport.js";
import { analyzeElementsDeterministic } from "../src/medical/recommend.js";
import { ORGAN_PANELS } from "../src/report/organPanels.js";
import type { ElementOrganAnalysis, OrganReportEntry } from "../frontend/lib/types.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Frontend modules load through tsx's CommonJS interop, as in tests/test-body-map.ts.
const load = async (p: string) => {
  const m = (await import(p)) as Record<string, unknown>;
  return (m.default ?? m) as Record<string, any>;
};
const { countNeedsAttention } = await load("../frontend/lib/needs-attention.js");
const { buildElementPool, resolveEntry, toneForEntry } = await load("../frontend/lib/body-map-status.js");
const { organsForGender } = await load("../frontend/lib/body-map-data.js");

let failed = 0;
function check(cond: boolean, msg: string, got?: unknown) {
  if (cond) console.log("  ok   ", msg);
  else {
    console.error("  FAIL ", msg, got === undefined ? "" : `(got ${JSON.stringify(got)})`);
    failed++;
  }
}

/** frontend/components/report/journal/shared.tsx isAbnormal: what Overview lists and the plan reads. */
const isAbnormal = (a: ElementOrganAnalysis) =>
  a.status !== "informational" && (a.flag === "H" || a.flag === "L" || a.status === "low" || a.status === "high" || a.status === "abnormal");

console.log("\n1) the count itself");
{
  const el = (key: string, status: string, measured = true) => ({
    key, name: key, unit: "", normalText: "", whyNormalMatters: "", fixes: [], statusNote: "",
    status, ...(measured ? { measuredValue: 1 } : {})
  });
  const organ = (slug: string, elements: unknown[]): OrganReportEntry =>
    ({ organSlug: slug, organName: slug.toUpperCase(), bodyRegion: "chest", summary: "", elements, hasData: true, overallStatus: "normal" }) as OrganReportEntry;
  const c = countNeedsAttention([
    organ("liver", [el("alt", "high"), el("ast", "normal"), el("ggt", "not-found", false)]),
    // CRP listed under two organs counts once.
    organ("heart", [el("crp", "high"), el("ldl", "normal")]),
    organ("immune", [el("crp", "high")]),
    // A child's value with no printed range: read, not judged, never in range.
    organ("kidney", [el("creatinine", "not-found")]),
    null
  ]);
  check(c.read === 5, "each test with a value is read once (alt, ast, crp, ldl, creatinine)", c.read);
  check(c.judged === 4 && c.inRange === 2 && c.results === 2, "4 judged, 2 in range, 2 need attention", c);
  check(c.organs.map((o: { slug: string }) => o.slug).join(",") === "liver,heart,immune", "the organs with a result out of range, in report order", c.organs);
  const none = countNeedsAttention(undefined);
  check(none.read === 0 && none.results === 0 && none.organs.length === 0, "no report gives zero everywhere", none);
}

const REPORTS: Array<[string, string]> = [
  ["the shipped sample", readFileSync(join(ROOT, "frontend", "public", "test-reports", "samples", "cbc-lipid-lft-diabetes.txt"), "utf8")],
  [
    "a male blood panel (liver, lipids, sugar, haemoglobin)",
    [
      "Age/Sex: 52 Years / Male",
      "Hemoglobin 11.0 g/dL 13 - 17",
      "Eosinophils 9 % 1 - 6",
      "ALT (SGPT) 80 U/L 7 - 56",
      "LDL Cholesterol 170 mg/dL < 100",
      "HbA1c 7.2 % < 5.7",
      "Fasting Glucose 140 mg/dL 70 - 99"
    ].join("\n")
  ],
  [
    "a female thyroid, iron and vitamin D panel",
    [
      "Age/Sex: 34 Years / Female",
      "TSH 8.2 uIU/mL 0.55 - 4.78",
      "Free T4 0.6 ng/dL 0.8 - 1.8",
      "Serum Iron 40 ug/dL 60 - 170",
      "Ferritin 8 ng/mL 15 - 150",
      "Vitamin D 12 ng/mL 30 - 100"
    ].join("\n")
  ]
];

const PANEL_SLUGS = new Set(ORGAN_PANELS.map((p) => p.organSlug));

for (const [label, text] of REPORTS) {
  console.log(`\n2) ${label}: Overview, Body map, Body Health Lab and the plan agree`);
  const a = analyzeReportText(text);
  const organs = a.organReport.organs as unknown as OrganReportEntry[];
  const count = countNeedsAttention(organs);
  const needs = (analyzeElementsDeterministic(a.labCatalog, a.organReport.patient) as unknown as ElementOrganAnalysis[]).filter(isAbnormal);
  check(count.results > 0, "the report has results that need attention", count.results);
  check(count.results === needs.length, "Body Health Lab's count equals the Overview list", [count.results, needs.length]);
  const needOrgans = [...new Set(needs.map((n) => n.organSlug))].sort().join(",");
  const countOrgans = count.organs.map((o: { slug: string }) => o.slug).sort().join(",");
  check(countOrgans === needOrgans, "Overview's organs are the organs of its listed results (and the plan's organs)", [countOrgans, needOrgans]);

  const pool = buildElementPool(organs);
  for (const gender of ["male", "female"]) {
    const tones = new Map<string, string>();
    for (const def of organsForGender(gender)) {
      const own = organs.find((o) => o.organSlug === def.slug) ?? null;
      tones.set(def.slug, toneForEntry(resolveEntry(def, own, pool)));
    }
    const flaggedPanels = [...tones]
      .filter(([slug, tone]) => PANEL_SLUGS.has(slug) && tone !== "good" && tone !== "nodata")
      .map(([slug]) => slug)
      .sort()
      .join(",");
    check(flaggedPanels === countOrgans, `${gender} body map: every system with its own tests agrees with the count`, [flaggedPanels, countOrgans]);
    check(tones.get("eyes") === "nodata", `${gender} body map: the eyes are not marked from a blood panel`, tones.get("eyes"));
    if (gender === "female") {
      check(tones.get("breasts") === "nodata", "female body map: the breasts are not marked from thyroid or vitamin tests", tones.get("breasts"));
    }
    check(
      tones.get("lungs") === "nodata",
      `${gender} body map: the lungs are not marked from a blood panel (no oxygen saturation on it)`,
      tones.get("lungs")
    );
    if (!count.organs.some((o: { slug: string }) => o.slug === "brain")) {
      check(tones.get("brain") === "nodata", `${gender} body map: the brain is not marked from another panel's tests`, tones.get("brain"));
    }
  }
}

console.log("\n3) a system is still marked by its own test");
{
  const a = analyzeReportText("Age/Sex: 52 Years / Male\nOxygen Saturation (SpO2) 88 % 95 - 100\nHemoglobin 14.5 g/dL 13 - 17");
  const organs = a.organReport.organs as unknown as OrganReportEntry[];
  const pool = buildElementPool(organs);
  const lungsDef = organsForGender("male").find((d: { slug: string }) => d.slug === "lungs");
  const lungs = toneForEntry(resolveEntry(lungsDef, organs.find((o) => o.organSlug === "lungs") ?? null, pool));
  check(lungs !== "nodata" && lungs !== "good", "a low oxygen saturation marks the lungs", lungs);
  check(countNeedsAttention(organs).organs.some((o: { slug: string }) => o.slug === "lungs"), "and the lungs are in the count", countNeedsAttention(organs).organs);
}

if (failed) {
  console.error(`\n✗ ${failed} check(s) failed`);
  process.exit(1);
}
console.log("\n✓ all needs-attention checks passed");
