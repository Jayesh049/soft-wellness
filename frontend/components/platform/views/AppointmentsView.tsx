"use client";

/**
 * Appointments: the hub (upcoming, past and declined visits) and the booking flow
 * (doctor → date → time → confirm), in three layouts chosen by the theme:
 *   Nordic Morning — hairline modules with large light day numerals; booking is a ten-day strip,
 *                    Morning / Afternoon / Evening lists and a white "ticket" summary.
 *   Deep Harbor    — a list pane (visits, or doctors while booking) beside a detail pane (the
 *                    selected visit, or a month calendar, an hour grid of times and a confirm card).
 *   Sage Journal   — page header, visit cards and a past list; booking is a numbered stepper,
 *                    two white cards (date, time) and a confirm bar.
 * Same data and calls as the Soft Wellness version: GET /consultations, GET /doctors (only when the
 * parent has none), GET /doctors/:id/slots?date=YYYY-MM-DD and POST /consultations/book.
 * Patients book; doctors (canBook = false) see their visits and requests only.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { platformApi, type DoctorCard } from "../platform-api";
import { useMinLoader } from "../../../lib/use-min-loader";
import { useTrackedLoading } from "../../../lib/loading-gate";
import { PANEL_LOADER_MIN_MS } from "../../../lib/min-loader";
import { usePtTheme } from "../pt/theme";
import { PtIcon } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { clock, daysFromToday, isoDay, longDay, relativeDay, rupees, shortDay, timeRange } from "../pt/format";
import { Avatar, PtView, SageSprig, Tag } from "./common";
import {
  apptStatusLabel,
  apptStatusTone,
  apptWhen,
  isPendingRequestFor,
  isUpcoming,
  nextVisitOf,
  otherOf,
  participantRole,
  roleLine,
  sortAppointments,
  type ApptRow,
} from "./appt";

export type AppointmentsViewProps = {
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
};

/* ═══════════════════════ data shapes and helpers ═══════════════════════ */

type BookableSlot = { label: string; startMin: number; endMin?: number; available: boolean };

type Slot = BookableSlot & {
  /** Can be picked: offered, not taken and not already past. */
  open: boolean;
  /** Why it cannot be picked (read out with the time). */
  reason: "booked" | "passed" | null;
};

type Tone = "info" | "ok" | "warn" | "danger" | "neutral";

type Visit = {
  id: string;
  name: string;
  /** Specialty for a doctor, "Patient" for a patient. */
  line: string;
  hospital: string;
  photo: string | null;
  when: Date | null;
  minutes: number;
  status: string;
  label: string;
  tone: Tone;
  /** "Waiting for your answer" / "Waiting for confirmation" for requests. */
  note: string;
  upcoming: boolean;
  messages: number;
  /** The doctor to book again with (patients only). */
  doctorId: string | null;
};

type HubModel = {
  canBook: boolean;
  now: Date;
  loading: boolean;
  error: string | null;
  retry: () => void;
  upcoming: Visit[];
  past: Visit[];
  declined: Visit[];
  requests: number;
  selected: Visit | null;
  select: (id: string) => void;
  showAllPast: boolean;
  togglePast: () => void;
  join: (id: string) => void;
  book: (doctorId?: string | null) => void;
};

type DocState = "loading" | "error" | "empty" | "list";

type BookModel = {
  step: 1 | 2 | 3;
  picking: boolean;
  doctors: DoctorCard[];
  docState: DocState;
  docError: string | null;
  retryDoctors: () => void;
  doctor: DoctorCard | null;
  chooseDoctor: (id: string) => void;
  changeDoctor: () => void;
  feeFor: (d: DoctorCard | null) => number | null;
  fee: number | null;
  today: Date;
  todayIso: string;
  month: Date;
  canPrevMonth: boolean;
  prevMonth: () => void;
  nextMonth: () => void;
  strip: Date[];
  canStripBack: boolean;
  stripBack: () => void;
  stripNext: () => void;
  dateStr: string;
  date: Date | null;
  pickDate: (iso: string) => void;
  slots: Slot[];
  slotsLoading: boolean;
  slotsError: string | null;
  timeStr: string;
  pickTime: (label: string) => void;
  start: Date | null;
  ready: boolean;
  busy: boolean;
  confirm: () => void;
  back: () => void;
};

const VISIT_MINUTES = 30;
const STRIP_DAYS = 10;
const PAST_PREVIEW = 4;

/** "09:30 AM" → "09:30" (24-hour) for the ISO time. */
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

/** "09:30 AM" → { hm: "9:30", ap: "AM" }. */
function clockParts(label: string): { hm: string; ap: string } {
  const m = label.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return { hm: label, ap: "" };
  return { hm: `${parseInt(m[1]!, 10)}:${m[2]}`, ap: m[3]!.toUpperCase() };
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
/** Local date from yyyy-mm-dd. */
function fromIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}
function monthLabel(d: Date): string {
  return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}
function fullDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}
/** "Thu 8 Oct", plus the year when it is not this year. */
function dayLabel(d: Date, now: Date): string {
  return d.getFullYear() === now.getFullYear() ? shortDay(d) : `${shortDay(d)} ${d.getFullYear()}`;
}
function rangeLabel(a: Date, b: Date): string {
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) return monthLabel(a);
  if (a.getFullYear() === b.getFullYear()) return `${a.toLocaleDateString("en-GB", { month: "long" })} – ${monthLabel(b)}`;
  return `${monthLabel(a)} – ${monthLabel(b)}`;
}

/** The API sends "—" when a doctor has no hospital on file. */
function hospitalOf(h?: string | null): string {
  const t = (h || "").trim();
  return t && t !== "—" ? t : "";
}
function doctorLine(d: DoctorCard): string {
  return [d.specialty, d.verified ? "Verified" : ""].filter(Boolean).join(" · ");
}

/** The invoice is created when the doctor accepts the visit, not at booking (a declined visit is never billed). */
function invoiceNote(fee: number | null): string {
  return `After you confirm, the visit appears in Appointments. Once the doctor accepts it, ${
    fee != null ? `a ${rupees(fee)} invoice` : "its invoice"
  } is added to Billing, which says how it can be paid.`;
}

type DayCell = { iso: string; date: Date } | null;

/** Day cells for a month grid; `weekStart` 0 = Sunday first, 1 = Monday first. */
function monthCells(month: Date, weekStart: 0 | 1): DayCell[] {
  const y = month.getFullYear();
  const m = month.getMonth();
  const lead = (new Date(y, m, 1).getDay() - weekStart + 7) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const cells: DayCell[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) {
    const date = new Date(y, m, d);
    cells.push({ iso: isoDay(date), date });
  }
  return cells;
}

function dayAria(d: Date, todayIso: string): string {
  const iso = isoDay(d);
  return `${longDay(d)}${iso === todayIso ? ", today" : iso < todayIso ? ", past" : ""}`;
}

function slotAria(s: Slot): string {
  const { hm, ap } = clockParts(s.label);
  return `${hm} ${ap}${s.reason ? `, ${s.reason}` : ""}`.trim();
}

/** What the time area says instead of (or above) the slots; null when the list speaks for itself. */
function slotMessage(b: BookModel): string | null {
  if (!b.dateStr) return "Pick a date to see available slots.";
  if (b.slotsLoading) return "Loading slots…";
  if (b.slotsError) return b.slotsError;
  if (b.slots.length === 0) return "No office hours for this day.";
  if (!b.slots.some((s) => s.open)) return "Every time on this day is taken. Try another date.";
  return null;
}
function showSlots(b: BookModel): boolean {
  return Boolean(b.dateStr) && !b.slotsLoading && !b.slotsError && b.slots.length > 0;
}

