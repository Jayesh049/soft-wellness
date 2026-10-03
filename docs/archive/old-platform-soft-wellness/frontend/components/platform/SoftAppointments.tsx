"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { platformApi, authorInitials, type DoctorCard } from "./platform-api";
import { IconCalendar, IconLeaf, SoftIconBadge } from "./SoftNavIcons";
import { InlineLoader } from "../ui/Loader";
import { useMinLoader } from "../../lib/use-min-loader";
import { useTrackedLoading } from "../../lib/loading-gate";
import { PANEL_LOADER_MIN_MS } from "../../lib/min-loader";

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
    doctor?: { specialty?: string | null; hospital?: string | null; avatarUrl?: string | null; experience?: number | null } | null;
  }>;
  messageCount?: number;
  durationMin?: number;
};

type HubTab = "all" | "upcoming" | "past" | "cancelled";

type BookableSlot = { label: string; startMin: number; available: boolean };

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

function apptWhen(row: ApptRow): Date | null {
  if (row.scheduledAt) return new Date(row.scheduledAt);
  if (row.startedAt) return new Date(row.startedAt);
  return null;
}

function apptTimestamp(row: ApptRow): number {
  return apptWhen(row)?.getTime() ?? 0;
}

function sortTimeline(rows: ApptRow[], tab: HubTab): ApptRow[] {
  const up = rows.filter(isUpcoming).sort((a, b) => apptTimestamp(a) - apptTimestamp(b));
  const done = rows.filter(isPast).sort((a, b) => apptTimestamp(b) - apptTimestamp(a));
  const cancelled = rows.filter(isCancelled).sort((a, b) => apptTimestamp(b) - apptTimestamp(a));
  if (tab === "upcoming") return up;
  if (tab === "past") return done;
  if (tab === "cancelled") return cancelled;
  return [...up, ...done, ...cancelled];
}

function statusLabel(row: ApptRow): string {
  if (isCancelled(row)) return "Cancelled";
  if (isPast(row)) return "Completed";
  return "Upcoming";
}

function statusClass(row: ApptRow): string {
  if (isCancelled(row)) return "cancelled";
  if (isPast(row)) return "completed";
  return "upcoming";
}

