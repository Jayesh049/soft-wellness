import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export function Skeleton({
  w,
  h = 14,
  r,
  style,
  className
}: {
  w?: number | string;
  h?: number | string;
  r?: number | string;
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <span
      className={`ds-skeleton${className ? ` ${className}` : ""}`}
      aria-hidden
      style={{
        ["--sk-w" as string]: typeof w === "number" ? `${w}px` : w,
        ["--sk-h" as string]: typeof h === "number" ? `${h}px` : h,
        ...(r != null ? { ["--sk-r" as string]: typeof r === "number" ? `${r}px` : r } : {}),
        ...style
      }}
    />
  );
}

export function SkeletonText({ lines = 3, last = "60%" }: { lines?: number; last?: string }) {
  return (
    <span style={{ display: "flex", flexDirection: "column", gap: 8 }} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} w={i === lines - 1 ? last : "100%"} h={12} />
      ))}
    </span>
  );
}

export function EmptyState({
  icon = "sprout",
  title,
  description,
  action,
  boxed = true,
  compact
}: {
  icon?: IconName;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  boxed?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={`ds-state${boxed ? " ds-state--boxed" : ""}${compact ? " ds-state--compact" : ""}`}>
      <div className="ds-state__art" aria-hidden>
        <Icon name={icon} size={30} strokeWidth={1.5} />
      </div>
      <h3 className="ds-state__title">{title}</h3>
      {description ? <p className="ds-state__desc">{description}</p> : null}
      {action ? <div className="ds-state__actions">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = "Something didn’t load",
  description,
  detail,
  action,
  boxed = true,
  compact,
  icon = "triangle-alert"
}: {
  title?: ReactNode;
  description?: ReactNode;
  /** Short technical status (HTTP code, service name). Never a stack trace. */
  detail?: ReactNode;
  action?: ReactNode;
  boxed?: boolean;
  compact?: boolean;
  icon?: IconName;
}) {
  return (
    <div className={`ds-state ds-state--error${boxed ? " ds-state--boxed" : ""}${compact ? " ds-state--compact" : ""}`} role="alert">
      <div className="ds-state__art" aria-hidden>
        <Icon name={icon} size={28} strokeWidth={1.5} />
      </div>
      <h3 className="ds-state__title">{title}</h3>
      {description ? <p className="ds-state__desc">{description}</p> : null}
      {detail ? <code className="ds-state__detail">{detail}</code> : null}
      {action ? <div className="ds-state__actions">{action}</div> : null}
    </div>
  );
}

/** Turn a thrown fetch error into a calm, readable sentence + optional technical detail. */
export function describeError(e: unknown): { message: string; detail?: string } {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  let text = raw.trim();
  // API errors often arrive as a JSON body string.
  if (text.startsWith("{")) {
    try {
      const j = JSON.parse(text) as { error?: string; message?: string };
      text = (j.error || j.message || "").trim() || text;
    } catch {
      /* keep raw */
    }
  }
  if (!text) return { message: "The service didn’t respond." };
  if (/failed to fetch|networkerror|econnrefused|load failed/i.test(text)) {
    return { message: "We couldn’t reach the medical API.", detail: "Network error · is the backend running on :3333?" };
  }
  if (text.length > 220) return { message: text.slice(0, 200).trim() + "…" };
  return { message: text };
}
