/**
 * Soft Wellness thin-line icons — one set for sidebar + every Soft module.
 * Stroke weight matches the Soft patient nav mock (≈1.65).
 */
import type { ReactNode, SVGProps } from "react";

export type SoftIconProps = SVGProps<SVGSVGElement> & { size?: number };

export function SoftIcon({ size = 20, children, ...rest }: SoftIconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      stroke="currentColor"
      strokeWidth={1.55}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Soft circular badge used in tips / statement rows / card headers. */
export function SoftIconBadge({
  children,
  tone = "sage",
  size = 40,
  className = "",
}: {
  children: ReactNode;
  tone?: "sage" | "blue" | "peach" | "sun" | "heart" | "drop" | "mint";
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`sw-soft-ico-badge tone-${tone}${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {children}
    </span>
  );
}

export function IconHome({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M4 11 12 4.2 20 11" />
      <path d="M6.2 9.8V19.2A1.3 1.3 0 0 0 7.5 20.5h9A1.3 1.3 0 0 0 17.8 19.2V9.8" />
    </SoftIcon>
  );
}

export function IconCalendar({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.2" />
      <path d="M4 10h16M8.2 3.8v3.4M15.8 3.8v3.4" />
    </SoftIcon>
  );
}

export function IconRecords({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M7.2 4.5h7.2L18.2 8.3v11.2A1.4 1.4 0 0 1 16.8 21H7.2A1.4 1.4 0 0 1 5.8 19.5V6A1.5 1.5 0 0 1 7.2 4.5Z" />
      <path d="M14.2 4.6V8.4h3.8M8.6 12.2h6.4M8.6 15.4h5M8.6 18.4h3.6" />
    </SoftIcon>
  );
}

export function IconCareTeam({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 20.2c-3.5-2.3-7.6-6-7.6-9.8 0-2.4 1.9-4.2 4.2-4.2 1.5 0 2.6.8 3.4 1.7.8-.9 1.9-1.7 3.4-1.7 2.3 0 4.2 1.8 4.2 4.2 0 3.8-4.1 7.5-7.6 9.8Z" />
      <path d="M12 20V8.6" />
      <path d="M12 12.2C9.6 11 8.2 9.4 7.6 7.8" />
      <path d="M12 12.2C14.4 11 15.8 9.4 16.4 7.8" />
    </SoftIcon>
  );
}

export function IconBilling({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M7 4.6h7.4L18.4 8.6v10.8A1.4 1.4 0 0 1 17 21H7A1.4 1.4 0 0 1 5.6 19.4V6A1.4 1.4 0 0 1 7 4.6Z" />
      <path d="M14.2 4.7V8.6h4" />
      <path d="M8.6 12.4h6.6M8.6 15.4h6.6M8.6 18.2h4.2" />
    </SoftIcon>
  );
}

export function IconMessages({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M6.2 17.6V7.8A2.6 2.6 0 0 1 8.8 5.2h6.4A2.6 2.6 0 0 1 17.8 7.8v6A2.6 2.6 0 0 1 15.2 16.4H10L6.2 19.2v-1.6Z" />
    </SoftIcon>
  );
}

/** Clipboard for "Post your question" and board ask affordances. */
export function IconClipboard({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M9 4.5h6a1.5 1.5 0 0 1 1.5 1.5v1H7.5V6A1.5 1.5 0 0 1 9 4.5Z" />
      <rect x="6" y="7" width="12" height="13" rx="2" />
      <path d="M9.5 12h5M9.5 15.5h5M9.5 19h3" />
    </SoftIcon>
  );
}

/** Board / community questions mark (speech + ask). */
export function IconBoardAsk({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M5 15.5V7.5A2.5 2.5 0 0 1 7.5 5h9A2.5 2.5 0 0 1 19 7.5v5A2.5 2.5 0 0 1 16.5 15H10l-5 3.5V15.5Z" />
      <path d="M9.5 9.5h5M9.5 12.2h3.2" />
    </SoftIcon>
  );
}

export function IconEye({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </SoftIcon>
  );
}

export function IconEyeOff({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M4 6.2 19.6 18.4" />
      <path d="M9.4 9.6A3 3 0 0 0 14.2 14" />
      <path d="M6.4 8C4.2 9.5 2.6 12 2.6 12s3.5 6.5 9.4 6.5c1.5 0 2.9-.3 4.1-.8" />
      <path d="M10.8 6.1c.4-.1.8-.6 1.2-.6 6 0 9.5 6.5 9.5 6.5s-.6 1.1-1.7 2.3" />
    </SoftIcon>
  );
}

export function IconAlert({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 4.5 20.5 19H3.5L12 4.5Z" />
      <path d="M12 10v4M12 16.5v.5" />
    </SoftIcon>
  );
}

export function IconBell({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 4.2 2 5.5 2 5.5H4.5S6.5 14.2 6.5 10" />
      <path d="M10.2 19a1.8 1.8 0 0 0 3.6 0" />
    </SoftIcon>
  );
}

export function IconSettings({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="2.7" />
      <path d="M12 4.2 13.2 6.4l2.4.4.4 2.4 2.2 1.2-1.2 2.2.4 2.4-2.4.4L13.2 17.6 12 19.8 10.8 17.6l-2.4-.4-.4-2.4L5.8 13.6 7 11.4 6.6 9l2.4-.4L10.8 6.4Z" />
    </SoftIcon>
  );
}

export function IconLogout({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M10 7.5V5.5A2 2 0 0 1 12 3.5h7a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-2" />
      <path d="M15 12H4M7 9l-3 3 3 3" />
    </SoftIcon>
  );
}

export function IconLeaf({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M5 19c6-1 11-6 13-13-7 2-12 7-13 13Z" />
      <path d="M5 19c2-4 6-8 12-10" />
    </SoftIcon>
  );
}

export function IconHub({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v8M8 12h8" />
    </SoftIcon>
  );
}

export function IconStethoscope({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M7 4v7.2a4.2 4.2 0 0 0 8.4 0V8" />
      <path d="M7 4h2.4M7 4H5.8" />
      <circle cx="17.2" cy="8" r="1.8" />
      <path d="M17.2 9.8v2.4a4 4 0 0 1-4 4h-.4" />
      <circle cx="11.5" cy="17.5" r="1.7" />
    </SoftIcon>
  );
}

export function IconFlask({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M9.5 4.5h5" />
      <path d="M10.5 4.5v5.2L6.8 17a2.2 2.2 0 0 0 1.9 3.3h6.6a2.2 2.2 0 0 0 1.9-3.3l-3.7-7.3V4.5" />
      <path d="M8.2 14.5h7.6" />
    </SoftIcon>
  );
}

export function IconHeart({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 18.2s-6.2-3.8-6.2-8A3.4 3.4 0 0 1 12 8.2a3.4 3.4 0 0 1 6.2 2c0 4.2-6.2 8-6.2 8Z" />
      <path d="M8.2 12.2h2.2l1.2-1.8 1.4 3 1.1-1.2H15.8" />
    </SoftIcon>
  );
}

export function IconUser({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="9" r="3" />
      <path d="M5.5 19c1-3.2 3.4-4.8 6.5-4.8s5.5 1.6 6.5 4.8" />
    </SoftIcon>
  );
}

export function IconIdCard({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
      <circle cx="9" cy="12" r="2" />
      <path d="M13.5 10.5h4M13.5 13.5h3" />
    </SoftIcon>
  );
}

export function IconShield({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 4.5 18 7v5.2c0 3.6-2.5 6.3-6 7.8-3.5-1.5-6-4.2-6-7.8V7Z" />
    </SoftIcon>
  );
}

export function IconShieldLeaf({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 4.2 18.2 6.8v5.4c0 3.8-2.6 6.6-6.2 8.2-3.6-1.6-6.2-4.4-6.2-8.2V6.8Z" />
      <path d="M12 16.6c-1.8-1.2-3.6-2.8-3.6-4.6 0-1.1.9-1.9 2-1.9.7 0 1.2.3 1.6.8.4-.5.9-.8 1.6-.8 1.1 0 2 .8 2 1.9 0 1.8-1.8 3.4-3.6 4.6Z" />
    </SoftIcon>
  );
}

export function IconChevronDown({ size = 16, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M7 9.5 12 14.2 17 9.5" />
    </SoftIcon>
  );
}

export function IconPin({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 20.5s5.5-4.4 5.5-9.2A5.5 5.5 0 0 0 6.5 11.3c0 4.8 5.5 9.2 5.5 9.2Z" />
      <circle cx="12" cy="11" r="1.8" />
    </SoftIcon>
  );
}

export function IconMail({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <rect x="3.5" y="6" width="17" height="12" rx="2" />
      <path d="m4.5 8 7.5 5.5L19.5 8" />
    </SoftIcon>
  );
}

export function IconPhone({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M8 4.5h3l1.2 3.2-1.8 1.2a11 11 0 0 0 4.7 4.7l1.2-1.8 3.2 1.2v3a2 2 0 0 1-2.2 2A14.5 14.5 0 0 1 6 6.7 2 2 0 0 1 8 4.5Z" />
    </SoftIcon>
  );
}

export function IconCake({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M5 14h14v5.5H5Z" />
      <path d="M5 14c0-2.2 1.8-3.5 4-3.5h6c2.2 0 4 1.3 4 3.5" />
      <path d="M12 7.5v3M12 5.5c.6 0 1 .5 1 1.1S12.6 7.7 12 7.7s-1-.5-1-1.1.4-1.1 1-1.1Z" />
    </SoftIcon>
  );
}

export function IconNote({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M8 4.5h6.5L18 8v11.5a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19.5v-13A2 2 0 0 1 8 4.5Z" />
      <path d="M14 4.5V8h3.5M9 12h6M9 15.5h4" />
    </SoftIcon>
  );
}

export function IconTarget({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.5" />
    </SoftIcon>
  );
}

export function IconDroplet({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 4.5c2.8 3.4 5.2 6.2 5.2 9a5.2 5.2 0 1 1-10.4 0c0-2.8 2.4-5.6 5.2-9Z" />
    </SoftIcon>
  );
}

export function IconSun({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 4.5v1.8M12 17.7v1.8M4.5 12h1.8M17.7 12h1.8M6.6 6.6l1.3 1.3M16.1 16.1l1.3 1.3M17.4 6.6l-1.3 1.3M7.9 16.1l-1.3 1.3" />
    </SoftIcon>
  );
}

export function IconMoon({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M16.5 14.2A6.5 6.5 0 0 1 9.8 7.5 6.8 6.8 0 1 0 16.5 14.2Z" />
    </SoftIcon>
  );
}

export function IconZap({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M13 3.5 6.5 13h5L11 20.5 17.5 11h-5L13 3.5Z" />
    </SoftIcon>
  );
}

export function IconSparkle({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 3.5 13.5 9 19 10.5 13.5 12 12 17.5 10.5 12 5 10.5 10.5 9 12 3.5Z" />
      <path d="M18 15.5 18.7 17.3 20.5 18 18.7 18.7 18 20.5 17.3 18.7 15.5 18 17.3 17.3 18 15.5Z" />
    </SoftIcon>
  );
}

export function IconSave({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M6 4.5h9.5L19.5 8v11.5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19.5v-13A2 2 0 0 1 6 4.5Z" />
      <path d="M8 4.5v5h7v-5M8 19.5v-5.5h8V19.5" />
    </SoftIcon>
  );
}

export function IconClock({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4.5l3 1.8" />
    </SoftIcon>
  );
}

export function IconSearch({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-3.5-3.5" />
    </SoftIcon>
  );
}

export function IconCheck({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="8" />
      <path d="m8.5 12.2 2.3 2.3 4.7-5" />
    </SoftIcon>
  );
}

export function IconVideo({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <rect x="3.5" y="7" width="12" height="10" rx="2" />
      <path d="m15.5 10 5-2.5v9L15.5 14" />
    </SoftIcon>
  );
}

export function IconWalk({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="13.5" cy="5.5" r="1.6" />
      <path d="M10.2 20.2 12 13.5l-2.4-2.2L7.5 14M12 13.5l2.6 1.4 2.2 5.2M14.6 14.9l2.4-1.4" />
    </SoftIcon>
  );
}

export function IconChat({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M5 16.5V7.8A2.8 2.8 0 0 1 7.8 5h8.4A2.8 2.8 0 0 1 19 7.8v5.4A2.8 2.8 0 0 1 16.2 16H9.2L5 19.2V16.5Z" />
      <path d="M9 9.5h6M9 12.5h4" />
    </SoftIcon>
  );
}

export function IconDocument({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M8 4.5h6.5L18 8v11.5a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 19.5v-13A2 2 0 0 1 8 4.5Z" />
      <path d="M14 4.5V8h3.5M9 12h6M9 15.5h4" />
    </SoftIcon>
  );
}

export function IconPill({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M9.2 14.8 14.8 9.2a3.2 3.2 0 0 1 4.5 4.5l-5.6 5.6a3.2 3.2 0 0 1-4.5-4.5Z" />
      <path d="m11.2 12.8 2.8-2.8" />
    </SoftIcon>
  );
}

export function IconGlobe({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="8" />
      <path d="M4.5 12h15M12 4.5c2.2 2.4 3.3 5 3.3 7.5S14.2 17.1 12 19.5c-2.2-2.4-3.3-5-3.3-7.5S9.8 6.9 12 4.5Z" />
    </SoftIcon>
  );
}

export function IconLock({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <rect x="6" y="11" width="12" height="8.5" rx="1.5" />
      <path d="M9 11V8.5a3 3 0 0 1 6 0V11" />
    </SoftIcon>
  );
}

export function IconEdit({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M13.5 6.5 17.5 10.5 9 19H5v-4Z" />
      <path d="m12 8 4 4" />
    </SoftIcon>
  );
}

export function IconClose({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M7 7l10 10M17 7 7 17" />
    </SoftIcon>
  );
}

export function IconInfo({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 10.5v5M12 7.8v.2" />
    </SoftIcon>
  );
}

export function IconBook({ size = 20, ...rest }: SoftIconProps) {
  return (
    <SoftIcon size={size} {...rest}>
      <path d="M12 6.2c-1.8-1.2-4-1.8-6.4-1.8H4.2v14.2H5.8c2.3 0 4.4.5 6.2 1.6" />
      <path d="M12 6.2c1.8-1.2 4-1.8 6.4-1.8h1.4v14.2H18.2c-2.3 0-4.4.5-6.2 1.6" />
      <path d="M12 6.4v13.4" />
    </SoftIcon>
  );
}

/** Brand mark — two almond outline leaves with soft sage fill. */
export function IconBrandLeaf({ size = 22 }: { size?: number } = {}) {
  return (
    <svg width={size} height={Math.round(size * 0.9)} viewBox="0 0 72 64" fill="none" aria-hidden>
      <g stroke="#6A7B66" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M34.8 54.5C28 48 18 36 14 22C12.5 16.5 14 11 18.5 8.5C24 5.5 30 10 34 22C35.2 28 35.5 40 34.8 54.5Z"
          fill="#C5D1B7"
          fillOpacity="0.38"
        />
        <path
          d="M37.2 54.5C44 48 54 36 58 22C59.5 16.5 58 11 53.5 8.5C48 5.5 42 10 38 22C36.8 28 36.5 40 37.2 54.5Z"
          fill="#B8C6A8"
          fillOpacity="0.4"
        />
        <path d="M26 20C28.5 28 31 38 34 50" />
        <path d="M46 20C43.5 28 41 38 38 50" />
        <path d="M36 56V48" />
      </g>
    </svg>
  );
}

/** Sidebar / SoftIcons keys — keep in sync with Soft patient nav. */
export type SoftNavIconName =
  | "dashboard"
  | "appointments"
  | "records"
  | "careTeam"
  | "billing"
  | "messages"
  | "reminders"
  | "settings"
  | "logout"
  | "leaf"
  | "hub"
  | "steth"
  | "lab"
  | "heart";

export function SoftNavGlyph({ name, size = 20 }: { name: SoftNavIconName; size?: number }) {
  switch (name) {
    case "dashboard":
      return <IconHome size={size} />;
    case "appointments":
      return <IconCalendar size={size} />;
    case "records":
      return <IconRecords size={size} />;
    case "careTeam":
      return <IconCareTeam size={size} />;
    case "billing":
      return <IconBilling size={size} />;
    case "messages":
      return <IconMessages size={size} />;
    case "reminders":
      return <IconBook size={size} />;
    case "settings":
      return <IconSettings size={size} />;
    case "logout":
      return <IconLogout size={size} />;
    case "hub":
      return <IconHub size={size} />;
    case "steth":
      return <IconStethoscope size={size} />;
    case "lab":
      return <IconFlask size={size} />;
    case "heart":
      return <IconHeart size={size} />;
    case "leaf":
      return <IconBrandLeaf />;
    default:
      return <IconHome size={size} />;
  }
}

/** Precomposed nodes for sidebar SoftIcons map. */
export const SoftIcons = {
  dashboard: <IconHome />,
  appointments: <IconCalendar />,
  records: <IconRecords />,
  careTeam: <IconCareTeam />,
  billing: <IconBilling />,
  messages: <IconMessages />,
  reminders: <IconBook />,
  settings: <IconSettings />,
  logout: <IconLogout />,
  leaf: <IconBrandLeaf />,
  hub: <IconHub />,
  steth: <IconStethoscope />,
  lab: <IconFlask />,
  heart: <IconHeart />,
} as const;

export const GOAL_SOFT_ICONS = [IconZap, IconTarget, IconSparkle, IconMoon, IconLeaf, IconDroplet] as const;
