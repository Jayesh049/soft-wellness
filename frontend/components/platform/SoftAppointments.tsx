"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { platformApi, type DoctorCard } from "./platform-api";

export type ApptRow = {
  id: string;
  status: string;
  scheduledAt?: string | null;
  startedAt?: string;
  updatedAt?: string;
  participants: Array<{
    id: string;
    name: string;
    role?: string;
    doctor?: { specialty?: string | null; hospital?: string | null } | null;
  }>;
  messageCount?: number;
};

type HubTab = "all" | "upcoming" | "past" | "cancelled";

const SLOTS_12H = [
  "09:00 AM",
  "09:30 AM",
  "10:00 AM",
  "10:30 AM",
  "11:00 AM",
  "11:30 AM",
  "12:00 PM",
  "01:30 PM",
  "02:00 PM",
  "03:00 PM",
  "03:30 PM",
  "04:00 PM",
  "04:30 PM",
  "05:00 PM",
  "05:30 PM",
];

function otherOf(row: ApptRow, userId: string) {
  return row.participants.find((p) => p.id !== userId) || row.participants[0];
}

function isUpcoming(row: ApptRow) {
  return row.status === "REQUESTED" || row.status === "ACTIVE";
}

function isPast(row: ApptRow) {
  return row.status === "CLOSED";
}

function isCancelled(row: ApptRow) {
  return row.status === "REJECTED";
}

