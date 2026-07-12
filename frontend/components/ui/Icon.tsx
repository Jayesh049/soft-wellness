import type { CSSProperties } from "react";

/**
 * Thin wrapper over the Tabler icon webfont (loaded in app/layout.tsx).
 * Usage: <Icon name="ti-heart" /> or <Icon name={diseaseIcon(slug)} size={20} />
 */
export function Icon({
  name,
  size,
  className,
  style,
  title
}: {
  name: string;
  size?: number | string;
  className?: string;
  style?: CSSProperties;
  title?: string;
}) {
  return (
    <i
      className={`ti ${name}${className ? ` ${className}` : ""}`}
      style={size ? { fontSize: size, ...style } : style}
      aria-hidden={title ? undefined : true}
      title={title}
      role={title ? "img" : undefined}
      aria-label={title}
    />
  );
}
