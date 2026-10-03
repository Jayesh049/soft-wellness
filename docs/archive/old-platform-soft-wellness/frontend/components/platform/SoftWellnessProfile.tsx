"use client";

import { useRef, useState } from "react";
import {
  BLOOD_GROUPS,
  ChipEditor,
  GENDERS,
  MARITAL_STATUSES,
  ENERGY_LEVELS,
  SMOKING_OPTIONS,
  ALCOHOL_OPTIONS,
  computeBmi,
  formatDob,
} from "./PatientHealthFields";
import type { ProfileData, ProfileStats, PlatformUser } from "./platform-api";
import {
  GOAL_SOFT_ICONS,
  IconCake,
  IconHeart,
  IconIdCard,
  IconLeaf,
  IconMail,
  IconNote,
  IconPhone,
  IconPin,
  IconShield,
  IconTarget,
  SoftIconBadge,
} from "./SoftNavIcons";
import { BowlStones, OpenJournalBook, SprigCorner, SprigThree, useDailyBotany } from "./botany/LeafProps";
import { MARKETPLACE_ENABLED } from "../../lib/features";

type SectionKey = "hero" | "personal" | "health" | "lifestyle" | "goals" | "allergies" | "notes";

const GOAL_PLACEHOLDER = "Improve sleep quality\nBuild daily exercise habit\nDrink more water";

type LifeCheck = {
  id: string;
  label: string;
  get: (p: ProfileData) => boolean;
  set: (p: ProfileData, on: boolean) => Partial<ProfileData>;
};

const LIFESTYLE_CHECKS: LifeCheck[] = [
  {
    id: "nonsmoker",
    label: "Non-smoker",
    get: (p) => (p.smoking ?? "").toLowerCase() === "no",
    set: (_p, on) => ({ smoking: on ? "No" : "" }),
  },
  {
    id: "active",
    label: "Stay Active",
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
    label: "Drink water daily",
    get: (p) => Boolean((p.waterIntake ?? "").trim()),
    set: (p, on) => ({ waterIntake: on ? p.waterIntake?.trim() || "2–3 Liters / Day" : "" }),
  },
  {
    id: "alcohol",
    label: "Limit alcohol",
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
      diet: on ? (p.diet?.trim() && !/mindful/i.test(p.diet) ? `${p.diet}, mindful` : p.diet || "Mindful eating") : (p.diet ?? "").replace(/,?\s*mindful/i, "").trim(),
    }),
  },
];

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="sw-kv">
      <span>{label}</span>
      <strong>{value || "—"}</strong>
    </div>
  );
}

