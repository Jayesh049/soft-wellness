/**
 * SSR render probe for the Plan tab — verifies the React tree renders without a
 * dev server, a browser or a DB.
 *
 *   npm run test:plan-ui
 *
 * useEffect does not run under renderToStaticMarkup, so PlanView renders its
 * pre-fetch state. That is exactly what we want to assert here: the shell, the
 * 7/14/21 switch and the disclaimer must all be present before any data
 * arrives, and nothing may throw. The data-driven parts (schedule, practice
 * cards) are covered by tests/test-protocol.ts against the real builder.
 */
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PRACTICES } from "../../src/lifestyle/practiceRegistry.js";

// The app components are written for Next's automatic JSX runtime and never
// import React. tsx compiles them with the *classic* transform (it applies the
// root tsconfig to every file it loads), which emits bare `React.createElement`
// calls. Putting React on the global satisfies those calls; the components are
// then imported dynamically, after the global exists.
(globalThis as unknown as { React: typeof React }).React = React;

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

const needs = [
  {
    elementKey: "alt",
    elementName: "ALT (SGPT)",
    organSlug: "liver",
    organName: "Liver",
    status: "high",
    howToFix: ["Cut alcohol"]
  },
  {
    elementKey: "hba1c",
    elementName: "HbA1c",
    organSlug: "pancreas",
    organName: "Pancreas & Blood Sugar",
    status: "high",
    howToFix: ["Walk after meals"]
  }
] as never[];

async function main() {
const { PlanView } = await import("../components/report/journal/PlanView.js");
const { BreathPacer } = await import("../components/report/journal/BreathPacer.js");
const { PoseFigure } = await import("../lib/pose-figure.js");

process.stdout.write("\nPlanView (pre-fetch shell)\n");
let html = "";
try {
  html = renderToStaticMarkup(<PlanView needs={needs} />);
  check("renders without throwing", true);
} catch (e) {
  check("renders without throwing", false, (e as Error).message);
}

// The switch reads "7 days", "14 days", "21 days" (sentence case). The old "7 din" never matched the UI.
check("shows all three plan lengths", ["7 days", "14 days", "21 days"].every((s) => html.includes(s)));
check("names the organs it planned for", html.includes("Liver") && html.includes("Pancreas"));
check("shows a loading state before data arrives", html.includes("Building your plan"));
check(
  "keeps the honesty disclaimer about dosage",
  html.includes("structured training plan") && html.includes("not a direct scripture quotation")
);
check("credits the photo source", html.includes("Wikimedia Commons"));
check("tells the user to consult a doctor/teacher", html.includes("doctor"));

process.stdout.write("\nPlanView with no flagged markers\n");
const emptyHtml = renderToStaticMarkup(<PlanView needs={[] as never[]} />);
check("falls back to a general plan message", emptyHtml.includes("general whole-body plan"));

process.stdout.write("\nBreathPacer\n");
const withBreath = PRACTICES.filter((p) => p.breath);
check("registry has breath patterns to render", withBreath.length >= 6, `${withBreath.length}`);
let pacerOk = true;
for (const p of withBreath) {
  try {
    const h = renderToStaticMarkup(<BreathPacer pattern={p.breath!} name={p.name} />);
    if (!h.includes(p.name) || !h.includes("Breathe with me")) pacerOk = false;
  } catch {
    pacerOk = false;
  }
}
check("every pranayama pacer renders idle with a start button", pacerOk);
const ring = renderToStaticMarkup(<BreathPacer pattern={PRACTICES.find((p) => p.id === "nadi-shodhana")!.breath!} name="x" />);
check("ring pacer shows the ratio and round count", ring.includes("4-4-4") && ring.includes("12 rounds"));
const strokes = renderToStaticMarkup(<BreathPacer pattern={PRACTICES.find((p) => p.id === "kapalabhati")!.breath!} name="x" />);
check("stroke pacer describes strokes, not a ratio", strokes.includes("strokes"));

process.stdout.write("\nPoseFigure fallback\n");
let figuresOk = true;
const missing: string[] = [];
for (const p of PRACTICES) {
  const h = renderToStaticMarkup(<PoseFigure practiceId={p.id} kind={p.kind} />);
  if (!h.includes("<svg")) {
    figuresOk = false;
    missing.push(p.id);
  }
}
check("every practice resolves to an SVG figure", figuresOk, missing.join(", "));
const unknown = renderToStaticMarkup(<PoseFigure practiceId="does-not-exist" kind="asana" />);
check("unknown practice still yields a figure (never renders empty)", unknown.includes("<svg"));

process.stdout.write(`\n${fail === 0 ? "ALL PASS" : "FAILURES"} — ${pass} passed, ${fail} failed\n`);
process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  process.stdout.write(`fatal: ${(e as Error)?.message ?? e}\n`);
  process.exit(1);
});
