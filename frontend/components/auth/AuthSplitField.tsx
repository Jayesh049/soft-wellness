"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Icon, type IconName } from "../ds/icons";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "id" | "aria-describedby">;

type FieldProps = InputProps & {
  /** Input id; the label points at it, so tests and screen readers find it by label text. */
  id: string;
  label: string;
  icon: IconName;
  /** Short help shown under the input and linked with aria-describedby. */
  hint?: string;
};

/** Labelled input with a leading icon (sign-in and sign-up screens). */
export function AuthField({ id, label, icon, hint, ...input }: FieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="sw-auth__field">
      <label className="sw-auth__label" htmlFor={id}>
        {label}
      </label>
      <div className="sw-auth__control">
        <Icon name={icon} size={18} className="sw-auth__lead-icon" />
        <input id={id} className="sw-auth__input" aria-describedby={hintId} {...input} />
      </div>
      {hint ? (
        <p id={hintId} className="sw-auth__hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Password input with a show/hide toggle. The toggle keeps one static label
 * ("Show password") and reports its state with aria-pressed; the icon swaps
 * between eye and eye-off.
 */
export function AuthPasswordField({ id, label, hint, ...input }: Omit<FieldProps, "icon" | "type">) {
  const [shown, setShown] = useState(false);
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="sw-auth__field">
      <label className="sw-auth__label" htmlFor={id}>
        {label}
      </label>
      <div className="sw-auth__control">
        <Icon name="lock" size={18} className="sw-auth__lead-icon" />
        <input
          id={id}
          className="sw-auth__input sw-auth__input--pw"
          aria-describedby={hintId}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          {...input}
          type={shown ? "text" : "password"}
        />
        <button
          type="button"
          className="sw-auth__reveal"
          aria-label="Show password"
          aria-pressed={shown}
          aria-controls={id}
          onClick={() => setShown((s) => !s)}
        >
          <Icon name={shown ? "eye-off" : "eye"} size={18} />
        </button>
      </div>
      {hint ? (
        <p id={hintId} className="sw-auth__hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
