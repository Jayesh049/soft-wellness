/**
 * Computes the Body Map stage geometry using the SHIPPED layout code
 * (frontend/lib/body-map-data.ts) and dumps it as JSON for the Python
 * previewer. Keeping the algorithm in one place means the preview cannot
 * quietly drift from what the browser renders.
 *
 *   node --import tsx scripts/body-map/preview-layout.mjs [stageWidth] [selected]
 *
 * Mirrors the CSS in health-journal.css:
 *   .hj-cinema           padding 28px 18px 22px      (20px 10px 16px <=720)
 *   .hj-cinema-stage     minmax(120,172) minmax(0,440) minmax(120,172), gap 10
 *                        minmax(70,.9fr) minmax(0,2fr) minmax(70,.9fr), gap 6  (<=720)
 *   .hj-cinema-body      max-width 440, aspect-ratio 400/600
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const {
  BODY_MAP_ORGANS,
  BODY_VIEW_W,
  BODY_VIEW_H,
  layoutPins,
  organAnchors,
  regionMask
} = await import("../../frontend/lib/body-map-data.ts");

const MIN_PIN_PX = 26;
const DOT_INSET = 5;
const LEADER_GAP = 11;

const viewport = Number(process.argv[2] ?? 1180);
const selected = process.argv[3] ?? "stomach";

const narrow = viewport <= 720;
const padX = narrow ? 10 : 18;
const padTop = narrow ? 20 : 28;
const gap = narrow ? 6 : 10;

const stageW = viewport - padX * 2;
const free = stageW - gap * 2;

let colW;
let bodyTrack;
if (narrow) {
  const unit = free / 3.8;
  colW = Math.max(70, unit * 0.9);
  bodyTrack = free - colW * 2;
} else {
  colW = Math.min(172, Math.max(120, (free - 440) / 2));
  bodyTrack = Math.min(440, free - colW * 2);
}

const bodyW = Math.min(440, bodyTrack);
const bodyH = (bodyW * BODY_VIEW_H) / BODY_VIEW_W;
const contentW = colW * 2 + bodyTrack + gap * 2;
// justify-content: center
const originX = (stageW - contentW) / 2;
const bodyLeft = originX + colW + gap + (bodyTrack - bodyW) / 2;
const leftDotX = originX + colW - DOT_INSET;
const rightDotX = originX + colW + gap + bodyTrack + gap + DOT_INSET;

const busiest = Math.max(
  BODY_MAP_ORGANS.filter((o) => o.side === "left").length,
  BODY_MAP_ORGANS.filter((o) => o.side === "right").length
);
const gapPx = Math.min(MIN_PIN_PX, bodyH / (busiest + 0.5));
const minGap = (gapPx / bodyH) * BODY_VIEW_H;

const bySlug = new Map(BODY_MAP_ORGANS.map((o) => [o.slug, o]));
const pins = [];
const leaders = [];

for (const side of ["left", "right"]) {
  const column = BODY_MAP_ORGANS.filter((o) => o.side === side);
  for (const pin of layoutPins(column, minGap)) {
    const def = bySlug.get(pin.slug);
    const x1 = side === "left" ? leftDotX : rightDotX;
    const y1 = padTop + (pin.labelY / BODY_VIEW_H) * bodyH;
    const x2 = bodyLeft + (def.ax / BODY_VIEW_W) * bodyW;
    const y2 = padTop + (def.ay / BODY_VIEW_H) * bodyH;

    pins.push({
      slug: pin.slug,
      label: def.label,
      side,
      x: x1,
      y: y1,
      displaced: Math.abs(pin.labelY - pin.anchorY) > 0.5
    });

    const dir = side === "left" ? 1 : -1;
    const stub = Math.max(8, Math.abs(x2 - x1) * 0.5);
    const elbow = x1 + dir * stub;
    const dx = x2 - elbow;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const t = Math.max(0, 1 - LEADER_GAP / len);
    leaders.push({
      slug: pin.slug,
      points: [
        [x1, y1],
        [elbow, y1],
        [elbow + dx * t, y1 + dy * t]
      ]
    });
  }
}

const hotspots = BODY_MAP_ORGANS.flatMap((o) =>
  organAnchors(o).map((pt) => ({
    slug: o.slug,
    x: bodyLeft + (pt.x / BODY_VIEW_W) * bodyW,
    y: padTop + (pt.y / BODY_VIEW_H) * bodyH
  }))
);

const sel = bySlug.get(selected);
const out = {
  viewport,
  selected,
  stage: { width: stageW, height: padTop + bodyH + 24, padX, padTop },
  body: { left: bodyLeft, top: padTop, width: bodyW, height: bodyH },
  minGapPx: gapPx,
  minGapUnits: minGap,
  pins,
  leaders,
  hotspots,
  regions: (sel?.regions ?? []).map((r) => ({
    cx: bodyLeft + (r.cx / BODY_VIEW_W) * bodyW,
    cy: padTop + (r.cy / BODY_VIEW_H) * bodyH,
    rx: (r.rx / BODY_VIEW_W) * bodyW,
    ry: (r.ry / BODY_VIEW_H) * bodyH
  })),
  maskLayers: sel ? regionMask(sel.regions).split("radial-gradient").length - 1 : 0
};

const dir = path.join(process.cwd(), "docs", "implementation-log", "assets");
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `layout-${viewport}-${selected}.json`);
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(
  `${file}\n  body ${bodyW.toFixed(0)}x${bodyH.toFixed(0)} @ ${bodyLeft.toFixed(
    0
  )} · gap ${gapPx.toFixed(1)}px (${minGap.toFixed(1)}u) · ${pins.length} pins · ${
    out.regions.length
  } lit region(s)`
);
