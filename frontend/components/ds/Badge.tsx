import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type BadgeTone = "neutral" | "forest" | "success" | "warning" | "danger" | "ai" | "outline" | "solid" | "glass";

export function Badge({
  tone = "neutral",
  size = "md",
  icon,
  dot,
  children,
  title,
  className
}: {
  tone?: BadgeTone;
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  dot?: boolean;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  const cls = ["ds-badge", tone !== "neutral" ? `ds-badge--${tone}` : "", size !== "md" ? `ds-badge--${size}` : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={cls} title={title}>
      {dot ? <span className="ds-badge__dot" aria-hidden /> : null}
      {icon ? <Icon name={icon} size={size === "sm" ? 11 : 13} strokeWidth={2} /> : null}
      {children}
    </span>
  );
}

/** Status is never communicated by colour alone: icon + text + tone. */
export type Status =
  | "ready"
  | "missing"
  | "optional"
  | "running"
  | "queued"
  | "failed"
  | "online"
  | "degraded"
  | "offline"
  | "checking"
  | "built-in"
  | "recommended";

const STATUS: Record<Status, { tone: BadgeTone; icon: IconName; label: string }> = {
  ready: { tone: "success", icon: "circle-check", label: "Ready" },
  missing: { tone: "danger", icon: "circle-x", label: "Not trained" },
  optional: { tone: "warning", icon: "triangle-alert", label: "Optional" },
  running: { tone: "ai", icon: "loader-circle", label: "Running" },
  queued: { tone: "neutral", icon: "clock", label: "Queued" },
  failed: { tone: "danger", icon: "circle-x", label: "Failed" },
  online: { tone: "success", icon: "circle-check", label: "Online" },
  degraded: { tone: "warning", icon: "triangle-alert", label: "Degraded" },
  offline: { tone: "danger", icon: "circle-x", label: "Offline" },
  checking: { tone: "neutral", icon: "loader-circle", label: "Checking" },
  "built-in": { tone: "forest", icon: "cpu", label: "Built-in" },
  recommended: { tone: "warning", icon: "star", label: "Recommended" }
};

export function StatusBadge({
  status,
  label,
  size = "md"
}: {
  status: Status;
  label?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const s = STATUS[status];
  return (
    <Badge tone={s.tone} icon={s.icon} size={size}>
      {label ?? s.label}
    </Badge>
  );
}

export function LiveDot({ tone = "success", still }: { tone?: "success" | "warning" | "danger" | "idle"; still?: boolean }) {
  return (
    <span
      className={`ds-live-dot${tone !== "success" ? ` ds-live-dot--${tone}` : ""}${still ? " ds-live-dot--static" : ""}`}
      aria-hidden
    />
  );
}