function to24h(label: string): string {
  const m = label.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return "09:00";
  let h = parseInt(m[1]!, 10);
  const min = m[2]!;
  const ap = m[3]!.toUpperCase();
  if (ap === "PM" && h !== 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${min}`;
}

function formatSlotRange(when: Date) {
  const start = when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const end = new Date(when.getTime() + 60 * 60 * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${start} – ${end}`;
}

export function SoftAppointments({
  active,
  userId,
  doctors,
  mode,
  bookDoctorId,
  onMode,
  onJoin,
  onToast,
  onLoadDoctors,
}: {
  active: boolean;
  userId: string;
  doctors: DoctorCard[];
  mode: "hub" | "book";
  bookDoctorId: string | null;
  onMode: (m: "hub" | "book") => void;
  onJoin: (consultId: string) => void;
  onToast: (msg: string, kind?: "ok" | "gold" | "err") => void;
  onLoadDoctors: () => void;
}) {
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [tab, setTab] = useState<HubTab>("upcoming");
  const [error, setError] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(bookDoctorId);
  const [pickingDoctor, setPickingDoctor] = useState(false);
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [dateStr, setDateStr] = useState("");
  const [timeStr, setTimeStr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await platformApi<{ consultations?: ApptRow[] }>("/consultations");
      setRows(data.consultations || []);
    } catch (e) {
      setError((e as Error).message || "Could not load appointments");
    }
  }, []);

  useEffect(() => {
    if (active) {
      void load();
      onLoadDoctors();
    }
  }, [active, load, onLoadDoctors]);

  useEffect(() => {
    if (bookDoctorId) {
      setDoctorId(bookDoctorId);
      setPickingDoctor(false);
    }
  }, [bookDoctorId]);

  useEffect(() => {
    if (mode === "book" && !bookDoctorId && !doctorId) setPickingDoctor(true);
  }, [mode, bookDoctorId, doctorId]);

  const upcoming = useMemo(() => rows.filter(isUpcoming), [rows]);
  const past = useMemo(() => rows.filter(isPast), [rows]);
  const cancelled = useMemo(() => rows.filter(isCancelled), [rows]);
  const list =
    tab === "past" ? past : tab === "upcoming" ? upcoming : tab === "cancelled" ? cancelled : rows;

  const doctor = doctors.find((d) => d.id === doctorId) || null;
  const stepIndex = pickingDoctor || !doctorId ? 1 : dateStr ? (timeStr ? 3 : 2) : 2;

  const confirmBook = async () => {
    if (!doctorId) {
      onToast("Choose a doctor first", "gold");
      return;
    }
    if (!dateStr || !timeStr) {
      onToast("Pick a date and time", "gold");
      return;
    }
    setBusy(true);
    try {
      const scheduledAt = new Date(`${dateStr}T${to24h(timeStr)}:00`).toISOString();
      await platformApi<{ consultation?: { id: string } }>("/consultations/book", {
        method: "POST",
        body: JSON.stringify({ doctorId, scheduledAt }),
      });
      onToast("Appointment booked", "ok");
      onMode("hub");
      setDateStr("");
      setTimeStr("");
      await load();
    } catch (e) {
      onToast((e as Error).message || "Booking failed", "err");
    } finally {
      setBusy(false);
    }
  };

  const openBook = (preDoc?: string) => {
    if (preDoc) {
      setDoctorId(preDoc);
      setPickingDoctor(false);
    } else if (!doctorId) {
      setPickingDoctor(true);
    }
    onMode("book");
  };

  /* ── Book flow ── */
  if (mode === "book") {
    const y = calMonth.getFullYear();
    const m = calMonth.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const todayIso = new Date().toISOString().slice(0, 10);
    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < firstDow; i++) cells.push({ day: null, iso: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ day: d, iso });
    }

    const selectedLabel = dateStr
      ? new Date(dateStr + "T12:00:00").toLocaleDateString("en-GB", {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : "";

    return (
      <div className={`panel${active ? " active" : ""}`}>
        <div className="sw-book-page">
          <header className="sw-book-head">
            <h1>Book an Appointment</h1>
            <p>Schedule time with your preferred doctor.</p>
          </header>

          <div className="sw-book-stepper">
            <div className={`sw-book-step${stepIndex > 1 ? " done" : ""}${stepIndex === 1 ? " on" : ""}`}>
              <span className="num">1</span>
              <span className="lbl">Doctor</span>
            </div>
            <div className={`sw-book-line${stepIndex > 1 ? " on" : ""}`} />
            <div className={`sw-book-step${stepIndex > 2 ? " done" : ""}${stepIndex === 2 ? " on" : ""}`}>
              <span className="num">2</span>
              <span className="lbl">Date</span>
            </div>
            <div className={`sw-book-line${stepIndex > 2 ? " on" : ""}`} />
            <div className={`sw-book-step${stepIndex === 3 ? " on" : ""}`}>
              <span className="num">3</span>
              <span className="lbl">Time</span>
            </div>
          </div>

          {(pickingDoctor || !doctorId) && (
            <div className="sw-book-docs">
              <h3>Select a doctor</h3>
              {doctors.length === 0 ? (
                <p className="sw-muted">Loading doctors…</p>
              ) : (
                doctors.map((d) => (
                  <button
                    type="button"
                    key={d.id}
                    className={`sw-ct-person${doctorId === d.id ? " on" : ""}`}
                    onClick={() => {
                      setDoctorId(d.id);
                      setPickingDoctor(false);
                    }}
                  >
                    <div className="sw-ct-av">{d.initials}</div>
                    <div className="sw-ct-meta">
                      <strong>{d.name}</strong>
                      <span>{d.specialty}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {doctor && !pickingDoctor && (
            <>
              <p className="sw-book-docchip">
                With <strong>{doctor.name}</strong> · {doctor.specialty}
                <button type="button" className="sw-book-change" onClick={() => setPickingDoctor(true)}>
                  Change
                </button>
              </p>

              <div className="sw-book-panels">
                <section className="sw-book-panel">
                  <h3>Select a Date</h3>
                  <div className="sw-cal-nav">
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() => setCalMonth(new Date(y, m - 1, 1))}
                    >
                      ‹
                    </button>
                    <strong>
                      {calMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                    </strong>
                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() => setCalMonth(new Date(y, m + 1, 1))}
                    >
                      ›
                    </button>
                  </div>
                  <div className="sw-cal-weekdays">
                    {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                  </div>
                  <div className="sw-cal-grid">
                    {cells.map((c, i) =>
                      c.day == null ? (
                        <span key={`e-${i}`} className="sw-cal-cell empty" />
                      ) : (
                        <button
                          type="button"
                          key={c.iso!}
                          disabled={c.iso! < todayIso}
                          className={`sw-cal-cell${dateStr === c.iso ? " on" : ""}`}
                          onClick={() => {
                            setDateStr(c.iso!);
                            setTimeStr("");
                          }}
                        >
                          {c.day}
                        </button>
                      )
                    )}
                  </div>
                  <p className="sw-book-tz">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
                      <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                    All dates are shown in your local time zone.
                  </p>
                </section>

                <section className="sw-book-panel">
                  <h3>Select a Time</h3>
                  <p className="sw-muted">
                    {dateStr
                      ? `Available time slots for ${selectedLabel}.`
                      : "Pick a date to see available slots."}
                  </p>
                  <div className="sw-slots">
                    {SLOTS_12H.map((t) => (
                      <button
                        type="button"
                        key={t}
                        disabled={!dateStr}
                        className={`sw-slot${timeStr === t ? " on" : ""}`}
                        onClick={() => setTimeStr(t)}
                      >
                        {timeStr === t && (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                            <path d="M5 13l4 4L19 7" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
                          </svg>
                        )}
                        {t}
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          <div className="sw-book-foot">
            <button type="button" className="sw-book-back" onClick={() => onMode("hub")}>
              ← Back
            </button>
            <div className="sw-book-confirm-wrap">
              <button
                type="button"
                className="sw-book-confirm"
                disabled={busy || !doctorId || !dateStr || !timeStr}
                onClick={() => void confirmBook()}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <rect x="4" y="5" width="16" height="15" rx="2" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M8 3v4M16 3v4M4 10h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                {busy ? "Booking…" : "Confirm Booking"}
              </button>
              <p className="sw-book-secure">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <rect x="5" y="11" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="1.6" />
                  <path d="M8 11V8a4 4 0 118 0v3" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                Your booking is secure and private.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ── Hub list ── */
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-appt-page">
        <header className="sw-appt-head">
          <div>
            <h1>Appointments</h1>
            <p>View and manage your past and upcoming appointments.</p>
          </div>
          <button type="button" className="sw-appt-book-cta" onClick={() => openBook()}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
              <rect x="4" y="5" width="16" height="15" rx="2" stroke="currentColor" strokeWidth="1.8" />
              <path d="M8 3v4M16 3v4M4 10h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            Book New Appointment
          </button>
        </header>

        {error && <p className="sw-err">{error}</p>}

        <div className="sw-appt-tabs">
          {(["all", "upcoming", "past", "cancelled"] as HubTab[]).map((t) => (
            <button key={t} type="button" className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t[0]!.toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        <div className="sw-appt-summary">
          <strong>
            {tab === "upcoming"
              ? "Upcoming Appointments"
              : tab === "past"
                ? "Past Appointments"
                : tab === "cancelled"
                  ? "Cancelled"
                  : "All Appointments"}
          </strong>
          <p>
            {tab === "upcoming"
              ? `You have ${upcoming.length} upcoming appointment${upcoming.length === 1 ? "" : "s"}.`
              : `Showing ${list.length} appointment${list.length === 1 ? "" : "s"}.`}
          </p>
        </div>

        <div className="sw-appt-cards">
          {list.length === 0 ? (
            <p className="sw-muted">No appointments in this view.</p>
          ) : (
            list.map((row, idx) => {
              const o = otherOf(row, userId);
              const when = row.scheduledAt
                ? new Date(row.scheduledAt)
                : row.startedAt
                  ? new Date(row.startedAt)
                  : null;
              const specialty = o?.doctor?.specialty || "Consultation";
              return (
                <article className="sw-appt-card-rich" key={row.id}>
                  <div className={`sw-appt-ico tone-${idx % 3}`} aria-hidden>
                    {idx % 3 === 0 ? "🌿" : idx % 3 === 1 ? "🪷" : "🍃"}
                  </div>
                  <div className="sw-appt-info">
                    <h3>Consultation with {o?.name || "Care team"}</h3>
                    <p className="with">with {o?.name || "your provider"}</p>
                    <span className="sw-appt-tag">{specialty}</span>
                  </div>
                  <div className="sw-appt-meta">
                    <span>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <rect x="4" y="5" width="16" height="15" rx="2" stroke="currentColor" strokeWidth="1.6" />
                        <path d="M8 3v4M16 3v4M4 10h16" stroke="currentColor" strokeWidth="1.6" />
                      </svg>
                      {when
                        ? when.toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })
                        : "TBD"}
                    </span>
                    <span>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
                        <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      </svg>
                      {when ? formatSlotRange(when) : "—"}
                    </span>
                    <span>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <path
                          d="M4 8h16v9a2 2 0 01-2 2H6a2 2 0 01-2-2V8zM8 8V6a4 4 0 018 0v2"
                          stroke="currentColor"
                          strokeWidth="1.6"
                        />
                      </svg>
                      Online Session
                    </span>
                  </div>
                  <div className="sw-appt-actions">
                    <button type="button" className="sw-appt-view" onClick={() => onJoin(row.id)}>
                      View Details
                    </button>
                    {isUpcoming(row) && o?.id && (
                      <button type="button" className="sw-appt-resched" onClick={() => openBook(o.id)}>
                        Reschedule
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <footer className="sw-appt-foot">
          <span aria-hidden>🌿</span>
          Taking care of yourself is progress.
        </footer>
      </div>
    </div>
  );
}
