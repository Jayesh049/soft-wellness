"use client";

import { useState } from "react";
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

type SectionKey = "hero" | "personal" | "health" | "lifestyle" | "goals" | "allergies" | "notes";

const DEFAULT_GOALS = ["Improve energy and stamina", "Maintain healthy weight", "Improve sleep quality"];
const GOAL_ICONS = ["⚡", "🎯", "✨", "🌙", "🌿", "💧"];
const FALLBACK_TAGS = ["Mindful", "Health-conscious"];

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="sw-kv">
      <span>{label}</span>
      <strong>{value || "—"}</strong>
    </div>
  );
}

function PillRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="sw-kv">
      <span>{label}</span>
      <strong>{value ? <span className="sw-pill">{value}</span> : "—"}</strong>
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
  const [editing, setEditing] = useState<Partial<Record<SectionKey, boolean>>>({});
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
  const tags = conditions.length ? conditions.slice(0, 5) : FALLBACK_TAGS;
  const bmi = computeBmi(profile.heightCm, profile.weightKg);
  const dobText = formatDob(profile.dob);
  const goals = (profile.goals ?? "")
    .split("\n")
    .map((g) => g.trim())
    .filter(Boolean);
  const goalList = goals.length ? goals : DEFAULT_GOALS;

  const editBtn = (k: SectionKey) => (
    <button type="button" className={`sw-edit${editing[k] ? " on" : ""}`} onClick={() => toggle(k)}>
      {editing[k] ? "✓ Done" : "✎ Edit"}
    </button>
  );

  return (
    <form className="sw-profile" onSubmit={onSave}>
      {/* ─── Hero summary ─────────────────────────────────────────── */}
      <section className="sw-hero">
        <div className="sw-hero-id">
          <div className="sw-avatar-wrap">
            <div className="sw-avatar">{initials}</div>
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
              </div>
            ) : (
              <ul className="sw-meta">
                <li>
                  <span className="sw-meta-ico">🎂</span>
                  {profile.age != null ? `${profile.age} years` : "Add your age"}
                  {dobText ? ` · ${dobText}` : ""}
                </li>
                <li>
                  <span className="sw-meta-ico">📞</span>
                  {profile.phone || "Add a phone number"}
                </li>
                <li>
                  <span className="sw-meta-ico">✉️</span>
                  {user.email || "—"}
                </li>
                <li>
                  <span className="sw-meta-ico">📍</span>
                  {profile.city || "Add your city"}
                </li>
              </ul>
            )}
          </div>
        </div>

        <div className="sw-hero-about">
          <div className="sw-about-lbl">About {firstName}</div>
          {editing.hero ? (
            <textarea
              className="sw-ta"
              rows={4}
              placeholder="A short note about how you like to live and care for yourself…"
              value={profile.about ?? ""}
              onChange={(e) => set({ about: e.target.value })}
            />
          ) : (
            <p className="sw-about">
              {profile.about ||
                `Your Soft Wellness health card keeps ${firstName}'s personal and medical details ready for every consult. Add a short note about your lifestyle and what matters to you.`}
            </p>
          )}
          <div className="sw-tags">
            {tags.map((t) => (
              <span className="sw-tag" key={t}>
                {t}
              </span>
            ))}
          </div>
          <div className="sw-hero-stats">
            {stats.consultations ?? 0} consultations · {stats.posts ?? 0} posts ·{" "}
            {stats.tipsGivenCount ?? 0} tips sent
          </div>
        </div>
      </section>

      {/* ─── Card grid ────────────────────────────────────────────── */}
      <div className="sw-grid">
        {/* Personal information */}
        <section className="sw-card">
          <div className="sw-card-hd">
            <h3>
              <span className="sw-card-ico">🪪</span> Personal Information
            </h3>
            {editBtn("personal")}
          </div>
          {editing.personal ? (
            <div className="sw-edit-body">
              <label className="sw-field">
                <span>Gender</span>
                <select
                  className="sw-in"
                  value={profile.gender ?? ""}
                  onChange={(e) => set({ gender: e.target.value })}
                >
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

        {/* Health overview */}
        <section className="sw-card">
          <div className="sw-card-hd">
            <h3>
              <span className="sw-card-ico">💚</span> Health Overview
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
                      placeholder="165"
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
                      placeholder="58"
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
                      placeholder="Metformin 500mg · once daily"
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
              <div className="sw-encourage-circle">❦</div>
              <p>
                You&apos;re doing great!
                <br />
                Keep up the good work, {firstName}.
              </p>
            </aside>
          </div>
        </section>

        {/* Lifestyle */}
        <section className="sw-card">
          <div className="sw-card-hd">
            <h3>
              <span className="sw-card-ico">🌿</span> Lifestyle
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
            <>
              <PillRow label="Diet" value={profile.diet} />
              <PillRow label="Exercise" value={profile.exercise} />
              <PillRow label="Water Intake" value={profile.waterIntake} />
              <Row label="Smoking" value={profile.smoking} />
              <Row label="Alcohol" value={profile.alcohol} />
            </>
          )}
        </section>

        {/* Goals */}
        <section className="sw-card">
          <div className="sw-card-hd">
            <h3>
              <span className="sw-card-ico">🎯</span> Goals
            </h3>
            {editBtn("goals")}
          </div>
          {editing.goals ? (
            <label className="sw-field">
              <span>One goal per line</span>
              <textarea
                className="sw-ta"
                rows={5}
                placeholder={DEFAULT_GOALS.join("\n")}
                value={profile.goals ?? ""}
                onChange={(e) => set({ goals: e.target.value })}
              />
            </label>
          ) : (
            <div className="sw-goals">
              {goalList.map((g, i) => (
                <div className="sw-goal" key={g}>
                  <span className="sw-goal-ico">{GOAL_ICONS[i % GOAL_ICONS.length]}</span>
                  {g}
                </div>
              ))}
              {goals.length === 0 ? (
                <p className="sw-none sw-none-hint">Suggested goals — tap Edit to make them yours.</p>
              ) : null}
            </div>
          )}
        </section>

        {/* Allergies & sensitivities */}
        <section className="sw-card">
          <div className="sw-card-hd">
            <h3>
              <span className="sw-card-ico">🛡️</span> Allergies &amp; Sensitivities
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
          ) : allergies.length ? (
            <div className="sw-chiprow sw-chiprow-alert">
              {allergies.map((a) => (
                <span className="sw-tag sw-tag-alert" key={a}>
                  ⚠ {a}
                </span>
              ))}
            </div>
          ) : (
            <div className="sw-empty-shield">
              <div className="sw-shield">🛡️</div>
              <p>No known allergies</p>
            </div>
          )}
        </section>

        {/* Notes */}
        <section className="sw-card sw-span">
          <div className="sw-card-hd">
            <h3>
              <span className="sw-card-ico">📝</span> Notes
            </h3>
            {editBtn("notes")}
          </div>
          {editing.notes ? (
            <textarea
              className="sw-ta"
              rows={3}
              placeholder="Holistic preferences, sensitivities, anything your care team should know…"
              value={profile.notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          ) : (
            <p className="sw-notes">
              {profile.notes || (
                <em className="sw-none">
                  Nothing on file yet — add preferences your care team should know.
                </em>
              )}
            </p>
          )}
          <div className="sw-save-row">
            <button type="submit" className="sw-save-btn" disabled={saving}>
              {saving ? "Saving…" : "💾 Save health profile"}
            </button>
          </div>
        </section>
      </div>

      <footer className="sw-footer">© Soft Wellness {new Date().getFullYear()}</footer>
    </form>
  );
}