/** Scroll a stacked (narrow) Harbor detail pane into view after a pick in the list pane. */
function revealOnNarrow(el: HTMLElement | null) {
  if (!el || typeof window === "undefined") return;
  if (!window.matchMedia?.("(max-width: 860px)").matches) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/* ═══════════════════════ the section ═══════════════════════ */

export function AppointmentsView({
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
}: AppointmentsViewProps) {
  const { theme } = usePtTheme();
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState<string | null>(bookDoctorId);
  const [pickingDoctor, setPickingDoctor] = useState(false);
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [stripStart, setStripStart] = useState(() => startOfDay(new Date()));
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAllPast, setShowAllPast] = useState(false);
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
  // or every PlatformApp re-render retriggers load().
  const onLoadDoctorsRef = useRef(onLoadDoctors);
  useLayoutEffect(() => {
    onLoadDoctorsRef.current = onLoadDoctors;
  });

  useEffect(() => {
    if (!active) return;
    void load({ silent: hasLoadedRef.current });
    onLoadDoctorsRef.current();
  }, [active, load]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- active is the parent's prop; hiding the section mid-request drops its spinner
    if (!active) setLoading(false);
  }, [active]);

  // Keep the book list in sync when the parent already has doctors; otherwise fetch for the book flow only.
  useEffect(() => {
    if (doctors.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mirrors the parent's doctor list into the book list, which the book flow can also fill by its own request
      setBookDoctors(doctors);
      setDocsError(null);
    }
  }, [doctors]);

  useEffect(() => {
    if (mode !== "book") return;
    // Always refresh when opening book so a prior empty/error state recovers.
    if (doctors.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- opening the book flow takes the parent's doctors, or fetches them when there are none
      setBookDoctors(doctors);
      setDocsError(null);
      return;
    }
    void loadBookDoctors();
  }, [mode, doctors, loadBookDoctors]);

  useEffect(() => {
    if (bookDoctorId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- takes a doctor picked elsewhere (a prop) into the booking form, where the user can still change it
      setDoctorId(bookDoctorId);
      setPickingDoctor(false);
    }
  }, [bookDoctorId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- opens the doctor picker when the book flow starts with no doctor; the user can close it
    if (mode === "book" && !bookDoctorId && !doctorId) setPickingDoctor(true);
  }, [mode, bookDoctorId, doctorId]);

  useEffect(() => {
    if (!doctorId || !dateStr) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no doctor or day means no slots; with both, this effect fetches them
      setSlots([]);
      setSlotsError(null);
      return;
    }
    let cancelled = false;
    setSlotsLoading(true);
    setSlotsError(null);
    void platformApi<{ slots?: BookableSlot[] }>(`/doctors/${doctorId}/slots?date=${dateStr}`)
      .then((data) => {
        if (cancelled) return;
        const list = data.slots || [];
        setSlots(list);
        // A time picked for another doctor or day only stays if it is open here too.
        setTimeStr((t) => (t && !list.some((s) => s.label === t && s.available) ? "" : t));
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

  /* ── booking ── */

  const now = new Date();
  const today = startOfDay(now);
  const todayIso = isoDay(today);

  // The doctor card; a doctor known only from an earlier visit still gets a name and specialty.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- a React Compiler notice; this app does not run the compiler (no reactCompiler in next.config.js) and the dependency list is complete
  const doctor = useMemo<DoctorCard | null>(() => {
    if (!doctorId) return null;
    const card = bookDoctors.find((d) => d.id === doctorId) || doctors.find((d) => d.id === doctorId);
    if (card) return card;
    for (const r of rows) {
      const p = r.participants.find((x) => x && x.id === doctorId);
      if (p && participantRole(p) === "doctor") {
        return {
          id: p.id,
          name: p.name,
          initials: "",
          specialty: p.doctor?.specialty || "",
          hospital: p.doctor?.hospital || "",
          rating: "",
          consults: "",
          verified: Boolean(p.doctor?.verified),
          avatarUrl: p.doctor?.avatarUrl ?? null,
        };
      }
    }
    return null;
  }, [doctorId, bookDoctors, doctors, rows]);

  /**
   * The visit fee, only when the data carries it: the doctor card (GET /doctors does not send one
   * today) or that doctor in one of the patient's consultations — the value the booking invoice uses.
   */
  const feeFor = useCallback(
    (d: DoctorCard | null): number | null => {
      if (!d) return null;
      const own = (d as DoctorCard & { fee?: number | null }).fee;
      if (typeof own === "number" && own > 0) return own;
      for (const r of rows) {
        const f = r.participants.find((x) => x && x.id === d.id)?.doctor?.fee;
        if (typeof f === "number" && f > 0) return f;
      }
      return null;
    },
    [rows]
  );

  const picking = pickingDoctor || !doctor;
  const step: 1 | 2 | 3 = picking ? 1 : !dateStr ? 2 : 3;

  const viewSlots: Slot[] = slots.map((s) => {
    const passed = dateStr === todayIso && s.startMin <= now.getHours() * 60 + now.getMinutes();
    const open = s.available && !passed;
    return { ...s, open, reason: open ? null : passed ? "passed" : "booked" };
  });
  const chosen = viewSlots.find((s) => s.label === timeStr) || null;
  const start = dateStr && timeStr ? new Date(`${dateStr}T${to24h(timeStr)}:00`) : null;
  const ready = !picking && Boolean(doctorId && dateStr && timeStr) && !slotsLoading && Boolean(chosen?.open);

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

  const openBook = (preDoc?: string | null) => {
    if (preDoc) {
      setDoctorId(preDoc);
      setPickingDoctor(false);
    } else if (!doctorId) {
      setPickingDoctor(true);
    }
    onMode("book");
  };

  const docState: DocState =
    docsLoading && bookDoctors.length === 0
      ? "loading"
      : docsError && bookDoctors.length === 0
        ? "error"
        : bookDoctors.length === 0
          ? "empty"
          : "list";

  const firstOfThisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const book: BookModel = {
    step,
    picking,
    doctors: bookDoctors,
    docState,
    docError: docsError,
    retryDoctors: () => void loadBookDoctors(),
    doctor,
    chooseDoctor: (id) => {
      setDoctorId(id);
      setPickingDoctor(false);
    },
    changeDoctor: () => setPickingDoctor(true),
    feeFor,
    fee: feeFor(doctor),
    today,
    todayIso,
    month: calMonth,
    canPrevMonth: calMonth.getTime() > firstOfThisMonth.getTime(),
    prevMonth: () =>
      setCalMonth((m) => {
        const prev = new Date(m.getFullYear(), m.getMonth() - 1, 1);
        return prev.getTime() < firstOfThisMonth.getTime() ? m : prev;
      }),
    nextMonth: () => setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1)),
    strip: Array.from({ length: STRIP_DAYS }, (_, i) => addDays(stripStart, i)),
    canStripBack: stripStart.getTime() > today.getTime(),
    stripBack: () =>
      setStripStart((s) => {
        const back = addDays(s, -STRIP_DAYS);
        return back.getTime() < today.getTime() ? today : back;
      }),
    stripNext: () => setStripStart((s) => addDays(s, STRIP_DAYS)),
    dateStr,
    date: dateStr ? fromIso(dateStr) : null,
    pickDate: (iso) => {
      if (iso < todayIso) return;
      if (iso !== dateStr) setTimeStr("");
      setDateStr(iso);
      const d = fromIso(iso);
      setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    },
    slots: viewSlots,
    slotsLoading,
    slotsError,
    timeStr,
    pickTime: setTimeStr,
    start,
    ready,
    busy,
    confirm: () => void confirmBook(),
    back: () => onMode("hub"),
  };

  /* ── hub ── */

  const hub = useMemo(() => {
    const { upcoming, past, cancelled } = sortAppointments(rows);
    const toVisit = (row: ApptRow): Visit => {
      const other = otherOf(row, userId);
      const when = apptWhen(row);
      const isDoctor = participantRole(other) === "doctor";
      const awaitingMe = isPendingRequestFor(row, userId);
      return {
        id: row.id,
        name: other?.name || (canBook ? "Care team" : "Patient"),
        line: roleLine(other),
        hospital: isDoctor ? hospitalOf(other?.doctor?.hospital) : "",
        photo: other?.doctor?.avatarUrl || null,
        when: when && Number.isFinite(when.getTime()) ? when : null,
        minutes: row.durationMin || VISIT_MINUTES,
        status: row.status,
        label: apptStatusLabel(row),
        tone: apptStatusTone(row),
        note: row.status === "REQUESTED" ? (awaitingMe ? "Waiting for your answer" : "Waiting for confirmation") : "",
        upcoming: isUpcoming(row),
        messages: row.messageCount || 0,
        doctorId: canBook && isDoctor && other ? other.id : null,
      };
    };
    return {
      upcoming: upcoming.map(toVisit),
      past: past.map(toVisit),
      declined: cancelled.map(toVisit),
      nextId: nextVisitOf(rows)?.id ?? null,
      requests: rows.filter((r) => isPendingRequestFor(r, userId)).length,
    };
  }, [rows, userId, canBook]);

  const allVisits = [...hub.upcoming, ...hub.past, ...hub.declined];
  const selected =
    allVisits.find((v) => v.id === selectedId) || allVisits.find((v) => v.id === hub.nextId) || allVisits[0] || null;

  const hubModel: HubModel = {
    canBook,
    now,
    loading: showListLoader,
    error,
    retry: () => void load(),
    upcoming: hub.upcoming,
    past: hub.past,
    declined: hub.declined,
    requests: hub.requests,
    selected,
    select: setSelectedId,
    showAllPast,
    togglePast: () => setShowAllPast((v) => !v),
    join: onJoin,
    book: openBook,
  };

  const booking = mode === "book" && canBook;
  const label = booking ? "Book an appointment" : "Appointments";
  return (
    <PtView active={active} label={label} className={`pt-appts pt-appts--${theme}`}>
      {theme === "harbor" ? (
        booking ? <HarborBook b={book} /> : <HarborHub h={hubModel} />
      ) : theme === "sage" ? (
        booking ? <SageBook b={book} /> : <SageHub h={hubModel} />
      ) : booking ? (
        <NordicBook b={book} />
      ) : (
        <NordicHub h={hubModel} />
      )}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

function HubError({ h, className = "" }: { h: HubModel; className?: string }) {
  if (!h.error) return null;
  return (
    <div className={`pt-error appt-error ${className}`.trim()} role="alert">
      <span>{h.error}</span>
      <button type="button" className="pt-link" onClick={h.retry}>
        Try again
      </button>
    </div>
  );
}

function TimeZoneNote({ className = "" }: { className?: string }) {
  return (
    <p className={`appt-tz ${className}`.trim()}>
      <PtIcon name="clock" size={14} />
      All dates are shown in your local time zone.
    </p>
  );
}

function SecureNote({ className = "" }: { className?: string }) {
  return (
    <p className={`appt-secure ${className}`.trim()}>
      <PtIcon name="lock" size={13} />
      Your booking is secure and private.
    </p>
  );
}

/** The time area's status line: a visible message, or a quiet summary for screen readers. */
function SlotStatus({ b, className = "" }: { b: BookModel; className?: string }) {
  const msg = slotMessage(b);
  const open = b.slots.filter((s) => s.open).length;
  return (
    <p
      className={msg ? `appt-slotmsg${b.slotsError ? " is-error" : ""} ${className}`.trim() : "pt-sr"}
      aria-live="polite"
    >
      {msg ?? `${open} open ${open === 1 ? "time" : "times"} on ${b.date ? longDay(b.date) : "this day"}.`}
    </p>
  );
}

function ConfirmButton({ b, className, icon }: { b: BookModel; className: string; icon?: "arrow" | "calendar" }) {
  return (
    <button type="button" className={className} disabled={b.busy || !b.ready} onClick={b.confirm} aria-busy={b.busy || undefined}>
      {icon === "calendar" ? <PtIcon name="calendar" size={17} /> : null}
      {b.busy ? "Booking…" : "Confirm booking"}
      {icon === "arrow" ? <PtIcon name="arrowRight" size={16} strokeWidth={2.2} /> : null}
    </button>
  );
}

/** Loading / error / empty states of the doctor list (the list itself is drawn per theme). */
function DoctorListState({ b, className = "" }: { b: BookModel; className?: string }) {
  if (b.docState === "loading") {
    return (
      <p className={`pt-muted ${className}`.trim()} role="status">
        Loading doctors…
      </p>
    );
  }
  return (
    <div className={`appt-docs-empty ${className}`.trim()}>
      <p className="pt-muted">{b.docState === "error" && b.docError ? b.docError : "No doctors available yet."}</p>
      <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={b.retryDoctors}>
        <PtIcon name="refresh" size={15} />
        Retry
      </button>
    </div>
  );
}

const STEP_NAMES = ["Doctor", "Date", "Time"] as const;

/** Step 1 doctor, 2 date, 3 time: earlier steps are done, the current one is "on". */
function stepState(b: BookModel, i: number): "done" | "on" | "todo" {
  const n = i + 1;
  if (n === b.step) return "on";
  return n < b.step ? "done" : "todo";
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicHub({ h }: { h: HubModel }) {
  const past = h.showAllPast ? h.past : h.past.slice(0, PAST_PREVIEW);
  return (
    <div className="ptn-wrap">
      <header className="na-head">
        <div>
          <p className="pt-kicker">Appointments</p>
          <h1 className="na-title">Your visits</h1>
          {h.requests > 0 ? (
            <p className="na-lede">
              {h.requests === 1 ? "One visit request is" : `${h.requests} visit requests are`} waiting for your answer.
            </p>
          ) : null}
        </div>
        {h.canBook ? (
          <button type="button" className="pt-btn pt-btn--primary" onClick={() => h.book()}>
            <PtIcon name="plus" size={16} strokeWidth={2.2} />
            Book a visit
          </button>
        ) : null}
      </header>

      <HubError h={h} className="na-error" />

      <div className="na-mods">
        <section className="na-mod" aria-labelledby="na-up" aria-busy={h.loading || undefined}>
          <h2 className="pt-kicker" id="na-up">
            Upcoming {h.loading ? null : <b>{h.upcoming.length}</b>}
          </h2>
          <div className="na-mod__body">
            {h.loading ? (
              <p className="pt-muted" role="status">
                Loading appointments…
              </p>
            ) : h.upcoming.length === 0 ? (
              <div className="na-empty">
                <p>No upcoming appointments.</p>
                {h.canBook ? (
                  <button type="button" className="pt-link na-link" onClick={() => h.book()}>
                    Book your first visit
                    <PtIcon name="arrowRight" size={16} />
                  </button>
                ) : null}
              </div>
            ) : (
              <ul className="na-visits">
                {h.upcoming.map((v) => (
                  <li key={v.id} className="na-visit">
                    <span className="na-visit__num pt-num" aria-hidden>
                      {v.when ? String(v.when.getDate()).padStart(2, "0") : "—"}
                    </span>
                    <div className="na-visit__meta">
                      <strong>{v.when ? `${longDay(v.when)} · ${timeRange(v.when, v.minutes)}` : "Time to be confirmed"}</strong>
                      <span>
                        {v.name}
                        {v.line ? `, ${v.line}` : ""}
                        {v.hospital ? ` · ${v.hospital}` : ""}
                      </span>
                      <span>
                        Online consultation
                        {v.when ? (
                          <>
                            {" · "}
                            <em>{relativeDay(v.when, h.now).toLowerCase()}</em>
                          </>
                        ) : null}
                        {v.note ? ` · ${v.note.toLowerCase()}` : ""}
                      </span>
                    </div>
                    <span className="na-visit__tag">
                      <Tag tone={v.tone}>{v.label}</Tag>
                    </span>
                    <div className="na-visit__links">
                      <button type="button" className="pt-link na-link" onClick={() => h.join(v.id)}>
                        View details<span className="pt-sr">, visit with {v.name}</span>
                      </button>
                      {h.canBook && v.doctorId ? (
                        <button type="button" className="pt-link na-link" onClick={() => h.book(v.doctorId)}>
                          Reschedule<span className="pt-sr">, visit with {v.name}</span>
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {!h.loading && h.past.length > 0 ? (
          <section className="na-mod na-mod--quiet" aria-labelledby="na-past">
            <h2 className="pt-kicker" id="na-past">
              Past visits <b>{h.past.length}</b>
            </h2>
            <div className="na-mod__body">
              <NordicRows h={h} list={past} />
              {h.past.length > PAST_PREVIEW ? (
                <div>
                  <button type="button" className="pt-link na-link" aria-expanded={h.showAllPast} onClick={h.togglePast}>
                    {h.showAllPast ? "Show fewer" : `Show all ${h.past.length}`}
                  </button>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {!h.loading && h.declined.length > 0 ? (
          <section className="na-mod na-mod--quiet" aria-labelledby="na-declined">
            <h2 className="pt-kicker" id="na-declined">
              Declined <b>{h.declined.length}</b>
            </h2>
            <div className="na-mod__body">
              <NordicRows h={h} list={h.declined} />
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function NordicRows({ h, list }: { h: HubModel; list: Visit[] }) {
  return (
    <ul className="na-rows">
      {list.map((v) => (
        <li key={v.id}>
          <time dateTime={v.when?.toISOString()}>{v.when ? dayLabel(v.when, h.now) : "No date"}</time>
          <div className="na-rows__who">
            <strong>{v.name}</strong>
            {v.line ? <span>{v.line}</span> : null}
          </div>
          <Tag tone={v.tone}>{v.label}</Tag>
          <button type="button" className="pt-link na-link" onClick={() => h.join(v.id)}>
            View details<span className="pt-sr">, {v.name}{v.when ? `, ${shortDay(v.when)}` : ""}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function NordicSteps({ b }: { b: BookModel }) {
  return (
    <ol className="na-steps" aria-label="Booking steps">
      {STEP_NAMES.map((name, i) => {
        const st = stepState(b, i);
        return (
          <li key={name} className={`is-${st}`} aria-current={st === "on" ? "step" : undefined}>
            <span className="na-steps__n" aria-hidden>
              {i + 1}
            </span>
            {name}
            {st === "done" ? <span className="pt-sr">, done</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function NordicBook({ b }: { b: BookModel }) {
  const first = b.strip[0]!;
  const last = b.strip[b.strip.length - 1]!;
  const groups = [
    { key: "morning", label: "Morning", slots: b.slots.filter((s) => s.startMin < 720) },
    { key: "afternoon", label: "Afternoon", slots: b.slots.filter((s) => s.startMin >= 720 && s.startMin < 990) },
    { key: "evening", label: "Evening", slots: b.slots.filter((s) => s.startMin >= 990) },
  ].filter((g) => g.slots.length > 0);
  const parts = b.timeStr ? clockParts(b.timeStr) : null;
  return (
    <div className="ptn-wrap">
      <div className="na-bhead">
        <div>
          <button type="button" className="pt-link na-link na-back" onClick={b.back}>
            <PtIcon name="arrowLeft" size={16} />
            Appointments
          </button>
          <p className="pt-kicker">Book an appointment</p>
          <h1 className="na-h1">{b.picking ? "Choose a doctor" : "Choose a time"}</h1>
        </div>
        <NordicSteps b={b} />
      </div>

      <div className="na-bgrid">
        <div className="na-bmain">
          {b.picking ? (
            <section className="na-section na-section--first" aria-labelledby="na-docs">
              <div className="na-section__bar">
                <h2 className="pt-kicker" id="na-docs">
                  Select a doctor
                </h2>
              </div>
              {b.docState !== "list" ? (
                <DoctorListState b={b} />
              ) : (
                <ul className="na-docs">
                  {b.doctors.map((d) => {
                    const fee = b.feeFor(d);
                    const hosp = hospitalOf(d.hospital);
                    const current = b.doctor?.id === d.id;
                    return (
                      <li key={d.id}>
                        <button type="button" className="na-doc" aria-pressed={current} onClick={() => b.chooseDoctor(d.id)}>
                          <Avatar name={d.name} initials={d.initials} photo={d.avatarUrl} />
                          <span className="na-doc__text">
                            <strong>{d.name}</strong>
                            <span>
                              {doctorLine(d)}
                              {hosp ? ` · ${hosp}` : ""}
                            </span>
                          </span>
                          {fee != null ? <span className="na-doc__fee">{rupees(fee)}</span> : null}
                          <PtIcon name={current ? "check" : "arrowRight"} size={18} className="na-doc__go" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : (
            <>
              <div className="na-docrow">
                <Avatar name={b.doctor!.name} initials={b.doctor!.initials} photo={b.doctor!.avatarUrl} />
                <div className="na-docrow__text">
                  <strong>{b.doctor!.name}</strong>
                  <span>
                    {[doctorLine(b.doctor!), `Online consultation, ${VISIT_MINUTES} minutes`].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <button type="button" className="pt-link na-link" onClick={b.changeDoctor}>
                  Change doctor
                </button>
              </div>

              <section className="na-section" aria-labelledby="na-date">
                <div className="na-section__bar">
                  <h2 className="pt-kicker" id="na-date">
                    {rangeLabel(first, last)}
                  </h2>
                  <div className="na-arrows">
                    <button type="button" className="na-arrow" aria-label="Earlier dates" disabled={!b.canStripBack} onClick={b.stripBack}>
                      <PtIcon name="chevronLeft" size={18} strokeWidth={1.9} />
                    </button>
                    <button type="button" className="na-arrow" aria-label="Later dates" onClick={b.stripNext}>
                      <PtIcon name="chevronRight" size={18} strokeWidth={1.9} />
                    </button>
                  </div>
                </div>
                <div className="na-days" role="group" aria-label="Choose a date">
                  {b.strip.map((d) => {
                    const iso = isoDay(d);
                    const isToday = iso === b.todayIso;
                    return (
                      <button
                        key={iso}
                        type="button"
                        className={`na-day${isToday ? " is-today" : ""}`}
                        aria-pressed={b.dateStr === iso}
                        aria-label={dayAria(d, b.todayIso)}
                        disabled={iso < b.todayIso}
                        onClick={() => b.pickDate(iso)}
                      >
                        <small>{isToday ? "Today" : d.toLocaleDateString("en-GB", { weekday: "short" })}</small>
                        <strong className="pt-num">{d.getDate()}</strong>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="na-section" aria-labelledby="na-time">
                <div className="na-section__bar">
                  <h2 className="pt-kicker" id="na-time">
                    {b.date ? (
                      <>
                        {longDay(b.date)} · <b>{VISIT_MINUTES} minutes</b>
                      </>
                    ) : (
                      "Time"
                    )}
                  </h2>
                </div>
                <SlotStatus b={b} />
                {showSlots(b) ? (
                  <div className="na-times">
                    {groups.map((g) => (
                      <div className="na-tcol" key={g.key} role="group" aria-labelledby={`na-t-${g.key}`}>
                        <h3 id={`na-t-${g.key}`}>{g.label}</h3>
                        <ul className="na-tlist">
                          {g.slots.map((s) => {
                            const on = b.timeStr === s.label;
                            return (
                              <li key={s.label}>
                                <button
                                  type="button"
                                  className="na-slot"
                                  aria-pressed={on}
                                  aria-label={slotAria(s)}
                                  disabled={!s.open}
                                  onClick={() => b.pickTime(s.label)}
                                >
                                  <span>{s.label}</span>
                                  {on ? <PtIcon name="check" size={18} strokeWidth={2.4} /> : null}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : null}
                <TimeZoneNote className="na-tz" />
              </section>
            </>
          )}
        </div>

        <aside className="na-ticket" aria-labelledby="na-sum">
          <h2 className="pt-kicker" id="na-sum">
            Your visit
          </h2>
          {parts && b.start ? (
            <p className="na-ticket__time">
              <span className="pt-num">{parts.hm}</span>
              <small>{parts.ap}</small>
            </p>
          ) : null}
          <p className="na-ticket__date">
            {b.date ? fullDate(b.date) : b.picking ? "Choose a doctor first" : "Pick a date and a time"}
          </p>
          <dl className="na-ticket__dl">
            <div>
              <dt>Doctor</dt>
              <dd>{b.doctor && !b.picking ? b.doctor.name : "Not chosen yet"}</dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd>{b.start ? timeRange(b.start, VISIT_MINUTES) : "—"}</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>Online consultation</dd>
            </div>
            {b.fee != null && !b.picking ? (
              <div>
                <dt>Fee</dt>
                <dd>{rupees(b.fee)}</dd>
              </div>
            ) : null}
          </dl>
          <ConfirmButton b={b} className="pt-btn pt-btn--primary pt-btn--block na-confirm" />
          <p className="pt-note">{invoiceNote(b.picking ? null : b.fee)}</p>
          <SecureNote />
        </aside>
      </div>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborHub({ h }: { h: HubModel }) {
  const detailRef = useRef<HTMLDivElement | null>(null);
  const v = h.selected;
  const pick = (id: string) => {
    h.select(id);
    revealOnNarrow(detailRef.current);
  };
  const groups: Array<{ key: string; title: string; list: Visit[] }> = [
    { key: "up", title: "Upcoming", list: h.upcoming },
    { key: "past", title: "Past", list: h.showAllPast ? h.past : h.past.slice(0, PAST_PREVIEW) },
    { key: "declined", title: "Declined", list: h.declined },
  ];
  const crumbs = ["Appointments", v ? (v.when ? `Visit on ${shortDay(v.when)}` : `Visit with ${v.name}`) : "Overview"];
  return (
    <div className="pth-split">
      <section className="pth-list" aria-label="Your visits">
        <div className="pth-list__head">
          <p className="ha-kicker">
            {h.loading
              ? "Loading…"
              : h.upcoming.length === 1
                ? "1 upcoming visit"
                : `${h.upcoming.length} upcoming visits`}
            {h.requests > 0 ? ` · ${h.requests} waiting for you` : ""}
          </p>
          <h1 className="pt-h1 ha-h1" id="ha-title">
            Appointments
          </h1>
          {h.canBook ? (
            <button type="button" className="pt-btn pt-btn--primary pt-btn--block ha-book" onClick={() => h.book()}>
              <PtIcon name="plus" size={16} strokeWidth={2.2} />
              Book appointment
            </button>
          ) : null}
        </div>

        <HubError h={h} className="ha-error" />

        {h.loading ? (
          <p className="ha-none" role="status">
            Loading appointments…
          </p>
        ) : (
          groups.map((g) =>
            g.key !== "up" && g.list.length === 0 ? null : (
              <div className="pth-group" key={g.key}>
                <h2>
                  {g.title} <span>{g.key === "past" ? h.past.length : g.list.length}</span>
                </h2>
                {g.list.length === 0 ? (
                  <p className="ha-none">No upcoming appointments.</p>
                ) : (
                  <ul className="pth-rows">
                    {g.list.map((x) => (
                      <li key={x.id}>
                        {/* eslint-disable-next-line react-hooks/refs -- pick reads detailRef only when the row is clicked, never during render */}
                        <button type="button" className="pth-row" aria-current={v?.id === x.id ? "true" : undefined} onClick={() => pick(x.id)}>
                          <Avatar name={x.name} photo={x.photo} size="sm" tone={x.upcoming ? "info" : undefined} />
                          <span className="pth-row__body">
                            <span className="pth-row__top">
                              <strong>{x.name}</strong>
                              {x.when ? <time dateTime={x.when.toISOString()}>{dayLabel(x.when, h.now)}</time> : null}
                            </span>
                            <span className="ha-sub">
                              {[x.when ? clock(x.when) : "", x.line].filter(Boolean).join(" · ")}
                            </span>
                            <Tag tone={x.tone}>{x.label}</Tag>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {g.key === "past" && h.past.length > PAST_PREVIEW ? (
                  <button type="button" className="pt-link ha-more" aria-expanded={h.showAllPast} onClick={h.togglePast}>
                    {h.showAllPast ? "Show fewer" : `Show all ${h.past.length}`}
                  </button>
                ) : null}
              </div>
            )
          )
        )}
        <p className="pth-list__foot">Not for emergencies. In an emergency, call 112.</p>
      </section>

      <div className="pth-detail" ref={detailRef}>
        <PtBar crumbs={crumbs} />
        <div className="pth-body">
          {h.loading ? (
            <p className="pt-muted">Loading appointments…</p>
          ) : v ? (
            <>
              <section className="ha-visit" aria-labelledby="ha-visit-title">
                <div className="ha-visit__grid">
                  <div>
                    <div className="ha-visit__meta">
                      <Tag tone={v.tone}>{v.label}</Tag>
                      <span className="ha-visit__type">
                        <PtIcon name="video" size={15} />
                        Online consultation · {v.minutes} minutes
                      </span>
                    </div>
                    <h2 className="ha-visit__date" id="ha-visit-title">
                      {v.when ? longDay(v.when) : "Time to be confirmed"}
                    </h2>
                    {v.when ? (
                      <p className="ha-visit__time pt-num">
                        {timeRange(v.when, v.minutes)} · {v.when.getFullYear()}
                      </p>
                    ) : null}
                  </div>
                  {v.upcoming && v.when ? <HarborCount when={v.when} now={h.now} /> : null}
                </div>
                {v.note ? (
                  <p className="ha-visit__note">
                    <PtIcon name="info" size={15} />
                    {v.note}
                    {v.note === "Waiting for your answer" ? ". Open the consultation to approve or decline it." : "."}
                  </p>
                ) : null}
                <div className="ha-visit__foot">
                  <div className="ha-person">
                    <Avatar name={v.name} photo={v.photo} tone="info" />
                    <div>
                      <strong>{v.name}</strong>
                      <span>{[v.line, v.hospital].filter(Boolean).join(" · ")}</span>
                    </div>
                  </div>
                  {h.canBook && v.doctorId ? (
                    <button type="button" className="pt-btn pt-btn--ghost" onClick={() => h.book(v.doctorId)}>
                      {v.upcoming ? "Reschedule" : "Book again"}
                    </button>
                  ) : null}
                  <button type="button" className="pt-btn pt-btn--primary" onClick={() => h.join(v.id)}>
                    Open consultation
                  </button>
                </div>
              </section>

              <section className="pt-card ha-facts" aria-labelledby="ha-facts-title">
                <div className="pt-card__head">
                  <h3 className="pt-card__title" id="ha-facts-title">
                    Visit details
                  </h3>
                </div>
                <dl>
                  <div>
                    <dt>{v.line === "Patient" ? "Patient" : "Doctor"}</dt>
                    <dd>{v.name}</dd>
                  </div>
                  {v.line && v.line !== "Patient" ? (
                    <div>
                      <dt>Specialty</dt>
                      <dd>{v.line}</dd>
                    </div>
                  ) : null}
                  {v.hospital ? (
                    <div>
                      <dt>Clinic</dt>
                      <dd>{v.hospital}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Date</dt>
                    <dd>{v.when ? fullDate(v.when) : "Not set"}</dd>
                  </div>
                  <div>
                    <dt>Time</dt>
                    <dd>{v.when ? timeRange(v.when, v.minutes) : "Not set"}</dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd>{v.note ? `${v.label} · ${v.note.toLowerCase()}` : v.label}</dd>
                  </div>
                  <div>
                    <dt>Messages</dt>
                    <dd>{v.messages === 0 ? "None yet" : v.messages}</dd>
                  </div>
                </dl>
              </section>
            </>
          ) : (
            <section className="ha-visit ha-visit--empty" aria-labelledby="ha-empty">
              <h2 className="ha-visit__date" id="ha-empty">
                No appointments yet
              </h2>
              <p className="ha-visit__time">
                {h.canBook ? "Pick a doctor and a time that suits you." : "New visit requests will show here."}
              </p>
              {h.canBook ? (
                <div className="ha-visit__foot">
                  <button type="button" className="pt-btn pt-btn--primary" onClick={() => h.book()}>
                    Book appointment
                  </button>
                </div>
              ) : null}
            </section>
          )}
        </div>
        <p className="pth-foot">Agents Assemble · Doctors &amp; Patients</p>
      </div>
    </div>
  );
}

function HarborCount({ when, now }: { when: Date; now: Date }) {
  const days = daysFromToday(when, now);
  if (days < 0) return null;
  if (days === 0) {
    return (
      <p className="ha-count ha-count--today">
        <strong>Today</strong>
      </p>
    );
  }
  return (
    <p className="ha-count">
      <strong className="pt-num">{days}</strong>
      <span>
        {days === 1 ? "day" : "days"}
        <br />
        to go
      </span>
    </p>
  );
}

function HarborHours({ b }: { b: BookModel }) {
  const hours = [...new Set(b.slots.map((s) => Math.floor(s.startMin / 60)))].sort((x, y) => x - y);
  const minutes = [...new Set(b.slots.map((s) => s.startMin % 60))].sort((x, y) => x - y);
  const hourName = (h: number) => `${h % 12 || 12} ${h >= 12 ? "PM" : "AM"}`;
  return (
    <div className="ha-hours">
      {hours.map((hr) => (
        <div className="ha-hcol" key={hr} role="group" aria-label={hourName(hr)}>
          <span className="ha-hcol__h" aria-hidden>
            {hourName(hr)}
          </span>
          {minutes.map((mm) => {
            const s = b.slots.find((x) => x.startMin === hr * 60 + mm);
            if (!s) {
              return (
                <span className="ha-none-cell" key={mm} aria-hidden>
                  —
                </span>
              );
            }
            const on = b.timeStr === s.label;
            return (
              <button
                key={mm}
                type="button"
                className={`ha-slot${on ? " is-on" : ""}`}
                aria-pressed={on}
                aria-label={slotAria(s)}
                disabled={!s.open}
                onClick={() => b.pickTime(s.label)}
              >
                {clockParts(s.label).hm}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function HarborBook({ b }: { b: BookModel }) {
  const detailRef = useRef<HTMLDivElement | null>(null);
  const cells = monthCells(b.month, 1);
  const shown = b.picking ? null : b.doctor;
  const choose = (id: string) => {
    b.chooseDoctor(id);
    revealOnNarrow(detailRef.current);
  };
  const stepNo = b.step;
  return (
    <div className="pth-split">
      <section className="pth-list" aria-labelledby="ha-bk">
        <div className="pth-list__head">
          <button type="button" className="pt-link ha-back" onClick={b.back}>
            <PtIcon name="arrowLeft" size={15} />
            Appointments
          </button>
          <p className="ha-kicker">Book an appointment · Step {stepNo} of 3</p>
          <h1 className="pt-h1 ha-h1" id="ha-bk">
            Pick a doctor and a time
          </h1>
          <ol className="ha-steps" aria-label="Booking steps">
            {STEP_NAMES.map((name, i) => {
              const st = stepState(b, i);
              return (
                <li key={name} className={`is-${st}`} aria-current={st === "on" ? "step" : undefined}>
                  {name}
                  {st === "done" ? <span className="pt-sr">, done</span> : null}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="pth-group">
          <h2>
            Doctors <span>{b.docState === "list" ? b.doctors.length : ""}</span>
          </h2>
          {b.docState !== "list" ? (
            <DoctorListState b={b} className="ha-docstate" />
          ) : (
            <ul className="pth-rows">
              {b.doctors.map((d) => {
                const fee = b.feeFor(d);
                const current = !b.picking && b.doctor?.id === d.id;
                return (
                  <li key={d.id}>
                    <button type="button" className="pth-row" aria-current={current ? "true" : undefined} onClick={() => choose(d.id)}>
                      <Avatar name={d.name} initials={d.initials} photo={d.avatarUrl} tone={current ? "accent" : undefined} />
                      <span className="pth-row__body">
                        <span className="pth-row__top">
                          <strong>{d.name}</strong>
                          {fee != null ? <b>{rupees(fee)}</b> : null}
                        </span>
                        <span className="ha-sub">{doctorLine(d) || "Doctor"}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <p className="pth-list__foot">Every visit is an online consultation of {VISIT_MINUTES} minutes.</p>
      </section>

      <div className="pth-detail" ref={detailRef}>
        <PtBar crumbs={["Appointments", "New booking"]} />
        <div className="pth-body">
          {!shown ? (
            <section className="ha-visit ha-visit--empty" aria-labelledby="ha-pick">
              <h2 className="ha-visit__date" id="ha-pick">
                Choose a doctor
              </h2>
              <p className="ha-visit__time">Pick a doctor from the list to see their open times.</p>
            </section>
          ) : (
            <>
              <div className="ha-dochead">
                <Avatar name={shown.name} initials={shown.initials} photo={shown.avatarUrl} size="lg" tone="accent" />
                <div className="ha-dochead__text">
                  <h2>{shown.name}</h2>
                  {doctorLine(shown) ? (
                    <p>
                      {shown.verified ? <PtIcon name="shieldCheck" size={15} /> : null}
                      {doctorLine(shown)}
                    </p>
                  ) : null}
                </div>
                <div className="ha-chips">
                  <Tag tone="line">
                    <PtIcon name="video" size={13} />
                    Online
                  </Tag>
                  <Tag tone="line">{VISIT_MINUTES} minutes</Tag>
                  {b.fee != null ? <Tag tone="line">{rupees(b.fee)}</Tag> : null}
                </div>
              </div>

              <section className="pt-card ha-calcard" aria-labelledby="ha-cal">
                <div className="ha-cal__bar">
                  <h3 id="ha-cal">{monthLabel(b.month)}</h3>
                  <button type="button" className="ha-arrow" aria-label="Previous month" disabled={!b.canPrevMonth} onClick={b.prevMonth}>
                    <PtIcon name="chevronLeft" size={17} />
                  </button>
                  <button type="button" className="ha-arrow" aria-label="Next month" onClick={b.nextMonth}>
                    <PtIcon name="chevronRight" size={17} />
                  </button>
                </div>
                <div className="ha-cal" role="group" aria-label={`Choose a date, ${monthLabel(b.month)}`}>
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                    <span key={d} className="ha-cal__dow" aria-hidden>
                      {d}
                    </span>
                  ))}
                  {cells.map((c, i) =>
                    c == null ? (
                      <span key={`e-${i}`} aria-hidden />
                    ) : (
                      <button
                        key={c.iso}
                        type="button"
                        className={`ha-day${c.iso === b.todayIso ? " is-today" : ""}${b.dateStr === c.iso ? " is-on" : ""}`}
                        aria-pressed={b.dateStr === c.iso}
                        aria-label={dayAria(c.date, b.todayIso)}
                        disabled={c.iso < b.todayIso}
                        onClick={() => b.pickDate(c.iso)}
                      >
                        {c.date.getDate()}
                      </button>
                    )
                  )}
                </div>
                <TimeZoneNote className="ha-tz" />
              </section>

              <section className="pt-card ha-timecard" aria-labelledby="ha-time">
                <div className="pt-card__head">
                  <h3 className="pt-card__title" id="ha-time">
                    {b.date ? `${longDay(b.date)} · choose a time` : "Choose a time"}
                  </h3>
                  <Tag tone="line">{VISIT_MINUTES} minutes each</Tag>
                </div>
                <SlotStatus b={b} />
                {showSlots(b) ? (
                  <>
                    <HarborHours b={b} />
                    <div className="ha-legend" aria-hidden>
                      <span>
                        <i />
                        Open
                      </span>
                      <span>
                        <i className="is-on" />
                        Your choice
                      </span>
                      <span>
                        <i className="is-booked" />
                        Booked
                      </span>
                      <span>
                        <i className="is-none" />
                        Not offered
                      </span>
                    </div>
                  </>
                ) : null}
              </section>

              <section className="pt-card ha-confirm" aria-labelledby="ha-sum">
                <h3 className="pt-sr" id="ha-sum">
                  Your booking
                </h3>
                <dl>
                  <div>
                    <dt>Doctor</dt>
                    <dd>{shown.name}</dd>
                  </div>
                  <div>
                    <dt>Date</dt>
                    <dd>{b.date ? dayLabel(b.date, b.today) : "Not chosen"}</dd>
                  </div>
                  <div>
                    <dt>Time</dt>
                    <dd>{b.start ? timeRange(b.start, VISIT_MINUTES) : "Not chosen"}</dd>
                  </div>
                  {b.fee != null ? (
                    <div>
                      <dt>Fee</dt>
                      <dd>{rupees(b.fee)}</dd>
                    </div>
                  ) : null}
                </dl>
                <ConfirmButton b={b} className="pt-btn pt-btn--primary ha-confirm__btn" icon="arrow" />
                <div className="ha-confirm__notes">
                  <p className="pt-note">{invoiceNote(b.fee)}</p>
                  <SecureNote />
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageHead({ title, sub, action }: { title: string; sub: string; action?: ReactNode }) {
  return (
    <header className="sa-head">
      <span className="sa-head__ico" aria-hidden>
        <PtIcon name="calendar" size={22} strokeWidth={1.7} />
      </span>
      <div className="sa-head__text">
        <h1 className="sa-head__title">{title}</h1>
        <p className="sa-head__sub">
          <PtIcon name="leaf" size={16} strokeWidth={1.6} />
          {sub}
        </p>
      </div>
      {action}
    </header>
  );
}

function SageHub({ h }: { h: HubModel }) {
  const past = h.showAllPast ? h.past : h.past.slice(0, PAST_PREVIEW);
  return (
    <div className="sa">
      <SageHead
        title="Appointments"
        sub={h.canBook ? "Your wellness journey, one step at a time." : "Visits and requests from your patients."}
        action={
          h.canBook ? (
            <button type="button" className="pt-btn pt-btn--primary sa-head__cta" onClick={() => h.book()}>
              <PtIcon name="plus" size={16} strokeWidth={2.2} />
              Book new appointment
            </button>
          ) : null
        }
      />

      <HubError h={h} />

      <section className="sa-section" aria-labelledby="sa-up" aria-busy={h.loading || undefined}>
        <div className="sa-section__head">
          <h2 className="sa-h2" id="sa-up">
            Upcoming appointments
          </h2>
          {!h.loading && h.requests > 0 ? (
            <Tag tone="warn">{h.requests === 1 ? "1 request waiting" : `${h.requests} requests waiting`}</Tag>
          ) : null}
        </div>
        {h.loading ? (
          <p className="pt-muted" role="status">
            Loading appointments…
          </p>
        ) : h.upcoming.length === 0 ? (
          <div className="pt-card sa-empty">
            <p>No upcoming appointments.</p>
            {h.canBook ? (
              <button type="button" className="pt-btn pt-btn--primary" onClick={() => h.book()}>
                Book your first visit
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="sa-cards">
            {h.upcoming.map((v) => (
              <li key={v.id} className="pt-card sa-vcard">
                <div className="sa-vcard__top">
                  <span className="sa-date" aria-hidden>
                    <small>{v.when ? v.when.toLocaleDateString("en-GB", { month: "short" }) : "TBC"}</small>
                    <strong>{v.when ? v.when.getDate() : "—"}</strong>
                  </span>
                  <Tag tone={v.tone === "info" ? "ok" : v.tone}>{v.label}</Tag>
                </div>
                <div className="sa-person">
                  <Avatar name={v.name} photo={v.photo} />
                  <div>
                    <h3>{v.name}</h3>
                    <span>{v.line}</span>
                  </div>
                </div>
                <ul className="sa-when">
                  <li>
                    <PtIcon name="calendar" size={16} />
                    {v.when ? fullDate(v.when) : "Time to be confirmed"}
                  </li>
                  {v.when ? (
                    <li>
                      <PtIcon name="clock" size={16} />
                      {timeRange(v.when, v.minutes)}
                    </li>
                  ) : null}
                  {v.hospital ? (
                    <li>
                      <PtIcon name="building" size={16} />
                      {v.hospital}
                    </li>
                  ) : null}
                  {v.note ? (
                    <li className="sa-when__note">
                      <PtIcon name="info" size={16} />
                      {v.note}
                    </li>
                  ) : null}
                </ul>
                <button type="button" className="pt-btn pt-btn--primary pt-btn--block" onClick={() => h.join(v.id)}>
                  View details<span className="pt-sr">, visit with {v.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {!h.loading && (h.past.length > 0 || h.declined.length > 0) ? (
        <div className={`sa-lists${h.past.length > 0 && h.declined.length > 0 ? " sa-lists--two" : ""}`}>
          {h.past.length > 0 ? (
            <section className="pt-card sa-listcard" aria-labelledby="sa-past">
              <div className="pt-card__head">
                <span className="sa-ico sa-ico--sage" aria-hidden>
                  <PtIcon name="checkCircle" size={17} />
                </span>
                <h2 className="sa-card__title" id="sa-past">
                  Past visits
                </h2>
                <span className="sa-count">{h.past.length}</span>
              </div>
              <SageRows h={h} list={past} />
              {h.past.length > PAST_PREVIEW ? (
                <button type="button" className="pt-link sa-more" aria-expanded={h.showAllPast} onClick={h.togglePast}>
                  {h.showAllPast ? "Show fewer" : `Show all ${h.past.length}`}
                </button>
              ) : null}
            </section>
          ) : null}
          {h.declined.length > 0 ? (
            <section className="pt-card sa-listcard" aria-labelledby="sa-declined">
              <div className="pt-card__head">
                <span className="sa-ico sa-ico--blush" aria-hidden>
                  <PtIcon name="xCircle" size={17} />
                </span>
                <h2 className="sa-card__title" id="sa-declined">
                  Declined
                </h2>
                <span className="sa-count">{h.declined.length}</span>
              </div>
              <SageRows h={h} list={h.declined} />
            </section>
          ) : null}
        </div>
      ) : null}

      {h.canBook ? (
        <div className="sa-banner">
          <span className="sa-banner__ico" aria-hidden>
            <PtIcon name="leaf" size={15} />
          </span>
          <p>
            <strong>Stay on track with your health goals.</strong> <span>Regular check-ups help you lead a healthier life.</span>
          </p>
          <SageSprig className="sa-banner__sprig" />
        </div>
      ) : null}
    </div>
  );
}

function SageRows({ h, list }: { h: HubModel; list: Visit[] }) {
  return (
    <ul className="sa-rows">
      {list.map((v) => (
        <li key={v.id}>
          <button type="button" className="sa-row" onClick={() => h.join(v.id)}>
            <Avatar name={v.name} photo={v.photo} size="sm" />
            <span className="sa-row__text">
              <strong>{v.name}</strong>
              <span>{[v.line, v.when ? dayLabel(v.when, h.now) : ""].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="sa-row__go">
              View<span className="pt-sr"> details, {v.name}</span>
              <PtIcon name="chevronRight" size={16} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SageSteps({ b }: { b: BookModel }) {
  return (
    <ol className="sa-steps" aria-label="Booking steps">
      {STEP_NAMES.map((name, i) => {
        const st = stepState(b, i);
        return (
          <li key={name} className={`sa-step is-${st}`} aria-current={st === "on" ? "step" : undefined}>
            {i > 0 ? <span className="sa-step__line" aria-hidden /> : null}
            <span className="sa-step__n" aria-hidden>
              {st === "done" ? <PtIcon name="check" size={15} strokeWidth={2.4} /> : i + 1}
            </span>
            <span className="sa-step__name">
              {name}
              {st === "done" ? <span className="pt-sr">, done</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function SageBook({ b }: { b: BookModel }) {
  const cells = monthCells(b.month, 0);
  const d = b.picking ? null : b.doctor;
  return (
    <div className="sa sa--book">
      <SageHead title="Book an appointment" sub="Schedule time with your preferred doctor." />
      <SageSteps b={b} />

      {b.picking || !d ? (
        <section className="pt-card sa-docs" aria-labelledby="sa-docs-title">
          <h2 className="sa-panel__title" id="sa-docs-title">
            Select a doctor
          </h2>
          {b.docState !== "list" ? (
            <DoctorListState b={b} />
          ) : (
            <ul className="sa-doclist">
              {b.doctors.map((x) => {
                const fee = b.feeFor(x);
                const current = b.doctor?.id === x.id;
                return (
                  <li key={x.id}>
                    <button type="button" className="sa-doc" aria-pressed={current} onClick={() => b.chooseDoctor(x.id)}>
                      <Avatar name={x.name} initials={x.initials} photo={x.avatarUrl} />
                      <span className="sa-doc__text">
                        <strong>{x.name}</strong>
                        <span>{[doctorLine(x), hospitalOf(x.hospital)].filter(Boolean).join(" · ")}</span>
                      </span>
                      {fee != null ? <span className="sa-doc__fee">{rupees(fee)}</span> : null}
                      <PtIcon name={current ? "checkCircle" : "chevronRight"} size={18} className="sa-doc__go" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <>
          <p className="sa-with">
            <span>
              With <strong>{d.name}</strong>
              {d.specialty ? ` · ${d.specialty}` : ""}
              {b.fee != null ? ` · ${rupees(b.fee)} per visit` : ""}
            </span>
            <button type="button" className="pt-link sa-change" onClick={b.changeDoctor}>
              Change<span className="pt-sr"> doctor</span>
            </button>
          </p>

          <div className="sa-panels">
            <section className="pt-card sa-panel" aria-labelledby="sa-date-title">
              <h2 className="sa-panel__title" id="sa-date-title">
                Select a date
              </h2>
              <p className="sa-panel__sub">Today is {longDay(b.today)}.</p>
              <div className="sa-cal__bar">
                <button type="button" className="sa-cal__nav" aria-label="Previous month" disabled={!b.canPrevMonth} onClick={b.prevMonth}>
                  <PtIcon name="chevronLeft" size={18} strokeWidth={2} />
                </button>
                <span className="sa-cal__month" aria-live="polite">
                  {monthLabel(b.month)}
                </span>
                <button type="button" className="sa-cal__nav" aria-label="Next month" onClick={b.nextMonth}>
                  <PtIcon name="chevronRight" size={18} strokeWidth={2} />
                </button>
              </div>
              <div className="sa-cal" role="group" aria-label={`Choose a date, ${monthLabel(b.month)}`}>
                {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((x) => (
                  <span key={x} className="sa-cal__dow" aria-hidden>
                    {x}
                  </span>
                ))}
                {cells.map((c, i) =>
                  c == null ? (
                    <span key={`e-${i}`} aria-hidden />
                  ) : (
                    <button
                      key={c.iso}
                      type="button"
                      className={`sa-day${c.iso === b.todayIso ? " is-today" : ""}${b.dateStr === c.iso ? " is-on" : ""}`}
                      aria-pressed={b.dateStr === c.iso}
                      aria-label={dayAria(c.date, b.todayIso)}
                      disabled={c.iso < b.todayIso}
                      onClick={() => b.pickDate(c.iso)}
                    >
                      {c.date.getDate()}
                    </button>
                  )
                )}
              </div>
              <TimeZoneNote className="sa-tz" />
            </section>

            <section className="pt-card sa-panel" aria-labelledby="sa-time-title">
              <h2 className="sa-panel__title" id="sa-time-title">
                Select a time
              </h2>
              <p className="sa-panel__sub">
                {b.date ? `Available times for ${longDay(b.date)} · ${VISIT_MINUTES} minutes each.` : "Pick a date to see available slots."}
              </p>
              {b.date ? <SlotStatus b={b} className="sa-slotmsg" /> : null}
              {showSlots(b) ? (
                <div className="sa-slots" role="group" aria-label={b.date ? `Times on ${longDay(b.date)}` : "Times"}>
                  {b.slots.map((s) => {
                    const on = b.timeStr === s.label;
                    return (
                      <button
                        key={s.label}
                        type="button"
                        className={`sa-slot${on ? " is-on" : ""}`}
                        aria-pressed={on}
                        aria-label={slotAria(s)}
                        disabled={!s.open}
                        onClick={() => b.pickTime(s.label)}
                      >
                        {on ? <PtIcon name="check" size={14} strokeWidth={2.4} /> : null}
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </section>
          </div>
        </>
      )}

      <section className="sa-bar" aria-label="Review and confirm">
        <button type="button" className="pt-btn pt-btn--ghost sa-back" onClick={b.back}>
          <PtIcon name="arrowLeft" size={16} strokeWidth={2} />
          Back
        </button>
        <div className="sa-bar__sum">
          {d ? <Avatar name={d.name} initials={d.initials} photo={d.avatarUrl} /> : null}
          <div>
            <strong>
              {b.start
                ? `${b.start.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · ${timeRange(b.start, VISIT_MINUTES)}`
                : b.date
                  ? `${shortDay(b.date)} · pick a time`
                  : d
                    ? "Pick a date and a time"
                    : "Choose a doctor first"}
            </strong>
            <span>{d ? `${d.name} · Online consultation` : "Online consultation"}</span>
          </div>
          {b.fee != null && d ? <span className="sa-bar__fee">{rupees(b.fee)}</span> : null}
        </div>
        <div className="sa-bar__cta">
          <ConfirmButton b={b} className="pt-btn pt-btn--primary" icon="calendar" />
          <SecureNote />
        </div>
      </section>
      <p className="pt-note sa-note">{invoiceNote(d ? b.fee : null)}</p>
    </div>
  );
}
