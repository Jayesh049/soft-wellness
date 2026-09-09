"use client";

/**
 * Body map — muted by default; click reveals organ in original color + soft zoom.
 * Only organs passed in `visible` are shown (report hasData).
 *
 * Markers are anchored in a 400×600 space that matches body-map-master.png
 * exactly (1024×1536), so the image fills the stack with no letterboxing.
 * Connector lines are measured from the live hotspot DOM nodes rather than
 * recomputed from ax/ay, so they stay attached under zoom and 2.5D tilt.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BODY_MAP_ORGANS,
  BODY_VIEW_H,
  BODY_VIEW_W,
  type BodyMapOrganDef,
  type BodyMapSlug
} from "../../../lib/body-map-data";

export type BodyTone = "high" | "attention" | "good" | "nodata";

const BODY_MASTER = "/body-map/body-map-master.png";
const SOFT_ZOOM = 1.22;
/** Max pointer-driven tilt, in degrees, for the 2.5D depth effect. */
const MAX_TILT = 7;

type Props = {
  status: Record<string, BodyTone>;
  /** Only these organ slugs appear as cards / markers */
  visible: BodyMapSlug[];
  selected: string | null;
  zoom: number;
  onSelect: (slug: BodyMapSlug | null) => void;
};

type LineGeom = { x1: number; y1: number; x2: number; y2: number };
type Anchor = { key: string; slug: BodyMapSlug; ax: number; ay: number };

function glowToMask(glow: { left: string; top: string; width: string; height: string }) {
  const left = parseFloat(glow.left);
  const top = parseFloat(glow.top);
  const width = parseFloat(glow.width);
  const height = parseFloat(glow.height);
  const cx = left + width / 2;
  const cy = top + height / 2;
  return `radial-gradient(${width * 1.15}% ${height * 1.25}% at ${cx}% ${cy}%, transparent 0%, transparent 42%, rgba(0,0,0,0.55) 68%, #000 86%)`;
}

/** Primary anchor, plus the mirrored one for bilateral organs (lungs, kidneys, eyes). */
function anchorsOf(def: BodyMapOrganDef): Anchor[] {
  const list: Anchor[] = [{ key: def.slug, slug: def.slug, ax: def.ax, ay: def.ay }];
  if (def.ax2 !== undefined && def.ay2 !== undefined) {
    list.push({ key: `${def.slug}#2`, slug: def.slug, ax: def.ax2, ay: def.ay2 });
  }
  return list;
}

