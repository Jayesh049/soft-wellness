"use client";

/**
 * Animated breath pacer — the "video" for pranayama.
 *
 * A ring that expands on the inhale, holds, and contracts on the exhale, using
 * the practice's own count from src/lifestyle/practiceRegistry.ts. Rapid
 * practices (Kapalabhati, Bhastrika) animate as a stroke pulse instead, since a
 * slow ring would teach the wrong rhythm.
 *
 * Why this rather than an embedded video: it runs offline, it matches the exact
 * ratio the text prescribes, and you can follow it with your eyes closed by
 * sound of the phase label alone. A "watch a demo ↗" link sits next to it for
 * people who want to see a human do it.
 *
 * Accessibility: respects prefers-reduced-motion (the ring stops scaling and
 * only the phase label changes), and the pacer never autoplays.
 */
import { useEffect, useRef, useState } from "react";

export type BreathPattern = {
  inhale: number;
  holdIn: number;
  exhale: number;
  holdOut: number;
  rounds: number;
  style?: "ring" | "strokes";
};

type Phase = { key: "inhale" | "holdIn" | "exhale" | "holdOut"; label: string; seconds: number };

function phasesOf(b: BreathPattern): Phase[] {
  return (
    [
      { key: "inhale", label: "Inhale", seconds: b.inhale },
      { key: "holdIn", label: "Hold", seconds: b.holdIn },
      { key: "exhale", label: "Exhale", seconds: b.exhale },
      { key: "holdOut", label: "Hold (empty)", seconds: b.holdOut }
    ] as Phase[]
  ).filter((p) => p.seconds > 0);
}

export function BreathPacer({ pattern, name }: { pattern: BreathPattern; name: string }) {
  const [running, setRunning] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [round, setRound] = useState(1);
  // Said once when the exercise starts and once when it ends (not every round).
  const [announce, setAnnounce] = useState("");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const phases = phasesOf(pattern);
  const strokes = pattern.style === "strokes";
  const phase = phases[phaseIdx] ?? phases[0]!;

  const stop = (finished = false) => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setAnnounce(`${name}: ${finished ? "finished" : "stopped"}`);
    setRunning(false);
    setPhaseIdx(0);
    setRound(1);
    setRemaining(0);
  };

  useEffect(() => () => void (timer.current && clearInterval(timer.current)), []);

  useEffect(() => {
    if (!running) return;
    // Rapid practices just count strokes at ~1/second.
    const tickMs = strokes ? 1000 : 100;
    timer.current = setInterval(() => {
      setRemaining((r) => {
        const next = r - tickMs / 1000;
        if (next > 0) return next;
        // advance phase / round
        setPhaseIdx((idx) => {
          const nextIdx = (idx + 1) % phases.length;
          if (nextIdx === 0) {
            setRound((n) => {
              if (n >= pattern.rounds) {
                setTimeout(() => stop(true), 0);
                return n;
              }
              return n + 1;
            });
          }
          return nextIdx;
        });
        return 0;
      });
    }, tickMs);
    return () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, phases.length, pattern.rounds, strokes]);

  // Load the next phase's duration whenever the phase changes while running.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the interval above advances the phase; this loads that phase's length for the countdown
    if (running) setRemaining(phases[phaseIdx]?.seconds ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseIdx, running]);

  const start = () => {
    setPhaseIdx(0);
    setRound(1);
    setRemaining(phases[0]?.seconds ?? 0);
    setAnnounce(`${name}: started, ${pattern.rounds} rounds`);
    setRunning(true);
  };

  const totalRounds = pattern.rounds;
  const ratio = phases.map((p) => p.seconds).join("-");

  return (
    <div className={`hj-pacer${running ? " running" : ""}`}>
      <div
        className={`hj-pacer-stage ${strokes ? "strokes" : "ring"} ${running ? phase.key : "idle"}`}
        style={{ ["--phase-sec" as string]: `${phase.seconds}s` }}
        aria-hidden
      >
        <span className="hj-pacer-ring" />
        <span className="hj-pacer-label">
          {running ? (
            <>
              <strong>{strokes ? "Stroke" : phase.label}</strong>
              <em>{strokes ? round : Math.ceil(remaining)}</em>
            </>
          ) : (
            <>
              <strong>{ratio}</strong>
              <em>{totalRounds} rounds</em>
            </>
          )}
        </span>
      </div>

      <div className="hj-pacer-side">
        <p className="hj-pacer-name">{name}</p>
        <p className="hj-pacer-meta">
          {running
            ? `Round ${round} / ${totalRounds}`
            : strokes
              ? `${totalRounds} strokes · ~1 per second`
              : `Ratio ${ratio} seconds · ${totalRounds} rounds`}
        </p>
        <button type="button" className="hj-pacer-btn" onClick={running ? () => stop() : start}>
          <i className={`ti ${running ? "ti-player-stop" : "ti-player-play"}`} aria-hidden /> {running ? "Stop" : "Breathe with me"}
        </button>
        <span className="sr-only" role="status">
          {announce}
        </span>
      </div>
    </div>
  );
}
