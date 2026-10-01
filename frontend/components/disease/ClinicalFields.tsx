"use client";

import { useId, useState } from "react";
import type { DiseaseInputField } from "../../lib/types";

type Values = Record<string, string | number | boolean>;

/**
 * Design-system clinical form. Same contract as components/ClinicalForm:
 * a field enters the payload only once the user sets it; numbers are sent as
 * numbers ("" when cleared); booleans as true/false.
 */
export function ClinicalFields({
  fields,
  onChange,
  disabled
}: {
  fields: DiseaseInputField[];
  onChange: (values: Values) => void;
  disabled?: boolean;
}) {
  const uid = useId();
  const [values, setValues] = useState<Values>({});

  function update(name: string, value: string | number | boolean) {
    const next = { ...values, [name]: value };
    setValues(next);
    onChange(next);
  }

  return (
    <div className="ds-form-grid">
      {fields.map((field) => {
        const id = `${uid}-${field.name}`;
        const hintId = field.helpText ? `${id}-hint` : undefined;
        const full = field.kind === "boolean" ? false : !!field.helpText;
        if (field.kind === "boolean") {
          const on = values[field.name] === true;
          return (
            <div key={field.name} className="ds-field">
              <button
                type="button"
                role="switch"
                aria-checked={on}
                className="ds-switch-row"
                disabled={disabled}
                onClick={() => update(field.name, !on)}
                id={id}
              >
                <span className="ds-switch-row__label">{field.label}</span>
                <span className="ds-row" style={{ gap: 10 }}>
                  <span className="ds-tiny" aria-hidden>
                    {on ? "Yes" : "No"}
                  </span>
                  <span className="ds-switch" aria-hidden />
                </span>
              </button>
              {field.helpText ? <span className="ds-field__hint">{field.helpText}</span> : null}
            </div>
          );
        }
        return (
          <div key={field.name} className={`ds-field${full ? " ds-field--full" : ""}`}>
            <label className="ds-field__label" htmlFor={id}>
              {field.label}
              {field.unit ? <span className="ds-field__unit"> · {field.unit}</span> : null}
              {field.required ? (
                <span className="ds-req" aria-hidden>
                  *
                </span>
              ) : null}
            </label>
            {field.kind === "select" ? (
              <select
                id={id}
                className="ds-select"
                value={String(values[field.name] ?? "")}
                onChange={(e) => update(field.name, e.target.value)}
                aria-describedby={hintId}
                required={field.required}
                disabled={disabled}
              >
                <option value="">Select…</option>
                {field.options?.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt.charAt(0).toUpperCase() + opt.slice(1)}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                className="ds-input ds-num"
                type={field.kind === "number" ? "number" : "text"}
                inputMode={field.kind === "number" ? "decimal" : undefined}
                min={field.min}
                max={field.max}
                step="any"
                placeholder={field.kind === "number" ? (field.min != null && field.max != null ? `${field.min}–${field.max}` : field.unit ?? "") : ""}
                value={String(values[field.name] ?? "")}
                onChange={(e) =>
                  update(field.name, field.kind === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)
                }
                aria-describedby={hintId}
                required={field.required}
                aria-required={field.required || undefined}
                disabled={disabled}
              />
            )}
            {field.helpText ? (
              <span id={hintId} className="ds-field__hint">
                {field.helpText}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
