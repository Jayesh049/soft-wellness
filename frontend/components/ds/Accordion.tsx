"use client";

import { useId, useState, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export function Accordion({
  title,
  subtitle,
  icon,
  iconNode,
  aside,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  children
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: IconName;
  iconNode?: ReactNode;
  aside?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [uOpen, setUOpen] = useState(defaultOpen);
  const open = controlledOpen ?? uOpen;
  const id = useId();
  const toggle = () => {
    const next = !open;
    if (controlledOpen === undefined) setUOpen(next);
    onOpenChange?.(next);
  };
  return (
    <div className="ds-accordion" data-open={open ? "true" : "false"}>
      <button
        type="button"
        className="ds-accordion__trigger"
        aria-expanded={open}
        aria-controls={`${id}-region`}
        id={`${id}-trigger`}
        onClick={toggle}
      >
        {iconNode ?? (icon ? (
          <span className="ds-accordion__icon" aria-hidden>
            <Icon name={icon} size={19} />
          </span>
        ) : null)}
        <span style={{ minWidth: 0, flex: "1 1 auto" }}>
          <span className="ds-accordion__title" style={{ display: "block" }}>
            {title}
          </span>
          {subtitle ? (
            <span className="ds-accordion__sub" style={{ display: "block" }}>
              {subtitle}
            </span>
          ) : null}
        </span>
        {aside ? <span className="ds-row" style={{ flexShrink: 0 }}>{aside}</span> : null}
        <Icon name="chevron-down" size={18} className="ds-accordion__chev" />
      </button>
      <div className="ds-accordion__region" id={`${id}-region`} role="region" aria-labelledby={`${id}-trigger`}>
        <div className="ds-accordion__inner" {...(!open ? { inert: true } : {})}>
          <div className="ds-accordion__body">{children}</div>
        </div>
      </div>
    </div>
  );
}
