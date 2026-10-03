/**
 * Appointment and reminder helpers shared by the Doctors & Patients sections.
 * Shapes follow GET /api/platform/consultations and GET /api/platform/reminders.
 */
export type ApptRow = {
  id: string;
  status: string;
  scheduledAt?: string | null;
  startedAt?: string;
  updatedAt?: string;
  requestedById?: string | null;
  participants: Array<{
    id: string;
    name: string;
    role?: string;
    doctor?: {
      specialty?: string | null;
      hospital?: string | null;
      avatarUrl?: string | null;
      experience?: number | null;
      fee?: number | null;
      verified?: boolean | null;
    } | null;
  }>;
  messageCount?: number;
  durationMin?: number;
};

export type ApptParticipant = ApptRow["participants"][number];

export type ReminderRow = {
  id: string;
  title: string;
  body: string;
  dueAt: string | null;
  read: boolean;
  createdAt: string;
};

export type ReminderKind = "visit" | "payment" | "personal";

/** The other person in a consultation. */
export function otherOf(row: ApptRow, userId: string): ApptParticipant | undefined {
  return row.participants.find((p) => p && p.id !== userId) || row.participants[0];
}

/** "doctor" | "patient" from a participant (the API sends DOCTOR / PATIENT). */
export function participantRole(p?: ApptParticipant | null): "doctor" | "patient" | null {
  const r = String(p?.role || "").toLowerCase();
  if (r === "doctor") return "doctor";
  if (r === "patient") return "patient";
  return p?.doctor ? "doctor" : null;
}

export function apptWhen(row: ApptRow): Date | null {
  if (row.scheduledAt) return new Date(row.scheduledAt);
  if (row.startedAt) return new Date(row.startedAt);
  return null;
}

export function isUpcoming(row: ApptRow) {
  return row.status === "REQUESTED" || row.status === "ACTIVE";
}
export function isPast(row: ApptRow) {
  return row.status === "CLOSED";
}
export function isCancelled(row: ApptRow) {
  return row.status === "REJECTED";
}

/** A visit request the signed-in doctor still has to answer. */
export function isPendingRequestFor(row: ApptRow, userId: string) {
  return row.status === "REQUESTED" && Boolean(row.requestedById) && row.requestedById !== userId;
}

export function apptStatusLabel(row: ApptRow): string {
  if (isCancelled(row)) return "Declined";
  if (isPast(row)) return "Completed";
  if (row.status === "REQUESTED") return "Requested";
  return "Upcoming";
}

export function apptStatusTone(row: ApptRow): "info" | "ok" | "warn" | "danger" | "neutral" {
  if (isCancelled(row)) return "danger";
  if (isPast(row)) return "neutral";
  if (row.status === "REQUESTED") return "warn";
  return "info";
}

/** Upcoming first (soonest first), then completed and declined (latest first). */
export function sortAppointments(rows: ApptRow[]) {
  const t = (r: ApptRow) => apptWhen(r)?.getTime() ?? 0;
  const up = rows.filter(isUpcoming).sort((a, b) => t(a) - t(b));
  const past = rows.filter(isPast).sort((a, b) => t(b) - t(a));
  const cancelled = rows.filter(isCancelled).sort((a, b) => t(b) - t(a));
  return { upcoming: up, past, cancelled };
}

/** Next visit = the soonest upcoming one that has a time. */
export function nextVisitOf(rows: ApptRow[]): ApptRow | null {
  const up = rows
    .filter(isUpcoming)
    .map((r) => ({ r, t: apptWhen(r)?.getTime() ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.t - b.t);
  return up[0]?.r ?? null;
}

export function reminderKind(body: string): ReminderKind {
  const key = body.match(/^sw-auto:([^\n]+)/)?.[1] || "";
  if (key.startsWith("appt:")) return "visit";
  if (key.startsWith("pay:")) return "payment";
  return "personal";
}

/** Reminder text without the machine key line the backend adds to automatic reminders. */
export function reminderText(body: string): string {
  return body.replace(/^sw-auto:[^\n]*\n?/, "").trim();
}

export function reminderTagLabel(kind: ReminderKind): string {
  return kind === "payment" ? "Due soon" : kind === "visit" ? "Upcoming" : "Personal";
}

export function reminderTone(kind: ReminderKind): "warn" | "info" | "ok" {
  return kind === "payment" ? "warn" : kind === "visit" ? "info" : "ok";
}

/** The same title twice (an auto reminder recreated) shows once. */
export function uniqueReminders(list: ReminderRow[]): ReminderRow[] {
  const seen = new Set<string>();
  const out: ReminderRow[] = [];
  for (const r of list) {
    const key = r.title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/** Specialty line for a participant ("General Physician", or "Patient"). */
export function roleLine(p?: ApptParticipant | null): string {
  if (!p) return "";
  if (participantRole(p) === "patient") return "Patient";
  return p.doctor?.specialty || "Doctor";
}
