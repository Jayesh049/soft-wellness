"use client";

/**
 * Soft Wellness patient home — Garden Split (quote + botanical + live visit/reminders).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authorInitials, platformApi, type DoctorCard } from "./platform-api";
import type { ApptRow } from "./SoftAppointments";
import { IconBell, IconCalendar, IconClock } from "./SoftNavIcons";
import { useTrackedLoading } from "../../lib/loading-gate";
import { botanicalForToday } from "../../lib/daily-quotes";
import { DailyHero } from "./DailyHero";
import type { DailyHeroIntent } from "../../lib/daily-heroes";
import { MARKETPLACE_ENABLED } from "../../lib/features";

export type HomeNotif = {
  id: string;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  read: boolean;
  createdAt: string;
};

type Reminder = {
  id: string;
  title: string;
  body: string;
  dueAt: string | null;
  read: boolean;
  createdAt: string;
};

function otherOf(row: ApptRow, userId: string) {
  return row.participants.find((p) => p.id !== userId) || row.participants[0];
}

function apptWhen(row: ApptRow): Date | null {
  if (row.scheduledAt) return new Date(row.scheduledAt);
  if (row.startedAt) return new Date(row.startedAt);
  return null;
}

function isUpcoming(row: ApptRow) {
  return row.status === "REQUESTED" || row.status === "ACTIVE";
}

function reminderKind(body: string): "visit" | "payment" | "personal" {
  const key = body.match(/^sw-auto:([^\n]+)/)?.[1] || "";
  if (key.startsWith("appt:")) return "visit";
  if (key.startsWith("pay:")) return "payment";
  return "personal";
}

function formatVisitDate(when: Date) {
  return when.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    weekday: "long",
  });
}

function formatVisitTime(when: Date) {
  const start = when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
  const end = new Date(when.getTime() + 30 * 60 * 1000).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${start} – ${end}`;
}

export function SoftHomeDashboard({
  active,
  userId,
  userName,
  onNav,
  onJoinVisit,
  onReschedule,
  onLoadDoctors,
  canBook = true,
}: {
  active: boolean;
  userId: string;
  userName: string;
  doctors: DoctorCard[];
  notifs: HomeNotif[];
  onNav: (panel: "consult" | "doctors" | "messages" | "reminders" | "billing") => void;
  onJoinVisit: (consultId: string) => void;
  onReschedule: (doctorId?: string) => void;
  onNotifClick: (n: HomeNotif) => void;
  onLoadDoctors: () => void;
  canBook?: boolean;
}) {
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const loadedOnceRef = useRef(false);

  const botanical = useMemo(() => botanicalForToday(), []);
  useTrackedLoading(active && loading && !hydrated);

  const load = useCallback(async () => {
    const showSpinner = !hydratedRef.current;
    try {
      if (showSpinner) setLoading(true);
      const [consults, rem] = await Promise.all([
        // Visits belong to the marketplace; while it is parked there is nothing to ask for.
        MARKETPLACE_ENABLED
          ? platformApi<{ consultations?: ApptRow[] }>("/consultations")
          : Promise.resolve({ consultations: [] as ApptRow[] }),
        platformApi<{ reminders?: Reminder[] }>("/reminders").catch(() => ({ reminders: [] as Reminder[] })),
      ]);
      setRows(consults.consultations || []);
      setReminders(rem.reminders || []);
      hydratedRef.current = true;
      setHydrated(true);
    } catch {
      if (!hydratedRef.current) {
        setRows([]);
        setReminders([]);
      }
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  const onLoadDoctorsRef = useRef(onLoadDoctors);
  onLoadDoctorsRef.current = onLoadDoctors;

  useEffect(() => {
    if (!active) return;
    if (!loadedOnceRef.current) {
      loadedOnceRef.current = true;
      void load();
      onLoadDoctorsRef.current();
      return;
    }
    void load();
  }, [active, load]);

  const nextVisit = useMemo(() => {
    const upcoming = rows
      .filter(isUpcoming)
      .map((r) => ({ row: r, t: apptWhen(r)?.getTime() ?? Number.POSITIVE_INFINITY }))
      .sort((a, b) => a.t - b.t);
    return upcoming[0]?.row ?? null;
  }, [rows]);

  const nextOther = nextVisit ? otherOf(nextVisit, userId) : null;
  const when = nextVisit ? apptWhen(nextVisit) : null;
  const photo = nextOther?.doctor?.avatarUrl || "";

  const uniqueReminders = useMemo(() => {
    const seen = new Set<string>();
    const unique: Reminder[] = [];
    for (const r of reminders) {
      const key = r.title.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(r);
    }
    return unique;
  }, [reminders]);
  const reminderPreview = uniqueReminders.slice(0, 3);

  // Auto-created visit reminders describe the same visit as the Next visit card, so count it once.
  const visitReminders = uniqueReminders.filter((r) => reminderKind(r.body) === "visit").length;
  const signalCount =
    uniqueReminders.length - visitReminders + (nextVisit ? 1 : visitReminders);

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-garden">
        <DailyHero
          userName={userName}
          botanicalSrc={botanical}
          signalCount={signalCount}
          hydrated={hydrated}
          onIntent={(intent: DailyHeroIntent) => onNav(intent)}
          allowIntent={(intent) => intent === "reminders" || MARKETPLACE_ENABLED}
        />

        <aside className="sw-garden-rail">
          {MARKETPLACE_ENABLED ? (
          <article className="sw-garden-card" aria-busy={loading || undefined}>
            <header className="sw-garden-card-h">
              <IconCalendar size={16} />
              <span>Next visit</span>
            </header>
            {loading && !hydrated ? (
              <p className="sw-garden-empty">Preparing your next visit…</p>
            ) : nextVisit && nextOther && when ? (
              <>
                <div className="sw-garden-visit">
                  <div className="sw-garden-av">
                    {photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photo} alt="" />
                    ) : (
                      authorInitials(nextOther.name)
                    )}
                  </div>
                  <div>
                    <strong>{nextOther.name}</strong>
                    <span>
                      {nextOther.doctor?.specialty ||
                        (nextOther.role === "patient" ? "Patient" : "Care provider")}
                    </span>
                  </div>
                </div>
                <p className="sw-garden-when">
                  <IconCalendar size={14} /> {formatVisitDate(when)}
                </p>
                <p className="sw-garden-when">
                  <IconClock size={14} /> {formatVisitTime(when)}
                </p>
                <button type="button" className="sw-garden-cta" onClick={() => onJoinVisit(nextVisit.id)}>
                  View details →
                </button>
              </>
            ) : (
              <>
                <p className="sw-garden-empty">No visit scheduled yet.</p>
                <button
                  type="button"
                  className="sw-garden-cta"
                  onClick={() => (canBook ? onReschedule() : onNav("consult"))}
                >
                  {canBook ? "Book appointment →" : "View appointments →"}
                </button>
              </>
            )}
          </article>
          ) : null}

          <article className="sw-garden-card">
            <header className="sw-garden-card-h">
              <IconBell size={16} />
              <span>Reminders</span>
              <button type="button" className="sw-garden-viewall" onClick={() => onNav("reminders")}>
                View all
              </button>
            </header>
            {reminderPreview.length === 0 ? (
              <p className="sw-garden-empty">
                {MARKETPLACE_ENABLED
                  ? "No reminders right now — they appear from visits and billing."
                  : "No reminders right now."}
              </p>
            ) : (
              <ul className="sw-garden-rems">
                {reminderPreview.map((r) => {
                  const kind = reminderKind(r.body);
                  const due = r.dueAt ? new Date(r.dueAt) : null;
                  return (
                    <li key={r.id}>
                      <div>
                        <strong>{r.title}</strong>
                        <span>
                          {due
                            ? due.toLocaleString([], {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "Anytime"}
                        </span>
                      </div>
                      <em className={kind === "payment" ? "due" : "up"}>
                        {kind === "payment" ? "Due soon" : kind === "visit" ? "Upcoming" : "Personal"}
                      </em>
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        </aside>
      </div>
    </div>
  );
}
