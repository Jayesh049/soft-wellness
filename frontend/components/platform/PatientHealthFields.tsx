"use client";

import { useCallback, useState, type KeyboardEvent } from "react";
import type { ProfileData } from "./platform-api";

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"] as const;

export type PatientHealthValue = Pick<
  ProfileData,
  "name" | "age" | "bloodGroup" | "city" | "languages" | "medications" | "conditions" | "allergies"
>;

type Props = {
  value: PatientHealthValue;
  onChange: (patch: Partial<PatientHealthValue>) => void;
  /** full = Platform My Profile (soft wellness); compact = chat side card (sage) */
  compact?: boolean;
  showName?: boolean;
  /** When full layout: only render medical block (conditions/allergies/meds) */
  medicalOnly?: boolean;
  idPrefix?: string;
};

export const GENDERS = ["Female", "Male", "Non-binary", "Prefer not to say"] as const;
export const MARITAL_STATUSES = ["Single", "Married", "Partnered", "Divorced", "Widowed"] as const;
export const ENERGY_LEVELS = ["Low", "Moderate", "Good", "High"] as const;
export const SMOKING_OPTIONS = ["No", "Occasionally", "Yes"] as const;
export const ALCOHOL_OPTIONS = ["No", "Occasionally", "Regularly"] as const;

/** BMI + WHO category from height (cm) and weight (kg). Never stored — always derived. */
export function computeBmi(
  heightCm: number | null | undefined,
  weightKg: number | null | undefined
): { value: string; label: string } | null {
  if (!heightCm || !weightKg || heightCm <= 0 || weightKg <= 0) return null;
  const m = heightCm / 100;
  const bmi = weightKg / (m * m);
  if (!Number.isFinite(bmi)) return null;
  const label =
    bmi < 18.5 ? "Underweight" : bmi < 25 ? "Normal" : bmi < 30 ? "Overweight" : "Obese";
  return { value: bmi.toFixed(1), label };
}

