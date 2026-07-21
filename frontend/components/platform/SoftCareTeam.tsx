"use client";

import { useMemo, useState } from "react";
import type { DoctorCard, PatientCard, Role } from "./platform-api";

const WEEK_HOURS: { day: string; hours: string; closed?: boolean }[] = [
  { day: "Mon", hours: "8:00 AM – 5:00 PM" },
  { day: "Tue", hours: "8:00 AM – 5:00 PM" },
  { day: "Wed", hours: "8:00 AM – 5:00 PM" },
  { day: "Thu", hours: "9:00 AM – 6:00 PM" },
  { day: "Fri", hours: "8:00 AM – 3:00 PM" },
  { day: "Sat", hours: "Closed", closed: true },
  { day: "Sun", hours: "Closed", closed: true },
];

function specialtyChips(specialty: string): string[] {
  const base = specialty || "General Care";
  const extras = ["Preventive Care", "Lifestyle Medicine", "Women's Health", "Chronic Condition Support"];
  const out = [base];
  for (const e of extras) {
    if (out.length >= 5) break;
    if (!out.some((x) => x.toLowerCase() === e.toLowerCase())) out.push(e);
  }
  return out;
}

export function SoftCareTeam({
  active,
  role,
  doctors,
  patients,
  error,
  onMessage,
  onBook,
}: {
  active: boolean;
  role: Role;
  doctors: DoctorCard[];
  patients: PatientCard[];
  error: string | null;
  onMessage: (id: string, name: string, initials: string, sub: string) => void;
  onBook: (id: string, name: string, initials: string, sub: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return doctors.filter((d) =>
      !q ? true : `${d.name} ${d.specialty} ${d.hospital}`.toLowerCase().includes(q)
    );
  }, [doctors, query]);

  const selected = filtered.find((d) => d.id === selectedId) || filtered[0] || null;

  if (role === "doctor") {
    return (
      <div className={`panel${active ? " active" : ""}`}>
        <div className="sw-ct-page">
          <header className="sw-ct-page-head">
            <h1>My Patients</h1>
            <p>Patients you are consulting with</p>
          </header>
          {error && <p className="sw-err">{error}</p>}
          <div className="sw-ct-list-only">
            {patients.map((p) => (
              <div className="sw-ct-row" key={p.id}>
                <div className="sw-ct-av">{p.initials}</div>
                <div className="sw-ct-meta">
                  <strong>{p.name}</strong>
                  <span>{p.condition}</span>
                </div>
                <button
                  type="button"
                  className="sw-ct-btn-msg"
                  onClick={() => onMessage(p.id, p.name, p.initials, p.condition)}
                >
                  Message
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const years =
    typeof selected?.consults === "number"
      ? Math.max(5, Math.min(20, Math.round(Number(selected.consults) / 10) || 10))
      : 10;

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-ct-page">
        <header className="sw-ct-page-head">
          <h1>Care Team</h1>
          <p>Connect with your care team and manage your health journey.</p>
        </header>
        {error && <p className="sw-err">{error}</p>}

        <div className="sw-ct-split">
          <aside className="sw-ct-rail">
            <h2 className="sw-ct-rail-title">Your Care Team</h2>
            <label className="sw-ct-search-wrap">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.8" />
                <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <input
                placeholder="Search by name or specialty..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-tour="doctor-search"
              />
            </label>

            <div className="sw-ct-people">
              {filtered.length === 0 ? (
                <p className="sw-muted">No providers match.</p>
              ) : (
                filtered.map((d) => (
                  <button
                    type="button"
                    key={d.id}
                    className={`sw-ct-person${selected?.id === d.id ? " on" : ""}`}
                    onClick={() => setSelectedId(d.id)}
                    data-tour={d.id === filtered[0]?.id ? "doctor-card" : undefined}
                  >
                    <div className="sw-ct-av">{d.initials}</div>
                    <div className="sw-ct-meta">
                      <strong>{d.name}</strong>
                      <span>{d.specialty}</span>
                    </div>
                    <span className="sw-ct-chev" aria-hidden>
                      ›
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="sw-ct-help">
              <span className="sw-ct-help-ico" aria-hidden>
                ♡
              </span>
              <p>
                Need help choosing the right provider? Our care team is here to support you.{" "}
                <button type="button" className="sw-ct-link">
                  Contact Us
                </button>
              </p>
            </div>
          </aside>

          <section className="sw-ct-detail">
            {!selected ? (
              <p className="sw-muted">Select a provider to view details.</p>
            ) : (
              <>
                <div className="sw-ct-detail-top">
                  <div className="sw-ct-av lg">{selected.initials}</div>
                  <div className="sw-ct-detail-info">
                    <h3>
                      {selected.name}
                      {selected.verified ? ", MD" : ""}
                    </h3>
                    <p className="sw-ct-cred">{selected.specialty}</p>
                    <div className="sw-ct-facts">
                      <span>
                        <i aria-hidden>⏱</i> {years}+ years of experience
                      </span>
                      <span>
                        <i aria-hidden>📍</i> {selected.hospital || "Soft Wellness Main Clinic"}
                      </span>
                    </div>
                  </div>
                  <div className="sw-ct-actions">
                    <button
                      type="button"
                      className="sw-ct-btn-msg"
                      onClick={() =>
                        onMessage(selected.id, selected.name, selected.initials, selected.specialty)
                      }
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <path
                          d="M4 6h16v10H8l-4 3V6z"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinejoin="round"
                        />
                      </svg>
                      Message
                    </button>
                    <button
                      type="button"
                      className="sw-ct-btn-book"
                      onClick={() =>
                        onBook(selected.id, selected.name, selected.initials, selected.specialty)
                      }
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <rect x="4" y="5" width="16" height="15" rx="2" stroke="currentColor" strokeWidth="1.8" />
                        <path d="M8 3v4M16 3v4M4 10h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                      Book Appointment
                    </button>
                  </div>
                </div>

                <div className="sw-ct-block">
                  <h4>About {selected.name.split(" ")[0]}</h4>
                  <p>
                    {selected.name} focuses on clear, calm care in {selected.specialty.toLowerCase()}.
                    Together you can review root causes, sustainable habits, and next steps at Soft Wellness —
                    with space to ask questions without feeling rushed.
                  </p>
                </div>

                <div className="sw-ct-block">
                  <h4>Specialties</h4>
                  <div className="sw-ct-chips">
                    {specialtyChips(selected.specialty).map((chip) => (
                      <span key={chip}>{chip}</span>
                    ))}
                  </div>
                </div>

                <div className="sw-ct-block">
                  <h4>Availability</h4>
                  <div className="sw-ct-week">
                    {WEEK_HOURS.map((d) => (
                      <div key={d.day} className={`sw-ct-day${d.closed ? " closed" : ""}`}>
                        <strong>{d.day}</strong>
                        <span>{d.hours}</span>
                      </div>
                    ))}
                  </div>
                  <p className="sw-ct-tz">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
                      <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                    Times shown in your local time (ET)
                  </p>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
