"use client";

/**
 * Body view of the body map: the figure on a light panel, the selected system
 * spotlit, and a callout card per system. On narrow panels the callouts become
 * a list under the figure (CSS only; the geometry below is unchanged).
 * Male and female share the layout; the artwork and organ set come from props.
 * Expandable parts (Blood: RBC, WBC; Reproductive: penis, uterus) nest under
 * their system but still open the detail sheet of that system.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BODY_VIEW_H,
  BODY_VIEW_W,
  CINEMA_ANATOMY_LAYERS,
  CINEMA_DEFAULT_EXPANDED,
  CINEMA_LAYER_LABELS,
  cinemaLayerForSelection,
  cinemaLayerSrc,
  layoutRows,
  organAnchors,
  organsForGender,
  regionMask,
  type BodyMapExpandPart,
  type BodyMapGender,
  type BodyMapOrganDef,
  type BodyMapSlug,
  type CinemaAnatomyLayer
} from "../../../lib/body-map-data";

import type { Tone } from "../../../lib/body-map-status";
import { toneLabel } from "../../../lib/body-map-status";
import { cinemaIconForSlug } from "../../../lib/cinema-icons";
import { JournalButton } from "./shared";

export type CinemaTone = Tone;

type Props = {
  gender: BodyMapGender;
  status: Record<string, CinemaTone>;
  selected: BodyMapSlug | null;
  onSelect: (slug: BodyMapSlug) => void;
  /** Opens Lab results (the typical-cycle note points there). */
  onOpenLabs?: () => void;
  /** The detail sheet is open: the caption then names the system without repeating its overview. */
  detailsOpen?: boolean;
};

/** "Mobility • Pain • Strength" as separate words, so a cut line never ends on a bullet. */
function keywordParts(text: string) {
  const words = text
    .split("•")
    .map((w) => w.trim())
    .filter(Boolean);
  return words.map((w, i) => (
    <Fragment key={w}>
      {i > 0 ? " " : null}
      <span className="hj-cinema-kw">{i > 0 ? `• ${w}` : w}</span>
    </Fragment>
  ));
}

/**
 * What a typical cycle looks like, as general information. A lab report does
 * not say which day of the cycle the reader is on, so nothing here claims a
 * day, a phase or a hormone level for this reader: the results live in Lab results.
 */
