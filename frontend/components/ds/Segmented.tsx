"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type SegmentOption<T extends string> = {
  value: T;
  label: ReactNode;
  count?: number;
  icon?: IconName;
};

/** Single-choice filter (radiogroup with roving focus + arrow keys). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  size = "md"
}: {
  options: SegmentOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  size?: "sm" | "md";
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const n = options.length;
    const next = e.key === "Home" ? 0 : e.key === "End" ? n - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    const opt = options[next];
    if (!opt) return;
    onChange(opt.value);
    refs.current[next]?.focus();
  }
  return (
    <div className="ds-segmented" role="radiogroup" aria-label={label} style={size === "sm" ? { padding: 3 } : undefined}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className="ds-segmented__opt"
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            style={size === "sm" ? { height: 28, padding: "0 11px" } : undefined}
          >
            {o.icon ? <Icon name={o.icon} size={15} /> : null}
            {o.label}
            {o.count != null ? <span className="ds-segmented__count">{o.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export type TabDef<T extends string> = { id: T; label: ReactNode; icon?: IconName; count?: number };

/** Underline tabs controlling sibling tab panels (use TabPanel with the same idBase). */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  idBase
}: {
  tabs: TabDef<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  idBase: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const n = tabs.length;
    const next = (i + (e.key === "ArrowRight" ? 1 : -1) + n) % n;
    const t = tabs[next];
    if (!t) return;
    onChange(t.id);
    refs.current[next]?.focus();
  }
  return (
    <div className="ds-tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`${idBase}-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${idBase}-panel-${t.id}`}
            tabIndex={on ? 0 : -1}
            className="ds-tab"
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.icon ? <Icon name={t.icon} size={16} /> : null}
            {t.label}
            {t.count != null ? <span className="ds-segmented__count">{t.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({
  idBase,
  id,
  active,
  children
}: {
  idBase: string;
  id: string;
  active: boolean;
  children: ReactNode;
}) {
  if (!active) return null;
  return (
    <div
      className="ds-tabpanel"
      role="tabpanel"
      id={`${idBase}-panel-${id}`}
      aria-labelledby={`${idBase}-tab-${id}`}
      tabIndex={0}
    >
      {children}
    </div>
  );
}
