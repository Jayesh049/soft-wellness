"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTour } from "../../lib/tour/TourContext";
import { useSpeech } from "../../lib/tour/useSpeech";
import { Mascot } from "../../lib/tour/Mascots";
import { SectionArt } from "../../lib/section-art";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type Box = { top: number; left: number; width: number; height: number };
type Arrow = { x: number; y: number; dir: "up" | "down" | "left" | "right" };

export function GuidedTour() {
  const { active, step, index, total, next, prev, skip, finished, closeCelebration } = useTour();
  const { speak, cancel, supported } = useSpeech();

  const [rect, setRect] = useState<Box | null>(null);
  const [targetEl, setTargetEl] = useState<HTMLElement | null>(null);
  const [bubble, setBubble] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [arrow, setArrow] = useState<Arrow | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);

  // Locate the target for the current step (polls — panels/rows may mount a tick later).
  useEffect(() => {
    cancel();
    if (!step) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no step means no highlight; with a step, this effect polls the page for its target
      setRect(null);
      setTargetEl(null);
      return;
    }
    let raf = 0;
    let tries = 0;
    let cancelled = false;
    const toBox = (el: HTMLElement): Box => {
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, width: r.width, height: r.height };
    };
    const find = () => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(step.target);
      if (el && el.offsetParent !== null) {
        el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
        window.setTimeout(() => {
          if (!cancelled) {
            setTargetEl(el);
            setRect(toBox(el));
          }
        }, 240);
        return;
      }
      if (++tries > 45) {
        if (step.optional) next();
        else {
          setTargetEl(null);
          setRect(null);
        }
        return;
      }
      raf = requestAnimationFrame(find);
    };
    setRect(null);
    setTargetEl(null);
    find();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, index]);

  // Keep the spotlight glued to the target through scroll / layout shifts.
  useEffect(() => {
    if (!targetEl) return;
    const update = () => {
      const r = targetEl.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    const id = window.setInterval(update, 400);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      window.clearInterval(id);
    };
  }, [targetEl]);

  // Position the speech bubble + arrow relative to the spotlight.
  useLayoutEffect(() => {
    if (!active) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const bw = bubbleRef.current?.offsetWidth ?? 320;
    const bh = bubbleRef.current?.offsetHeight ?? 210;
    if (!rect) {
      setBubble({ top: vh / 2 - bh / 2, left: vw / 2 - bw / 2 });
      setArrow(null);
      return;
    }
    const gap = 20;
    let top: number;
    let left: number;
    let arr: Arrow;
    if (rect.top + rect.height + gap + bh <= vh) {
      top = rect.top + rect.height + gap;
      left = clamp(rect.left + rect.width / 2 - bw / 2, 12, vw - bw - 12);
      arr = { x: clamp(rect.left + rect.width / 2, left + 24, left + bw - 24), y: rect.top + rect.height + 6, dir: "up" };
    } else if (rect.top - gap - bh >= 0) {
      top = rect.top - gap - bh;
      left = clamp(rect.left + rect.width / 2 - bw / 2, 12, vw - bw - 12);
      arr = { x: clamp(rect.left + rect.width / 2, left + 24, left + bw - 24), y: rect.top - 6, dir: "down" };
    } else {
      const right = rect.left + rect.width + gap + bw <= vw;
      left = right ? rect.left + rect.width + gap : Math.max(12, rect.left - gap - bw);
      top = clamp(rect.top, 12, vh - bh - 12);
      arr = { x: right ? rect.left + rect.width + 6 : rect.left - 6, y: clamp(rect.top + rect.height / 2, top + 24, top + bh - 24), dir: right ? "left" : "right" };
    }
    setBubble({ top, left });
    setArrow(arr);
  }, [rect, active, index]);

  // Close on Escape.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") skip();
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, skip, next, prev]);

  if (finished) {
    return (
      <div className="tour-complete" role="status" onClick={closeCelebration}>
        <div className="tour-confetti" aria-hidden>
          {Array.from({ length: 24 }).map((_, i) => (
            <span key={i} style={{ left: `${(i * 4.1) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }} />
          ))}
        </div>
        <div className="tour-complete-card">
          <span className="tour-complete-emoji">🎉</span>
          <div>
            <div className="tour-complete-title">Tour Completed!</div>
            <div className="tour-complete-sub">Thanks for taking the tour.</div>
          </div>
        </div>
      </div>
    );
  }

  if (!active || !step) return null;

  const pad = 8;
  const narration = step.narration || `${step.title}. ${step.body}`;

  return (
    <div className="tour-root" aria-live="polite">
      {/* click-catcher dims interaction with the page behind */}
      <div className="tour-catch" />

      {/* spotlight hole */}
      {rect ? (
        <div
          className="tour-hole"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2
          }}
        />
      ) : (
        <div className="tour-catch tour-dim-solid" />
      )}

      {/* bouncing arrow */}
      {arrow && (
        <div className={`tour-arrow tour-arrow-${arrow.dir}`} style={{ left: arrow.x, top: arrow.y }} aria-hidden>
          ▲
        </div>
      )}

      {/* speech bubble */}
      <div className="tour-bubble" style={{ top: bubble.top, left: bubble.left }} ref={bubbleRef}>
        <div className="tour-bubble-mascot">
          <Mascot kind={step.mascot} size={62} />
        </div>
        <div className="tour-bubble-head">
          <span className="tour-step-count">Step {index + 1} of {total}</span>
          <div className="tour-progress" aria-hidden>
            {Array.from({ length: total }).map((_, i) => (
              <span key={i} className={`tour-dot${i < index ? " done" : i === index ? " current" : ""}`}>
                {i < index ? "✓" : ""}
              </span>
            ))}
          </div>
        </div>
        <div className="tour-bubble-titlewrap">
          {step.art && (
            <span className="tour-bubble-art">
              <SectionArt section={step.art} size={34} bob />
            </span>
          )}
          <div className="tour-bubble-title">{step.title}</div>
        </div>
        <div className="tour-bubble-body">{step.body}</div>
        <div className="tour-bubble-actions">
          {supported && (
            <button type="button" className="tour-btn tour-btn-icon" title="Listen" onClick={() => speak(narration)}>
              🔊
            </button>
          )}
          <button type="button" className="tour-btn tour-btn-ghost" onClick={skip}>
            Skip
          </button>
          <span style={{ flex: 1 }} />
          {index > 0 && (
            <button type="button" className="tour-btn tour-btn-ghost" onClick={prev}>
              Back
            </button>
          )}
          <button type="button" className="tour-btn tour-btn-primary" onClick={next}>
            {index >= total - 1 ? "Finish 🎉" : "Next →"}
          </button>
        </div>
      </div>
    </div>
  );
}
