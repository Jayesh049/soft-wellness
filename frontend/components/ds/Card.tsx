import type { CSSProperties, HTMLAttributes, ReactNode } from "react";

export function Card({
  pad = "md",
  variant = "default",
  interactive,
  as: Tag = "div",
  className,
  children,
  style,
  ...rest
}: {
  pad?: "none" | "sm" | "md";
  variant?: "default" | "flat" | "sunken" | "sage";
  interactive?: boolean;
  as?: "div" | "section" | "article" | "aside" | "li";
  className?: string;
  children?: ReactNode;
  style?: CSSProperties;
} & Omit<HTMLAttributes<HTMLElement>, "className" | "style" | "children">) {
  const cls = [
    "ds-card",
    pad === "md" ? "ds-card--pad" : pad === "sm" ? "ds-card--pad-sm" : "",
    variant !== "default" ? `ds-card--${variant}` : "",
    interactive ? "ds-card--interactive" : "",
    className ?? ""
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Tag className={cls} style={style} {...rest}>
      {children}
    </Tag>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
  icon
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="ds-card__head">
      <div className="ds-row" style={{ alignItems: "flex-start", gap: 12 }}>
        {icon}
        <div style={{ minWidth: 0 }}>
          <div className="ds-card__title">{title}</div>
          {subtitle ? <div className="ds-card__sub">{subtitle}</div> : null}
        </div>
      </div>
      {action ? <div className="ds-row" style={{ flexShrink: 0 }}>{action}</div> : null}
    </div>
  );
}
