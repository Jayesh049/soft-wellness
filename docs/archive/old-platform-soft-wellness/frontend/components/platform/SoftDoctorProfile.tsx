"use client";

/**
 * Doctor My Profile — same Soft Wellness journal-book save pattern as the
 * patient SoftWellnessProfile (bowl tap / form submit). DigiLocker is marked
 * coming soon on the right page; professional fields edit on the left.
 */
import { useRef, useState, useCallback, useEffect } from "react";
import type { ProfileData, ProfileStats, PlatformUser } from "./platform-api";
import { platformApi, authorInitials } from "./platform-api";
import { MARKETPLACE_ENABLED } from "../../lib/features";
import {
  IconIdCard,
  IconShield,
  IconLock,
  SoftIconBadge,
} from "./SoftNavIcons";
import { BowlStones, OpenJournalBook, SprigCorner, useDailyBotany } from "./botany/LeafProps";

type SectionKey = "hero" | "professional";

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="sw-kv">
      <span>{label}</span>
      <strong>{value || "—"}</strong>
    </div>
  );
}

export function SoftDoctorProfile({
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
  onToast?: (m: string, t?: string) => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [editing, setEditing] = useState<Partial<Record<SectionKey, boolean>>>({});
  const { cornerBlSrc, cornerTrSrc } = useDailyBotany();
  const set = (patch: Partial<ProfileData>) => onChange({ ...profile, ...patch });
  const toggle = (k: SectionKey) => setEditing((e) => ({ ...e, [k]: !e[k] }));

  const [verifs, setVerifs] = useState<
    Array<{ id: string; provider: string; status: string; createdAt: string; documentUri?: string | null }>
  >([]);
  const [credLoaded, setCredLoaded] = useState(false);

  const loadCreds = useCallback(async () => {
    // Credential checks are a marketplace route; skip the call while it is parked.
    if (!MARKETPLACE_ENABLED) {
      setCredLoaded(true);
      return;
    }
    try {
      const d = await platformApi<{
        verifications?: Array<{ id: string; provider: string; status: string; createdAt: string; documentUri?: string | null }>;
      }>("/doctors/verification-status");
      setVerifs(d.verifications ?? []);
    } catch {
      /* ignore */
    } finally {
      setCredLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (credLoaded) return;
    void loadCreds();
  }, [credLoaded, loadCreds]);

  const fullName = profile.name || user.name || "Doctor";
  const initials = user.initials || authorInitials(fullName);
  const verified = verifs.some((v) => v.status === "VERIFIED");

  const editBtn = (k: SectionKey) => (
    <button type="button" className={`sw-edit${editing[k] ? " on" : ""}`} onClick={() => toggle(k)}>
      {editing[k] ? "✓ Done" : "✎ Edit"}
    </button>
  );

  const triggerSave = () => {
    formRef.current?.requestSubmit();
  };

  const handleSubmit = (e: React.FormEvent) => {
    onSave(e);
    setEditing({});
  };

  return (
    <form ref={formRef} className="sw-profile sw-profile-book sw-doctor-book" onSubmit={handleSubmit}>
      <div className="sw-book" aria-label="Doctor profile journal">
        <OpenJournalBook className="sw-book-prop" />
        <div className="sw-book-pages">
          <div className="sw-book-page sw-book-left">
            <SprigCorner src={cornerBlSrc} corner="tl" className="sw-book-sprig-tl" />
            <SprigCorner src={cornerBlSrc} corner="bl" className="sw-book-sprig-bl" />

            <section className="sw-card sw-book-id">
              <div className="sw-card-hd">
                <h3>Profile</h3>
                {editBtn("hero")}
              </div>
              <div className="sw-hero-id">
                <div className="sw-avatar-wrap">
                  <div className="sw-avatar" aria-hidden>
                    {initials}
                  </div>
                </div>
                <div className="sw-hero-main">
                  {editing.hero ? (
                    <div className="sw-hero-edit">
                      <label className="sw-field">
                        <span>Full name</span>
                        <input
                          className="sw-in sw-in-name"
                          value={profile.name ?? user.name ?? ""}
                          onChange={(e) => set({ name: e.target.value })}
                        />
                      </label>
                      <label className="sw-field">
                        <span>Specialisation</span>
                        <input
                          className="sw-in"
                          value={profile.specialty ?? ""}
                          onChange={(e) => set({ specialty: e.target.value })}
                          placeholder="General Physician"
                        />
                      </label>
                    </div>
                  ) : (
                    <>
                      <h2 className="sw-hero-name">{fullName}</h2>
                      <p className="sw-doctor-spec">
                        {profile.specialty || "General Physician"}
                        {profile.hospital ? ` · ${profile.hospital}` : ""}
                      </p>
                      {MARKETPLACE_ENABLED ? (
                        <>
                          <div className="sw-doctor-badges">
                            <span className={`sw-pill${verified ? "" : " muted"}`}>
                              {verified ? "✓ Degree verified" : "Degree pending"}
                            </span>
                            <span className="sw-pill muted">● Online</span>
                          </div>
                          <div className="sw-hero-stats">
                            {stats.consultations ?? "—"} consultations · {profile.experience ?? "—"} yrs exp. ·{" "}
                            {profile.fee != null ? `₹${profile.fee}` : "—"} fee
                          </div>
                        </>
                      ) : null}
                    </>
                  )}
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
                  Professional details
                </h3>
                {editBtn("professional")}
              </div>
              {editing.professional ? (
                <div className="sw-edit-body">
                  <label className="sw-field">
                    <span>Specialisation</span>
                    <input
                      className="sw-in"
                      value={profile.specialty ?? ""}
                      onChange={(e) => set({ specialty: e.target.value })}
                    />
                  </label>
                  <label className="sw-field">
                    <span>Registration no.</span>
                    <input className="sw-in" value={profile.regNo ?? ""} onChange={(e) => set({ regNo: e.target.value })} />
                  </label>
                  <label className="sw-field">
                    <span>Experience (years)</span>
                    <input
                      className="sw-in"
                      type="number"
                      min={0}
                      value={profile.experience ?? ""}
                      onChange={(e) =>
                        set({ experience: e.target.value ? parseInt(e.target.value, 10) : undefined })
                      }
                    />
                  </label>
                  <label className="sw-field">
                    <span>Hospital</span>
                    <input
                      className="sw-in"
                      value={profile.hospital ?? ""}
                      onChange={(e) => set({ hospital: e.target.value })}
                    />
                  </label>
                  <label className="sw-field">
                    <span>Consultation fee (₹)</span>
                    <input
                      className="sw-in"
                      type="number"
                      min={0}
                      value={profile.fee ?? ""}
                      onChange={(e) => set({ fee: e.target.value ? parseInt(e.target.value, 10) : undefined })}
                    />
                  </label>
                  <label className="sw-field">
                    <span>Languages</span>
                    <input
                      className="sw-in"
                      value={profile.languages ?? ""}
                      onChange={(e) => set({ languages: e.target.value })}
                      placeholder="English, Hindi"
                    />
                  </label>
                  <label className="sw-field">
                    <span>Bio</span>
                    <textarea
                      className="sw-ta"
                      rows={3}
                      value={profile.bio ?? ""}
                      onChange={(e) => set({ bio: e.target.value })}
                    />
                  </label>
                </div>
              ) : (
                <>
                  <Row label="Specialisation" value={profile.specialty} />
                  <Row label="Registration no." value={profile.regNo} />
                  <Row
                    label="Experience"
                    value={profile.experience != null ? `${profile.experience} years` : null}
                  />
                  <Row label="Hospital" value={profile.hospital} />
                  <Row
                    label="Consultation fee"
                    value={profile.fee != null ? `₹${profile.fee} / session` : null}
                  />
                  <Row label="Languages" value={profile.languages} />
                  {profile.bio ? <Row label="Bio" value={profile.bio} /> : null}
                </>
              )}
            </section>
          </div>

          <div className="sw-book-gutter" aria-hidden />

          <div className="sw-book-page sw-book-right">
            <SprigCorner src={cornerTrSrc} corner="tr" className="sw-book-sprig-tr" />
            <SprigCorner src={cornerTrSrc} corner="br" className="sw-book-sprig-br" />

            {MARKETPLACE_ENABLED ? (
            <section className="sw-card">
              <div className="sw-card-hd">
                <h3>
                  <span className="sw-card-ico">
                    <SoftIconBadge tone="peach" size={28}>
                      <IconShield size={14} />
                    </SoftIconBadge>
                  </span>{" "}
                  Verified credentials
                </h3>
              </div>
              {!credLoaded ? (
                <p className="sw-none">Loading…</p>
              ) : verifs.length > 0 ? (
                <ul className="sw-doctor-creds">
                  {verifs.map((c) => (
                    <li key={c.id}>
                      <span>{c.provider === "digilocker" ? "DigiLocker degree" : c.provider}</span>
                      <strong>{c.status === "VERIFIED" ? "✓ Verified" : c.status}</strong>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sw-notes">
                  <em className="sw-none">No credentials verified yet.</em>
                </p>
              )}
              <p className="sw-doctor-coming-soon" role="status">
                <IconLock size={14} /> DigiLocker part is coming soon
              </p>
            </section>
            ) : null}

            <div className="sw-bowl-wrap">
              <BowlStones />
              <button
                type="button"
                className="sw-bowl-save"
                disabled={saving}
                onClick={triggerSave}
                aria-label={saving ? "Saving profile" : "Save profile — Soft Wellness"}
                title="Save profile"
              >
                <span className="sw-bowl-save-label">{saving ? "Saving…" : "Soft Wellness"}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <footer className="sw-footer">
        © Soft Wellness {new Date().getFullYear()} · Tap Soft Wellness on the bowl to save
      </footer>
    </form>
  );
}
