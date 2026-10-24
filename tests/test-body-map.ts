/**
 * Body Map integrity tests (frontend/lib/body-map-data.ts).
 * Run:  npx tsx tests/test-body-map.ts
 *
 * Exists because the marker anchors silently broke once already: they were
 * derived from body-map-master.png, then the shipped artwork was swapped for a
 * differently-framed crop and every dot drifted off its organ with nothing
 * failing. These assertions catch the mechanical half of that regression —
 * artwork geometry, in-bounds anchors, anchors that wandered out of their own
 * highlight region, label de-overlap, and missing hero art.
 *
 * They cannot tell "on the body but on the wrong organ". For that, re-run:
 *   python scripts/body-map/derive-anchors.py --verify
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const mod = (await import("../frontend/lib/body-map-data.js")) as any;
const {
  BODY_MAP_ORGANS,
  BODY_VIEW_W,
  BODY_VIEW_H,
  BODY_MAP_CINEMA,
  bodyMapHero,
  layoutPins,
  layoutRows,
  organAnchors,
  organsForGender,
  regionMask
} = mod.default ?? mod;

type Region = { cx: number; cy: number; rx: number; ry: number };
type Organ = {
  slug: string;
  label: string;
  side: "left" | "right";
  ax: number;
  ay: number;
  ax2?: number;
  ay2?: number;
  regions: Region[];
  glow: { left: string; top: string; width: string; height: string };
  factors: { id: string; hero?: string }[];
};

const ORGANS: Organ[] = BODY_MAP_ORGANS;
const FEMALE_ORGANS: Organ[] = organsForGender("female");
const PUBLIC = path.join(process.cwd(), "frontend", "public");

let failed = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log(`  ok    ${msg}`);
  else {
    console.log(`  FAIL  ${msg}`);
    failed += 1;
  }
}

/** Intrinsic PNG size, straight out of the IHDR chunk — no image deps. */
function pngSize(file: string): { w: number; h: number } {
  const buf = readFileSync(file);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/**
 * Where the drawn figure actually sits inside each 400x600 plate, measured with
 *   python scripts/body-map/derive-anchors.py --gender <g> --bbox
 * on 2026-08-02. An anchor outside its gender's box is floating in the black
 * background, which is exactly how the female map broke: it was reusing male
 * coordinates on a figure that is framed completely differently (male is a
 * head-to-mid-thigh crop filling the frame width, female is head-to-feet in the
 * middle ~55%). If the artwork is swapped again these numbers move and this
 * check fails — which is the point.
 */
const SILHOUETTE: Record<string, { x0: number; y0: number; x1: number; y1: number }> = {
  male: { x0: 12, y0: 14, x1: 385, y1: 599 },
  female: { x0: 84, y0: 7, x1: 310, y1: 579 }
};

console.log("\n— artwork —");
// Every plate the cinema view can render, not just the one the old test knew
// about. BodyMapCinema draws cinemaLayerSrc(gender, layer) — the layer plates —
// so those are what the anchors must agree with.
const PLATES: string[] = [
  BODY_MAP_CINEMA.maleBody,
  BODY_MAP_CINEMA.femaleBody,
  ...Object.values(BODY_MAP_CINEMA.layers.male as Record<string, string>),
  ...Object.values(BODY_MAP_CINEMA.layers.female as Record<string, string>)
];
for (const rel of PLATES) {
  const file = path.join(PUBLIC, rel.replace(/^\//, ""));
  check(existsSync(file), `plate exists: ${rel}`);
  if (!existsSync(file)) continue;
  const { w, h } = pngSize(file);
  // The stack renders the image edge-to-edge; a different aspect would
  // letterbox it and shear every anchor off its organ.
  const drift = Math.abs(w / h - BODY_VIEW_W / BODY_VIEW_H);
  check(drift < 0.002, `  ${rel.split("/").pop()} is ${w}x${h}, aspect matches (drift ${drift.toFixed(4)})`);
}

console.log("\n— catalog —");
check(ORGANS.length === 19, `19 systems on the male atlas (got ${ORGANS.length})`);
check(FEMALE_ORGANS.length === 20, `20 systems on the female atlas (got ${FEMALE_ORGANS.length})`);
check(new Set(ORGANS.map((o) => o.slug)).size === ORGANS.length, "male slugs are unique");
check(
  new Set(FEMALE_ORGANS.map((o) => o.slug)).size === FEMALE_ORGANS.length,
  "female slugs are unique"
);
check(
  FEMALE_ORGANS.some((o) => o.slug === "breasts") && !ORGANS.some((o) => o.slug === "breasts"),
  "breasts appear on the female atlas only"
);
// The two figures are different renderings; identical coordinates mean one of
// them was never derived.
const sharedCoords = ORGANS.filter((m) => {
  const f = FEMALE_ORGANS.find((x) => x.slug === m.slug);
  return f && f.ax === m.ax && f.ay === m.ay;
});
check(
  sharedCoords.length === 0,
  `no system reuses male coordinates on the female figure (${sharedCoords.map((o) => o.slug).join(", ") || "none"})`
);

for (const [gender, atlas] of [
  ["male", ORGANS],
  ["female", FEMALE_ORGANS]
] as const) {
  const box = SILHOUETTE[gender]!;
  console.log(`\n— ${gender}: anchors + regions —`);

  for (const o of atlas) {
    check(o.regions.length >= 1, `${gender}/${o.slug}: has at least one highlight region`);

    const pins: { x: number; y: number; what: string; regions: Region[] }[] = (
      organAnchors(o) as { x: number; y: number }[]
    ).map((pt) => ({ ...pt, what: o.slug, regions: o.regions }));

    for (const part of (o as any).expandParts ?? []) {
      pins.push({ x: part.ax, y: part.ay, what: `${o.slug}:${part.id}`, regions: part.regions });
      if (part.ax2 !== undefined) {
        pins.push({ x: part.ax2, y: part.ay2, what: `${o.slug}:${part.id}`, regions: part.regions });
      }
      check(
        Array.isArray(part.regions) && part.regions.length >= 1,
        `${gender}/${o.slug}:${part.id}: part has geometry for this figure`
      );
    }

    for (const pt of pins) {
      const onFigure =
        pt.x >= box.x0 && pt.x <= box.x1 && pt.y >= box.y0 && pt.y <= box.y1;
      check(onFigure, `${gender}/${pt.what}: anchor (${pt.x}, ${pt.y}) is on the drawn figure`);

      // An anchor that has drifted outside every one of its own lobes means the
      // dot and the spotlight disagree about where the organ is.
      const inside = pt.regions.some(
        (r) => ((pt.x - r.cx) / r.rx) ** 2 + ((pt.y - r.cy) / r.ry) ** 2 <= 1.02
      );
      check(inside, `${gender}/${pt.what}: anchor (${pt.x}, ${pt.y}) sits inside one of its regions`);
    }

    for (const r of [...o.regions, ...((o as any).expandParts ?? []).flatMap((p: any) => p.regions)]) {
      const ok =
        r.rx > 0 &&
        r.ry > 0 &&
        r.cx - r.rx >= -2 &&
        r.cx + r.rx <= BODY_VIEW_W + 2 &&
        r.cy - r.ry >= -2 &&
        r.cy + r.ry <= BODY_VIEW_H + 2;
      check(ok, `${gender}/${o.slug}: region (${r.cx},${r.cy} ±${r.rx},${r.ry}) within the frame`);
    }

    const maskLayers = (regionMask(o.regions) as string).split("radial-gradient").length - 1;
    check(maskLayers === o.regions.length, `${gender}/${o.slug}: spotlight mask has one layer per region`);
  }

  // Two dots closer than a dot's own width are one unclickable blob. Organ dots
  // render at 16px and part dots at 11px against a 600-unit frame ≈ 660px tall,
  // so 13 units is the point where sibling parts start to merge.
  console.log(`\n— ${gender}: sibling parts stay separable —`);
  for (const o of atlas) {
    const parts: { id: string; x: number; y: number }[] = [];
    for (const p of ((o as any).expandParts ?? []) as any[]) {
      parts.push({ id: p.id, x: p.ax, y: p.ay });
      if (p.ax2 !== undefined) parts.push({ id: `${p.id}'`, x: p.ax2, y: p.ay2 });
    }
    let worst = Infinity;
    let pair = "";
    for (let i = 0; i < parts.length; i += 1) {
      for (let j = i + 1; j < parts.length; j += 1) {
        const d = Math.hypot(parts[i]!.x - parts[j]!.x, parts[i]!.y - parts[j]!.y);
        if (d < worst) {
          worst = d;
          pair = `${parts[i]!.id}/${parts[j]!.id}`;
        }
      }
    }
    if (parts.length > 1) {
      check(worst >= 13, `${gender}/${o.slug}: closest sibling parts ${pair} are ${worst.toFixed(1)} apart`);
    }
  }
}

console.log("\n— derived glow (legacy 2D renderer) —");
for (const o of ORGANS) {
  const nums = [o.glow.left, o.glow.top, o.glow.width, o.glow.height].map((v) => parseFloat(v));
  check(
    nums.every((n) => Number.isFinite(n) && n >= -1) && nums[2] > 0 && nums[3] > 0,
    `${o.slug}: glow box derived from regions (${o.glow.left} ${o.glow.top} ${o.glow.width} ${o.glow.height})`
  );
}

console.log("\n— label de-overlap —");
for (const side of ["left", "right"] as const) {
  const column = ORGANS.filter((o) => o.side === side);
  for (const minGap of [14, 22, 30]) {
    const pins = layoutPins(column, minGap) as { slug: string; anchorY: number; labelY: number }[];

    check(pins.length === column.length, `${side} @gap${minGap}: every system laid out`);
    check(
      new Set(pins.map((p) => p.slug)).size === pins.length,
      `${side} @gap${minGap}: no system laid out twice`
    );

    const byAnchor = [...pins].sort((a, b) => a.anchorY - b.anchorY);
    const ordered = byAnchor.every((p, i) => i === 0 || p.labelY >= byAnchor[i - 1]!.labelY);
    check(ordered, `${side} @gap${minGap}: label order still follows anchor order`);

    let tightest = Infinity;
    for (let i = 1; i < pins.length; i += 1) {
      tightest = Math.min(tightest, pins[i]!.labelY - pins[i - 1]!.labelY);
    }
    check(
      pins.length < 2 || tightest >= minGap - 0.001,
      `${side} @gap${minGap}: tightest gap ${tightest.toFixed(1)} >= ${minGap}`
    );

    const within = pins.every((p) => p.labelY >= 0 && p.labelY <= BODY_VIEW_H);
    check(within, `${side} @gap${minGap}: all labels stay on the canvas`);
  }
}

console.log("\n— variable-height callout layout —");
// Cards are not all the same height: a system card is three lines, a nested
// part card one. A single pitch (what layoutPins does) either overlaps the tall
// ones or wastes the column, which is what made an expanded system collide.
{
  const rows = (spec: [number, number][]) =>
    spec.map(([y, h], i) => ({ key: `r${i}`, y, h }));

  // Ten tall cards and five short ones — the real "kidney expanded" shape.
  const crowded = rows([
    [60, 61], [120, 61], [180, 61], [240, 61], [300, 61],
    [330, 34], [340, 34], [350, 34], [360, 34], [370, 34],
    [400, 61], [450, 61], [500, 61], [560, 61], [620, 61]
  ]);
  const placed = layoutRows(crowded, 660) as { key: string; y: number }[];
  check(placed.length === crowded.length, "every row is placed");

  let minClear = Infinity;
  for (let i = 1; i < placed.length; i += 1) {
    const a = crowded.find((r) => r.key === placed[i - 1]!.key)!;
    const b = crowded.find((r) => r.key === placed[i]!.key)!;
    minClear = Math.min(minClear, placed[i]!.y - placed[i - 1]!.y - a.h / 2 - b.h / 2);
  }
  check(minClear >= -0.001, `no two cards overlap (tightest clearance ${minClear.toFixed(2)}px)`);

  const ordered = placed.every((p, i) => i === 0 || p.y >= placed[i - 1]!.y);
  check(ordered, "row order still follows anchor order");

  const first = crowded.find((r) => r.key === placed[0]!.key)!;
  check(placed[0]!.y - first.h / 2 >= -0.001, "the first card does not run off the top");

  // Short list: nothing should move, because nothing collides.
  const roomy = rows([[100, 40], [300, 40], [500, 40]]);
  const kept = layoutRows(roomy, 660) as { key: string; y: number }[];
  check(
    kept.every((p, i) => Math.abs(p.y - roomy[i]!.y) < 0.001),
    "rows that already fit are left exactly where their anchor is"
  );

  check((layoutRows([], 660) as unknown[]).length === 0, "an empty column is handled");
}

console.log("\n— hero art —");
const heroes = new Set<string>();
for (const o of ORGANS) {
  heroes.add(o.slug);
  for (const f of o.factors) if (f.hero) heroes.add(f.hero);
}
for (const hero of [...heroes].sort()) {
  const file = path.join(PUBLIC, (bodyMapHero(hero) as string).replace(/^\//, ""));
  check(existsSync(file), `hero art present: ${hero}.png`);
}

/* ── Status resolution: the 8 systems with no backend panel ── */
const statusMod = (await import("../frontend/lib/body-map-status.js")) as any;
const { buildElementPool, matchFactor, resolveEntry, boundaryMatch, toneFor } =
  statusMod.default ?? statusMod;
const { ORGAN_PANELS } = await import("../src/report/organPanels.js");

const PANEL_SLUGS = new Set(ORGAN_PANELS.map((p) => p.organSlug));
const PANEL_LESS = ORGANS.filter((o) => !PANEL_SLUGS.has(o.slug)).map((o) => o.slug);

console.log("\n— panel coverage —");
check(
  PANEL_LESS.length === 8,
  `8 systems have no organPanels.ts panel (got ${PANEL_LESS.length}: ${PANEL_LESS.join(", ")})`
);

console.log("\n— every displayed factor maps to a real lab in the KB —");
// A factor row that can never populate is a promise the app cannot keep: the
// sheet literally says "factors below show what we track".
const KB_NAMES = ORGAN_PANELS.flatMap((p) => p.elements.map((e) => e.name));
for (const o of ORGANS) {
  for (const f of o.factors as any[]) {
    const ok = KB_NAMES.some((n) => f.keywords.some((k: string) => boundaryMatch(n, k)));
    check(ok, `${o.label} / ${f.label} resolves to a KB analyte`);
  }
}

console.log("\n— severity comes from distance, not direction —");
const el2 = (status: string, severity?: string) =>
  ({ key: "x", name: "X", unit: "", normalText: "", whyNormalMatters: "", fixes: [], status, severity }) as any;
check(
  toneFor("low", true, "out-of-range") === toneFor("high", true, "out-of-range"),
  "low and high out-of-range grade identically (was low→Monitor, high→Needs Care)"
);
check(toneFor("low", true, "critical") === "critical", "critical low is not downgraded to Monitor");
check(toneFor("high", true, "borderline") === "attention", "borderline high is Monitor, not Needs Care");
check(toneFor("normal", true) === "good", "normal is Optimal");
check(toneFor("not-found", true) === "nodata", "unmeasured is No data");

const { toneForEntry, wellnessScore, measuredCount } = statusMod.default ?? statusMod;
const entry = (els: any[]) =>
  ({ organSlug: "t", organName: "T", bodyRegion: "chest", summary: "", elements: els, hasData: true,
     overallStatus: "high" }) as any;
check(
  toneForEntry(entry([el2("normal"), el2("low", "critical")])) === "critical",
  "an organ with one critical marker reads Urgent"
);
check(
  toneForEntry(entry([el2("normal"), el2("high", "borderline")])) === "attention",
  "an organ whose only abnormality is borderline reads Monitor"
);
check(toneForEntry(entry([el2("normal"), el2("normal")])) === "good", "all-normal organ reads Optimal");
check(
  wellnessScore(entry([el2("normal"), el2("low", "critical")])) <
    wellnessScore(entry([el2("normal"), el2("low", "borderline")])),
  "a critical marker scores below a borderline one"
);
check(
  wellnessScore(entry([el2("normal"), el2("normal")])) === 100 &&
    measuredCount(entry([el2("normal"), el2("normal")])) === 2,
  "all-normal scores 100 and reports its marker count"
);

console.log("\n— keyword matching is bounded —");
// The exact false positives that plain includes() would produce once the
// search widens past a single panel.
check(!boundaryMatch("Packed Cell Volume", "ck"), '"ck" does not match "Packed Cell Volume"');
check(boundaryMatch("Creatine Kinase (CK)", "ck"), '"ck" matches "Creatine Kinase (CK)"');
check(boundaryMatch("Vitamin B12", "b12"), '"b12" matches "Vitamin B12"');
check(boundaryMatch("hs-CRP", "crp"), '"crp" matches "hs-CRP"');
check(boundaryMatch("Free T4", "t4"), '"t4" matches "Free T4"');
check(!boundaryMatch("Ferritin", "rf"), '"rf" does not match "Ferritin"');
check(boundaryMatch("Serum Iron", "iron"), '"iron" matches "Serum Iron"');

/** A report shaped like the real thing: markers filed under the panels that own them. */
function el(key: string, name: string, status: string, value: number, unit: string) {
  return {
    key,
    name,
    unit,
    normalText: "",
    whyNormalMatters: "",
    fixes: [],
    measuredValue: value,
    measuredUnit: unit,
    status,
    statusNote: ""
  };
}
const fixture = [
  {
    organSlug: "brain",
    organName: "Brain",
    bodyRegion: "head",
    summary: "",
    hasData: true,
    overallStatus: "low",
    elements: [el("vitamin-b12", "Vitamin B12", "low", 180, "pg/mL")]
  },
  {
    organSlug: "immune",
    organName: "Immune",
    bodyRegion: "chest",
    summary: "",
    hasData: true,
    overallStatus: "normal",
    elements: [
      el("ferritin", "Ferritin", "normal", 90, "ng/mL"),
      el("crp", "hs-CRP", "high", 8, "mg/L")
    ]
  },
  {
    organSlug: "blood",
    organName: "Blood",
    bodyRegion: "chest",
    summary: "",
    hasData: true,
    overallStatus: "normal",
    elements: [el("pcv", "Packed Cell Volume", "normal", 44, "%")]
  }
] as any[];

const pool = buildElementPool(fixture);
const stomach = ORGANS.find((o) => o.slug === "stomach")!;
const muscles = ORGANS.find((o) => o.slug === "muscles")!;

console.log("\n— cross-report factor resolution —");
check(pool.length === 4, `element pool gathered across panels (got ${pool.length})`);

const b12Factor = stomach.factors.find((f: any) => f.id === "b12") as any;
const b12Hit = matchFactor(null, pool, b12Factor);
check(
  b12Hit.element?.key === "vitamin-b12",
  `Stomach "B12 uptake" resolves B12 from the Brain panel (got ${b12Hit.element?.key ?? "nothing"})`
);
check(b12Hit.tone !== "nodata", "...and carries a real status through");

// Plural regression: the word-boundary matcher must not miss "Platelets" for
// the keyword "platelet", nor "Triglycerides" for "triglyceride".
check(boundaryMatch("Platelets", "platelet"), '"platelet" matches "Platelets"');
check(boundaryMatch("Triglycerides", "triglyceride"), '"triglyceride" matches "Triglycerides"');
check(!boundaryMatch("Packed Cell Volume", "ck"), 'plural allowance did not loosen the leading boundary');

// The B12 row is listed on the stomach's sheet, but a loosely related test
// gives the stomach no status: it reads "Not tested in this report".
const stomachEntry = resolveEntry(stomach, null, pool);
check(stomachEntry === null, "Stomach takes no status from a vitamin B12 in another section");
check(
  toneFor(stomachEntry?.overallStatus, Boolean(stomachEntry?.hasData)) === "nodata",
  "Stomach reads Not tested on the body map"
);
const jointsDef = ORGANS.find((o) => o.slug === "joints")!;
check(resolveEntry(jointsDef, null, pool) === null, "Joints take no status from a high hs-CRP (inflammation anywhere)");

// Muscles must read protein status, not latch onto an unrelated CBC row.
const protein = muscles.factors.find((f: any) => f.id === "protein") as any;
check(
  matchFactor(null, pool, protein).element?.key !== "pcv",
  "Muscles protein status does not match 'Packed Cell Volume'"
);

// A panel that does have its own data must keep using it.
const immuneDef = ORGANS.find((o) => o.slug === "immune")!;
const immuneOwn = fixture.find((o) => o.organSlug === "immune")!;
check(
  resolveEntry(immuneDef, immuneOwn, pool) === immuneOwn,
  "systems with a real panel keep their own entry untouched"
);

// No report at all must still mean no data, not a fabricated status.
check(resolveEntry(stomach, null, []) === null, "empty report yields no synthetic entry");

/* ── The lab interpretation the Body Map now shares with Lab Results ── */
const { valueInKbUnit, interpretRow } = await import("../src/report/interpretLab.js");
const { buildOrganReport } = await import("../src/report/buildOrganReport.js");
const { parsePatient } = await import("../src/report/analyzeReport.js");
const byKey = new Map(ORGAN_PANELS.flatMap((p) => p.elements.map((e) => [e.key, e])));

console.log("\n— cell-count unit conversion —");
check(valueInKbUnit(8200, "/uL", "10^3/µL") === 8.2, "8200 /µL → 8.2 ×10³/µL");
check(valueInKbUnit(240000, "cells/cumm", "10^3/µL") === 240, "240000 /cumm → 240 ×10³/µL");
check(valueInKbUnit(4.9, "million/µL", "10^3/µL") === 4900, "4.9 million/µL → 4900 ×10³/µL");
check(valueInKbUnit(7.4, "10^3/µL", "10^3/µL") === 7.4, "matching units are left alone");
check(valueInKbUnit(742, "ng/dL", "ng/dL") === 742, "testosterone in the KB unit is unchanged");

console.log("\n— critical thresholds are unit-safe —");
const plt = byKey.get("platelets");
check(
  interpretRow({ value: 240000, unit: "/uL" }, plt).status === "normal",
  "240000 /µL platelets is normal (was tripping the 20000 /µL panic threshold)"
);
check(
  interpretRow({ value: 240, unit: "10^3/µL" }, plt).status === "normal",
  "the same count written as 240 ×10³/µL is also normal"
);
check(
  interpretRow({ value: 12000, unit: "/uL" }, plt).status === "critical-low",
  "a genuinely critical platelet count still flags"
);

console.log("\n— end-to-end grading —");
const sample = `Sex: Female  Age: 34
Haemoglobin 6.5 g/dL
Total WBC Count 8200 cells/uL
Platelet Count 240000 /uL
Total Cholesterol 205 mg/dL
Potassium 6.8 mEq/L
eGFR 126 mL/min`;
const rep = buildOrganReport(sample, parsePatient(sample));
const find = (slug: string, key: string) =>
  rep.organs.find((o) => o.organSlug === slug)?.elements.find((e) => e.key === key);

check(find("blood", "hemoglobin")?.severity === "critical", "Hb 6.5 g/dL grades critical, not 'Monitor'");
check(find("kidney", "potassium")?.severity === "critical", "K+ 6.8 mEq/L grades critical");
check(
  find("heart", "total-cholesterol")?.severity === "borderline",
  "cholesterol 205 mg/dL is borderline, not the same as a critical result"
);
check(find("blood", "wbc")?.status === "normal", "WBC 8200 cells/µL is not a false 'high'");
check(find("blood", "platelets")?.status === "normal", "platelets 240000 /µL is not a false 'high'");
check(find("kidney", "egfr")?.status === "normal", "eGFR 126 is normal — the range is a floor, not a window");
check(
  find("blood", "hemoglobin")?.rangeText?.includes("12"),
  `female Hb range applied from the report header (got "${find("blood", "hemoglobin")?.rangeText}")`
);
check(rep.organs.find((o) => o.organSlug === "blood")?.hasCritical === true, "the blood panel reports hasCritical");

console.log(failed ? `\n${failed} check(s) failed\n` : "\nall body map checks passed\n");
process.exit(failed ? 1 : 0);
