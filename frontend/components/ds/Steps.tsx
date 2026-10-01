import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type StepState = "idle" | "active" | "done" | "error";

export type StepDef = {
  id: string;
  label: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  meta?: ReactNode;
};

function Marker({ state, index, icon }: { state: StepState; index: number; icon?: IconName }) {
  if (state === "done") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path className="ds-check-path" d="M5 12.5l4.2 4.2L19 7" />
      </svg>
    );
  }
  if (state === "error") return <Icon name="x" size={15} strokeWidth={2.4} />;
  if (state === "active") return <Icon name={icon ?? "loader-circle"} size={15} strokeWidth={2} />;
  return icon ? <Icon name={icon} size={15} strokeWidth={2} /> : <span>{index + 1}</span>;
}

/**
 * Stepper used by the detection pipeline and the report timeline.
 * Each step's state comes from real request state — the UI never marks a step
 * done before the work behind it has actually finished.
 */
export function Steps({
  steps,
  states,
  orientation = "vertical",
  label,
  size
}: {
  steps: StepDef[];
  states: Record<string, StepState>;
  orientation?: "vertical" | "horizontal";
  label: string;
  size?: number;
}) {
  const activeIndex = steps.findIndex((s) => states[s.id] === "active");
  return (
    <ol
      className={`ds-steps ds-steps--${orientation}`}
      aria-label={label}
      style={size ? { ["--step-size" as string]: `${size}px` } : undefined}
    >
      {steps.map((s, i) => {
        const st = states[s.id] ?? "idle";
        return (
          <li key={s.id} className="ds-step" data-state={st} aria-current={i === activeIndex ? "step" : undefined}>
            <span className="ds-step__marker" aria-hidden>
              <Marker state={st} index={i} icon={st === "active" ? undefined : s.icon} />
            </span>
            <div className="ds-step__body">
              <div className="ds-step__label">
                {s.label}
                <span className="ds-visually-hidden">
                  {st === "done" ? " — complete" : st === "active" ? " — in progress" : st === "error" ? " — failed" : " — waiting"}
                </span>
              </div>
              {s.description ? <div className="ds-step__desc">{s.description}</div> : null}
              {s.meta ? <div className="ds-step__meta">{s.meta}</div> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