export function TypicalCycleNote({
  onOpenLabs,
  headingLevel = "h2"
}: {
  onOpenLabs?: () => void;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  return (
    <>
      <p className="hj-cinema-side-kicker">Female reproductive system</p>
      <Heading className="hj-cinema-side-title">A typical cycle</Heading>
      <p className="hj-cinema-side-lead">
        General information, not your own cycle. A lab report does not say which day of your cycle
        you are on.
      </p>
      <ol className="hj-cinema-side-metrics hj-cinema-cycle-list">
        <li>
          <i className="m" aria-hidden />
          <strong>Period</strong>
          <span>About days 1 to 5</span>
        </li>
        <li>
          <i className="f" aria-hidden />
          <strong>Follicular phase</strong>
          <span>From day 1 until ovulation</span>
        </li>
        <li>
          <i className="o" aria-hidden />
          <strong>Ovulation</strong>
          <span>Around day 14 of a 28-day cycle</span>
        </li>
        <li>
          <i className="l" aria-hidden />
          <strong>Luteal phase</strong>
          <span>From ovulation until the next period</span>
        </li>
      </ol>
      <p className="hj-cinema-side-note">
        Cycles of about 21 to 35 days are common in adults. Estradiol, progesterone, LH and FSH
        change across the cycle. A lab report does not say which day the sample was taken, so
        each result is read against a range that covers the whole cycle, or your lab&apos;s own
        range when it printed one. Ask your doctor which day it was.
      </p>
      <p className="hj-cinema-side-note">If this report has hormone tests, they are in Lab results.</p>
      {onOpenLabs ? (
        <JournalButton
          variant="outline"
          size="sm"
          iconAfter="ti-arrow-right"
          className="hj-cinema-side-cta"
          onClick={onOpenLabs}
        >
          Open Lab results
        </JournalButton>
      ) : null}
    </>
  );
}

/**
 * Fallback row pitch for the very first paint, before a card has been measured.
 * Do not tune this to "look right" — the real gap comes from the rendered card
 * height below. A fixed 30px was the old value and it guaranteed overlap once
 * the callouts became three-line cards roughly 55px tall.
 */
const MIN_PIN_PX = 56;
/** Breathing room between two stacked cards. */
const CARD_GUTTER = 6;
/** Distance from a callout column's inner edge to the centre of its pin dot. */
const DOT_INSET = 8;

type Geom = {
  bodyLeft: number;
  bodyTop: number;
  bodyW: number;
  bodyH: number;
  leftDotX: number;
  rightDotX: number;
  /** Top of the callout columns, relative to the stage. */
  colTop: number;
  /** Tallest rendered system card / nested part card, in px. */
  cardH: number;
  partH: number;
};

type CalloutRow = {
  key: string;
  /** Parent organ for detail sheet + leader anchor */
  slug: BodyMapSlug;
  label: string;
  short?: string;
  sub?: string;
  ay: number;
  isChild: boolean;
  partId?: string;
  expandable: boolean;
  expanded: boolean;
  ax: number;
  ayAnchor: number;
  regions?: BodyMapExpandPart["regions"];
};

/** Leaders paint above the artwork, so stop short of the dot rather than over it. */
const LEADER_GAP = 11;

/** Horizontal stub out of the label, then a straight run towards the anchor dot. */
function leaderPath(x1: number, y1: number, x2: number, y2: number, side: "left" | "right") {
  const dir = side === "left" ? 1 : -1;
  const stub = Math.max(8, Math.abs(x2 - x1) * 0.5);
  const elbow = x1 + dir * stub;

  const dx = x2 - elbow;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const t = Math.max(0, 1 - LEADER_GAP / len);
  const ex = elbow + dx * t;
  const ey = y1 + dy * t;

  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${elbow.toFixed(1)} ${y1.toFixed(1)} L ${ex.toFixed(
    1
  )} ${ey.toFixed(1)}`;
}

function buildCalloutRows(
  organs: BodyMapOrganDef[],
  expanded: Set<BodyMapSlug>
): CalloutRow[] {
  const rows: CalloutRow[] = [];
  for (const o of organs) {
    const isExpanded = Boolean(o.expandParts?.length) && expanded.has(o.slug);
    rows.push({
      key: o.slug,
      slug: o.slug,
      label: o.label,
      short: o.short,
      sub: o.keywords,
      ay: o.ay,
      isChild: false,
      expandable: Boolean(o.expandParts?.length),
      expanded: isExpanded,
      ax: o.ax,
      ayAnchor: o.ay
    });
    if (isExpanded && o.expandParts) {
      o.expandParts.forEach((part, i) => {
        rows.push({
          key: `${o.slug}:${part.id}`,
          slug: o.slug,
          label: part.label,
          short: part.short,
          ay: (part.ay ?? o.ay) + (i + 1) * 0.4,
          isChild: true,
          partId: part.id,
          expandable: false,
          expanded: false,
          ax: part.ax ?? o.ax,
          ayAnchor: part.ay ?? o.ay + (i + 1) * 8,
          regions: part.regions
        });
      });
    }
  }
  return rows;
}

export function BodyMapCinema({ gender, status, selected, onSelect, onOpenLabs, detailsOpen = false }: Props) {
  const [imgOk, setImgOk] = useState(true);
  const [geom, setGeom] = useState<Geom | null>(null);
  const [expanded, setExpanded] = useState<Set<BodyMapSlug>>(
    () => new Set(CINEMA_DEFAULT_EXPANDED)
  );
  const [activePart, setActivePart] = useState<string | null>(null);
  const [layer, setLayer] = useState<CinemaAnatomyLayer>(() =>
    cinemaLayerForSelection(selected, status)
  );

  const stageRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const leftColRef = useRef<HTMLDivElement | null>(null);
  const rightColRef = useRef<HTMLDivElement | null>(null);

  const organs = useMemo(() => organsForGender(gender), [gender]);
  const bySlug = useMemo(() => new Map(organs.map((o) => [o.slug, o])), [organs]);
  const bodySrc = cinemaLayerSrc(gender, layer);
  const kidneyTone = status.kidney ?? "nodata";
  const reproTone = status.reproductive ?? "nodata";

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-picks the body layer when the selection or figure changes; the reader can still switch layers by hand
    setLayer(cinemaLayerForSelection(selected, {
      kidney: kidneyTone,
      reproductive: reproTone
    }));
  }, [gender, selected, kidneyTone, reproTone]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a different figure (gender, a prop) starts from the default open groups
    setExpanded(new Set(CINEMA_DEFAULT_EXPANDED));
    setActivePart(null);
  }, [gender]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- each new body image gets a fresh load attempt; the image's onError sets it false
    setImgOk(true);
  }, [bodySrc]);

  const selectedDef = useMemo(
    () => (selected ? bySlug.get(selected) ?? null : null),
    [selected, bySlug]
  );

  const activeExpandPart = useMemo(() => {
    if (!selectedDef || !activePart) return null;
    return selectedDef.expandParts?.find((p) => p.id === activePart) ?? null;
  }, [selectedDef, activePart]);

  const measure = useCallback(() => {
    const stage = stageRef.current;
    const body = bodyRef.current;
    const leftEl = leftColRef.current;
    const rightEl = rightColRef.current;
    if (!stage || !body || !leftEl || !rightEl) return;

    const s = stage.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    const l = leftEl.getBoundingClientRect();
    const r = rightEl.getBoundingClientRect();
    if (!b.height) return;

    // Measure real cards rather than assuming a height: a system card is three
    // lines, a nested part card one, and both reflow with the column width, so
    // any hard-coded pitch is wrong at some breakpoint.
    let cardH = 0;
    let partH = 0;
    for (const col of [leftEl, rightEl]) {
      for (const card of Array.from(col.querySelectorAll(".hj-cinema-card"))) {
        const h = card.getBoundingClientRect().height;
        if (card.classList.contains("is-nested")) partH = Math.max(partH, h);
        else cardH = Math.max(cardH, h);
      }
    }

    setGeom((prev) => {
      const next: Geom = {
        bodyLeft: b.left - s.left,
        bodyTop: b.top - s.top,
        bodyW: b.width,
        bodyH: b.height,
        leftDotX: l.right - s.left - DOT_INSET,
        rightDotX: r.left - s.left + DOT_INSET,
        colTop: Math.min(l.top, r.top) - s.top,
        cardH: cardH || MIN_PIN_PX,
        partH: partH || Math.round((cardH || MIN_PIN_PX) * 0.55)
      };
      if (
        prev &&
        Math.abs(prev.bodyLeft - next.bodyLeft) < 0.5 &&
        Math.abs(prev.bodyTop - next.bodyTop) < 0.5 &&
        Math.abs(prev.bodyW - next.bodyW) < 0.5 &&
        Math.abs(prev.bodyH - next.bodyH) < 0.5 &&
        Math.abs(prev.leftDotX - next.leftDotX) < 0.5 &&
        Math.abs(prev.rightDotX - next.rightDotX) < 0.5 &&
        Math.abs(prev.colTop - next.colTop) < 0.5 &&
        Math.abs(prev.cardH - next.cardH) < 0.5 &&
        Math.abs(prev.partH - next.partH) < 0.5
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  useLayoutEffect(() => {
    measure();
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    if (bodyRef.current) ro.observe(bodyRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, gender, expanded]);

  useEffect(() => {
    if (!imgOk) measure();
  }, [imgOk, measure]);

  const allRows = useMemo(() => buildCalloutRows(organs, expanded), [organs, expanded]);
  const leftRows = useMemo(
    () => allRows.filter((r) => (bySlug.get(r.slug)?.side ?? "left") === "left"),
    [allRows, bySlug]
  );
  const rightRows = useMemo(
    () => allRows.filter((r) => (bySlug.get(r.slug)?.side ?? "right") === "right"),
    [allRows, bySlug]
  );

  /**
   * Place one column's cards in real pixels against their measured heights.
   * Returns the placed rows plus how tall the column has to be to hold them.
   */
  const layoutColumn = useCallback(
    (rows: CalloutRow[]) => {
      const bodyH = geom?.bodyH ?? 660;
      const cardH = geom?.cardH ?? MIN_PIN_PX;
      const partH = geom?.partH ?? Math.round(MIN_PIN_PX * 0.55);
      const byKey = new Map(rows.map((r) => [r.key, r]));

      const boxes = rows.map((r) => ({
        key: r.key,
        y: (r.ay / BODY_VIEW_H) * bodyH,
        h: (r.isChild ? partH : cardH) + CARD_GUTTER
      }));
      const needed = boxes.reduce((sum, b) => sum + b.h, 0);

      return {
        height: Math.max(bodyH, needed),
        pins: layoutRows(boxes, bodyH).map((p) => ({
          key: p.key,
          y: p.y,
          row: byKey.get(p.key)!
        }))
      };
    },
    [geom?.bodyH, geom?.cardH, geom?.partH]
  );

  const leftCol = useMemo(() => layoutColumn(leftRows), [layoutColumn, leftRows]);
  const rightCol = useMemo(() => layoutColumn(rightRows), [layoutColumn, rightRows]);
  /** Both columns share a height so the stage stays symmetric. */
  const colHeight = Math.max(leftCol.height, rightCol.height);

  const leaders = useMemo(() => {
    if (!geom) return [];
    const out: { key: string; d: string; tone: CinemaTone; active: boolean }[] = [];
    const columns: [typeof leftCol.pins, "left" | "right"][] = [
      [leftCol.pins, "left"],
      [rightCol.pins, "right"]
    ];
    for (const [pins, side] of columns) {
      for (const pin of pins) {
        const row = pin.row;
        if (!row || row.isChild) continue;
        const def = bySlug.get(row.slug);
        if (!def) continue;
        const x1 = side === "left" ? geom.leftDotX : geom.rightDotX;
        const y1 = geom.colTop + pin.y;
        const x2 = geom.bodyLeft + (def.ax / BODY_VIEW_W) * geom.bodyW;
        const y2 = geom.bodyTop + (def.ay / BODY_VIEW_H) * geom.bodyH;
        out.push({
          key: row.key,
          d: leaderPath(x1, y1, x2, y2, side),
          tone: status[row.slug] ?? "nodata",
          active: selected === row.slug && !activePart
        });
      }
    }
    return out;
  }, [geom, leftCol, rightCol, status, selected, bySlug, activePart]);

  const spotlightRegions = useMemo(() => {
    if (activeExpandPart?.regions?.length) return activeExpandPart.regions;
    return selectedDef?.regions;
  }, [activeExpandPart, selectedDef]);

  const spotMask = spotlightRegions ? regionMask(spotlightRegions) : undefined;

  const toggleExpand = (slug: BodyMapSlug, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const selectRow = (row: CalloutRow) => {
    onSelect(row.slug);
    setActivePart(row.isChild ? row.partId ?? null : null);
    if (row.expandable && !row.expanded) {
      setExpanded((prev) => new Set(prev).add(row.slug));
    }
  };

  const renderColumn = (
    side: "left" | "right",
    pins: typeof leftCol.pins,
    ref: React.RefObject<HTMLDivElement | null>
  ) => (
    <div
      className={`hj-cinema-callouts ${side}`}
      ref={ref}
      role="list"
      style={{ height: `${colHeight}px` }}
    >
      {pins.map((pin) => {
        const row = pin.row;
        if (!row) return null;
        const tone = status[row.slug] ?? "nodata";
        const active =
          selected === row.slug &&
          (row.isChild ? activePart === row.partId : !activePart || !row.expandable);
        const childActive = selected === row.slug && row.isChild && activePart === row.partId;
        const card = (
          <span className={`hj-cinema-card${row.isChild ? " is-nested" : ""}`}>
            <span className="hj-cinema-card-ico" aria-hidden>
              {cinemaIconForSlug(row.slug, row.partId)}
            </span>
            <span className="hj-cinema-card-text">
              <span className="hj-cinema-card-name">
                <span aria-hidden>{row.label}</span>
                {row.expandable ? (
                  <button
                    type="button"
                    className="hj-cinema-expand-btn"
                    aria-label={row.expanded ? `Hide the parts of ${row.label}` : `Show the parts of ${row.label}`}
                    aria-expanded={row.expanded}
                    onClick={(e) => toggleExpand(row.slug, e)}
                  >
                    <i className={`ti ${row.expanded ? "ti-chevron-down" : "ti-chevron-right"}`} aria-hidden />
                  </button>
                ) : null}
              </span>
              {!row.isChild ? (
                <>
                  {row.sub ? (
                    <span className="hj-cinema-card-sub" aria-hidden>
                      {keywordParts(row.sub)}
                    </span>
                  ) : null}
                  <span className="hj-cinema-card-status" aria-hidden>
                    {toneLabel(tone)}
                  </span>
                </>
              ) : (
                <span className="hj-cinema-card-status" aria-hidden>
                  Part
                </span>
              )}
            </span>
            <span className={`hj-cinema-card-dot t-${tone}`} aria-hidden />
          </span>
        );
        // The row is a list item; a real button over it selects the system
        // (with its pressed state), and the expand button sits beside it, not inside.
        return (
          <div
            key={row.key}
            role="listitem"
            className={`hj-cinema-pin hj-cinema-pin-card t-${tone}${
              active || childActive ? " is-active" : ""
            }${row.isChild ? " is-child" : ""}${row.expanded ? " is-expanded" : ""}`}
            style={{ top: `${pin.y}px` }}
          >
            <button
              type="button"
              className="hj-cinema-pin-hit"
              aria-pressed={active || childActive}
              aria-label={row.isChild ? `${row.label}, a part` : `${row.label}: ${toneLabel(tone)}`}
              onClick={() => selectRow(row)}
            />
            {side === "left" ? card : null}
            <i className="hj-cinema-leader-dot" />
            {side === "right" ? card : null}
          </div>
        );
      })}
    </div>
  );

  const genderLabel = gender === "female" ? "Female" : "Male";
  const captionTitle = activeExpandPart
    ? activeExpandPart.label
    : selectedDef
      ? selectedDef.label
      : "Body map";
  const captionBody = activeExpandPart
    ? `Part of ${selectedDef?.label ?? "this system"}. The details below list every related test.`
    : selectedDef
      ? detailsOpen
        ? "Its details and results are below."
        : selectedDef.overview
      : "Select any system, including blood cells and reproductive parts, to see its tests.";

  const showMaleHealth = gender === "male" && selected === "reproductive";
  const showFemaleCycle = gender === "female" && selected === "reproductive";
  const showBreastPanel = gender === "female" && selected === "breasts";
  const showKidneyPanel = selected === "kidney";

  return (
    <div className={`hj-cinema hj-cinema-cards${showMaleHealth || showFemaleCycle || showBreastPanel || showKidneyPanel ? " has-side-panel" : ""}`} data-gender={gender} data-layer={layer}>
      <div className="hj-cinema-main">
      <div className="hj-cinema-layer-toggle" role="group" aria-label="Anatomy layer">
        {CINEMA_ANATOMY_LAYERS.map((id) => {
          const tone =
            id === "urinary" ? kidneyTone : id === "reproductive" ? reproTone : "good";
          return (
            <button
              key={id}
              type="button"
              className={`hj-cinema-layer-btn t-${tone}${layer === id ? " is-active" : ""}`}
              aria-pressed={layer === id}
              onClick={() => setLayer(id)}
            >
              {CINEMA_LAYER_LABELS[id]}
            </button>
          );
        })}
      </div>
      <div
        className={`hj-cinema-stage${selectedDef ? " has-selection" : ""}`}
        ref={stageRef}
        style={geom ? ({ "--hj-body-h": `${geom.bodyH}px` } as React.CSSProperties) : undefined}
      >
        {renderColumn("left", leftCol.pins, leftColRef)}

        <div
          className="hj-cinema-body"
          ref={bodyRef}
          style={{ aspectRatio: `${BODY_VIEW_W} / ${BODY_VIEW_H}` }}
        >
          {imgOk ? (
            <img
              className="hj-cinema-body-img"
              src={bodySrc}
              alt={`${genderLabel} body map`}
              draggable={false}
              onLoad={measure}
              onError={() => setImgOk(false)}
            />
          ) : (
            <div className="hj-cinema-body-fallback" aria-hidden />
          )}

          {selectedDef && imgOk ? (
            <img
              className="hj-cinema-body-spot"
              src={bodySrc}
              alt=""
              aria-hidden
              draggable={false}
              style={{ WebkitMaskImage: spotMask, maskImage: spotMask }}
            />
          ) : null}

          {spotlightRegions ? (
            <svg
              className="hj-cinema-spot-rim"
              viewBox={`0 0 ${BODY_VIEW_W} ${BODY_VIEW_H}`}
              aria-hidden
            >
              {spotlightRegions.map((r, i) => (
                <ellipse
                  key={`${selectedDef?.slug ?? "x"}-${i}`}
                  cx={r.cx}
                  cy={r.cy}
                  rx={r.rx}
                  ry={r.ry}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
          ) : null}

          {organs.flatMap((o) => {
            const tone = status[o.slug] ?? "nodata";
            const active = selected === o.slug && !activePart;
            const pins = [
              ...organAnchors(o),
              ...(expanded.has(o.slug) && o.expandParts
                ? o.expandParts.flatMap((p) => {
                    const pts = [{ x: p.ax ?? o.ax, y: p.ay ?? o.ay, key: `${o.slug}-${p.id}-a` }];
                    if (p.ax2 !== undefined && p.ay2 !== undefined) {
                      pts.push({ x: p.ax2, y: p.ay2, key: `${o.slug}-${p.id}-b` });
                    }
                    return pts.map((pt) => ({ ...pt, partId: p.id }));
                  })
                : [])
            ];
            return pins.map((pt) => {
              const partId = "partId" in pt ? (pt as { partId?: string }).partId : undefined;
              const partActive = selected === o.slug && partId && activePart === partId;
              return (
                <button
                  key={pt.key}
                  type="button"
                  className={`hj-cinema-hotspot t-${tone}${active || partActive ? " is-active" : ""}${
                    selectedDef && !active && !partActive ? " is-muted" : ""
                  }${partId ? " is-part" : ""}`}
                  style={{
                    left: `${(pt.x / BODY_VIEW_W) * 100}%`,
                    top: `${(pt.y / BODY_VIEW_H) * 100}%`
                  }}
                  aria-label={
                    partId
                      ? `${o.label}: ${o.expandParts?.find((p) => p.id === partId)?.label ?? partId}`
                      : o.label
                  }
                  aria-pressed={active || Boolean(partActive)}
                  // The callout rows and the strip below do the same job for
                  // the keyboard and screen readers (with each status), so these
                  // 16 px dots stay out of the Tab order and the reading order.
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={() => {
                    onSelect(o.slug);
                    setActivePart(partId ?? null);
                  }}
                />
              );
            });
          })}
        </div>

        {renderColumn("right", rightCol.pins, rightColRef)}

        <svg className="hj-cinema-leaders" aria-hidden>
          {leaders.map((l) => (
            <path
              key={l.key}
              d={l.d}
              className={`hj-cinema-leader t-${l.tone}${l.active ? " is-active" : ""}`}
            />
          ))}
        </svg>
      </div>

      <div className="hj-cinema-caption">
        <strong>{captionTitle}</strong>
        <p>{captionBody}</p>
      </div>
      </div>

      {showMaleHealth ? (
        <aside className="hj-cinema-side-panel" aria-labelledby="hj-side-male">
          <p className="hj-cinema-side-kicker">Male reproductive system</p>
          <h2 className="hj-cinema-side-title" id="hj-side-male">
            What is looked at here
          </h2>
          <div className="hj-cinema-side-ring" aria-hidden>
            <i className="ti ti-gender-male" />
          </div>
          <ul className="hj-cinema-side-metrics">
            <li>
              <strong>Testosterone</strong>
              <span>The main male sex hormone</span>
            </li>
            <li>
              <strong>Prostate</strong>
              <span>The PSA test</span>
            </li>
            <li>
              <strong>Fertility hormones</strong>
              <span>FSH, LH and prolactin</span>
            </li>
            <li>
              <strong>Sperm health</strong>
              <span>Count and motility, from a semen test</span>
            </li>
          </ul>
          <p className="hj-cinema-side-note">
            Parts on the map: penis, testes, prostate, scrotum and seminal vesicles. Select one to
            highlight it.
          </p>
        </aside>
      ) : null}

      {showKidneyPanel ? (
        <aside className="hj-cinema-side-panel" aria-labelledby="hj-side-kidney">
          <p className="hj-cinema-side-kicker">Urinary system</p>
          <h2 className="hj-cinema-side-title" id="hj-side-kidney">
            Kidneys and urinary tract
          </h2>
          <div className="hj-cinema-side-ring" aria-hidden>
            {cinemaIconForSlug("kidney")}
          </div>
          <ul className="hj-cinema-side-metrics">
            <li>
              <strong>Left kidney</strong>
              <span>Filters blood and balances fluids</span>
            </li>
            <li>
              <strong>Right kidney</strong>
              <span>Filters blood and balances fluids</span>
            </li>
            <li>
              <strong>Bladder</strong>
              <span>Stores urine</span>
            </li>
            <li>
              <strong>Ureters</strong>
              <span>Carry urine to the bladder</span>
            </li>
            <li>
              <strong>Adrenal glands</strong>
              <span>Make stress hormones</span>
            </li>
          </ul>
        </aside>
      ) : null}

      {showFemaleCycle ? (
        <aside
          className="hj-cinema-side-panel hj-cinema-female-cycle"
          aria-label="A typical menstrual cycle"
        >
          <TypicalCycleNote onOpenLabs={onOpenLabs} />
        </aside>
      ) : null}

      {showBreastPanel ? (
        <aside className="hj-cinema-side-panel" aria-labelledby="hj-side-breast">
          <p className="hj-cinema-side-kicker">Female body</p>
          <h2 className="hj-cinema-side-title" id="hj-side-breast">
            Breast health
          </h2>
          <div className="hj-cinema-side-ring" aria-hidden>
            {cinemaIconForSlug("breasts")}
          </div>
          <ul className="hj-cinema-side-metrics">
            <li>
              <strong>Left breast</strong>
              <span>Tissue and glands</span>
            </li>
            <li>
              <strong>Right breast</strong>
              <span>Tissue and glands</span>
            </li>
            <li>
              <strong>Mammary tissue</strong>
              <span>Responds to hormones</span>
            </li>
          </ul>
          <p className="hj-cinema-side-note">
            Pair self-checks with your doctor&apos;s advice. The details below list the related tests.
          </p>
        </aside>
      ) : null}
    </div>
  );
}

/** @deprecated Use BodyMapCinema with gender="male" */
export function BodyMapCinemaMale(props: Omit<Props, "gender">) {
  return <BodyMapCinema {...props} gender="male" />;
}
