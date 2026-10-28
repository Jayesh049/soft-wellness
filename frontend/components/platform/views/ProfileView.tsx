"use client";

/**
 * Profile: the patient health profile and the doctor professional profile, opened from
 * Settings → Edit profile, in three layouts chosen by the theme:
 *   Nordic Morning — a header with the name in large light type, a row of big numerals and
 *                    three hairline columns (personal, health and lifestyle, goals / allergies / note).
 *   Deep Harbor    — a list pane (avatar and a snapshot) beside a detail pane of editable cards,
 *                    with Cancel / Save changes in the pane bar.
 *   Sage Journal   — a page header and one open journal spread (personal page, health page).
 * Same fields, option lists and validation as the Soft Wellness profile. The profile itself lives in
 * PlatformApp: every edit goes up through onChange, Save changes submits the form to onSave
 * (PUT /profile) and Cancel puts back the profile as it was when editing began.
 * Doctors also see their credential checks (GET /doctors/verification-status, marketplace only).
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { platformApi, type PlatformUser, type ProfileData, type ProfileStats, type Role } from "../platform-api";
import {
  ALCOHOL_OPTIONS,
  BLOOD_GROUPS,
  ENERGY_LEVELS,
  GENDERS,
  MARITAL_STATUSES,
  SMOKING_OPTIONS,
  computeBmi,
  formatDob,
} from "../PatientHealthFields";
import { MARKETPLACE_ENABLED } from "../../../lib/features";
import { usePtTheme } from "../pt/theme";
import { PtIcon } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { personInitials, rupees } from "../pt/format";
import { Avatar, PtView, SageSprig, Tag } from "./common";

export type ProfileViewProps = {
  active: boolean;
  role: Role;
  profile: ProfileData;
  stats: ProfileStats;
  user: PlatformUser;
  saving: boolean;
  onChange: (p: ProfileData) => void;
  onSave: (e: FormEvent) => void;
  onToast: (m: string, t?: string) => void;
};

/* ═══════════════════════ data shapes and helpers ═══════════════════════ */

type SectionKey = "personal" | "health" | "lifestyle" | "goals" | "allergies" | "notes" | "professional" | "about";
type Editing = Partial<Record<SectionKey, boolean>>;

/** Opening the page from Settings → Edit starts with the personal (or professional) details open. */
const OPEN_AT_START: Editing = { personal: true, professional: true };

type Verification = { id: string; provider: string; status: string; createdAt: string; documentUri?: string | null };

type StrKey = { [K in keyof ProfileData]-?: NonNullable<ProfileData[K]> extends string ? K : never }[keyof ProfileData];
type NumKey = { [K in keyof ProfileData]-?: NonNullable<ProfileData[K]> extends number ? K : never }[keyof ProfileData];

const GOAL_PLACEHOLDER = "Improve sleep quality\nBuild daily exercise habit\nDrink more water";
const NOTES_PLACEHOLDER = "Preferences your care team should know…";
const NOTES_EMPTY = "Nothing on file yet — add preferences your care team should know.";

type LifeCheck = {
  id: string;
  label: string;
  get: (p: ProfileData) => boolean;
  set: (p: ProfileData, on: boolean) => Partial<ProfileData>;
};

/** The habit shortcuts of the Soft Wellness profile: each one reads and writes the lifestyle fields. */
const LIFESTYLE_CHECKS: LifeCheck[] = [
  {
    id: "nonsmoker",
    label: "Non-smoker",
    get: (p) => (p.smoking ?? "").toLowerCase() === "no",
    set: (_p, on) => ({ smoking: on ? "No" : "" }),
  },
  {
    id: "active",
    label: "Stays active",
    get: (p) => Boolean((p.exercise ?? "").trim()),
    set: (p, on) => ({ exercise: on ? p.exercise?.trim() || "Active daily" : "" }),
  },
  {
    id: "veg",
    label: "Vegetarian",
    get: (p) => /veg/i.test(p.diet ?? ""),
    set: (_p, on) => ({ diet: on ? "Vegetarian" : "" }),
  },
  {
    id: "water",
    label: "Drinks water daily",
    get: (p) => Boolean((p.waterIntake ?? "").trim()),
    set: (p, on) => ({ waterIntake: on ? p.waterIntake?.trim() || "2–3 Liters / Day" : "" }),
  },
  {
    id: "alcohol",
    label: "Limits alcohol",
    get: (p) => {
      const a = (p.alcohol ?? "").toLowerCase();
      return a === "no" || a === "occasionally";
    },
    set: (_p, on) => ({ alcohol: on ? "No" : "" }),
  },
  {
    id: "mindful",
    label: "Mindful eating",
    get: (p) => /mindful|balanced|clean/i.test(p.diet ?? ""),
    set: (p, on) => ({
      diet: on
        ? p.diet?.trim() && !/mindful/i.test(p.diet)
          ? `${p.diet}, mindful`
          : p.diet || "Mindful eating"
        : (p.diet ?? "").replace(/,?\s*mindful/i, "").trim(),
    }),
  },
];

/** Fields compared to tell whether there is anything to save or to cancel. */
const COMPARED: (keyof ProfileData)[] = [
  "name", "age", "bloodGroup", "city", "languages", "medications", "conditions", "allergies", "gender", "dob",
  "phone", "maritalStatus", "occupation", "heightCm", "weightKg", "sleepHours", "energyLevel", "diet", "exercise",
  "waterIntake", "smoking", "alcohol", "goals", "notes", "about", "specialty", "regNo", "hospital", "experience",
  "bio", "fee",
];

function norm(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(String).join("\u0001");
  return String(v);
}

function sameProfile(a: ProfileData, b: ProfileData): boolean {
  return COMPARED.every((k) => norm(a[k]) === norm(b[k]));
}

type Bmi = { value: string; n: number; label: string; inRange: boolean; note: string };

/** BMI from height and weight (never stored). Same WHO bands as before, read from the value shown. */
function bmiOf(p: ProfileData): Bmi | null {
  const b = computeBmi(p.heightCm, p.weightKg);
  if (!b) return null;
  const n = Number(b.value);
  const label = n < 18.5 ? "Underweight" : n < 25 ? "Normal" : n < 30 ? "Overweight" : "Obese";
  const inRange = label === "Normal";
  return { value: b.value, n, label, inRange, note: inRange ? "Within 18.5–24.9" : label };
}

/** "7–8 hours" → "7–8" (shown with a small "h"); anything else is shown as written. */
function sleepParts(s?: string | null): { num: string | null; text: string } {
  const t = (s || "").trim();
  const m = t.match(/^(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:[.,]\d+)?))?\s*(?:h|hr|hrs|hour|hours)?$/i);
  if (!m) return { num: null, text: t };
  return { num: m[2] ? `${m[1]}–${m[2]}` : m[1]!, text: t };
}

const dash = (v?: string | number | null) => (v == null || v === "" ? "—" : String(v));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function credDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function credStatus(s: string): { label: string; tone: "ok" | "warn" | "danger" | "neutral" } {
  if (s === "VERIFIED") return { label: "Verified", tone: "ok" };
  if (s === "PENDING") return { label: "Pending", tone: "warn" };
  if (s === "REJECTED") return { label: "Rejected", tone: "danger" };
  return { label: s, tone: "neutral" };
}

/* ═══════════════════════ the model every layout reads ═══════════════════════ */

