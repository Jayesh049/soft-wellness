"use client";

import Link from "next/link";
import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode, type Ref } from "react";
import { Icon, type IconName } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "subtle" | "ai" | "danger" | "danger-solid";
export type ButtonSize = "sm" | "md" | "lg";

type CommonProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pill?: boolean;
  block?: boolean;
  /** Shows a spinner and sets aria-busy. The label stays so width does not jump. */
  loading?: boolean;
  /** Label announced/shown while loading (defaults to the children). */
  loadingLabel?: ReactNode;
  /** Briefly swaps the leading icon for an animated check. */
  success?: boolean;
  iconLeft?: IconName;
  iconRight?: IconName;
  /** Icon-only button: pass an accessible label via aria-label. */
  iconOnly?: IconName;
  className?: string;
  children?: ReactNode;
};

type ButtonAsButton = CommonProps & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
type ButtonAsLink = CommonProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string; prefetch?: boolean; external?: boolean };

export type ButtonProps = ButtonAsButton | ButtonAsLink;

function classes(p: CommonProps): string {
  return [
    "ds-btn",
    `ds-btn--${p.variant ?? "secondary"}`,
    p.size && p.size !== "md" ? `ds-btn--${p.size}` : "",
    p.pill ? "ds-btn--pill" : "",
    p.block ? "ds-btn--block" : "",
    p.iconOnly ? "ds-btn--icon" : "",
    p.className ?? ""
  ]
    .filter(Boolean)
    .join(" ");
}

function Inner(p: CommonProps) {
  const size = p.size === "sm" ? 15 : p.size === "lg" ? 19 : 17;
  if (p.iconOnly) {
    return p.loading ? <span className="ds-spinner" aria-hidden /> : <Icon name={p.iconOnly} size={size} />;
  }
  return (
    <span className="ds-btn__label">
      {p.loading ? (
        <span className="ds-spinner" style={{ ["--sp" as string]: `${size - 2}px` }} aria-hidden />
      ) : p.success ? (
        <span className="ds-btn__success" aria-hidden>
          <Icon name="check" size={size} strokeWidth={2.25} />
        </span>
      ) : p.iconLeft ? (
        <Icon name={p.iconLeft} size={size} />
      ) : null}
      {p.loading && p.loadingLabel ? p.loadingLabel : p.children}
      {p.iconRight && !p.loading ? <Icon name={p.iconRight} size={size} className="ds-btn__icon-r" /> : null}
    </span>
  );
}

export const Button = forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(function Button(props, ref) {
  const {
    variant,
    size,
    pill,
    block,
    loading,
    loadingLabel,
    success,
    iconLeft,
    iconRight,
    iconOnly,
    className,
    children,
    ...rest
  } = props as CommonProps & Record<string, unknown>;
  const common: CommonProps = { variant, size, pill, block, loading, loadingLabel, success, iconLeft, iconRight, iconOnly, className, children };
  const cls = classes(common);

  if (typeof (props as ButtonAsLink).href === "string") {
    const { href, external, prefetch, ...anchorRest } = rest as unknown as ButtonAsLink;
    if (external || /^https?:\/\//.test(href)) {
      return (
        <a
          ref={ref as Ref<HTMLAnchorElement>}
          href={href}
          className={cls}
          target="_blank"
          rel="noopener noreferrer"
          {...(anchorRest as AnchorHTMLAttributes<HTMLAnchorElement>)}
        >
          <Inner {...common} />
        </a>
      );
    }
    return (
      <Link
        ref={ref as Ref<HTMLAnchorElement>}
        href={href}
        prefetch={prefetch}
        className={cls}
        {...(anchorRest as AnchorHTMLAttributes<HTMLAnchorElement>)}
      >
        <Inner {...common} />
      </Link>
    );
  }

  const btnRest = rest as ButtonHTMLAttributes<HTMLButtonElement>;
  return (
    <button
      ref={ref as Ref<HTMLButtonElement>}
      type={btnRest.type ?? "button"}
      className={cls}
      data-loading={loading ? "true" : undefined}
      aria-busy={loading || undefined}
      {...btnRest}
      disabled={btnRest.disabled || loading}
    >
      <Inner {...common} />
    </button>
  );
});