function formatTimeOnly(when: Date) {
  return when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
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
  canBook = true,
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
  /** Patients book visits; doctors only manage their schedule hub. */
  canBook?: boolean;
}) {
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(bookDoctorId);
  const [pickingDoctor, setPickingDoctor] = useState(false);
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [dateStr, setDateStr] = useState("");
  const [timeStr, setTimeStr] = useState("");
  const [slots, setSlots] = useState<BookableSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Seed from `active`: the load effect below only fires when active, so the
  // first paint of an active panel shows the loader instead of an empty list.
  const [loading, setLoading] = useState(active);
  const [bookDoctors, setBookDoctors] = useState<DoctorCard[]>(doctors);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);
  const showListLoader = useMinLoader(active && loading && rows.length === 0, PANEL_LOADER_MIN_MS);
  useTrackedLoading(active && loading && rows.length === 0);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    try {
      setError(null);
      if (!opts?.silent) setLoading(true);
      const data = await platformApi<{ consultations?: ApptRow[] }>("/consultations");
      setRows(data.consultations || []);
      if ((data.consultations || []).length > 0) hasLoadedRef.current = true;
    } catch (e) {
      setError((e as Error).message || "Could not load appointments");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBookDoctors = useCallback(async () => {
    setDocsLoading(true);
    setDocsError(null);
    try {
      const data = await platformApi<{ doctors?: DoctorCard[] }>("/doctors");
      const list = data.doctors || [];
      setBookDoctors(list);
      if (list.length === 0) setDocsError("No doctors available yet. Ask your clinic to add doctors, or retry.");
    } catch (e) {
      setDocsError((e as Error).message || "Could not load doctors");
    } finally {
      setDocsLoading(false);
    }
  }, []);

  // Parent often passes an inline `() => loadDoctors…` — keep it out of effect deps
  // or every PlatformApp re-render retriggers load() and pins "Loading appointments…".
  const onLoadDoctorsRef = useRef(onLoadDoctors);
  onLoadDoctorsRef.current = onLoadDoctors;

  useEffect(() => {
    if (!active) return;
    void load({ silent: hasLoadedRef.current });
    onLoadDoctorsRef.current();
  }, [active, load]);

  useEffect(() => {
    if (!active) setLoading(false);
  }, [active]);

  // Keep book list in sync when parent already has doctors; otherwise fetch for book flow only.
  useEffect(() => {
    if (doctors.length > 0) {
      setBookDoctors(doctors);
      setDocsError(null);
    }
  }, [doctors]);

  useEffect(() => {
    if (mode !== "book") return;
    // Always refresh when opening book so a prior empty/error state recovers.
    if (doctors.length > 0) {
      setBookDoctors(doctors);
      setDocsError(null);
      return;
    }
    void loadBookDoctors();
  }, [mode, doctors, loadBookDoctors]);

  useEffect(() => {
    if (bookDoctorId) {
      setDoctorId(bookDoctorId);
      setPickingDoctor(false);
    }
  }, [bookDoctorId]);

  useEffect(() => {
    if (mode === "book" && !bookDoctorId && !doctorId) setPickingDoctor(true);
  }, [mode, bookDoctorId, doctorId]);

  useEffect(() => {
    if (!doctorId || !dateStr) {
      setSlots([]);
      setSlotsError(null);
      return;
    }
    let cancelled = false;
    setSlotsLoading(true);
    setSlotsError(null);
    void platformApi<{ slots?: BookableSlot[] }>(`/doctors/${doctorId}/slots?date=${dateStr}`)
      .then((data) => {
        if (!cancelled) setSlots(data.slots || []);
      })
      .catch((e) => {
        if (!cancelled) {
          setSlots([]);
          setSlotsError((e as Error).message || "Could not load time slots");
        }
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [doctorId, dateStr]);


  const doctor = bookDoctors.find((d) => d.id === doctorId) || doctors.find((d) => d.id === doctorId) || null;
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
        body: JSON.stringify({ doctorId, scheduledAt, durationMin: 30 }),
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

  const upcoming = useMemo(
    () => rows.filter(isUpcoming).sort((a, b) => apptTimestamp(a) - apptTimestamp(b)),
    [rows]
  );
  const past = useMemo(
    () => rows.filter(isPast).sort((a, b) => apptTimestamp(b) - apptTimestamp(a)),
    [rows]
  );
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const [slide, setSlide] = useState(0);

  const scrollToSlide = (idx: number) => {
    const el = carouselRef.current;
    if (!el || upcoming.length === 0) return;
    const i = Math.max(0, Math.min(idx, upcoming.length - 1));
    setSlide(i);
    const card = el.children[i] as HTMLElement | undefined;
    card?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };

  /* ── Book flow (patients only) ── */
  if (mode === "book" && canBook) {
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
        <div className="sw-book-flow">
          <div className="sw-book-flow-scroll">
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
                {docsLoading && bookDoctors.length === 0 ? (
                  <InlineLoader label="Loading doctors…" />
                ) : docsError && bookDoctors.length === 0 ? (
                  <div className="sw-book-docs-empty">
                    <p className="sw-muted">{docsError}</p>
                    <button type="button" className="sw-btn-ghost" onClick={() => void loadBookDoctors()}>
                      Retry
                    </button>
                  </div>
                ) : bookDoctors.length === 0 ? (
                  <div className="sw-book-docs-empty">
                    <p className="sw-muted">No doctors available yet.</p>
                    <button type="button" className="sw-btn-ghost" onClick={() => void loadBookDoctors()}>
                      Retry
                    </button>
                  </div>
                ) : (
                  bookDoctors.map((d) => (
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
                      {!dateStr ? (
                        <p className="sw-muted">Pick a date to see available slots.</p>
                      ) : slotsLoading ? (
                        <InlineLoader label="Loading slots…" />
                      ) : slotsError ? (
                        <p className="sw-muted">{slotsError}</p>
                      ) : slots.length === 0 ? (
                        <p className="sw-muted">No office hours for this day.</p>
                      ) : (
                        slots.map((s) => (
                          <button
                            type="button"
                            key={s.label}
                            disabled={!s.available}
                            className={`sw-slot${timeStr === s.label ? " on" : ""}`}
                            onClick={() => setTimeStr(s.label)}
                          >
                            {timeStr === s.label && (
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                                <path d="M5 13l4 4L19 7" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
                              </svg>
                            )}
                            {s.label}
                          </button>
                        ))
                      )}
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>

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
                {busy ? <InlineLoader label="Booking…" /> : "Confirm Booking"}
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


  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-appt-page sw-appt-carousel-page">
        <header className="sw-appt-head">
          <div className="sw-mod-title">
            <SoftIconBadge tone="sage" size={40}>
              <IconCalendar size={20} />
            </SoftIconBadge>
            <div>
              <h1>Appointments</h1>
              <p className="sw-appt-tagline">
                <span className="sw-appt-tagline-ico" aria-hidden>
                  <IconLeaf size={15} />
                </span>
                Your wellness journey, one step at a time.
              </p>
            </div>
          </div>
          {canBook ? (
            <button type="button" className="sw-appt-book-cta" onClick={() => openBook()}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
              Book New Appointment
            </button>
          ) : null}
        </header>

        {error && <p className="sw-err">{error}</p>}

        <div style={showListLoader ? { visibility: "hidden", minHeight: 240 } : undefined}>
          <div className="sw-appt-carousel-h">
            <h2>Upcoming Appointments</h2>
            {upcoming.length > 0 && canBook ? (
              <button type="button" className="sw-home-viewall" onClick={() => openBook()}>
                View All
              </button>
            ) : null}
          </div>

          {upcoming.length === 0 ? (
            <div className="sw-timeline-empty">
              <p>No upcoming appointments.</p>
              {canBook ? (
                <button type="button" className="sw-appt-book-cta" onClick={() => openBook()}>
                  Book your first visit
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="sw-appt-carousel-wrap">
                <button
                  type="button"
                  className="sw-appt-carousel-nav prev"
                  aria-label="Previous"
                  onClick={() => scrollToSlide(slide - 1)}
                  disabled={slide <= 0}
                >
                  ‹
                </button>
                <div className="sw-appt-carousel" ref={carouselRef}>
                  {upcoming.map((row) => {
                    const o = otherOf(row, userId);
                    const when = apptWhen(row);
                    const mon = when
                      ? when.toLocaleDateString("en-US", { month: "short" }).toUpperCase()
                      : "TBD";
                    const day = when ? String(when.getDate()) : "—";
                    const timeLabel = when ? formatTimeOnly(when) : "—";
                    const specialty = o?.doctor?.specialty || "General Physician";
                    const initials = authorInitials(o?.name);
                    const photo = o?.doctor?.avatarUrl || "";
                    const hospital = o?.doctor?.hospital?.trim() || "Clinic";

                    return (
                      <article className="sw-appt-carousel-card" key={row.id}>
                        <div className="sw-appt-carousel-date">
                          <span>{mon}</span>
                          <strong>{day}</strong>
                        </div>
                        <div className="sw-appt-carousel-photo">
                          {photo ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={photo} alt="" />
                          ) : (
                            initials
                          )}
                        </div>
                        <h3>{o?.name || "Care team"}</h3>
                        <p className="sw-appt-carousel-spec">{specialty}</p>
                        <p className="sw-appt-carousel-time">{timeLabel}</p>
                        <p className="sw-appt-carousel-loc">{hospital}</p>
                        <button type="button" className="sw-appt-carousel-btn" onClick={() => onJoin(row.id)}>
                          View Details
                        </button>
                      </article>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="sw-appt-carousel-nav next"
                  aria-label="Next"
                  onClick={() => scrollToSlide(slide + 1)}
                  disabled={slide >= upcoming.length - 1}
                >
                  ›
                </button>
              </div>
              <div className="sw-appt-carousel-dots">
                {upcoming.map((_, i) => (
                  <button
                    type="button"
                    key={i}
                    className={i === slide ? "on" : ""}
                    aria-label={`Slide ${i + 1}`}
                    onClick={() => scrollToSlide(i)}
                  />
                ))}
              </div>
            </>
          )}

          {past.length > 0 ? (
            <section className="sw-appt-past-section">
              <h3>Past visits</h3>
              <div className="sw-appt-past-list">
                {past.slice(0, 4).map((row) => {
                  const o = otherOf(row, userId);
                  const when = apptWhen(row);
                  return (
                    <button type="button" key={row.id} className="sw-appt-past-row" onClick={() => onJoin(row.id)}>
                      <strong>{o?.name || "Visit"}</strong>
                      <span>
                        {when
                          ? when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                          : "Completed"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}
        </div>

        <div className="sw-appt-wellness-banner">
          <span className="sw-appt-wellness-ico" aria-hidden>
            <IconLeaf size={14} />
          </span>
          <p>
            <strong>Stay on track with your health goals.</strong>
            <span>Regular check-ups help you lead a healthier life.</span>
          </p>
        </div>
      </div>
    </div>
  );
}
