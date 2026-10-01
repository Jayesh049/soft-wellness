"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useModalA11y } from "../../lib/use-modal-a11y";
import { Button } from "./Button";
import { Icon, type IconName } from "./icons";
import { useScrollLock } from "./hooks";

/**
 * Keeps an overlay mounted long enough to play its exit animation.
 * `mounted` is true in the very render where `open` flips to true, so dialog
 * content exists before focus-management effects run.
 */
export function usePresence(open: boolean, exitMs = 200): { mounted: boolean; closing: boolean } {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    setClosing(true);
    const t = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, exitMs);
    return () => window.clearTimeout(t);
  }, [open, mounted, exitMs]);
  return { mounted: mounted || open, closing: !open && closing };
}

const noopSubscribe = () => () => {};

/** Client-only portal. Renders synchronously after hydration (no extra empty render). */
export function Portal({ children }: { children: ReactNode }) {
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  if (!isClient || typeof document === "undefined") return null;
  return createPortal(<div className="ds-portal">{children}</div>, document.body);
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  icon,
  side = "right",
  width = 480,
  footer,
  children,
  labelledBy
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  side?: "right" | "left";
  width?: number;
  footer?: ReactNode;
  children: ReactNode;
  labelledBy?: string;
}) {
  const { mounted, closing } = usePresence(open, 190);
  const boxRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalA11y(open, onClose, boxRef);
  useScrollLock(open);
  if (!mounted) return null;
  return (
    <Portal>
      <div className="ds-backdrop" data-closing={closing ? "true" : undefined} onClick={onClose} aria-hidden />
      <div
        ref={boxRef}
        className={`ds-drawer${side === "left" ? " ds-drawer--left" : ""}`}
        data-closing={closing ? "true" : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? (title ? titleId : undefined)}
        style={{ ["--drawer-w" as string]: `${width}px` }}
      >
        {title ? (
          <div className="ds-drawer__head">
            {icon}
            <div style={{ flex: "1 1 auto", minWidth: 0 }}>
              <h2 id={titleId} className="ds-drawer__title">
                {title}
              </h2>
              {subtitle ? <div className="ds-small" style={{ marginTop: 4 }}>{subtitle}</div> : null}
            </div>
            <button type="button" className="ds-icon-btn" onClick={onClose} aria-label="Close panel">
              <Icon name="x" size={18} />
            </button>
          </div>
        ) : null}
        <div className="ds-drawer__body">{children}</div>
        {footer ? <div className="ds-drawer__foot">{footer}</div> : null}
      </div>
    </Portal>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  icon,
  iconTone = "forest",
  width = 520,
  footer,
  children
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  iconTone?: "forest" | "danger";
  width?: number;
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const { mounted, closing } = usePresence(open, 170);
  const boxRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  useModalA11y(open, onClose, boxRef);
  useScrollLock(open);
  if (!mounted) return null;
  return (
    <Portal>
      <div className="ds-backdrop" data-closing={closing ? "true" : undefined} onClick={onClose} aria-hidden />
      <div className="ds-modal-wrap">
        <div
          ref={boxRef}
          className="ds-modal"
          data-closing={closing ? "true" : undefined}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descId : undefined}
          style={{ ["--modal-w" as string]: `${width}px` }}
        >
          <div className="ds-modal__head">
            {icon ? (
              <span className={`ds-modal__icon${iconTone === "danger" ? " ds-modal__icon--danger" : ""}`} aria-hidden>
                <Icon name={icon} size={20} />
              </span>
            ) : null}
            <div style={{ flex: "1 1 auto", minWidth: 0 }}>
              <h2 id={titleId} className="ds-h4">
                {title}
              </h2>
              {description ? (
                <p id={descId} className="ds-small" style={{ marginTop: 6, fontSize: 14, color: "var(--ds-text-2)" }}>
                  {description}
                </p>
              ) : null}
            </div>
            <button type="button" className="ds-icon-btn" onClick={onClose} aria-label="Close dialog" style={{ marginTop: -6, marginRight: -6 }}>
              <Icon name="x" size={18} />
            </button>
          </div>
          {children ? <div className="ds-modal__body">{children}</div> : null}
          {footer ? <div className="ds-modal__foot">{footer}</div> : null}
        </div>
      </div>
    </Portal>
  );
}

/** Designed replacement for window.confirm — same decision, clearer stakes. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  busy,
  onConfirm,
  onCancel
}: {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "forest";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onCancel}
      title={title}
      description={description}
      icon={tone === "danger" ? "trash-2" : "circle-check"}
      iconTone={tone === "danger" ? "danger" : "forest"}
      width={460}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone === "danger" ? "danger-solid" : "primary"} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