function useProfileModel(props: ProfileViewProps) {
  const { active, role, profile, stats, user, saving, onChange, onSave, onToast } = props;
  const uid = "pf" + useId().replace(/[^a-zA-Z0-9]/g, "");

  /* The profile as it was when editing began: the last value PlatformApp handed down (a load or a
     save), as opposed to a value this view sent up through onChange. */
  const ownRef = useRef<ProfileData | null>(null);
  const [snapshot, setSnapshot] = useState<ProfileData>(profile);
  useLayoutEffect(() => {
    if (profile !== ownRef.current) setSnapshot(profile);
  }, [profile]);
  const dirty = !sameProfile(profile, snapshot);

  const change = useCallback(
    (next: ProfileData) => {
      ownRef.current = next;
      onChange(next);
    },
    [onChange]
  );
  const set = useCallback((patch: Partial<ProfileData>) => change({ ...profile, ...patch }), [change, profile]);

  const [editing, setEditing] = useState<Editing>(OPEN_AT_START);
  /** Bumped on Save and Cancel so chip inputs drop a half-typed entry. */
  const [epoch, setEpoch] = useState(0);
  const focusRef = useRef<{ key: SectionKey; selector: string } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- active is the parent's prop; each showing of the section starts with the details sections open for editing
    if (active) setEditing(OPEN_AT_START);
  }, [active]);

  useEffect(() => {
    const f = focusRef.current;
    if (!f) return;
    focusRef.current = null;
    document.getElementById(`${uid}-${f.key}`)?.querySelector<HTMLElement>(f.selector)?.focus();
  }, [editing, uid]);

  /** A section only closes when its fields pass the same checks the form runs on Save. */
  const sectionValid = useCallback(
    (k: SectionKey) => {
      const body = document.getElementById(`${uid}-${k}`);
      if (!body) return true;
      const controls = body.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea");
      for (const el of Array.from(controls)) {
        if (!el.checkValidity()) {
          el.reportValidity();
          return false;
        }
      }
      return true;
    },
    [uid]
  );

  const toggle = useCallback(
    (keys: SectionKey[]) => {
      const open = keys.some((k) => editing[k]);
      if (open && !keys.every(sectionValid)) return;
      setEditing((e) => {
        const n = { ...e };
        for (const k of keys) n[k] = !open;
        return n;
      });
    },
    [editing, sectionValid]
  );

  const openAndFocus = useCallback(
    (k: SectionKey, selector = "input, select, textarea") => {
      if (editing[k]) {
        document.getElementById(`${uid}-${k}`)?.querySelector<HTMLElement>(selector)?.focus();
        return;
      }
      focusRef.current = { key: k, selector };
      setEditing((e) => ({ ...e, [k]: true }));
    },
    [editing, uid]
  );

  const cancel = useCallback(() => {
    if (saving) return;
    if (dirty) {
      change(snapshot);
      onToast("Changes discarded");
    }
    setEditing(OPEN_AT_START);
    setEpoch((n) => n + 1);
  }, [saving, dirty, change, snapshot, onToast]);

  const submit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (saving) return;
      setEditing(OPEN_AT_START);
      setEpoch((n) => n + 1);
      onSave(e);
    },
    [saving, onSave]
  );

  /* Doctor credential checks: a marketplace route, asked once. */
  const [creds, setCreds] = useState<Verification[]>([]);
  const [credLoaded, setCredLoaded] = useState(false);
  useEffect(() => {
    if (!active || role !== "doctor" || credLoaded) return;
    if (!MARKETPLACE_ENABLED) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- with the marketplace parked there is nothing to ask; otherwise this effect fetches the checks once
      setCredLoaded(true);
      return;
    }
    let cancelled = false;
    void platformApi<{ verifications?: Verification[] }>("/doctors/verification-status")
      .then((d) => {
        if (!cancelled) setCreds(d.verifications ?? []);
      })
      .catch(() => {
        /* ignore, as before: the card says nothing is verified yet */
      })
      .finally(() => {
        if (!cancelled) setCredLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [active, role, credLoaded]);

  const isDoctor = role === "doctor";
  const fullName = profile.name || user.name || (isDoctor ? "Doctor" : "Patient");
  const initials = isDoctor ? personInitials(fullName, user.initials) : personInitials(fullName);
  const conditions = Array.isArray(profile.conditions) ? profile.conditions : [];
  const allergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  const goals = (profile.goals ?? "")
    .split("\n")
    .map((g) => g.trim())
    .filter(Boolean);
  const verified = creds.some((v) => v.status === "VERIFIED");
  const statsLine = !MARKETPLACE_ENABLED
    ? null
    : isDoctor
      ? `${stats.consultations ?? "—"} consultations · ${profile.experience ?? "—"} yrs exp. · ${
          profile.fee != null ? rupees(profile.fee) : "—"
        } fee`
      : `${plural(stats.consultations ?? 0, "consultation")} · ${plural(stats.posts ?? 0, "post")} · ${plural(
          stats.tipsGivenCount ?? 0,
          "tip"
        )} sent`;
  const meta = (
    isDoctor
      ? ["Doctor", profile.specialty, profile.hospital]
      : [
          "Patient",
          profile.city,
          profile.age != null ? `${profile.age} years` : null,
          profile.bloodGroup ? `Blood group ${profile.bloodGroup}` : null,
        ]
  ).filter((x): x is string => Boolean(x && String(x).trim()));
  const metaShort = (
    isDoctor ? ["Doctor", profile.specialty] : ["Patient", profile.city, profile.age != null ? String(profile.age) : null]
  )
    .filter((x): x is string => Boolean(x && String(x).trim()))
    .join(" · ");

  return {
    role,
    isDoctor,
    p: profile,
    user,
    stats,
    saving,
    dirty,
    uid,
    epoch,
    marketplace: MARKETPLACE_ENABLED,
    fullName,
    initials,
    photo: isDoctor ? profile.avatarUrl ?? null : null,
    conditions,
    allergies,
    goals,
    bmi: bmiOf(profile),
    sleep: sleepParts(profile.sleepHours),
    dobText: formatDob(profile.dob),
    meta,
    metaShort,
    statsLine,
    creds: { loaded: credLoaded, list: creds, verified },
    editing,
    set,
    isOpen: (k: SectionKey) => Boolean(editing[k]),
    toggle,
    openAndFocus,
    cancel,
    submit,
  };
}

type M = ReturnType<typeof useProfileModel>;

export function ProfileView(props: ProfileViewProps) {
  const { theme } = usePtTheme();
  const m = useProfileModel(props);
  return (
    <PtView active={props.active} label="Edit profile" className={`pt-profile pt-profile--${theme}`}>
      {theme === "harbor" ? <HarborProfile m={m} /> : theme === "sage" ? <SageProfile m={m} /> : <NordicProfile m={m} />}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

const fid = (m: M, k: string) => `${m.uid}-f-${k}`;
const hid = (m: M, k: string) => `${m.uid}-h-${k}`;
const bid = (m: M, k: SectionKey) => `${m.uid}-${k}`;

function FieldShell({ id, label, wide, srLabel, children }: { id: string; label: string; wide?: boolean; srLabel?: boolean; children: ReactNode }) {
  return (
    <div className={`pf-field${wide ? " pf-field--wide" : ""}`}>
      <label htmlFor={id} className={srLabel ? "pt-sr" : undefined}>
        {label}
      </label>
      {children}
    </div>
  );
}

function TextIn({
  m,
  k,
  label,
  wide,
  type = "text",
  placeholder,
  autoComplete,
  value,
}: {
  m: M;
  k: StrKey;
  label: string;
  wide?: boolean;
  type?: "text" | "tel" | "date";
  placeholder?: string;
  autoComplete?: string;
  value?: string;
}) {
  const id = fid(m, k);
  const current = (m.p[k] as string | null | undefined) ?? "";
  return (
    <FieldShell id={id} label={label} wide={wide}>
      <input
        id={id}
        className="pf-control"
        type={type}
        value={value ?? current}
        placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(e) => m.set({ [k]: e.target.value } as Partial<ProfileData>)}
      />
    </FieldShell>
  );
}

function NumIn({
  m,
  k,
  label,
  min,
  max,
  step,
  float,
  emptyUndefined,
  wide,
}: {
  m: M;
  k: NumKey;
  label: string;
  min?: number;
  max?: number;
  step?: string;
  float?: boolean;
  /** Doctor fields send nothing when cleared (the server keeps the old value), as before. */
  emptyUndefined?: boolean;
  wide?: boolean;
}) {
  const id = fid(m, k);
  const v = m.p[k] as number | null | undefined;
  return (
    <FieldShell id={id} label={label} wide={wide}>
      <input
        id={id}
        className="pf-control"
        type="number"
        inputMode={float ? "decimal" : "numeric"}
        min={min}
        max={max}
        step={step}
        value={v ?? ""}
        onChange={(e) => {
          const raw = e.target.value;
          const next = raw ? (float ? parseFloat(raw) : parseInt(raw, 10)) : emptyUndefined ? undefined : null;
          m.set({ [k]: next } as Partial<ProfileData>);
        }}
      />
    </FieldShell>
  );
}

function SelectIn({ m, k, label, options, wide }: { m: M; k: StrKey; label: string; options: readonly string[]; wide?: boolean }) {
  const id = fid(m, k);
  const v = (m.p[k] as string | null | undefined) ?? "";
  return (
    <FieldShell id={id} label={label} wide={wide}>
      <select id={id} className="pf-control pf-select" value={v} onChange={(e) => m.set({ [k]: e.target.value } as Partial<ProfileData>)}>
        <option value="">Select…</option>
        {v && !options.includes(v) ? <option value={v}>{v}</option> : null}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

function AreaIn({
  m,
  k,
  label,
  rows = 3,
  placeholder,
  wide,
  srLabel,
}: {
  m: M;
  k: StrKey;
  label: string;
  rows?: number;
  placeholder?: string;
  wide?: boolean;
  srLabel?: boolean;
}) {
  const id = fid(m, k);
  return (
    <FieldShell id={id} label={label} wide={wide} srLabel={srLabel}>
      <textarea
        id={id}
        className="pf-control"
        rows={rows}
        placeholder={placeholder}
        value={(m.p[k] as string | null | undefined) ?? ""}
        onChange={(e) => m.set({ [k]: e.target.value } as Partial<ProfileData>)}
      />
    </FieldShell>
  );
}

function ReadOnly({ label, value, wide }: { label: string; value?: string | null; wide?: boolean }) {
  return (
    <div className={`pf-field pf-ro${wide ? " pf-field--wide" : ""}`}>
      <span className="pf-ro__label">{label}</span>
      <span className="pf-ro__value">{value || "—"}</span>
    </div>
  );
}

/** Chips with add and remove: Enter or comma adds, Backspace on an empty box removes the last one. */
function ChipField({
  id,
  label,
  addLabel,
  chips,
  onChange,
  placeholder,
  emptyLabel,
  alert,
  srLabel,
}: {
  id: string;
  label: string;
  addLabel: string;
  chips: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  emptyLabel: string;
  alert?: boolean;
  srLabel?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const add = (raw: string) => {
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
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && chips.length) {
      onChange(chips.slice(0, -1));
    }
  };
  return (
    <div className={`pf-chips${alert ? " pf-chips--alert" : ""}`}>
      <p className={srLabel ? "pt-sr" : "pf-chips__label"} id={`${id}-label`}>
        {label}
      </p>
      {chips.length ? (
        <ul className="pf-chips__list" aria-labelledby={`${id}-label`}>
          {chips.map((c) => (
            <li key={c} className="pf-chip">
              <span>{c}</span>
              <button
                type="button"
                className="pf-chip__x"
                aria-label={`Remove ${c}`}
                onClick={() => {
                  onChange(chips.filter((x) => x !== c));
                  inputRef.current?.focus();
                }}
              >
                <PtIcon name="x" size={14} strokeWidth={2.2} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pf-chips__empty">{emptyLabel}</p>
      )}
      <div className="pf-chips__add">
        <label className="pt-sr" htmlFor={id}>
          {addLabel}
        </label>
        <input
          ref={inputRef}
          id={id}
          className="pf-control"
          value={draft}
          autoComplete="off"
          placeholder={chips.length ? "Add…" : placeholder}
          aria-describedby={`${id}-hint`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => {
            if (draft.trim()) add(draft);
          }}
        />
        <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm pf-chips__btn" onClick={() => add(draft)}>
          Add
        </button>
      </div>
      <p className="pf-field__hint" id={`${id}-hint`}>
        Press Enter or comma to add
      </p>
    </div>
  );
}

function AllergiesField({ m, srLabel }: { m: M; srLabel?: boolean }) {
  return (
    <ChipField
      key={m.epoch}
      id={`${m.uid}-c-allergies`}
      label="Allergies"
      addLabel="Add an allergy"
      chips={m.allergies}
      onChange={(next) => m.set({ allergies: next })}
      placeholder="e.g. Penicillin"
      emptyLabel="No allergies on file"
      alert
      srLabel={srLabel}
    />
  );
}

function ConditionsField({ m }: { m: M }) {
  return (
    <ChipField
      key={m.epoch}
      id={`${m.uid}-c-conditions`}
      label="Known conditions"
      addLabel="Add a condition"
      chips={m.conditions}
      onChange={(next) => m.set({ conditions: next })}
      placeholder="e.g. Type 2 Diabetes"
      emptyLabel="No conditions on file"
    />
  );
}

function EditToggle({ m, keys, what, className, icon }: { m: M; keys: SectionKey[]; what: string; className: string; icon?: boolean }) {
  const open = keys.some((k) => m.editing[k]);
  return (
    <button type="button" className={className} aria-expanded={open} aria-controls={bid(m, keys[0]!)} onClick={() => m.toggle(keys)}>
      {icon ? <PtIcon name={open ? "check" : "pencil"} size={14} strokeWidth={open ? 2.4 : 1.8} /> : null}
      {open ? "Done" : "Edit"}
      <span className="pt-sr">{open ? ` editing ${what}` : ` ${what}`}</span>
    </button>
  );
}

function SaveActions({ m, className, small }: { m: M; className: string; small?: boolean }) {
  const sz = small ? " pt-btn--sm" : "";
  return (
    <div className={className}>
      <span className="pf-dirty" role="status">
        {m.dirty && !m.saving ? "Unsaved changes" : ""}
      </span>
      <button type="button" className={`pt-btn pt-btn--ghost${sz}`} onClick={m.cancel} aria-disabled={m.saving || undefined}>
        Cancel
      </button>
      <button type="submit" className={`pt-btn pt-btn--primary${sz}`} aria-disabled={m.saving || undefined}>
        {m.saving ? "Saving…" : "Save changes"}
      </button>
    </div>
  );
}

function KV({ rows, className }: { rows: [string, ReactNode][]; className: string }) {
  return (
    <dl className={className}>
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function healthLifeRows(m: M): [string, ReactNode][] {
  const p = m.p;
  return [
    ["Conditions", m.conditions.length ? m.conditions.join(", ") : "None on file"],
    ["Medications", p.medications?.trim() ? p.medications : "None on file"],
    ["Diet", dash(p.diet)],
    ["Exercise", dash(p.exercise)],
    ["Water", dash(p.waterIntake)],
    ["Smoking", dash(p.smoking)],
    ["Alcohol", dash(p.alcohol)],
  ];
}

function doctorRows(m: M): [string, ReactNode][] {
  const p = m.p;
  return [
    ["Specialisation", dash(p.specialty)],
    ["Registration no.", dash(p.regNo)],
    ["Experience", p.experience != null ? `${p.experience} years` : "—"],
    ["Hospital", dash(p.hospital)],
    ["Consultation fee", p.fee != null ? `${rupees(p.fee)} / session` : "—"],
    ["Languages", dash(p.languages)],
  ];
}

/** Habit shortcuts as toggle buttons (Deep Harbor, Sage Journal). */
function HabitToggles({ m, labelledBy }: { m: M; labelledBy: string }) {
  return (
    <div className="pf-habits" role="group" aria-labelledby={labelledBy}>
      {LIFESTYLE_CHECKS.map((c) => {
        const on = c.get(m.p);
        return (
          <button key={c.id} type="button" className="pf-habit" aria-pressed={on} onClick={() => m.set(c.set(m.p, !on))}>
            <PtIcon name={on ? "check" : "plus"} size={14} strokeWidth={2.4} />
            {c.label}
          </button>
        );
      })}
    </div>
  );
}

function Credentials({ m }: { m: M }) {
  const { loaded, list } = m.creds;
  return (
    <div className="pf-creds">
      {!loaded ? (
        <p className="pf-none">Loading…</p>
      ) : list.length ? (
        <ul className="pf-creds__list">
          {list.map((c) => {
            const s = credStatus(c.status);
            const when = credDate(c.createdAt);
            return (
              <li key={c.id}>
                <div>
                  <strong>{c.provider === "digilocker" ? "DigiLocker degree" : c.provider}</strong>
                  {when ? <span>Added {when}</span> : null}
                </div>
                <Tag tone={s.tone}>{s.label}</Tag>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pf-none">No credentials verified yet.</p>
      )}
      <p className="pf-soon" role="status">
        <PtIcon name="lock" size={14} />
        DigiLocker part is coming soon
      </p>
    </div>
  );
}

function DegreeTag({ m }: { m: M }) {
  if (!m.marketplace || !m.creds.loaded) return null;
  return <Tag tone={m.creds.verified ? "ok" : "warn"}>{m.creds.verified ? "Degree verified" : "Degree pending"}</Tag>;
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicProfile({ m }: { m: M }) {
  return (
    <form className="ptn-wrap npf" onSubmit={m.submit} aria-labelledby={hid(m, "name")}>
      <header className="npf-head">
        <div className="npf-id">
          <Avatar name={m.fullName} initials={m.initials} photo={m.photo} size="xl" />
          <div className="npf-id__text">
            <p className="pt-kicker">
              Settings · <b>Edit profile</b>
            </p>
            <h1 className="npf-name" id={hid(m, "name")}>
              {m.fullName}
            </h1>
            <ul className="npf-meta">
              {m.meta.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
            {!m.isDoctor && m.statsLine ? <p className="npf-stats">{m.statsLine}</p> : null}
            {m.isDoctor && m.marketplace && m.creds.loaded ? (
              <p className="npf-stats">
                <DegreeTag m={m} />
              </p>
            ) : null}
          </div>
        </div>
        <SaveActions m={m} className="npf-actions" />
      </header>
      {m.isDoctor ? <NordicDoctor m={m} /> : <NordicPatient m={m} />}
    </form>
  );
}

function BigNum({ value, unit, label, note, ok, text }: { value?: ReactNode; unit?: string; label: string; note?: string; ok?: boolean; text?: boolean }) {
  const has = value != null && value !== "";
  return (
    <div className="npf-num" role="listitem">
      <strong className={`pt-num${text ? " npf-num__text" : ""}`}>
        {has ? value : "—"}
        {has && unit ? <small>{unit}</small> : null}
      </strong>
      <span>{label}</span>
      {note ? <em className={ok ? "is-ok" : undefined}>{note}</em> : null}
    </div>
  );
}

function NordicPatient({ m }: { m: M }) {
  const p = m.p;
  const healthOpen = m.isOpen("health") || m.isOpen("lifestyle");
  const goalsOpen = m.isOpen("goals");
  const allergiesOpen = m.isOpen("allergies");
  const notesOpen = m.isOpen("notes");
  return (
    <>
      <div className="npf-nums npf-nums--4" role="list" aria-label="Body and sleep">
        <BigNum value={p.heightCm} unit="cm" label="Height" />
        <BigNum value={p.weightKg} unit="kg" label="Weight" />
        <BigNum
          value={m.bmi?.value}
          label="BMI, from height and weight"
          note={m.bmi ? m.bmi.note : "Add height and weight"}
          ok={m.bmi?.inRange}
        />
        <BigNum
          value={m.sleep.num ?? (m.sleep.text || null)}
          unit={m.sleep.num ? "h" : undefined}
          text={!m.sleep.num && Boolean(m.sleep.text)}
          label={`Sleep a night${p.energyLevel ? ` · energy ${p.energyLevel.toLowerCase()}` : ""}`}
        />
      </div>

      <div className="npf-cols">
        <section className="npf-col" aria-labelledby={hid(m, "personal")}>
          <div className="npf-col__head">
            <h2 id={hid(m, "personal")}>Personal</h2>
            <Tag tone="warn">Editing</Tag>
          </div>
          <div className="npf-form" id={bid(m, "personal")}>
            <TextIn m={m} k="name" label="Full name" wide autoComplete="name" />
            <NumIn m={m} k="age" label="Age" min={1} max={120} />
            <TextIn m={m} k="dob" type="date" label="Date of birth" autoComplete="bday" />
            <SelectIn m={m} k="gender" label="Gender" options={GENDERS} />
            <SelectIn m={m} k="maritalStatus" label="Marital status" options={MARITAL_STATUSES} />
            <TextIn m={m} k="phone" type="tel" label="Phone" placeholder="+91 98765 43210" wide autoComplete="tel" />
            <TextIn m={m} k="city" label="City" placeholder="Bengaluru, Karnataka" wide autoComplete="address-level2" />
            <TextIn m={m} k="occupation" label="Occupation" placeholder="Product Manager" wide />
            <SelectIn m={m} k="bloodGroup" label="Blood group" options={BLOOD_GROUPS} />
            <TextIn m={m} k="languages" label="Languages" placeholder="English, Hindi" />
            <AreaIn m={m} k="about" label="About" rows={2} wide />
            <ReadOnly label="Email" value={m.user.email} wide />
          </div>
        </section>

        <section className="npf-col" aria-labelledby={hid(m, "health")}>
          <div className="npf-col__head">
            <h2 id={hid(m, "health")}>Health &amp; lifestyle</h2>
            <EditToggle m={m} keys={["health", "lifestyle"]} what="health and lifestyle" className="npf-edit" />
          </div>
          <div className="npf-col__body" id={bid(m, "health")}>
            {healthOpen ? (
              <div className="npf-form">
                <NumIn m={m} k="heightCm" label="Height (cm)" min={50} max={250} />
                <NumIn m={m} k="weightKg" label="Weight (kg)" min={2} max={400} step="0.1" float />
                <TextIn m={m} k="sleepHours" label="Sleep" placeholder="7–8 hours" />
                <SelectIn m={m} k="energyLevel" label="Energy levels" options={ENERGY_LEVELS} />
                <ConditionsField m={m} />
                <AreaIn m={m} k="medications" label="Current medications" rows={2} wide />
                <TextIn m={m} k="diet" label="Diet" placeholder="Vegetarian" />
                <TextIn m={m} k="exercise" label="Exercise" placeholder="Yoga, Walking" />
                <TextIn m={m} k="waterIntake" label="Water intake" placeholder="2–3 Liters / Day" wide />
                <SelectIn m={m} k="smoking" label="Smoking" options={SMOKING_OPTIONS} />
                <SelectIn m={m} k="alcohol" label="Alcohol" options={ALCOHOL_OPTIONS} />
              </div>
            ) : (
              <>
                <KV className="npf-kv" rows={healthLifeRows(m)} />
                <ul className="npf-habits" aria-label="Habits">
                  {LIFESTYLE_CHECKS.map((c) => {
                    const on = c.get(p);
                    return (
                      <li key={c.id}>
                        <label className={`npf-habit${on ? " is-on" : ""}`}>
                          <input type="checkbox" className="pf-check" checked={on} onChange={(e) => m.set(c.set(p, e.target.checked))} />
                          <PtIcon name={on ? "check" : "minus"} size={16} strokeWidth={on ? 2.4 : 2} />
                          <span>{c.label}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </section>

        <div className="npf-col npf-col--side">
          <section className="npf-sub" aria-labelledby={hid(m, "goals")}>
            <div className="npf-col__head">
              <h2 id={hid(m, "goals")}>Goals</h2>
              <EditToggle m={m} keys={["goals"]} what="goals" className="npf-edit" />
            </div>
            <div id={bid(m, "goals")}>
              {goalsOpen ? (
                <AreaIn m={m} k="goals" label="One goal per line" rows={4} placeholder={GOAL_PLACEHOLDER} />
              ) : m.goals.length ? (
                <ol className="npf-goals">
                  {m.goals.map((g, i) => (
                    <li key={`${g}-${i}`}>{g}</li>
                  ))}
                </ol>
              ) : (
                <p className="pf-none">No goals yet. Add one goal per line.</p>
              )}
            </div>
          </section>

          <section className="npf-sub" aria-labelledby={hid(m, "allergies")}>
            <div className="npf-col__head">
              <h2 id={hid(m, "allergies")}>Allergies</h2>
              <EditToggle m={m} keys={["allergies"]} what="allergies" className="npf-edit" />
            </div>
            <div id={bid(m, "allergies")}>
              {allergiesOpen ? (
                <AllergiesField m={m} srLabel />
              ) : m.allergies.length ? (
                <ul className="npf-allergies">
                  {m.allergies.map((a) => (
                    <li key={a}>
                      <Tag tone="warn">{a}</Tag>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pf-none">No allergies on file</p>
              )}
            </div>
          </section>

          <section className="npf-sub" aria-labelledby={hid(m, "notes")}>
            <div className="npf-col__head">
              <h2 id={hid(m, "notes")}>Note for your care team</h2>
              <EditToggle m={m} keys={["notes"]} what="note for your care team" className="npf-edit" />
            </div>
            <div id={bid(m, "notes")}>
              {notesOpen ? (
                <AreaIn m={m} k="notes" label="Note for your care team" srLabel rows={3} placeholder={NOTES_PLACEHOLDER} />
              ) : p.notes?.trim() ? (
                <p className="npf-quote">“{p.notes}”</p>
              ) : (
                <p className="pf-none">{NOTES_EMPTY}</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

function NordicDoctor({ m }: { m: M }) {
  const p = m.p;
  const aboutOpen = m.isOpen("about");
  return (
    <>
      <div className={`npf-nums npf-nums--${m.marketplace ? 3 : 2}`} role="list" aria-label="Practice">
        <BigNum value={p.experience} unit="yrs" label="Experience" />
        <BigNum value={p.fee != null ? rupees(p.fee) : null} label="Consultation fee, per session" />
        {m.marketplace ? <BigNum value={m.stats.consultations} label="Consultations" /> : null}
      </div>

      <div className={`npf-cols${m.marketplace ? "" : " npf-cols--2"}`}>
        <section className="npf-col" aria-labelledby={hid(m, "professional")}>
          <div className="npf-col__head">
            <h2 id={hid(m, "professional")}>Professional</h2>
            <Tag tone="warn">Editing</Tag>
          </div>
          <div className="npf-form" id={bid(m, "professional")}>
            <TextIn m={m} k="name" label="Full name" wide autoComplete="name" value={p.name ?? m.user.name ?? ""} />
            <TextIn m={m} k="specialty" label="Specialisation" placeholder="General Physician" wide />
            <TextIn m={m} k="regNo" label="Registration no." wide />
            <TextIn m={m} k="hospital" label="Hospital" wide autoComplete="organization" />
            <NumIn m={m} k="experience" label="Experience (years)" min={0} emptyUndefined />
            <NumIn m={m} k="fee" label="Consultation fee (₹)" min={0} emptyUndefined />
            <TextIn m={m} k="languages" label="Languages" placeholder="English, Hindi" wide />
            <ReadOnly label="Email" value={m.user.email} wide />
          </div>
        </section>

        <section className="npf-col" aria-labelledby={hid(m, "about")}>
          <div className="npf-col__head">
            <h2 id={hid(m, "about")}>About you</h2>
            <EditToggle m={m} keys={["about"]} what="your bio" className="npf-edit" />
          </div>
          <div id={bid(m, "about")}>
            {aboutOpen ? (
              <AreaIn m={m} k="bio" label="Bio" rows={6} />
            ) : p.bio?.trim() ? (
              <p className="npf-quote">{p.bio}</p>
            ) : (
              <p className="pf-none">No bio yet. Add a few lines about your practice.</p>
            )}
          </div>
        </section>

        {m.marketplace ? (
          <div className="npf-col npf-col--side">
            <section className="npf-sub" aria-labelledby={hid(m, "creds")}>
              <div className="npf-col__head">
                <h2 id={hid(m, "creds")}>Verified credentials</h2>
              </div>
              <Credentials m={m} />
            </section>
          </div>
        ) : null}
      </div>
    </>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborProfile({ m }: { m: M }) {
  return (
    <form className="pth-split hpf" onSubmit={m.submit} aria-labelledby={hid(m, "title")}>
      <h1 className="pt-sr" id={hid(m, "title")}>
        Edit profile
      </h1>
      <section className="pth-list hpf-list" aria-labelledby={hid(m, "me")}>
        <div className="pth-list__head">
          <p className="hpf-kicker">Settings · Profile</p>
          <div className="hpf-person">
            <Avatar name={m.fullName} initials={m.initials} photo={m.photo} size="lg" tone="accent" />
            <div>
              <strong id={hid(m, "me")}>{m.fullName}</strong>
              <span>{m.metaShort}</span>
            </div>
          </div>
          {m.user.email ? (
            <p className="hpf-line">
              <PtIcon name="mail" size={14} />
              <span>{m.user.email}</span>
            </p>
          ) : null}
          {m.statsLine ? <p className="hpf-line">{m.statsLine}</p> : null}
        </div>
        <div className="pth-group hpf-group">
          <h2>{m.isDoctor ? "Practice snapshot" : "Health snapshot"}</h2>
          {m.isDoctor ? <HarborPractice m={m} /> : <HarborVitals m={m} />}
        </div>
      </section>

      <div className="pth-detail">
        <PtBar crumbs={["Settings", "Edit profile"]} actions={<SaveActions m={m} className="hpf-actions" small />} />
        <div className="pth-body">{m.isDoctor ? <HarborDoctorCards m={m} /> : <HarborPatientCards m={m} />}</div>
      </div>
    </form>
  );
}

function Vital({ label, value, unit, sub, wide }: { label: string; value?: ReactNode; unit?: string; sub?: string; wide?: boolean }) {
  const has = value != null && value !== "";
  return (
    <div className={`hpf-vital${wide ? " hpf-vital--wide" : ""}`}>
      <span>{label}</span>
      <strong className="pt-num">
        {has ? value : "—"}
        {has && unit ? <small>{unit}</small> : null}
      </strong>
      {sub ? <p>{sub}</p> : null}
    </div>
  );
}

/** Where the BMI sits on a 15–35 scale, with the 18.5–24.9 band marked. */
function BmiGauge({ bmi }: { bmi: Bmi }) {
  const x = Math.min(100, Math.max(0, ((bmi.n - 15) / 20) * 100));
  const label = `BMI ${bmi.value}, ${bmi.inRange ? "within 18.5 to 24.9" : bmi.label.toLowerCase()}`;
  return (
    <svg className="hpf-gauge" width="100%" height="36" role="img" aria-label={label}>
      <rect className="hpf-gauge__track" x="0" y="6" width="100%" height="8" rx="4" />
      <rect className="hpf-gauge__band" x="17.5%" y="6" width="32%" height="8" rx="4" />
      <circle className="hpf-gauge__dot" cx={`${x}%`} cy="10" r="8" />
      <text className="hpf-gauge__tick" x="17.5%" y="32" textAnchor="middle">
        18.5
      </text>
      <text className="hpf-gauge__tick" x="49.5%" y="32" textAnchor="middle">
        24.9
      </text>
    </svg>
  );
}

function HarborVitals({ m }: { m: M }) {
  const p = m.p;
  return (
    <div className="hpf-vitals">
      <Vital label="Height" value={p.heightCm} unit="cm" />
      <Vital label="Weight" value={p.weightKg} unit="kg" />
      <div className="hpf-vital hpf-vital--wide">
        <span>Body mass index</span>
        <strong className="pt-num">{m.bmi ? m.bmi.value : "—"}</strong>
        {m.bmi ? <BmiGauge bmi={m.bmi} /> : null}
        <p>{m.bmi ? `${m.bmi.note} · worked out from height and weight` : "Worked out from height and weight once both are added"}</p>
      </div>
      <Vital
        label="Sleep"
        value={m.sleep.num ?? (m.sleep.text || null)}
        unit={m.sleep.num ? "h" : undefined}
        sub={p.energyLevel ? `Energy ${p.energyLevel.toLowerCase()}` : undefined}
      />
      <Vital label="Blood group" value={p.bloodGroup} />
      <div className={`hpf-vital hpf-vital--wide${m.allergies.length ? " hpf-vital--alert" : ""}`}>
        <span>{m.allergies.length === 1 ? "Allergy" : "Allergies"}</span>
        {m.allergies.length ? (
          <strong>
            <PtIcon name="alert" size={18} strokeWidth={2} />
            <span>{m.allergies.join(", ")}</span>
          </strong>
        ) : (
          <strong className="hpf-vital__none">None on file</strong>
        )}
      </div>
    </div>
  );
}

function HarborPractice({ m }: { m: M }) {
  const p = m.p;
  return (
    <div className="hpf-vitals">
      <Vital label="Experience" value={p.experience} unit="yrs" />
      <Vital label="Consultation fee" value={p.fee != null ? rupees(p.fee) : null} sub="Per session" />
      {m.marketplace ? <Vital label="Consultations" value={m.stats.consultations} /> : null}
      {m.marketplace ? (
        <div className={`hpf-vital${m.creds.loaded ? (m.creds.verified ? " hpf-vital--ok" : " hpf-vital--alert") : ""}`}>
          <span>Degree check</span>
          <strong>{!m.creds.loaded ? "Checking…" : m.creds.verified ? "Verified" : "Pending"}</strong>
        </div>
      ) : null}
    </div>
  );
}

function HarborPatientCards({ m }: { m: M }) {
  const healthOpen = m.isOpen("health") || m.isOpen("lifestyle");
  const goalsOpen = m.isOpen("goals");
  return (
    <>
      <section className="pt-card hpf-card" aria-labelledby={hid(m, "personal")}>
        <div className="pt-card__head">
          <h2 className="pt-card__title" id={hid(m, "personal")}>
            Personal details
          </h2>
          <Tag tone="ok">Editing</Tag>
        </div>
        <div className="hpf-form" id={bid(m, "personal")}>
          <TextIn m={m} k="name" label="Full name" autoComplete="name" />
          <TextIn m={m} k="phone" type="tel" label="Phone" placeholder="+91 98765 43210" autoComplete="tel" />
          <NumIn m={m} k="age" label="Age" min={1} max={120} />
          <TextIn m={m} k="dob" type="date" label="Date of birth" autoComplete="bday" />
          <SelectIn m={m} k="gender" label="Gender" options={GENDERS} />
          <SelectIn m={m} k="maritalStatus" label="Marital status" options={MARITAL_STATUSES} />
          <TextIn m={m} k="city" label="City" placeholder="Bengaluru, Karnataka" autoComplete="address-level2" />
          <TextIn m={m} k="occupation" label="Occupation" placeholder="Product Manager" />
          <TextIn m={m} k="languages" label="Languages" placeholder="English, Hindi" />
          <SelectIn m={m} k="bloodGroup" label="Blood group" options={BLOOD_GROUPS} />
          <AreaIn m={m} k="about" label="About" rows={2} wide />
        </div>
      </section>

      <section className="pt-card hpf-card hpf-card--alert" aria-labelledby={hid(m, "allergies")}>
        <div className="pt-card__head">
          <span className="pth-ico pth-ico--warn" aria-hidden>
            <PtIcon name="alert" size={17} />
          </span>
          <h2 className="pt-card__title" id={hid(m, "allergies")}>
            Allergies
          </h2>
        </div>
        <div id={bid(m, "allergies")}>
          <AllergiesField m={m} srLabel />
        </div>
      </section>

      <div className="hpf-two">
        <section className="pt-card hpf-card" aria-labelledby={hid(m, "health")}>
          <div className="pt-card__head">
            <h2 className="pt-card__title" id={hid(m, "health")}>
              Health &amp; lifestyle
            </h2>
            <EditToggle m={m} keys={["health", "lifestyle"]} what="health and lifestyle" className="pt-btn pt-btn--ghost pt-btn--sm" />
          </div>
          <div id={bid(m, "health")}>
            {healthOpen ? (
              <div className="hpf-form">
                <NumIn m={m} k="heightCm" label="Height (cm)" min={50} max={250} />
                <NumIn m={m} k="weightKg" label="Weight (kg)" min={2} max={400} step="0.1" float />
                <TextIn m={m} k="sleepHours" label="Sleep" placeholder="7–8 hours" />
                <SelectIn m={m} k="energyLevel" label="Energy levels" options={ENERGY_LEVELS} />
                <ConditionsField m={m} />
                <AreaIn m={m} k="medications" label="Current medications" rows={2} wide />
                <TextIn m={m} k="diet" label="Diet" placeholder="Vegetarian" />
                <TextIn m={m} k="exercise" label="Exercise" placeholder="Yoga, Walking" />
                <TextIn m={m} k="waterIntake" label="Water intake" placeholder="2–3 Liters / Day" wide />
                <SelectIn m={m} k="smoking" label="Smoking" options={SMOKING_OPTIONS} />
                <SelectIn m={m} k="alcohol" label="Alcohol" options={ALCOHOL_OPTIONS} />
              </div>
            ) : (
              <>
                <KV className="hpf-kv" rows={healthLifeRows(m)} />
                <p className="hpf-sublabel" id={hid(m, "habits")}>
                  Habits
                </p>
                <HabitToggles m={m} labelledBy={hid(m, "habits")} />
              </>
            )}
          </div>
        </section>

        <section className="pt-card hpf-card" aria-labelledby={hid(m, "goals")}>
          <div className="pt-card__head">
            <h2 className="pt-card__title" id={hid(m, "goals")}>
              Goals
            </h2>
            {m.goals.length ? (
              <Tag tone="line">
                {m.goals.length}
                <span className="pt-sr"> {m.goals.length === 1 ? "goal" : "goals"}</span>
              </Tag>
            ) : null}
          </div>
          <div id={bid(m, "goals")}>
            {goalsOpen ? (
              <AreaIn m={m} k="goals" label="One goal per line" rows={4} placeholder={GOAL_PLACEHOLDER} />
            ) : m.goals.length ? (
              <ol className="hpf-goals">
                {m.goals.map((g, i) => (
                  <li key={`${g}-${i}`}>{g}</li>
                ))}
              </ol>
            ) : (
              <p className="pf-none">No goals yet.</p>
            )}
          </div>
          <button
            type="button"
            className="pt-btn pt-btn--ghost pt-btn--sm hpf-goalbtn"
            aria-expanded={goalsOpen}
            aria-controls={bid(m, "goals")}
            onClick={() => (goalsOpen ? m.toggle(["goals"]) : m.openAndFocus("goals"))}
          >
            <PtIcon name={goalsOpen ? "check" : "plus"} size={14} strokeWidth={2.2} />
            {goalsOpen ? "Done" : m.goals.length ? "Add or edit goals" : "Add a goal"}
          </button>
          <div className="hpf-note">
            <AreaIn m={m} k="notes" label="Note for your care team" rows={4} placeholder={NOTES_PLACEHOLDER} />
          </div>
        </section>
      </div>
    </>
  );
}

function HarborDoctorCards({ m }: { m: M }) {
  const p = m.p;
  return (
    <>
      <section className="pt-card hpf-card" aria-labelledby={hid(m, "professional")}>
        <div className="pt-card__head">
          <h2 className="pt-card__title" id={hid(m, "professional")}>
            Professional details
          </h2>
          <DegreeTag m={m} />
          <Tag tone="ok">Editing</Tag>
        </div>
        <div className="hpf-form" id={bid(m, "professional")}>
          <TextIn m={m} k="name" label="Full name" wide autoComplete="name" value={p.name ?? m.user.name ?? ""} />
          <TextIn m={m} k="specialty" label="Specialisation" placeholder="General Physician" />
          <TextIn m={m} k="regNo" label="Registration no." />
          <TextIn m={m} k="hospital" label="Hospital" autoComplete="organization" />
          <TextIn m={m} k="languages" label="Languages" placeholder="English, Hindi" />
          <NumIn m={m} k="experience" label="Experience (years)" min={0} emptyUndefined />
          <NumIn m={m} k="fee" label="Consultation fee (₹)" min={0} emptyUndefined />
        </div>
      </section>

      <section className="pt-card hpf-card" aria-labelledby={hid(m, "about")}>
        <div className="pt-card__head">
          <h2 className="pt-card__title" id={hid(m, "about")}>
            About you
          </h2>
        </div>
        <div id={bid(m, "about")}>
          <AreaIn m={m} k="bio" label="Bio" rows={5} />
        </div>
      </section>

      {m.marketplace ? (
        <section className="pt-card hpf-card" aria-labelledby={hid(m, "creds")}>
          <div className="pt-card__head">
            <span className="pth-ico pth-ico--ok" aria-hidden>
              <PtIcon name="shieldCheck" size={17} />
            </span>
            <h2 className="pt-card__title" id={hid(m, "creds")}>
              Verified credentials
            </h2>
          </div>
          <Credentials m={m} />
        </section>
      ) : null}
    </>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageProfile({ m }: { m: M }) {
  return (
    <form className="spf" onSubmit={m.submit} aria-labelledby={hid(m, "title")}>
      <div className="spf-bar">
        <div className="spf-head">
          <span className="spf-head__ico" aria-hidden>
            <PtIcon name="notebook" size={22} strokeWidth={1.7} />
          </span>
          <div>
            <h1 className="spf-title" id={hid(m, "title")}>
              {m.isDoctor ? "Your professional profile" : "Your health journal"}
            </h1>
            <p className="spf-sub">
              {m.isDoctor ? "Professional details and credential checks." : "Personal details and what your care team should know."}
            </p>
          </div>
        </div>
        <SaveActions m={m} className="spf-actions" />
      </div>
      <div className="spf-journal">{m.isDoctor ? <SageDoctorPages m={m} /> : <SagePatientPages m={m} />}</div>
    </form>
  );
}

function SageSectionHead({
  m,
  k,
  title,
  icon,
  tone,
  toggle = true,
  keys,
  what,
}: {
  m: M;
  k: string;
  title: string;
  icon: "idCard" | "shield" | "notebook" | "heart" | "leaf" | "target" | "stethoscope" | "shieldCheck";
  tone: "sage" | "sky" | "blush" | "butter";
  toggle?: boolean;
  keys?: SectionKey[];
  what?: string;
}) {
  return (
    <div className="spf-section__head">
      <span className={`spf-ico spf-ico--${tone}`} aria-hidden>
        <PtIcon name={icon} size={16} />
      </span>
      <h3 className="spf-section__title" id={hid(m, k)}>
        {title}
      </h3>
      {toggle && keys ? <EditToggle m={m} keys={keys} what={what || title.toLowerCase()} className="spf-edit" icon /> : null}
    </div>
  );
}

function SageId({ m, onEdit, editLabel }: { m: M; onEdit: () => void; editLabel: string }) {
  const p = m.p;
  return (
    <div className="spf-id">
      <div className="spf-id__av">
        <Avatar name={m.fullName} initials={m.initials} photo={m.photo} size="xl" />
        <button type="button" className="spf-id__edit" aria-label={editLabel} onClick={onEdit}>
          <span aria-hidden>
            <PtIcon name="pencil" size={15} />
          </span>
        </button>
      </div>
      <div className="spf-id__text">
        <h2 className="spf-name">{m.fullName}</h2>
        <ul className="spf-meta">
          {m.isDoctor ? (
            <>
              {p.specialty ? (
                <li>
                  <PtIcon name="stethoscope" size={15} />
                  {p.specialty}
                </li>
              ) : null}
              {p.hospital ? (
                <li>
                  <PtIcon name="building" size={15} />
                  {p.hospital}
                </li>
              ) : null}
            </>
          ) : (
            <>
              {p.city ? (
                <li>
                  <PtIcon name="mapPin" size={15} />
                  {p.city}
                </li>
              ) : null}
              {p.age != null ? (
                <li>
                  <PtIcon name="calendar" size={15} />
                  Age {p.age}
                </li>
              ) : null}
              {p.bloodGroup ? (
                <li>
                  <PtIcon name="droplet" size={15} />
                  {p.bloodGroup}
                </li>
              ) : null}
            </>
          )}
          {m.user.email ? (
            <li>
              <PtIcon name="mail" size={15} />
              {m.user.email}
            </li>
          ) : null}
        </ul>
        {!m.isDoctor && p.about?.trim() ? <p className="spf-about">{p.about}</p> : null}
        {m.statsLine ? <p className="spf-stats">{m.statsLine}</p> : null}
        {m.isDoctor && m.marketplace && m.creds.loaded ? (
          <p className="spf-stats">
            <DegreeTag m={m} />
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SagePatientPages({ m }: { m: M }) {
  const p = m.p;
  const personalOpen = m.isOpen("personal");
  const allergiesOpen = m.isOpen("allergies");
  const notesOpen = m.isOpen("notes");
  const healthOpen = m.isOpen("health");
  const lifeOpen = m.isOpen("lifestyle");
  const goalsOpen = m.isOpen("goals");
  return (
    <>
      <div className="spf-page">
        <SageId m={m} onEdit={() => m.openAndFocus("personal")} editLabel="Edit personal details" />

        <section className={`spf-section${personalOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "personal")}>
          <SageSectionHead m={m} k="personal" title="Personal information" icon="idCard" tone="sky" keys={["personal"]} />
          <div id={bid(m, "personal")}>
            {personalOpen ? (
              <div className="spf-form">
                <TextIn m={m} k="name" label="Full name" wide autoComplete="name" />
                <NumIn m={m} k="age" label="Age" min={1} max={120} />
                <TextIn m={m} k="dob" type="date" label="Date of birth" autoComplete="bday" />
                <SelectIn m={m} k="gender" label="Gender" options={GENDERS} />
                <SelectIn m={m} k="maritalStatus" label="Marital status" options={MARITAL_STATUSES} />
                <TextIn m={m} k="occupation" label="Occupation" placeholder="Product Manager" />
                <SelectIn m={m} k="bloodGroup" label="Blood group" options={BLOOD_GROUPS} />
                <TextIn m={m} k="languages" label="Preferred language" placeholder="English, Hindi" />
                <TextIn m={m} k="phone" type="tel" label="Phone" placeholder="+91 98765 43210" autoComplete="tel" />
                <TextIn m={m} k="city" label="City" placeholder="Bengaluru, Karnataka" wide autoComplete="address-level2" />
                <AreaIn m={m} k="about" label="About" rows={2} wide />
              </div>
            ) : (
              <KV
                className="spf-kv"
                rows={[
                  ["Gender", dash(p.gender)],
                  ["Marital status", dash(p.maritalStatus)],
                  ["Occupation", dash(p.occupation)],
                  ["Blood group", dash(p.bloodGroup)],
                  ["Preferred language", dash(p.languages)],
                  ["Phone", p.phone || "Add a phone number"],
                  ["Date of birth", m.dobText || "—"],
                  ["City", p.city || "Add your city"],
                ]}
              />
            )}
          </div>
        </section>

        <section className={`spf-section${allergiesOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "allergies")}>
          <SageSectionHead m={m} k="allergies" title="Allergies" icon="shield" tone="blush" keys={["allergies"]} />
          <div id={bid(m, "allergies")}>
            {allergiesOpen ? (
              <AllergiesField m={m} srLabel />
            ) : (
              <div className="spf-pills">
                {m.allergies.length ? (
                  <ul className="spf-pills__list" aria-label="Allergies on file">
                    {m.allergies.map((a) => (
                      <li key={a} className="spf-pill">
                        {a}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="pf-none">No allergies on file</p>
                )}
                <button type="button" className="spf-add" onClick={() => m.openAndFocus("allergies", "input")}>
                  <PtIcon name="plus" size={14} strokeWidth={2} />
                  Add allergy
                </button>
              </div>
            )}
          </div>
        </section>

        <section className={`spf-section${notesOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "notes")}>
          <SageSectionHead m={m} k="notes" title="Notes for your care team" icon="notebook" tone="sage" keys={["notes"]} what="notes for your care team" />
          <div id={bid(m, "notes")}>
            {notesOpen ? (
              <AreaIn m={m} k="notes" label="Notes for your care team" srLabel rows={3} placeholder={NOTES_PLACEHOLDER} />
            ) : p.notes?.trim() ? (
              <p className="spf-note">{p.notes}</p>
            ) : (
              <p className="pf-none">{NOTES_EMPTY}</p>
            )}
          </div>
        </section>
      </div>

      <div className="spf-page">
        <section className={`spf-section spf-section--first${healthOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "health")}>
          <SageSectionHead m={m} k="health" title="Health overview" icon="heart" tone="blush" keys={["health"]} />
          <div id={bid(m, "health")}>
            {healthOpen ? (
              <div className="spf-form">
                <NumIn m={m} k="heightCm" label="Height (cm)" min={50} max={250} />
                <NumIn m={m} k="weightKg" label="Weight (kg)" min={2} max={400} step="0.1" float />
                <TextIn m={m} k="sleepHours" label="Sleep" placeholder="7–8 hours" />
                <SelectIn m={m} k="energyLevel" label="Energy levels" options={ENERGY_LEVELS} />
                <ConditionsField m={m} />
                <AreaIn m={m} k="medications" label="Current medications" rows={2} wide />
              </div>
            ) : (
              <div className="spf-stack">
                <div className="spf-tiles" role="list" aria-label="Body measures">
                  <div className="spf-tile" role="listitem">
                    <span>Height</span>
                    <strong>
                      {p.heightCm ?? "—"}
                      {p.heightCm ? <small>cm</small> : null}
                    </strong>
                  </div>
                  <div className="spf-tile" role="listitem">
                    <span>Weight</span>
                    <strong>
                      {p.weightKg ?? "—"}
                      {p.weightKg ? <small>kg</small> : null}
                    </strong>
                  </div>
                  <div className="spf-tile" role="listitem">
                    <span>BMI</span>
                    <strong>{m.bmi ? m.bmi.value : "—"}</strong>
                    <em className={m.bmi?.inRange ? "is-ok" : undefined}>{m.bmi ? m.bmi.note : "Add height & weight"}</em>
                  </div>
                </div>
                <p className="spf-caption">BMI is worked out from your height and weight.</p>
                <KV
                  className="spf-kv"
                  rows={[
                    ["Sleep", dash(p.sleepHours)],
                    ["Energy", dash(p.energyLevel)],
                    ["Conditions", m.conditions.length ? m.conditions.join(", ") : "None on file"],
                    ["Medications", p.medications?.trim() ? p.medications : "None on file"],
                  ]}
                />
              </div>
            )}
          </div>
        </section>

        <section className={`spf-section${lifeOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "lifestyle")}>
          <SageSectionHead m={m} k="lifestyle" title="Lifestyle" icon="leaf" tone="sage" keys={["lifestyle"]} />
          <div id={bid(m, "lifestyle")}>
            {lifeOpen ? (
              <div className="spf-form">
                <TextIn m={m} k="diet" label="Diet" placeholder="Vegetarian" />
                <TextIn m={m} k="exercise" label="Exercise" placeholder="Yoga, Walking" />
                <TextIn m={m} k="waterIntake" label="Water intake" placeholder="2–3 Liters / Day" wide />
                <SelectIn m={m} k="smoking" label="Smoking" options={SMOKING_OPTIONS} />
                <SelectIn m={m} k="alcohol" label="Alcohol" options={ALCOHOL_OPTIONS} />
              </div>
            ) : (
              <div className="spf-stack">
                <HabitToggles m={m} labelledBy={hid(m, "lifestyle")} />
                <KV
                  className="spf-kv"
                  rows={[
                    ["Diet", dash(p.diet)],
                    ["Exercise", dash(p.exercise)],
                    ["Water", dash(p.waterIntake)],
                    ["Smoking", dash(p.smoking)],
                    ["Alcohol", dash(p.alcohol)],
                  ]}
                />
              </div>
            )}
          </div>
        </section>

        <section className={`spf-section spf-section--goals${goalsOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "goals")}>
          <SageSectionHead m={m} k="goals" title="Goals" icon="target" tone="butter" keys={["goals"]} />
          <div id={bid(m, "goals")}>
            {goalsOpen ? (
              <AreaIn m={m} k="goals" label="One goal per line" rows={4} placeholder={GOAL_PLACEHOLDER} />
            ) : m.goals.length ? (
              <ul className="spf-goals">
                {m.goals.map((g, i) => (
                  <li key={`${g}-${i}`}>
                    <PtIcon name="leaf" size={16} strokeWidth={1.7} />
                    {g}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pf-none">No goals yet. Add one goal per line.</p>
            )}
          </div>
          {!goalsOpen ? <SageSprig className="spf-sprig" /> : null}
        </section>
      </div>
    </>
  );
}

function SageDoctorPages({ m }: { m: M }) {
  const p = m.p;
  const proOpen = m.isOpen("professional");
  const aboutOpen = m.isOpen("about");
  return (
    <>
      <div className="spf-page">
        <SageId m={m} onEdit={() => m.openAndFocus("professional")} editLabel="Edit professional details" />
        <section className={`spf-section${proOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "professional")}>
          <SageSectionHead m={m} k="professional" title="Professional details" icon="idCard" tone="sky" keys={["professional"]} />
          <div id={bid(m, "professional")}>
            {proOpen ? (
              <div className="spf-form">
                <TextIn m={m} k="name" label="Full name" wide autoComplete="name" value={p.name ?? m.user.name ?? ""} />
                <TextIn m={m} k="specialty" label="Specialisation" placeholder="General Physician" />
                <TextIn m={m} k="regNo" label="Registration no." />
                <TextIn m={m} k="hospital" label="Hospital" autoComplete="organization" />
                <TextIn m={m} k="languages" label="Languages" placeholder="English, Hindi" />
                <NumIn m={m} k="experience" label="Experience (years)" min={0} emptyUndefined />
                <NumIn m={m} k="fee" label="Consultation fee (₹)" min={0} emptyUndefined />
              </div>
            ) : (
              <KV className="spf-kv" rows={doctorRows(m)} />
            )}
          </div>
        </section>
      </div>

      <div className="spf-page">
        <section className={`spf-section spf-section--first${aboutOpen ? " is-editing" : ""}`} aria-labelledby={hid(m, "about")}>
          <SageSectionHead m={m} k="about" title="About you" icon="notebook" tone="sage" keys={["about"]} what="your bio" />
          <div id={bid(m, "about")}>
            {aboutOpen ? (
              <AreaIn m={m} k="bio" label="Bio" rows={5} />
            ) : p.bio?.trim() ? (
              <p className="spf-note">{p.bio}</p>
            ) : (
              <p className="pf-none">No bio yet. Add a few lines about your practice.</p>
            )}
          </div>
        </section>

        {m.marketplace ? (
          <section className="spf-section" aria-labelledby={hid(m, "creds")}>
            <SageSectionHead m={m} k="creds" title="Verified credentials" icon="shieldCheck" tone="butter" toggle={false} />
            <Credentials m={m} />
          </section>
        ) : null}
        <SageSprig className="spf-sprig spf-sprig--end" />
      </div>
    </>
  );
}
