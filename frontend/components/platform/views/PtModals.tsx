"use client";

/**
 * Dialogs and the toast for the Doctors & Patients themes. They portal to <body>
 * inside a themed wrapper so they float above any of the three layouts.
 */
import { useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useModalA11y } from "../../../lib/use-modal-a11y";
import { POST_TAGS } from "../platform-api";
import { MAX_TIP_INR } from "../payments";
import { usePtTheme } from "../pt/theme";
import { PtIcon, type PtIconName } from "../pt/PtIcon";

export const TIP_AMOUNTS: { value: number | "custom"; label: string; val: string }[] = [
  { value: 50, label: "Small thanks", val: "₹50" },
  { value: 100, label: "Good help", val: "₹100" },
  { value: 200, label: "Great advice", val: "₹200" },
  { value: 500, label: "Excellent!", val: "₹500" },
  { value: 1000, label: "Life-changing", val: "₹1,000" },
  { value: "custom", label: "Custom", val: "Edit" },
];

/** Render children in <body>, inside the current theme's tokens. */
export function PtPortal({ children }: { children: ReactNode }) {
  const { theme } = usePtTheme();
  const node = (
    <div className="pt pt-portal" data-pt={theme}>
      {children}
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(node, document.body);
}

/** A modal dialog: scrim, focus trap, Escape and outside click close it. */
export function PtDialog({
  open,
  onClose,
  title,
  sub,
  icon,
  wide = false,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: string;
  icon?: PtIconName;
  wide?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subId = useId();
  useModalA11y(open, onClose, boxRef);
  if (!open) return null;
  return (
    <PtPortal>
      <div className="pt-dialog" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div
          className={`pt-dialog__box${wide ? " pt-dialog__box--wide" : ""}`}
          ref={boxRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={sub ? subId : undefined}
        >
          <header className="pt-dialog__head">
            {icon ? (
              <span className="pt-dialog__ico" aria-hidden>
                <PtIcon name={icon} size={20} />
              </span>
            ) : null}
            <div>
              <h2 id={titleId}>{title}</h2>
              {sub ? <p id={subId}>{sub}</p> : null}
            </div>
          </header>
          <div className="pt-dialog__body">{children}</div>
          {footer ? <footer className="pt-dialog__foot">{footer}</footer> : null}
          {/* Last in the DOM so the first field gets focus when the dialog opens. */}
          <button type="button" className="pt-iconbtn pt-dialog__x" aria-label="Close" onClick={onClose}>
            <PtIcon name="x" size={18} />
          </button>
        </div>
      </div>
    </PtPortal>
  );
}

/** The tip a person has chosen, in whole rupees, or null when it is not a valid amount. */
export function tipAmount(state: { amount: number; custom: string }): number | null {
  const raw = state.custom !== "" ? Number(state.custom) : state.amount;
  return Number.isInteger(raw) && raw >= 1 && raw <= MAX_TIP_INR ? raw : null;
}

export function TipModal({
  state,
  available,
  note,
  onClose,
  onSelect,
  onSend,
}: {
  state: { open: boolean; doctorName: string; amount: number; custom: string; busy?: boolean };
  /** False when the server cannot take tips: the dialog explains instead of offering Send. */
  available: boolean;
  /** How the tip would be paid, e.g. "Test payment: no money moves." */
  note: string;
  onClose: () => void;
  onSelect: (amount: number, custom: string) => void;
  onSend: () => void;
}) {
  const display = state.custom ? state.custom : state.amount === 0 ? "…" : String(state.amount);
  const isCustom = state.custom !== "" || state.amount === 0;
  const customId = useId();
  const amount = tipAmount(state);
  const canSend = available && amount !== null && !state.busy;
  return (
    <PtDialog
      open={state.open}
      onClose={onClose}
      icon="gift"
      title="Send a tip"
      sub={`Show your gratitude to ${state.doctorName || "your doctor"}`}
      footer={
        <>
          <button type="button" className="pt-btn pt-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pt-btn pt-btn--primary" onClick={onSend} disabled={!canSend}>
            {state.busy ? "Sending…" : `Send ₹${display}`}
          </button>
        </>
      }
    >
      <div className="pt-amounts" role="radiogroup" aria-label="Tip amount">
        {TIP_AMOUNTS.map((a) => {
          const selected = a.value === "custom" ? isCustom : !isCustom && state.amount === a.value;
          return (
            <button
              key={String(a.value)}
              type="button"
              role="radio"
              aria-checked={selected}
              className="pt-amount"
              onClick={() => (a.value === "custom" ? onSelect(0, "") : onSelect(a.value as number, ""))}
            >
              <strong>{a.val}</strong>
              <span>{a.label}</span>
            </button>
          );
        })}
      </div>
      {isCustom ? (
        <label className="pt-field" htmlFor={customId}>
          Custom amount (₹)
          <input
            id={customId}
            className="pt-input"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_TIP_INR}
            step={1}
            placeholder={`1 to ${MAX_TIP_INR}`}
            value={state.custom}
            onChange={(e) => onSelect(0, e.target.value)}
          />
        </label>
      ) : null}
      {isCustom && state.custom !== "" && amount === null ? (
        <p className="pt-dialog__note" role="alert">
          <PtIcon name="info" size={15} />
          Choose a whole amount from ₹1 to ₹{MAX_TIP_INR.toLocaleString("en-IN")}.
        </p>
      ) : null}
      <p className="pt-dialog__note">
        <PtIcon name="heart" size={15} />
        Tips are voluntary thank-you gestures. They don&apos;t change your care.
      </p>
      <p className="pt-dialog__note">
        <PtIcon name={available ? "lock" : "info"} size={15} />
        {note}
      </p>
    </PtDialog>
  );
}

/**
 * Sandbox mode only: the stand-in for a provider's checkout page. Nothing is
 * charged; the record is labelled "Test payment" everywhere it appears.
 */
export function TestPaymentModal({
  state,
  onClose,
  onConfirm,
}: {
  state: { open: boolean; title: string; amount: number; busy: boolean };
  onClose: () => void;
  onConfirm: () => void;
}) {
  // While the payment call is in flight, Escape, the X and the backdrop do nothing: closing then would report a cancel that may not be true.
  const close = () => {
    if (!state.busy) onClose();
  };
  return (
    <PtDialog
      open={state.open}
      onClose={close}
      icon="card"
      title="Test payment"
      sub={state.title}
      footer={
        <>
          <button type="button" className="pt-btn pt-btn--ghost" onClick={close} disabled={state.busy}>
            Cancel
          </button>
          <button type="button" className="pt-btn pt-btn--primary" onClick={onConfirm} disabled={state.busy}>
            {state.busy ? "Completing…" : `Complete test payment of ₹${state.amount.toLocaleString("en-IN")}`}
          </button>
        </>
      }
    >
      <p className="pt-dialog__note">
        <PtIcon name="info" size={15} />
        This server is in test mode. No card is asked for and no money moves. The payment is recorded and labelled as a test.
      </p>
    </PtDialog>
  );
}

export function NewPostModal({
  state,
  onClose,
  onTitleChange,
  onBodyChange,
  onToggleTag,
  onSubmit,
}: {
  state: { open: boolean; title: string; body: string; tags: Set<string>; posting: boolean };
  onClose: () => void;
  onTitleChange: (title: string) => void;
  onBodyChange: (body: string) => void;
  onToggleTag: (tag: string) => void;
  onSubmit: () => void;
}) {
  const tId = useId();
  const dId = useId();
  return (
    <PtDialog
      open={state.open}
      onClose={onClose}
      icon="clipboard"
      wide
      title="Post your question"
      sub="Describe your condition. Verified doctors will reply."
      footer={
        <>
          <button type="button" className="pt-btn pt-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pt-btn pt-btn--primary" disabled={state.posting} onClick={onSubmit}>
            {state.posting ? "Posting…" : "Post question"}
          </button>
        </>
      }
    >
      <label className="pt-field" htmlFor={tId}>
        Question title
        <input
          id={tId}
          className="pt-input"
          type="text"
          autoComplete="off"
          maxLength={200}
          placeholder="e.g. Persistent fatigue and raised ALT levels"
          value={state.title}
          onChange={(e) => onTitleChange(e.target.value)}
        />
      </label>
      <label className="pt-field" htmlFor={dId}>
        Details
        <textarea
          id={dId}
          className="pt-textarea"
          maxLength={5000}
          rows={5}
          placeholder="Describe your symptoms, how long you have had them, and any diagnoses or test results…"
          value={state.body}
          onChange={(e) => onBodyChange(e.target.value)}
        />
      </label>
      <fieldset className="pt-tagpick">
        <legend>Tags (select all that apply)</legend>
        <div>
          {POST_TAGS.map((tag) => (
            <button key={tag} type="button" aria-pressed={state.tags.has(tag)} onClick={() => onToggleTag(tag)}>
              {state.tags.has(tag) ? <PtIcon name="check" size={14} strokeWidth={2.4} /> : null}
              {tag}
            </button>
          ))}
        </div>
      </fieldset>
    </PtDialog>
  );
}

export function Toast({ toast }: { toast: { msg: string; type: string; key: number } | null }) {
  const tone =
    toast?.type === "success" || toast?.type === "ok"
      ? "ok"
      : toast?.type === "gold"
        ? "warn"
        : toast?.type === "err" || toast?.type === "error"
          ? "danger"
          : "neutral";
  return (
    <PtPortal>
      <div className="pt-toastzone" role="status" aria-live="polite">
        {toast ? (
          <div className={`pt-toast pt-toast--${tone}`} key={toast.key}>
            <PtIcon name={tone === "ok" ? "checkCircle" : tone === "danger" ? "alert" : "info"} size={18} />
            <span>{toast.msg}</span>
          </div>
        ) : null}
      </div>
    </PtPortal>
  );
}
