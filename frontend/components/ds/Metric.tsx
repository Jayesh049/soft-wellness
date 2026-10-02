"use client";

import { useRef, type CSSProperties, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { useCountUp, useInView } from "./hooks";

/** A number that counts up the first time it scrolls into view. */
export function CountUp({
  value,
  decimals = 0,
  suffix,
  prefix,
  durationMs
}: {
  value: number;
  decimals?: number;
  suffix?: ReactNode;
  prefix?: ReactNode;
  durationMs?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref);
  const v = useCountUp(value, { start: inView, decimals, durationMs });
  return (
    <span ref={ref} className="ds-num">
      <span aria-hidden>
        {prefix}
        {v.toFixed(decimals)}
        {suffix}
      </span>
      <span className="ds-visually-hidden">
        {prefix}
        {value.toFixed(decimals)}
        {suffix}
      </span>
    </span>
  );
}

export function MetricCard({
  value,
  label,
  caption,
  icon,
  tone = "forest",
  suffix,
  decimals = 0,
  style
}: {
  value: number | string;
  label: ReactNode;
  caption?: ReactNode;
  icon?: IconName;
  tone?: "forest" | "ai" | "warning";
  suffix?: string;
  decimals?: number;
  style?: CSSProperties;
}) {
  return (
    <div className="ds-metric" style={style} data-glow="">
      <div className="ds-metric__top">
        <div className="ds-metric__value">
          {typeof value === "number" ? <CountUp value={value} decimals={decimals} /> : value}
          {suffix ? <small>{suffix}</small> : null}
        </div>
        {icon ? (
          <span className={`ds-metric__icon${tone !== "forest" ? ` ds-metric__icon--${tone}` : ""}`} aria-hidden>
            <Icon name={icon} size={17} />
          </span>
        ) : null}
      </div>
      <div className="ds-metric__label">{label}</div>
      {caption ? <div className="ds-metric__caption">{caption}</div> : null}
    </div>
  );
}

export function ProgressBar({
  value,
  max = 1,
  label,
  color,
  indeterminate
}: {
  value?: number;
  max?: number;
  label: string;
  color?: string;
  indeterminate?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const pct = value != null ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div
      ref={ref}
      className={`ds-progress${indeterminate ? " ds-progress--indeterminate" : ""}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(pct * 100)}
    >
      <div
        className="ds-progress__bar"
        style={{ ["--pg" as string]: indeterminate ? 1 : inView ? pct : 0, ...(color ? { ["--pg-color" as string]: color } : {}) }}
      />
    </div>
  );
}

export function ProgressRing({
  value,
  size = 64,
  stroke = 6,
  label,
  color,
  children
}: {
  value: number;
  size?: number;
  stroke?: number;
  label: string;
  color?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  return (
    <div
      ref={ref}
      className="ds-ring"
      style={{ ["--ring-size" as string]: `${size}px`, ...(color ? { ["--ring-color" as string]: color } : {}) }}
      role="img"
      aria-label={label}
    >
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle className="ds-ring__track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle
          className="ds-ring__value"
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={inView ? c * (1 - pct) : c}
        />
      </svg>
      <div className="ds-ring__label" aria-hidden>
        {children}
      </div>
    </div>
  );
}