/** "1992-05-15" → "15 May 1992". Returns "" for empty/invalid input. */
export function formatDob(dob: string | undefined | null): string {
  if (!dob) return "";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export function ChipEditor({
  label,
  hint,
  chips,
  onChange,
  placeholder,
  emptyLabel,
  id,
}: {
  label: string;
  hint?: string;
  chips: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  emptyLabel: string;
  id: string;
}) {
  const [draft, setDraft] = useState("");

  const add = useCallback(
    (raw: string) => {
      const parts = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (!parts.length) return;
      const next = [...chips];
      for (const p of parts) {
        if (!next.some((c) => c.toLowerCase() === p.toLowerCase())) next.push(p);
      }
      onChange(next);
      setDraft("");
    },
    [chips, onChange]
  );

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && chips.length) {
      onChange(chips.slice(0, -1));
    }
  };

  return (
    <div className="phf-field">
      <label className="phf-label" htmlFor={id}>
        {label}
      </label>
      {hint ? <p className="phf-hint">{hint}</p> : null}
      <div className="phf-chips" onClick={() => document.getElementById(id)?.focus()}>
        {chips.length === 0 ? <span className="phf-empty">{emptyLabel}</span> : null}
        {chips.map((c) => (
          <span key={c} className="phf-chip">
            {c}
            <button
              type="button"
              className="phf-chip-x"
              aria-label={`Remove ${c}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange(chips.filter((x) => x !== c));
              }}
            >
              ×
            </button>
          </span>
        ))}
        <input
          id={id}
          className="phf-chip-input"
          value={draft}
          placeholder={chips.length ? "Add…" : placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => {
            if (draft.trim()) add(draft);
          }}
        />
      </div>
    </div>
  );
}

export function PatientHealthFields({
  value,
  onChange,
  compact = false,
  showName = true,
  medicalOnly = false,
  idPrefix = "phf"
}: Props) {
  const conditions = Array.isArray(value.conditions) ? value.conditions : [];
  const allergies = Array.isArray(value.allergies) ? value.allergies : [];
  const blood = value.bloodGroup && BLOOD_GROUPS.includes(value.bloodGroup as (typeof BLOOD_GROUPS)[number])
    ? value.bloodGroup
    : value.bloodGroup
      ? value.bloodGroup
      : "";

  return (
    <div className={`phf ${compact ? "phf--compact" : "phf--full"}`}>
      {!compact ? (
        <>
          {!medicalOnly ? (
          <div className="phf-card">
            <div className="phf-section-title">Personal details</div>
            <p className="phf-lead">Your health record used in consults and care chats.</p>
            {showName ? (
              <div className="phf-field">
                <label className="phf-label" htmlFor={`${idPrefix}-name`}>
                  Full name
                </label>
                <input
                  id={`${idPrefix}-name`}
                  className="phf-input"
                  type="text"
                  required
                  autoComplete="name"
                  value={value.name ?? ""}
                  onChange={(e) => onChange({ name: e.target.value })}
                />
              </div>
            ) : null}
            <div className="phf-row">
              <div className="phf-field">
                <label className="phf-label" htmlFor={`${idPrefix}-age`}>
                  Age
                </label>
                <input
                  id={`${idPrefix}-age`}
                  className="phf-input"
                  type="number"
                  min={1}
                  max={120}
                  placeholder="28"
                  value={value.age ?? ""}
                  onChange={(e) =>
                    onChange({ age: e.target.value ? parseInt(e.target.value, 10) : null })
                  }
                />
              </div>
              <div className="phf-field">
                <label className="phf-label" htmlFor={`${idPrefix}-blood`}>
                  Blood group
                </label>
                <select
                  id={`${idPrefix}-blood`}
                  className="phf-input phf-select"
                  value={blood}
                  onChange={(e) => onChange({ bloodGroup: e.target.value })}
                >
                  <option value="">Select…</option>
                  {BLOOD_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="phf-field">
              <label className="phf-label" htmlFor={`${idPrefix}-city`}>
                City
              </label>
              <input
                id={`${idPrefix}-city`}
                className="phf-input"
                type="text"
                placeholder="Mumbai, Maharashtra"
                value={value.city ?? ""}
                onChange={(e) => onChange({ city: e.target.value })}
              />
            </div>
            <div className="phf-field">
              <label className="phf-label" htmlFor={`${idPrefix}-languages`}>
                Languages
              </label>
              <input
                id={`${idPrefix}-languages`}
                className="phf-input"
                type="text"
                placeholder="Hindi, English"
                value={value.languages ?? ""}
                onChange={(e) => onChange({ languages: e.target.value })}
              />
            </div>
          </div>
          ) : null}
          <div className="phf-card">
            {!medicalOnly ? <div className="phf-section-title">Medical summary</div> : null}
            {!medicalOnly ? null : (
              <div className="phf-field">
                <label className="phf-label" htmlFor={`${idPrefix}-blood`}>
                  Blood group
                </label>
                <select
                  id={`${idPrefix}-blood`}
                  className="phf-input phf-select"
                  value={blood}
                  onChange={(e) => onChange({ bloodGroup: e.target.value })}
                >
                  <option value="">Select…</option>
                  {BLOOD_GROUPS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <ChipEditor
              id={`${idPrefix}-conditions`}
              label="Known conditions"
              hint="Press Enter or comma to add"
              chips={conditions}
              onChange={(conditions) => onChange({ conditions })}
              placeholder="e.g. Type 2 Diabetes"
              emptyLabel="No conditions on file"
            />
            <ChipEditor
              id={`${idPrefix}-allergies`}
              label="Allergies"
              chips={allergies}
              onChange={(allergies) => onChange({ allergies })}
              placeholder="e.g. Penicillin"
              emptyLabel="No allergies on file"
            />
            <div className="phf-field">
              <label className="phf-label" htmlFor={`${idPrefix}-meds`}>
                Current medications
              </label>
              <textarea
                id={`${idPrefix}-meds`}
                className="phf-textarea"
                rows={3}
                placeholder="Metformin 500mg · once daily"
                value={value.medications ?? ""}
                onChange={(e) => onChange({ medications: e.target.value })}
              />
            </div>
          </div>
        </>
      ) : medicalOnly ? (
        <>
          <ChipEditor
            id={`${idPrefix}-conditions`}
            label="Conditions"
            chips={conditions}
            onChange={(conditions) => onChange({ conditions })}
            placeholder="Add condition"
            emptyLabel="No conditions on file"
          />
          <ChipEditor
            id={`${idPrefix}-allergies`}
            label="Allergies"
            chips={allergies}
            onChange={(allergies) => onChange({ allergies })}
            placeholder="Add allergy"
            emptyLabel="No allergies on file"
          />
          <div className="phf-field">
            <label className="phf-label" htmlFor={`${idPrefix}-meds`}>
              Medications
            </label>
            <textarea
              id={`${idPrefix}-meds`}
              className="phf-textarea"
              rows={2}
              placeholder="Metformin 500mg"
              value={value.medications ?? ""}
              onChange={(e) => onChange({ medications: e.target.value })}
            />
          </div>
        </>
      ) : (
        <>
          <div className="phf-summary">
            <span>{value.age != null ? `${value.age} yrs` : "Age —"}</span>
            <span className="phf-dot">·</span>
            <span>{value.bloodGroup || "Blood —"}</span>
            {value.city ? (
              <>
                <span className="phf-dot">·</span>
                <span>{value.city}</span>
              </>
            ) : null}
          </div>
          {showName ? (
            <div className="phf-field">
              <label className="phf-label" htmlFor={`${idPrefix}-name`}>
                Name
              </label>
              <input
                id={`${idPrefix}-name`}
                className="phf-input"
                type="text"
                value={value.name ?? ""}
                onChange={(e) => onChange({ name: e.target.value })}
              />
            </div>
          ) : null}
          <div className="phf-row">
            <div className="phf-field">
              <label className="phf-label" htmlFor={`${idPrefix}-age`}>
                Age
              </label>
              <input
                id={`${idPrefix}-age`}
                className="phf-input"
                type="number"
                min={1}
                max={120}
                value={value.age ?? ""}
                onChange={(e) =>
                  onChange({ age: e.target.value ? parseInt(e.target.value, 10) : null })
                }
              />
            </div>
            <div className="phf-field">
              <label className="phf-label" htmlFor={`${idPrefix}-blood`}>
                Blood
              </label>
              <select
                id={`${idPrefix}-blood`}
                className="phf-input phf-select"
                value={blood}
                onChange={(e) => onChange({ bloodGroup: e.target.value })}
              >
                <option value="">Select…</option>
                {BLOOD_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="phf-field">
            <label className="phf-label" htmlFor={`${idPrefix}-city`}>
              City
            </label>
            <input
              id={`${idPrefix}-city`}
              className="phf-input"
              type="text"
              value={value.city ?? ""}
              onChange={(e) => onChange({ city: e.target.value })}
            />
          </div>
          <ChipEditor
            id={`${idPrefix}-conditions`}
            label="Conditions"
            chips={conditions}
            onChange={(conditions) => onChange({ conditions })}
            placeholder="Add condition"
            emptyLabel="No conditions on file"
          />
          <ChipEditor
            id={`${idPrefix}-allergies`}
            label="Allergies"
            chips={allergies}
            onChange={(allergies) => onChange({ allergies })}
            placeholder="Add allergy"
            emptyLabel="No allergies on file"
          />
          <div className="phf-field">
            <label className="phf-label" htmlFor={`${idPrefix}-meds`}>
              Medications
            </label>
            <textarea
              id={`${idPrefix}-meds`}
              className="phf-textarea"
              rows={2}
              placeholder="Metformin 500mg"
              value={value.medications ?? ""}
              onChange={(e) => onChange({ medications: e.target.value })}
            />
          </div>
        </>
      )}
    </div>
  );
}
