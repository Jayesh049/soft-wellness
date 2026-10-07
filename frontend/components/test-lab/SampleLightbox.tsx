"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";
import type { DiseaseSummary } from "../../lib/types";
import { useModalA11y } from "../../lib/use-modal-a11y";
import { diseaseTitle, inputLabel, modelKindLabel } from "../../lib/ds/disease-visuals";
import { accuracyPercent, evaluationOf } from "../../lib/evaluation";
import { Portal, usePresence } from "../ds/Overlay";
import { usePrefersReducedMotion, useScrollLock } from "../ds/hooks";
import { Button } from "../ds/Button";
import { Icon } from "../ds/icons";
import { sampleLabel, type SampleImage } from "../hub/useSampleManifests";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Expands a validation thumbnail into a full preview (FLIP from the thumbnail's
 * on-screen rect). The primary action runs that exact image in its detector.
 */
export function SampleLightbox({
  open,
  disease,
  samples,
  index,
  origin,
  onIndex,
  onClose
}: {
  open: boolean;
  disease: DiseaseSummary | null;
  samples: SampleImage[];
  index: number;
  origin: DOMRect | null;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const { mounted, closing } = usePresence(open, 200);
  const frameRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const titleId = useId();
  useModalA11y(open, onClose, frameRef);
  useScrollLock(open);

  // FLIP: start the frame where the thumbnail was, then let it settle into place.
  useIsoLayoutEffect(() => {
    if (!open || !mounted || reduced || !origin) return;
    const el = frameRef.current;
    if (!el || typeof el.animate !== "function") return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = Math.max(0.06, origin.width / r.width);
    const dx = origin.left + origin.width / 2 - (r.left + r.width / 2);
    const dy = origin.top + origin.height / 2 - (r.top + r.height / 2);
    el.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${s})`, opacity: 0.35 },
        { transform: "none", opacity: 1 }
      ],
      { duration: 460, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
    );
    // Only on the opening frame — navigation inside the lightbox crossfades instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mounted]);

  const n = samples.length;
  useEffect(() => {
    if (!open || n < 2) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        onIndex((index + 1) % n);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        onIndex((index - 1 + n) % n);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, index, n, onIndex]);

  if (!mounted || !disease) return null;
  const sample = samples[index];
  const src = sample?.url;
  const label = sample ? sampleLabel(sample, samples) : "";
  const title = diseaseTitle(disease);
  const acc = accuracyPercent(disease);
  const evaluation = evaluationOf(disease);

  return (
    <Portal>
      <div className="ds-backdrop" data-closing={closing ? "true" : undefined} onClick={onClose} aria-hidden />
      <div className="ds-lightbox">
        <div
          ref={frameRef}
          className="ds-lightbox__frame ds-tl-lb"
          data-closing={closing ? "true" : undefined}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
        >
          <div className="ds-lightbox__side">
            <div className="ds-row ds-row--between" style={{ alignItems: "flex-start" }}>
              <span className="ds-eyebrow ds-eyebrow--brand">
                <Icon name="flask-conical" size={13} /> Held-out example image
              </span>
              <button type="button" className="ds-icon-btn" onClick={onClose} aria-label="Close preview" style={{ margin: "-8px -8px 0 0" }}>
                <Icon name="x" size={18} />
              </button>
            </div>
            <div>
              <h2 id={titleId} className="ds-tl-lb__title">
                {title}
              </h2>
              <div className="ds-tl-lb__label">{label}</div>
            </div>
            <p className="ds-tl-lb__desc">{disease.description}</p>

            <dl className="ds-tl-lb__facts">
              <div>
                <dt>{acc != null ? "Held-out accuracy" : "Status"}</dt>
                <dd className={acc != null ? "ds-num" : undefined} title={evaluation.detail}>
                  {acc != null ? `${acc}%` : evaluation.headline}
                </dd>
              </div>
              <div>
                <dt>Dataset label</dt>
                <dd title="The label the dataset gives this held-out image. Positive: shows the condition. Negative: does not.">
                  {sample?.label === "positive" ? "Positive" : "Negative"}
                </dd>
              </div>
              <div>
                <dt>Model</dt>
                <dd>{modelKindLabel(disease.modelKind)}</dd>
              </div>
              <div>
                <dt>Input</dt>
                <dd>{inputLabel(disease)}</dd>
              </div>
            </dl>

            {n > 1 ? (
              <div className="ds-tl-lb__strip" role="group" aria-label="All example images">
                {samples.map((s, i) => (
                  <button
                    key={s.url}
                    type="button"
                    className="ds-tl-lb__mini"
                    data-active={i === index ? "true" : undefined}
                    aria-label={`Show ${sampleLabel(s, samples)}`}
                    aria-pressed={i === index}
                    onClick={() => onIndex(i)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.url} alt="" loading="lazy" decoding="async" />
                  </button>
                ))}
              </div>
            ) : null}

            <p className="ds-tiny" style={{ margin: 0 }}>
              {evaluation.servable ? (
                <>
                  Running opens the detector and sends this exact image to{" "}
                  <code className="ds-inline-code">POST /api/diseases/{disease.slug}/predict</code>.
                </>
              ) : (
                <>{evaluation.detail} The image can be viewed but not run.</>
              )}
            </p>

            <div className="ds-tl-lb__actions">
              {evaluation.servable ? (
                <Button variant="primary" href={`/diseases/${disease.slug}?sample=${index + 1}`} iconLeft="play" block>
                  Run in detector
                </Button>
              ) : (
                <Button variant="primary" iconLeft="play" block disabled title="This model is not being served">
                  Run in detector
                </Button>
              )}
              <Button variant="ghost" href={`/diseases/${disease.slug}`} iconRight="arrow-right" block>
                Open detector
              </Button>
            </div>
          </div>
          <div className="ds-lightbox__img">
            {src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt={`${title} example image — ${label}`} className="ds-tl-lb__img" />
            ) : null}
            <span className="ds-tl-lb__counter ds-num" aria-hidden>
              {index + 1} / {n}
            </span>
            {n > 1 ? (
              <>
                <button
                  type="button"
                  className="ds-tl-lb__nav ds-tl-lb__nav--prev"
                  onClick={() => onIndex((index - 1 + n) % n)}
                  aria-label="Previous sample"
                >
                  <Icon name="chevron-left" size={20} />
                </button>
                <button
                  type="button"
                  className="ds-tl-lb__nav ds-tl-lb__nav--next"
                  onClick={() => onIndex((index + 1) % n)}
                  aria-label="Next sample"
                >
                  <Icon name="chevron-right" size={20} />
                </button>
              </>
            ) : null}
          </div>

        </div>
      </div>
    </Portal>
  );
}