export function SoftWellnessProfile({
  profile,
  stats,
  user,
  saving,
  onChange,
  onSave,
}: {
  profile: ProfileData;
  stats: ProfileStats;
  user: PlatformUser;
  saving: boolean;
  onChange: (p: ProfileData) => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [editing, setEditing] = useState<Partial<Record<SectionKey, boolean>>>({});
  const { cornerBlSrc, cornerTrSrc } = useDailyBotany();
  const toggle = (k: SectionKey) => setEditing((e) => ({ ...e, [k]: !e[k] }));
  const set = (patch: Partial<ProfileData>) => onChange({ ...profile, ...patch });

  const fullName = profile.name || user.name || "Patient";
  const firstName = fullName.split(/\s+/)[0];
  const initials = fullName
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const conditions = Array.isArray(profile.conditions) ? profile.conditions : [];
  const allergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  const bmi = computeBmi(profile.heightCm, profile.weightKg);
  const dobText = formatDob(profile.dob);
  const goals = (profile.goals ?? "")
    .split("\n")
    .map((g) => g.trim())
    .filter(Boolean);

  const editBtn = (k: SectionKey) => (
    <button type="button" className={`sw-edit${editing[k] ? " on" : ""}`} onClick={() => toggle(k)}>
      {editing[k] ? "✓ Done" : "✎ Edit"}
    </button>
  );

  const triggerSave = () => {
    formRef.current?.requestSubmit();
  };

  return (
    <form ref={formRef} className="sw-profile sw-profile-book" onSubmit={onSave}>
      <div className="sw-book" aria-label="Health profile journal">
        <OpenJournalBook className="sw-book-prop" />
        <div className="sw-book-pages">
          {/* ── Left page ── */}
          <div className="sw-book-page sw-book-left">
            <SprigCorner src={cornerBlSrc} corner="tl" className="sw-book-sprig-tl" />
            <SprigCorner src={cornerBlSrc} corner="bl" className="sw-book-sprig-bl" />

            <section className="sw-card sw-book-id">
              <div className="sw-hero-id">
                <div className="sw-avatar-wrap">
                  <div className="sw-avatar" aria-hidden>
                    {initials}
                  </div>
                  <button
                    type="button"
                    className="sw-avatar-edit"
                    aria-label="Edit personal details"
                    onClick={() => toggle("hero")}
                  >
                    ✎
                  </button>
                </div>
                <div className="sw-hero-main">
                  {editing.hero ? (
                    <input
                      className="sw-in sw-in-name"
                      aria-label="Full name"
                      value={profile.name ?? ""}
                      placeholder="Full name"
                      onChange={(e) => set({ name: e.target.value })}
                    />
                  ) : (
                    <h2 className="sw-hero-name">{fullName}</h2>
                  )}
                  {editing.hero ? (
                    <div className="sw-hero-edit">
                      <label className="sw-field">
                        <span>Age</span>
                        <input
                          className="sw-in"
                          type="number"
                          min={1}
                          max={120}
                          value={profile.age ?? ""}
                          onChange={(e) => set({ age: e.target.value ? parseInt(e.target.value, 10) : null })}
                        />
                      </label>
                      <label className="sw-field">
                        <span>Date of birth</span>
                        <input
                          className="sw-in"
                          type="date"
                          value={profile.dob ?? ""}
                          onChange={(e) => set({ dob: e.target.value })}
                        />
                      </label>
                      <label className="sw-field">
                        <span>Phone</span>
                        <input
                          className="sw-in"
                          type="tel"
                          placeholder="+91 98765 43210"
                          value={profile.phone ?? ""}
                          onChange={(e) => set({ phone: e.target.value })}
                        />
                      </label>
                      <label className="sw-field">
                        <span>Location</span>
                        <input
                          className="sw-in"
                          placeholder="Bengaluru, Karnataka"
                          value={profile.city ?? ""}
                          onChange={(e) => set({ city: e.target.value })}
                        />
                      </label>
                      <label className="sw-field" style={{ gridColumn: "1 / -1" }}>
                        <span>About</span>
                        <textarea
                          className="sw-ta"
                          rows={2}
                          value={profile.about ?? ""}
                          onChange={(e) => set({ about: e.target.value })}
                        />
                      </label>
                    </div>
                  ) : (
                    <ul className="sw-meta">
                      <li>
                        <span className="sw-meta-ico">
                          <IconCake size={14} />
                        </span>
                        {profile.age != null ? `${profile.age} years` : "Add your age"}
                        {dobText ? ` · ${dobText}` : ""}
                      </li>
                      <li>
                        <span className="sw-meta-ico">
                          <IconPhone size={14} />
                        </span>
                        {profile.phone || "Add a phone number"}
                      </li>
                      <li>
                        <span className="sw-meta-ico">
                          <IconMail size={14} />
                        </span>
                        {user.email || "—"}
                      </li>
                      <li>
                        <span className="sw-meta-ico">
                          <IconPin size={14} />
                        </span>
                        {profile.city || "Add your city"}
                      </li>
                    </ul>
                  )}
                  {MARKETPLACE_ENABLED ? (
                    <div className="sw-hero-stats">
                      {stats.consultations ?? 0} consultations · {stats.posts ?? 0} posts · {stats.tipsGivenCount ?? 0}{" "}
                      tips sent
                    </div>
                  ) : null}
                </div>
              </div>
            </section>

            <section className="sw-card">
              <div className="sw-card-hd">
                <h3>
                  <span className="sw-card-ico">
                    <SoftIconBadge tone="blue" size={28}>
                      <IconIdCard size={14} />
                    </SoftIconBadge>
                  </span>{" "}
                  Personal Information
                </h3>
                {editBtn("personal")}
              </div>
              {editing.personal ? (
                <div className="sw-edit-body">
                  <label className="sw-field">
                    <span>Gender</span>
                    <select className="sw-in" value={profile.gender ?? ""} onChange={(e) => set({ gender: e.target.value })}>
                      <option value="">Select…</option>
                      {GENDERS.map((g) => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <label className="sw-field">
                    <span>Marital status</span>
                    <select
                      className="sw-in"
                      value={profile.maritalStatus ?? ""}
                      onChange={(e) => set({ maritalStatus: e.target.value })}
                    >
                      <option value="">Select…</option>
                      {MARITAL_STATUSES.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                  <label className="sw-field">
                    <span>Occupation</span>
                    <input
                      className="sw-in"
                      placeholder="Product Manager"
                      value={profile.occupation ?? ""}
                      onChange={(e) => set({ occupation: e.target.value })}
                    />
                  </label>
                  <label className="sw-field">
                    <span>Blood group</span>
                    <select
                      className="sw-in"
                      value={profile.bloodGroup ?? ""}
                      onChange={(e) => set({ bloodGroup: e.target.value })}
                    >
                      <option value="">Select…</option>
                      {BLOOD_GROUPS.map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                    </select>
                  </label>
                  <label className="sw-field">
                    <span>Preferred language</span>
                    <input
                      className="sw-in"
                      placeholder="English, Hindi"
                      value={profile.languages ?? ""}
                      onChange={(e) => set({ languages: e.target.value })}
                    />
                  </label>
                </div>
              ) : (
                <>
                  <Row label="Gender" value={profile.gender} />
                  <Row label="Marital Status" value={profile.maritalStatus} />
                  <Row label="Occupation" value={profile.occupation} />
                  <Row label="Blood Group" value={profile.bloodGroup} />
                  <Row label="Preferred Language" value={profile.languages} />
                </>
              )}
            </section>

            <section className="sw-card">
              <div className="sw-card-hd">
                <h3>
                  <span className="sw-card-ico">
                    <SoftIconBadge tone="heart" size={28}>
                      <IconHeart size={14} />
                    </SoftIconBadge>
                  </span>{" "}
                  Health Overview
                </h3>
                {editBtn("health")}
              </div>
              <div className="sw-health">
                <div className="sw-health-rows">
                  {editing.health ? (
                    <div className="sw-edit-body">
                      <label className="sw-field">
                        <span>Height (cm)</span>
                        <input
                          className="sw-in"
                          type="number"
                          min={50}
                          max={250}
                          value={profile.heightCm ?? ""}
                          onChange={(e) =>
                            set({ heightCm: e.target.value ? parseInt(e.target.value, 10) : null })
                          }
                        />
                      </label>
                      <label className="sw-field">
                        <span>Weight (kg)</span>
                        <input
                          className="sw-in"
                          type="number"
                          min={2}
                          max={400}
                          step="0.1"
                          value={profile.weightKg ?? ""}
                          onChange={(e) =>
                            set({ weightKg: e.target.value ? parseFloat(e.target.value) : null })
                          }
                        />
                      </label>
                      <label className="sw-field">
                        <span>Sleep</span>
                        <input
                          className="sw-in"
                          placeholder="7–8 hours"
                          value={profile.sleepHours ?? ""}
                          onChange={(e) => set({ sleepHours: e.target.value })}
                        />
                      </label>
                      <label className="sw-field">
                        <span>Energy levels</span>
                        <select
                          className="sw-in"
                          value={profile.energyLevel ?? ""}
                          onChange={(e) => set({ energyLevel: e.target.value })}
                        >
                          <option value="">Select…</option>
                          {ENERGY_LEVELS.map((l) => (
                            <option key={l}>{l}</option>
                          ))}
                        </select>
                      </label>
                      <ChipEditor
                        id="sw-conditions"
                        label="Known conditions"
                        hint="Press Enter or comma to add"
                        chips={conditions}
                        onChange={(next) => set({ conditions: next })}
                        placeholder="e.g. Type 2 Diabetes"
                        emptyLabel="No conditions on file"
                      />
                      <label className="sw-field">
                        <span>Current medications</span>
                        <textarea
                          className="sw-ta"
                          rows={2}
                          value={profile.medications ?? ""}
                          onChange={(e) => set({ medications: e.target.value })}
                        />
                      </label>
                    </div>
                  ) : (
                    <>
                      <Row label="Height" value={profile.heightCm ? `${profile.heightCm} cm` : null} />
                      <Row label="Weight" value={profile.weightKg ? `${profile.weightKg} kg` : null} />
                      <div className="sw-kv">
                        <span>BMI</span>
                        <strong>
                          {bmi ? (
                            <>
                              {bmi.value} <span className="sw-bmi-tag">({bmi.label})</span>
                            </>
                          ) : (
                            "Add height & weight"
                          )}
                        </strong>
                      </div>
                      <Row label="Sleep" value={profile.sleepHours} />
                      <Row label="Energy Levels" value={profile.energyLevel} />
                      <div className="sw-kv sw-kv-stack">
                        <span>Conditions</span>
                        <div className="sw-chiprow">
                          {conditions.length ? (
                            conditions.map((c) => (
                              <span className="sw-tag" key={c}>
                                {c}
                              </span>
                            ))
                          ) : (
                            <em className="sw-none">No conditions on file</em>
                          )}
                        </div>
                      </div>
                      <Row label="Medications" value={profile.medications} />
                    </>
                  )}
                </div>
                <aside className="sw-encourage">
                  <div className="sw-encourage-circle">
                    <SprigThree size={22} />
                  </div>
                  <p>
                    You&apos;re doing great!
                    <br />
                    Keep up the good work, {firstName}.
                  </p>
                </aside>
              </div>
            </section>
          </div>

          <div className="sw-book-gutter" aria-hidden />

          {/* ── Right page ── */}
          <div className="sw-book-page sw-book-right">
            <SprigCorner src={cornerTrSrc} corner="tr" className="sw-book-sprig-tr" />
            <SprigCorner src={cornerTrSrc} corner="br" className="sw-book-sprig-br" />

            <section className="sw-card">
              <div className="sw-card-hd">
                <h3>
                  <span className="sw-card-ico">
                    <SoftIconBadge tone="mint" size={28}>
                      <IconLeaf size={14} />
                    </SoftIconBadge>
                  </span>{" "}
                  Lifestyle
                </h3>
                {editBtn("lifestyle")}
              </div>
              {editing.lifestyle ? (
                <div className="sw-edit-body">
                  <label className="sw-field">
                    <span>Diet</span>
                    <input
                      className="sw-in"
                      placeholder="Vegetarian"
                      value={profile.diet ?? ""}
                      onChange={(e) => set({ diet: e.target.value })}
                    />
                  </label>
                  <label className="sw-field">
                    <span>Exercise</span>
                    <input
                      className="sw-in"
                      placeholder="Yoga, Walking"
                      value={profile.exercise ?? ""}
                      onChange={(e) => set({ exercise: e.target.value })}
                    />
                  </label>
                  <label className="sw-field">
                    <span>Water intake</span>
                    <input
                      className="sw-in"
                      placeholder="2–3 Liters / Day"
                      value={profile.waterIntake ?? ""}
                      onChange={(e) => set({ waterIntake: e.target.value })}
                    />
                  </label>
                  <label className="sw-field">
                    <span>Smoking</span>
                    <select
                      className="sw-in"
                      value={profile.smoking ?? ""}
                      onChange={(e) => set({ smoking: e.target.value })}
                    >
                      <option value="">Select…</option>
                      {SMOKING_OPTIONS.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <label className="sw-field">
                    <span>Alcohol</span>
                    <select
                      className="sw-in"
                      value={profile.alcohol ?? ""}
                      onChange={(e) => set({ alcohol: e.target.value })}
                    >
                      <option value="">Select…</option>
                      {ALCOHOL_OPTIONS.map((a) => (
                        <option key={a}>{a}</option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : (
                <div className="sw-life-checks">
                  {LIFESTYLE_CHECKS.map((item) => {
                    const on = item.get(profile);
                    return (
                      <label key={item.id} className={`sw-life-check${on ? " on" : ""}`}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(e) => set(item.set(profile, e.target.checked))}
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="sw-card">
              <div className="sw-card-hd">
                <h3>
                  <span className="sw-card-ico">
                    <SoftIconBadge tone="sun" size={28}>
                      <IconTarget size={14} />
                    </SoftIconBadge>
                  </span>{" "}
                  Goals
                </h3>
                {editBtn("goals")}
              </div>
              {editing.goals ? (
                <label className="sw-field">
                  <span>One goal per line</span>
                  <textarea
                    className="sw-ta"
                    rows={4}
                    placeholder={GOAL_PLACEHOLDER}
                    value={profile.goals ?? ""}
                    onChange={(e) => set({ goals: e.target.value })}
                  />
                </label>
              ) : (
                <ol className="sw-goals-lines">
                  {(goals.length ? goals : ["Add a goal…", "Add a goal…", "Add a goal…"]).map((g, i) => (
                    <li key={`${g}-${i}`}>
                      <span className="sw-goal-num">{i + 1}</span>
                      <span className="sw-goal-text">
                        {goals.length ? (
                          <>
                            {(() => {
                              const G = GOAL_SOFT_ICONS[i % GOAL_SOFT_ICONS.length]!;
                              return <G size={12} />;
                            })()}{" "}
                            {g}
                          </>
                        ) : (
                          <em className="sw-none">{g}</em>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="sw-card">
              <div className="sw-card-hd">
                <h3>
                  <span className="sw-card-ico">
                    <SoftIconBadge tone="peach" size={28}>
                      <IconShield size={14} />
                    </SoftIconBadge>
                  </span>{" "}
                  Allergies
                </h3>
                {editBtn("allergies")}
              </div>
              {editing.allergies ? (
                <ChipEditor
                  id="sw-allergies"
                  label="Allergies"
                  hint="Press Enter or comma to add"
                  chips={allergies}
                  onChange={(next) => set({ allergies: next })}
                  placeholder="e.g. Penicillin"
                  emptyLabel="No allergies on file"
                />
              ) : (
                <div className="sw-chiprow sw-chiprow-alert">
                  {allergies.length ? (
                    allergies.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className="sw-tag sw-tag-alert sw-tag-x"
                        onClick={() => set({ allergies: allergies.filter((x) => x !== a) })}
                        title={`Remove ${a}`}
                      >
                        {a} ×
                      </button>
                    ))
                  ) : (
                    <em className="sw-none">No known allergies</em>
                  )}
                  <button
                    type="button"
                    className="sw-add-chip"
                    onClick={() => toggle("allergies")}
                  >
                    + Add allergy
                  </button>
                </div>
              )}
            </section>

            <section className="sw-card">
              <div className="sw-card-hd">
                <h3>
                  <span className="sw-card-ico">
                    <SoftIconBadge tone="sage" size={28}>
                      <IconNote size={14} />
                    </SoftIconBadge>
                  </span>{" "}
                  Notes
                </h3>
                {editBtn("notes")}
              </div>
              {editing.notes ? (
                <textarea
                  className="sw-ta"
                  rows={3}
                  placeholder="Preferences your care team should know…"
                  value={profile.notes ?? ""}
                  onChange={(e) => set({ notes: e.target.value })}
                />
              ) : (
                <p className="sw-notes">
                  {profile.notes || (
                    <em className="sw-none">Nothing on file yet — add preferences your care team should know.</em>
                  )}
                </p>
              )}
            </section>

            <div className="sw-bowl-wrap">
              <BowlStones />
              <button
                type="button"
                className="sw-bowl-save"
                disabled={saving}
                onClick={triggerSave}
                aria-label={saving ? "Saving health profile" : "Save health profile — Soft Wellness"}
                title="Save health profile"
              >
                <span className="sw-bowl-save-label">{saving ? "Saving…" : "Soft Wellness"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <footer className="sw-footer">© Soft Wellness {new Date().getFullYear()} · Tap Soft Wellness on the bowl to save</footer>
    </form>
  );
}