export function BodyMap2D({ status, visible, selected, zoom, onSelect }: Props) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hotspotRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const tiltRaf = useRef<number | null>(null);
  const loopRaf = useRef<number | null>(null);
  const stopAtRef = useRef(0);
  const [lines, setLines] = useState<Record<string, LineGeom>>({});
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [reduceMotion, setReduceMotion] = useState(false);

  const activeOrgans = useMemo(() => {
    const allow = new Set(visible);
    return BODY_MAP_ORGANS.filter((o) => allow.has(o.slug));
  }, [visible]);

  const anchors = useMemo(() => activeOrgans.flatMap(anchorsOf), [activeOrgans]);

  const leftCards = useMemo(() => activeOrgans.filter((o) => o.side === "left"), [activeOrgans]);
  const rightCards = useMemo(() => activeOrgans.filter((o) => o.side === "right"), [activeOrgans]);
  const selectedDef = activeOrgans.find((o) => o.slug === selected) ?? null;

  const focusScale = selectedDef ? SOFT_ZOOM * (zoom / 100) : zoom / 100;
  const originX = selectedDef ? `${(selectedDef.ax / BODY_VIEW_W) * 100}%` : "50%";
  const originY = selectedDef ? `${(selectedDef.ay / BODY_VIEW_H) * 100}%` : "42%";
  const maskImage = selectedDef ? glowToMask(selectedDef.glow) : undefined;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const measure = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const rootBox = root.getBoundingClientRect();
    const next: Record<string, LineGeom> = {};

    for (const anchor of anchors) {
      const hotspot = hotspotRefs.current[anchor.key];
      const card = cardRefs.current[anchor.slug];
      if (!hotspot || !card) continue;

      // Read the live hotspot rect so lines follow scale + tilt exactly.
      const hotBox = hotspot.getBoundingClientRect();
      const cardBox = card.getBoundingClientRect();
      const def = activeOrgans.find((o) => o.slug === anchor.slug);

      next[anchor.key] = {
        x1: hotBox.left - rootBox.left + hotBox.width / 2,
        y1: hotBox.top - rootBox.top + hotBox.height / 2,
        x2: def?.side === "left" ? cardBox.right - rootBox.left : cardBox.left - rootBox.left,
        y2: cardBox.top - rootBox.top + cardBox.height / 2
      };
    }
    setLines(next);
  }, [anchors, activeOrgans]);

  /**
   * The body stack animates its transform over ~350ms, so a single measure on
   * state change would strand the lines at the final position while the body is
   * still moving. Re-measure every frame for `ms` to keep them attached.
   */
  const runMeasureLoop = useCallback(
    (ms: number) => {
      stopAtRef.current = Math.max(stopAtRef.current, performance.now() + ms);
      if (loopRaf.current !== null) return;
      const tick = () => {
        measure();
        if (performance.now() < stopAtRef.current) {
          loopRaf.current = requestAnimationFrame(tick);
        } else {
          loopRaf.current = null;
        }
      };
      loopRaf.current = requestAnimationFrame(tick);
    },
    [measure]
  );

  useLayoutEffect(() => {
    const root = rootRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;

    const raf = requestAnimationFrame(() => requestAnimationFrame(measure));
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    ro.observe(body);
    window.addEventListener("resize", measure);
    // Cover the focus/zoom transition after a selection or zoom change.
    runMeasureLoop(500);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, runMeasureLoop, zoom, selected]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduceMotion) return;
    const box = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - box.left) / box.width - 0.5;
    const py = (e.clientY - box.top) / box.height - 0.5;
    if (tiltRaf.current) cancelAnimationFrame(tiltRaf.current);
    tiltRaf.current = requestAnimationFrame(() => {
      setTilt({ rx: -py * MAX_TILT * 2, ry: px * MAX_TILT * 2 });
      runMeasureLoop(160);
    });
  };

  const resetTilt = () => {
    if (tiltRaf.current) cancelAnimationFrame(tiltRaf.current);
    setTilt({ rx: 0, ry: 0 });
    runMeasureLoop(500);
  };

  useEffect(() => {
    return () => {
      if (tiltRaf.current) cancelAnimationFrame(tiltRaf.current);
      if (loopRaf.current) cancelAnimationFrame(loopRaf.current);
    };
  }, []);

  const renderCallout = (def: BodyMapOrganDef) => {
    const tone = status[def.slug] ?? "nodata";
    const isOn = selected === def.slug;
    return (
      <button
        key={def.slug}
        type="button"
        ref={(el) => {
          cardRefs.current[def.slug] = el;
        }}
        className={`hj-bm-callout t-${tone}${isOn ? " on" : ""}`}
        onClick={() => onSelect(def.slug)}
      >
        <span className="hj-bm-callout-ico">
          <img src={`/body-map/organs/${def.slug}.png`} alt="" />
        </span>
        <span className="hj-bm-callout-txt">
          <strong>{def.label}</strong>
          <em>{def.sub}</em>
        </span>
        <span className="hj-bm-callout-chev" aria-hidden>
          ›
        </span>
      </button>
    );
  };

  return (
    <div ref={rootRef} className="hj-bm-2d">
      <div className="hj-bm-callouts hj-bm-callouts-left">{leftCards.map(renderCallout)}</div>

      <div
        className="hj-bm-canvas-wrap"
        onPointerMove={handlePointerMove}
        onPointerLeave={resetTilt}
      >
        <div
          ref={bodyRef}
          className={`hj-bm-body-stack${selectedDef ? " is-focused" : ""}`}
          style={{
            transform: `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) scale(${focusScale})`,
            transformOrigin: `${originX} ${originY}`
          }}
        >
          <img src={BODY_MASTER} alt="Anatomical body map" className="hj-bm-body-img hj-bm-body-color" draggable={false} />

          <img
            src={BODY_MASTER}
            alt=""
            className={`hj-bm-body-img hj-bm-body-muted${selectedDef ? " has-focus" : ""}`}
            draggable={false}
            aria-hidden
            style={maskImage ? { WebkitMaskImage: maskImage, maskImage } : undefined}
          />

          {anchors.map((anchor) => {
            const def = activeOrgans.find((o) => o.slug === anchor.slug);
            return (
              <button
                key={`hit-${anchor.key}`}
                type="button"
                ref={(el) => {
                  hotspotRefs.current[anchor.key] = el;
                }}
                className={`hj-bm-hotspot${selected === anchor.slug ? " on" : ""}`}
                style={{
                  left: `${(anchor.ax / BODY_VIEW_W) * 100}%`,
                  top: `${(anchor.ay / BODY_VIEW_H) * 100}%`
                }}
                aria-label={`Select ${def?.label ?? anchor.slug}`}
                onClick={() => onSelect(anchor.slug)}
              />
            );
          })}
        </div>
      </div>

      <div className="hj-bm-callouts hj-bm-callouts-right">{rightCards.map(renderCallout)}</div>

      <svg className="hj-bm-lines-svg" aria-hidden>
        {anchors.map((anchor) => {
          const g = lines[anchor.key];
          if (!g) return null;
          const tone = status[anchor.slug] ?? "nodata";
          const isOn = selected === anchor.slug;
          const stroke = isOn
            ? "rgba(107,142,107,0.75)"
            : tone === "high"
              ? "rgba(179,90,77,0.35)"
              : tone === "attention"
                ? "rgba(217,119,6,0.35)"
                : "rgba(74,93,78,0.12)";
          return (
            <g key={`line-${anchor.key}`}>
              <line
                x1={g.x1}
                y1={g.y1}
                x2={g.x2}
                y2={g.y2}
                stroke={stroke}
                strokeWidth={isOn ? 1.5 : 0.9}
                opacity={isOn ? 0.9 : 0.45}
              />
              <circle
                cx={g.x1}
                cy={g.y1}
                r={isOn ? 4.5 : 2.75}
                fill={isOn ? "#fff" : "rgba(255,255,255,0.7)"}
                stroke={stroke}
                strokeWidth={isOn ? 1.75 : 1.1}
                opacity={isOn ? 0.95 : 0.4}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
