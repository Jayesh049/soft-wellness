"use client";

import Link from "next/link";
import { useId, useState, type Dispatch, type SetStateAction } from "react";
import type { ProfileData } from "../platform/platform-api";
import { BLOOD_GROUPS, GENDERS, PatientHealthFields, formatDob } from "../platform/PatientHealthFields";
import { Icon, type IconName } from "../ds/icons";
import { Button } from "../ds/Button";
import { Steps, type StepState } from "../ds/Steps";
import { Skeleton } from "../ds/States";
import type { CardUser } from "./useCareProfile";
import { MARKETPLACE_ENABLED } from "../../lib/features";

type Step = 0 | 1 | 2;

function memberSince(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function Row({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <div className="ds-hc__row">
      <dt>
        <Icon name={icon} size={14} /> {label}
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Health card (view + 3-step edit). Same fields and save payload as before. */
export function HealthCard({
  authed,
  loading,
  health,
  setHealth,
  cardUser,
  saving,
  message,
  clearMessage,
  onSave
}: {
  authed: boolean;
  loading: boolean;
  health: ProfileData;
  setHealth: Dispatch<SetStateAction<ProfileData>>;
  cardUser: CardUser | null;
  saving: boolean;
  message: { kind: "ok" | "error"; text: string } | null;
  clearMessage: () => void;
  onSave: () => Promise<boolean>;
}) {
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [step, setStep] = useState<Step>(0);

  const displayName = health.name || cardUser?.name || "Guest";
  const initials =
    displayName
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "G";
  const memberId = cardUser ? `SW-${cardUser.id.slice(-6).toUpperCase()}` : "Not signed in";
  const allergies = (health.allergies ?? []).filter(Boolean);
  const conditions = (health.conditions ?? []).filter(Boolean);

  function startEdit() {
    setEditing(true);
    setStep(0);
    clearMessage();
  }

  async function save() {
    const ok = await onSave();
    if (ok) {
      setEditing(false);
      setStep(0);
    }
  }

  if (editing) {
    const states: Record<string, StepState> = {
      profile: step === 0 ? "active" : "done",
      clinical: step === 1 ? "active" : step > 1 ? "done" : "idle",
      review: step === 2 ? "active" : "idle"
    };
    return (
      <div className="ds-hc ds-hc--edit">
        <div className="ds-hc__edit-head">
          <button type="button" className="ds-icon-btn" onClick={() => setEditing(false)} aria-label="Cancel editing">
            <Icon name="arrow-left" size={17} />
          </button>
          <div style={{ minWidth: 0, flex: "1 1 auto" }}>
            <div className="ds-hc__edit-title">Edit health card</div>
            <div className="ds-tiny">Step {step + 1} of 3</div>
          </div>
          <span className="ds-avatar ds-avatar--soft" style={{ ["--av" as string]: "34px" }} aria-hidden>
            {initials}
          </span>
        </div>

        <Steps
          orientation="horizontal"
          label="Edit steps"
          size={26}
          steps={[
            { id: "profile", label: "Profile" },
            { id: "clinical", label: "Clinical" },
            { id: "review", label: "Review" }
          ]}
          states={states}
        />

        {step === 0 ? (
          <div className="ds-hc__pane" key="p0">
            <div className="ds-field">
              <label className="ds-field__label" htmlFor={`${uid}-dob`}>
                Date of birth
              </label>
              <input
                id={`${uid}-dob`}
                className="ds-input"
                type="date"
                value={health.dob ?? ""}
                onChange={(e) => setHealth((h) => ({ ...h, dob: e.target.value }))}
              />
            </div>
            <div className="ds-field">
              <label className="ds-field__label" htmlFor={`${uid}-gender`}>
                Gender
              </label>
              <select
                id={`${uid}-gender`}
                className="ds-select"
                value={health.gender ?? ""}
                onChange={(e) => setHealth((h) => ({ ...h, gender: e.target.value }))}
              >
                <option value="">Select…</option>
                {GENDERS.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </div>
            <div className="ds-hc__two">
              <div className="ds-field">
                <label className="ds-field__label" htmlFor={`${uid}-age`}>
                  Age
                </label>
                <input
                  id={`${uid}-age`}
                  className="ds-input ds-num"
                  type="number"
                  min={1}
                  max={120}
                  value={health.age ?? ""}
                  onChange={(e) => setHealth((h) => ({ ...h, age: e.target.value ? parseInt(e.target.value, 10) : null }))}
                />
              </div>
              <div className="ds-field">
                <label className="ds-field__label" htmlFor={`${uid}-blood`}>
                  Blood group
                </label>
                <select
                  id={`${uid}-blood`}
                  className="ds-select"
                  value={health.bloodGroup ?? ""}
                  onChange={(e) => setHealth((h) => ({ ...h, bloodGroup: e.target.value }))}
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
            <div className="ds-field">
              <label className="ds-field__label" htmlFor={`${uid}-city`}>
                City
              </label>
              <input
                id={`${uid}-city`}
                className="ds-input"
                type="text"
                value={health.city ?? ""}
                onChange={(e) => setHealth((h) => ({ ...h, city: e.target.value }))}
              />
            </div>
            <Button variant="primary" block iconRight="arrow-right" onClick={() => setStep(1)}>
              Continue
            </Button>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="ds-hc__pane" key="p1">
            <PatientHealthFields
              compact
              showName={false}
              medicalOnly
              idPrefix={`${uid}-clin`}
              value={health}
              onChange={(patch) => setHealth((h) => ({ ...h, ...patch }))}
            />
            <div className="ds-field">
              <label className="ds-field__label" htmlFor={`${uid}-lang`}>
                Languages
              </label>
              <input
                id={`${uid}-lang`}
                className="ds-input"
                type="text"
                value={health.languages ?? ""}
                onChange={(e) => setHealth((h) => ({ ...h, languages: e.target.value }))}
              />
            </div>
            <div className="ds-hc__actions">
              <Button variant="ghost" onClick={() => setStep(0)} iconLeft="arrow-left">
                Back
              </Button>
              <Button variant="primary" iconRight="arrow-right" onClick={() => setStep(2)}>
                Continue
              </Button>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="ds-hc__pane" key="p2">
            <dl className="ds-hc__rows">
              <Row icon="calendar" label="Date of birth" value={formatDob(health.dob) || "—"} />
              <Row icon="user" label="Gender" value={health.gender || "—"} />
              <Row icon="droplet" label="Blood type" value={health.bloodGroup || "—"} />
              <Row icon="cake" label="Age" value={health.age != null ? String(health.age) : "—"} />
              <Row icon="map-pin" label="Location" value={health.city || "—"} />
              <Row icon="shield-alert" label="Allergies" value={allergies.length ? allergies.join(", ") : "None on file"} />
              <Row icon="heart" label="Conditions" value={conditions.length ? conditions.join(", ") : "—"} />
              <Row icon="pill" label="Medications" value={health.medications || "—"} />
            </dl>
            <div className="ds-hc__actions">
              <Button variant="ghost" onClick={() => setStep(1)} iconLeft="arrow-left">
                Back
              </Button>
              <Button variant="primary" iconLeft="check" loading={saving} loadingLabel="Saving…" onClick={() => void save()}>
                Save health profile
              </Button>
            </div>
          </div>
        ) : null}

        {message ? (
          <p className={`ds-hc__msg ds-hc__msg--${message.kind}`} role={message.kind === "error" ? "alert" : "status"}>
            <Icon name={message.kind === "ok" ? "circle-check" : "circle-alert"} size={14} /> {message.text}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="ds-hc">
      <div className="ds-hc__card">
        <div className="ds-hc__card-top">
          <span className="ds-hc__av" aria-hidden>
            {initials}
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="ds-hc__name">{displayName}</div>
            <div className="ds-hc__id">
              Member ID <b className="ds-mono">{memberId}</b>
            </div>
          </div>
          <span className="ds-hc__chip" aria-hidden>
            <Icon name="heart-pulse" size={15} />
          </span>
        </div>
        {loading ? (
          <div className="ds-stack" style={{ ["--ds-gap" as string]: "10px", marginTop: 16 }} aria-label="Loading your card">
            <Skeleton h={12} w="80%" />
            <Skeleton h={12} w="65%" />
            <Skeleton h={12} w="72%" />
          </div>
        ) : (
          <dl className="ds-hc__rows ds-hc__rows--card">
            <Row icon="calendar" label="Date of birth" value={formatDob(health.dob) || "—"} />
            <Row icon="user" label="Gender" value={health.gender || "—"} />
            <Row icon="droplet" label="Blood type" value={health.bloodGroup || "—"} />
            <Row icon="shield-alert" label="Allergies" value={allergies.length ? allergies.join(", ") : "None on file"} />
            <Row icon="map-pin" label="Location" value={health.city || "—"} />
            <Row icon="languages" label="Languages" value={health.languages || "—"} />
            <Row icon="badge-check" label="Member since" value={memberSince(cardUser?.createdAt)} />
          </dl>
        )}
      </div>

      {authed ? (
        <Button variant="primary" block iconLeft="notebook-pen" onClick={startEdit}>
          Edit health card
        </Button>
      ) : (
        <>
          {!loading ? (
            <p className="ds-hc__guest">
              <Icon name="lock" size={14} />
              <span>
                <Link className="ds-link" href="/platform">
                  Sign in on Platform
                </Link>{" "}
                to load and save your health card. The assistant works without it.
              </span>
            </p>
          ) : null}
          {MARKETPLACE_ENABLED ? (
            <Button variant="secondary" block href="/platform" iconLeft="calendar-check">
              Book an appointment
            </Button>
          ) : null}
        </>
      )}

      {message ? (
        <p className={`ds-hc__msg ds-hc__msg--${message.kind}`} role={message.kind === "error" ? "alert" : "status"}>
          <Icon name={message.kind === "ok" ? "circle-check" : "circle-alert"} size={14} /> {message.text}
        </p>
      ) : null}
    </div>
  );
}
