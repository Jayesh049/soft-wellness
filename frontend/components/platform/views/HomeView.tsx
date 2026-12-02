"use client";

/**
 * Home for patients and doctors, in three layouts:
 *   Nordic Morning — the date in large light numerals beside hairline modules.
 *   Deep Harbor    — a list pane (today's items) and a detail pane (the next visit).
 *   Sage Journal   — a botanical hero, a rail of cards and three quick actions.
 * Same data and actions as the Soft Wellness home: consultations, reminders, the daily hero,
 * plus the amount due (patients) and visit requests (doctors).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { platformApi, type DoctorCard, type Role } from "../platform-api";
import { useTrackedLoading } from "../../../lib/loading-gate";
import { getDailyHero, type DailyHeroConfig, type DailyHeroIntent } from "../../../lib/daily-heroes";
import { MARKETPLACE_ENABLED } from "../../../lib/features";
import { usePtTheme } from "../pt/theme";
import { PtIcon, type PtIconName } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import {
  clock,
  daysFromToday,
  greetingForNow,
  greetingName,
  isoDay,
  longDay,
  relativeDay,
  rupees,
  shortDay,
  timeAgo,
  timeRange,
} from "../pt/format";
import { Avatar, PtView, SageVine, Tag } from "./common";
import { invoicePaymentNote, usePayments, usePaymentsActions } from "../payments";
import {
  apptWhen,
  isPendingRequestFor,
  nextVisitOf,
  otherOf,
  participantRole,
  reminderKind,
  reminderTagLabel,
  reminderTone,
  roleLine,
  uniqueReminders,
  type ApptParticipant,
  type ApptRow,
  type ReminderKind,
  type ReminderRow,
} from "./appt";

export type HomeNav = "consult" | "doctors" | "messages" | "reminders" | "billing" | "earnings";

export type DoctorStats = {
  consultations: number;
  activeConsultations: number;
  replies: number;
  tipsReceivedTotal: number;
  tipsReceivedCount: number;
  rating: number | null;
  ratingCount: number;
};

type Msg = { id: string; senderId: string; body: string; sentAt: string };

type BillingSummary = { amountDue: number; allUpToDate: boolean };

type Visit = {
  row: ApptRow;
  other: ApptParticipant | undefined;
  when: Date;
  minutes: number;
  daysAway: number;
};

type HomeModel = {
  role: Role;
  name: string;
  greeting: string;
  now: Date;
  hero: DailyHeroConfig;
  heroAllowed: (i: DailyHeroIntent) => boolean;
  hydrated: boolean;
  loading: boolean;
  marketplace: boolean;
  canBook: boolean;
  visit: Visit | null;
  reminders: ReminderRow[];
  signalCount: number;
  amountDue: number | null;
  /** Invoices can be paid online here (Stripe or a sandbox test payment). */
  canPay: boolean;
  /** One honest sentence about how invoices are paid on this server. */
  payNote: string;
  payReminder: ReminderRow | null;
  latest: { text: string; at: string; from: string } | null;
  requests: ApptRow[];
  stats: DoctorStats | null;
  go: (p: HomeNav) => void;
  heroGo: (i: DailyHeroIntent) => void;
  joinVisit: () => void;
  reschedule: () => void;
  book: () => void;
  ask: () => void;
};

function signalText(m: HomeModel) {
  if (!m.hydrated) return "Checking your list";
  if (m.signalCount === 0) return "Nothing waiting on your list";
  return m.signalCount === 1 ? "1 item on your list" : `${m.signalCount} items on your list`;
}

function kindIcon(kind: ReminderKind): PtIconName {
  return kind === "payment" ? "card" : kind === "visit" ? "calendar" : "feet";
}

function reminderWhen(r: ReminderRow): string {
  if (!r.dueAt) return "Anytime";
  return shortDay(new Date(r.dueAt));
}

export function HomeView({
  active,
  role,
  userId,
  userName,
  onNav,
  onJoinVisit,
  onReschedule,
  onLoadDoctors,
  onAskQuestion,
  stats,
}: {
  active: boolean;
  role: Role;
  userId: string;
  userName: string;
  doctors: DoctorCard[];
  onNav: (panel: HomeNav) => void;
  onJoinVisit: (consultId: string) => void;
  onReschedule: (doctorId?: string) => void;
  onLoadDoctors: () => void;
  /** Opens the "ask your care team" question form. */
  onAskQuestion: () => void;
  stats: DoctorStats | null;
}) {
  const { theme } = usePtTheme();
  const payments = usePayments();
  const paymentsActions = usePaymentsActions();
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [reminders, setReminders] = useState<ReminderRow[]>([]);
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const [latest, setLatest] = useState<HomeModel["latest"]>(null);
  const [loading, setLoading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const loadedOnceRef = useRef(false);
  const [hero] = useState<DailyHeroConfig>(() => getDailyHero());
  useTrackedLoading(active && loading && !hydrated);

  const load = useCallback(async () => {
    const first = !hydratedRef.current;
    try {
      if (first) setLoading(true);
      const [consults, rem, bill] = await Promise.all([
        // Visits belong to the marketplace; while it is parked there is nothing to ask for.
        MARKETPLACE_ENABLED
          ? platformApi<{ consultations?: ApptRow[] }>("/consultations")
          : Promise.resolve({ consultations: [] as ApptRow[] }),
        platformApi<{ reminders?: ReminderRow[] }>("/reminders").catch(() => ({ reminders: [] as ReminderRow[] })),
        MARKETPLACE_ENABLED && role === "patient"
          ? platformApi<{ summary?: BillingSummary; payments?: unknown }>("/billing/summary").catch(() => ({ summary: undefined }))
          : Promise.resolve({ summary: undefined }),
      ]);
      setRows(consults.consultations || []);
      setReminders(rem.reminders || []);
      // Amount due counts DUE and OVERDUE invoices only (the server leaves out VOID, a declined visit).
      setBilling(bill.summary ?? null);
      paymentsActions.fromReply(bill);
      hydratedRef.current = true;
      setHydrated(true);
    } catch {
      if (!hydratedRef.current) {
        setRows([]);
        setReminders([]);
      }
    } finally {
      if (first) setLoading(false);
    }
  }, [role, paymentsActions]);

  const onLoadDoctorsRef = useRef(onLoadDoctors);
  useLayoutEffect(() => {
    onLoadDoctorsRef.current = onLoadDoctors;
  });
  useEffect(() => {
    if (!active) return;
    if (!loadedOnceRef.current) {
      loadedOnceRef.current = true;
      onLoadDoctorsRef.current();
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches the home figures each time the section is shown; load() marks the first load as loading
    void load();
  }, [active, load]);

  const nextRow = useMemo(() => nextVisitOf(rows), [rows]);

  // The latest line from the other person in the next visit (one small request).
  useEffect(() => {
    if (!active || !MARKETPLACE_ENABLED || !nextRow || !nextRow.messageCount) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no next visit with messages means no latest line; otherwise this effect fetches it
      setLatest(null);
      return;
    }
    let cancelled = false;
    void platformApi<{ consultation?: { messages?: Msg[] } }>(`/consultations/${nextRow.id}`)
      .then((d) => {
        if (cancelled) return;
        const msgs = d.consultation?.messages || [];
        const theirs = [...msgs].reverse().find((m) => m.senderId !== userId);
        const other = otherOf(nextRow, userId);
        setLatest(theirs ? { text: theirs.body, at: theirs.sentAt, from: other?.name || "Your care team" } : null);
      })
      .catch(() => {
        if (!cancelled) setLatest(null);
      });
    return () => {
      cancelled = true;
    };
  }, [active, nextRow, userId]);

  const model = useMemo<HomeModel>(() => {
    const now = new Date();
    const unique = uniqueReminders(reminders);
    const when = nextRow ? apptWhen(nextRow) : null;
    const visit: Visit | null =
      nextRow && when
        ? { row: nextRow, other: otherOf(nextRow, userId), when, minutes: nextRow.durationMin || 30, daysAway: daysFromToday(when, now) }
        : null;
    // Auto visit reminders describe the same visit as the next-visit card, so count it once.
    const visitReminders = unique.filter((r) => reminderKind(r.body) === "visit").length;
    const signalCount = unique.length - visitReminders + (visit ? 1 : visitReminders);
    const payReminder = unique.find((r) => reminderKind(r.body) === "payment") || null;
    const marketplace = MARKETPLACE_ENABLED;
    return {
      role,
      name: greetingName(userName),
      greeting: greetingForNow(now),
      now,
      hero,
      heroAllowed: (i) => i === "reminders" || marketplace,
      hydrated,
      loading,
      marketplace,
      canBook: marketplace && role === "patient",
      visit,
      reminders: unique,
      signalCount,
      amountDue: billing ? billing.amountDue : null,
      canPay: payments.invoices,
      payNote: invoicePaymentNote(payments),
      payReminder,
      latest,
      requests: role === "doctor" ? rows.filter((r) => isPendingRequestFor(r, userId)) : [],
      stats: role === "doctor" ? stats : null,
      go: onNav,
      heroGo: (i) => onNav(i),
      joinVisit: () => visit && onJoinVisit(visit.row.id),
      reschedule: () => {
        const doc = visit?.other;
        onReschedule(doc && role === "patient" ? doc.id : undefined);
      },
      book: () => onReschedule(),
      ask: onAskQuestion,
    };
  }, [reminders, nextRow, userId, role, userName, hero, hydrated, loading, billing, payments, latest, rows, stats, onNav, onJoinVisit, onReschedule, onAskQuestion]);

  return (
    <PtView active={active} label="Home" className={`pt-home pt-home--${theme}`}>
      {theme === "harbor" ? <HarborHome m={model} /> : theme === "sage" ? <SageHome m={model} /> : <NordicHome m={model} />}
    </PtView>
  );
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicHome({ m }: { m: HomeModel }) {
  const day = String(m.now.getDate()).padStart(2, "0");
  const weekday = m.now.toLocaleDateString("en-GB", { weekday: "long" });
  const monthYear = m.now.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return (
    <div className="ptn-wrap">
      <div className="nh-split">
        <section className="nh-day" aria-label="Today">
          <p className="pt-kicker">Today</p>
          <p className="nh-day__num pt-num" aria-hidden>
            {day}
          </p>
          <p className="nh-day__name">
            {weekday}
            <span>{monthYear}</span>
          </p>
          <h1 className="nh-greet" id="nh-greet">
            {m.greeting}
            {m.name ? `, ${m.name}` : ""}.
          </h1>
          <p className="nh-head">{m.hero.headline}</p>
          <p className="nh-desc">{m.hero.description}</p>
          <div className="nh-actions">
            <button type="button" className="pt-btn pt-btn--primary" data-hero-action="primary" onClick={() => m.heroGo(m.hero.primaryIntent)}>
              {m.hero.primaryLabel}
            </button>
            {m.marketplace ? (
              <button type="button" className="pt-link" onClick={() => m.go("consult")}>
                View appointments
                <PtIcon name="arrowRight" size={16} />
              </button>
            ) : m.heroAllowed(m.hero.secondaryIntent) ? (
              <button type="button" className="pt-link" data-hero-action="secondary" onClick={() => m.heroGo(m.hero.secondaryIntent)}>
                {m.hero.secondaryLabel}
                <PtIcon name="arrowRight" size={16} />
              </button>
            ) : null}
          </div>
        </section>

        <div className="nh-mods">
          {m.marketplace ? (
            <section className="nh-mod" aria-labelledby="nh-m-visit" aria-busy={m.loading || undefined}>
              <h2 className="pt-kicker" id="nh-m-visit">
                Next visit
              </h2>
              <div className="nh-mod__body">
                {!m.hydrated && m.loading ? (
                  <p className="pt-muted">Looking for your next visit…</p>
                ) : m.visit ? (
                  <>
                    <div className="nh-visit">
                      <span className="nh-visit__date pt-num" aria-hidden>
                        {String(m.visit.when.getDate()).padStart(2, "0")}
                      </span>
                      <div className="nh-visit__meta">
                        <strong>
                          {longDay(m.visit.when)} · {timeRange(m.visit.when, m.visit.minutes)}
                        </strong>
                        <span>
                          {m.visit.other?.name || "Care team"}
                          {roleLine(m.visit.other) ? `, ${roleLine(m.visit.other)}` : ""}
                        </span>
                        <span>
                          Online consultation · <em>{relativeDay(m.visit.when, m.now).toLowerCase()}</em>
                          {m.visit.row.status === "REQUESTED" ? " · waiting for confirmation" : ""}
                        </span>
                      </div>
                    </div>
                    <div className="nh-links">
                      <button type="button" className="pt-link" onClick={m.joinVisit}>
                        View details
                      </button>
                      <button type="button" className="pt-link" onClick={m.reschedule}>
                        {m.role === "patient" ? "Reschedule" : "All appointments"}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="nh-empty">
                    <p>No visit booked yet.</p>
                    <button type="button" className="pt-link" onClick={m.canBook ? m.book : () => m.go("consult")}>
                      {m.canBook ? "Book a visit" : "View appointments"}
                      <PtIcon name="arrowRight" size={16} />
                    </button>
                  </div>
                )}
              </div>
            </section>
          ) : null}

          {m.role === "doctor" && m.marketplace ? (
            <section className="nh-mod" aria-labelledby="nh-m-req">
              <h2 className="pt-kicker" id="nh-m-req">
                Requests <b>{m.requests.length}</b>
              </h2>
              <div className="nh-mod__body">
                {m.requests.length === 0 ? (
                  <p className="pt-muted">No visit requests waiting for you.</p>
                ) : (
                  <ul className="nh-rows">
                    {m.requests.slice(0, 3).map((r) => {
                      const w = apptWhen(r);
                      return (
                        <li key={r.id}>
                          <time dateTime={w?.toISOString()}>{w ? shortDay(w) : "No time yet"}</time>
                          <strong>{r.participants.find((p) => participantRole(p) === "patient")?.name || "Patient"}</strong>
                          <Tag tone="warn">Waiting</Tag>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="nh-links">
                  <button type="button" className="pt-link" onClick={() => m.go("consult")}>
                    Review requests
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          <section className="nh-mod" aria-labelledby="nh-m-list">
            <h2 className="pt-kicker" id="nh-m-list">
              On your list <b>{m.hydrated ? m.reminders.length : ""}</b>
            </h2>
            <div className="nh-mod__body">
              {m.reminders.length === 0 ? (
                <p className="pt-muted">{m.hydrated ? "No reminders right now." : "Checking your list…"}</p>
              ) : (
                <ul className="nh-rows">
                  {m.reminders.slice(0, 4).map((r) => {
                    const k = reminderKind(r.body);
                    return (
                      <li key={r.id}>
                        <time dateTime={r.dueAt || undefined}>{reminderWhen(r)}</time>
                        <strong>{r.title}</strong>
                        <Tag tone={reminderTone(k)}>{reminderTagLabel(k)}</Tag>
                      </li>
                    );
                  })}
                </ul>
              )}
              <div className="nh-links">
                <button type="button" className="pt-link" onClick={() => m.go("reminders")}>
                  Open your list
                </button>
              </div>
            </div>
          </section>

          {m.role === "patient" && m.marketplace ? (
            <section className="nh-mod" aria-labelledby="nh-m-bill">
              <h2 className="pt-kicker" id="nh-m-bill">
                Billing
              </h2>
              <div className="nh-mod__body">
                {m.amountDue == null ? (
                  <p className="pt-muted">{m.hydrated ? "Billing is not available right now." : "Checking billing…"}</p>
                ) : m.amountDue > 0 ? (
                  <>
                    <div className="nh-amount">
                      <strong className="pt-num">{rupees(m.amountDue)}</strong>
                      <span>
                        due{m.payReminder?.dueAt ? ` ${shortDay(new Date(m.payReminder.dueAt))}` : ""}
                      </span>
                    </div>
                    <div className="nh-links">
                      {m.canPay ? (
                        <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => m.go("billing")}>
                          Pay in Billing
                        </button>
                      ) : null}
                      <button type="button" className="pt-link" onClick={() => m.go("billing")}>
                        View invoices
                      </button>
                    </div>
                    <p className="pt-note">{m.payNote}</p>
                  </>
                ) : (
                  <div className="nh-empty">
                    <p>All paid up.</p>
                    <button type="button" className="pt-link" onClick={() => m.go("billing")}>
                      View invoices
                    </button>
                  </div>
                )}
              </div>
            </section>
          ) : null}

          {m.role === "doctor" && m.stats ? (
            <section className="nh-mod" aria-labelledby="nh-m-stats">
              <h2 className="pt-kicker" id="nh-m-stats">
                Your practice
              </h2>
              <div className="nh-mod__body">
                <dl className="nh-stats">
                  <div>
                    <dt>Consultations</dt>
                    <dd className="pt-num">{m.stats.consultations}</dd>
                  </div>
                  <div>
                    <dt>Active now</dt>
                    <dd className="pt-num">{m.stats.activeConsultations}</dd>
                  </div>
                  <div>
                    <dt>Tips received</dt>
                    <dd className="pt-num">{rupees(m.stats.tipsReceivedTotal)}</dd>
                  </div>
                </dl>
                <div className="nh-links">
                  <button type="button" className="pt-link" onClick={() => m.go("earnings")}>
                    Earnings
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          {m.marketplace && m.visit && m.role === "patient" ? (
            <section className="nh-mod" aria-labelledby="nh-m-team">
              <h2 className="pt-kicker" id="nh-m-team">
                Care team
              </h2>
              <div className="nh-mod__body">
                <div className="nh-person">
                  <Avatar name={m.visit.other?.name} photo={m.visit.other?.doctor?.avatarUrl} />
                  <div>
                    <strong>{m.visit.other?.name}</strong>
                    <span>
                      {roleLine(m.visit.other)}
                      {m.visit.other?.doctor?.verified ? " · Verified" : ""}
                    </span>
                  </div>
                  <button type="button" className="pt-link" onClick={m.joinVisit}>
                    Message
                  </button>
                </div>
                {m.latest ? (
                  <blockquote className="nh-quote">
                    <p>“{m.latest.text}”</p>
                    <footer>
                      {m.latest.from} · {timeAgo(m.latest.at)}
                    </footer>
                  </blockquote>
                ) : null}
                <div className="nh-links">
                  <button type="button" className="pt-link" onClick={() => m.go("doctors")}>
                    Find another doctor
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function WeekStrip({ m }: { m: HomeModel }) {
  const days = Array.from({ length: 7 }, (_, i) => new Date(m.now.getFullYear(), m.now.getMonth(), m.now.getDate() + i));
  const visitIso = m.visit ? isoDay(m.visit.when) : null;
  const dueIso = m.payReminder?.dueAt ? isoDay(new Date(m.payReminder.dueAt)) : null;
  return (
    <ol className="hh-week" aria-label="This week">
      {days.map((d, i) => {
        const iso = isoDay(d);
        const isVisit = iso === visitIso;
        const isDue = iso === dueIso;
        const notes = [i === 0 ? "today" : "", isDue ? "payment due" : "", isVisit ? "your visit" : ""].filter(Boolean).join(", ");
        return (
          <li key={iso} className={`${i === 0 ? "is-today " : ""}${isVisit ? "is-visit " : ""}${isDue ? "is-due" : ""}`.trim() || undefined}>
            <span>{d.toLocaleDateString("en-GB", { weekday: "short" })}</span>
            <strong className="pt-num">{d.getDate()}</strong>
            <i aria-hidden />
            {notes ? <span className="pt-sr">, {notes}</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

function HarborHome({ m }: { m: HomeModel }) {
  const crumbs = ["Home", m.visit ? `Visit on ${shortDay(m.visit.when)}` : "Today"];
  return (
    <div className="pth-split">
      <section className="pth-list" aria-label="Today">
        <div className="pth-list__head">
          <p className="hh-date">{m.now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
          <h1 className="pt-h1" id="hh-greet">
            {m.greeting}
            {m.name ? `, ${m.name}` : ""}
          </h1>
          <p className="hh-sub">{m.hero.headline}</p>
          {m.canBook ? (
            <button type="button" className="pt-btn pt-btn--primary pt-btn--block hh-book" onClick={m.book}>
              <PtIcon name="plus" size={16} strokeWidth={2.2} />
              Book appointment
            </button>
          ) : m.marketplace ? (
            <button type="button" className="pt-btn pt-btn--primary pt-btn--block hh-book" onClick={() => m.go("consult")}>
              <PtIcon name="calendar" size={16} />
              {m.role === "doctor" ? "Your appointments" : "View appointments"}
            </button>
          ) : null}
        </div>

        {m.role === "doctor" && m.marketplace ? (
          <div className="pth-group">
            <h2>
              Requests <span>{m.requests.length}</span>
            </h2>
            {m.requests.length === 0 ? (
              <p className="hh-none">No visit requests waiting for you.</p>
            ) : (
              <ul className="pth-rows">
                {m.requests.slice(0, 4).map((r) => {
                  const patient = r.participants.find((p) => participantRole(p) === "patient");
                  const w = apptWhen(r);
                  return (
                    <li key={r.id}>
                      <button type="button" className="pth-row" onClick={() => m.go("consult")}>
                        <Avatar name={patient?.name} size="sm" tone="info" />
                        <span className="pth-row__body">
                          <span className="pth-row__top">
                            <strong>{patient?.name || "Patient"}</strong>
                            <time dateTime={w?.toISOString()}>{w ? shortDay(w) : ""}</time>
                          </span>
                          <p>{w ? `${clock(w)} · waiting for your answer` : "Waiting for your answer"}</p>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : null}

        <div className="pth-group">
          <h2>
            On your list <span>{m.hydrated ? m.reminders.length : ""}</span>
          </h2>
          {m.reminders.length === 0 ? (
            <p className="hh-none">{m.hydrated ? "No reminders right now." : "Checking your list…"}</p>
          ) : (
            <ul className="pth-rows">
              {m.reminders.slice(0, 5).map((r) => {
                const k = reminderKind(r.body);
                const isNextVisit = k === "visit" && Boolean(m.visit);
                const target: HomeNav = k === "payment" ? "billing" : "reminders";
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="pth-row"
                      aria-current={isNextVisit ? "true" : undefined}
                      onClick={() => (isNextVisit ? m.joinVisit() : m.go(target))}
                    >
                      <span className={`pth-ico pth-ico--${reminderTone(k)}`} aria-hidden>
                        <PtIcon name={kindIcon(k)} size={17} />
                      </span>
                      <span className="pth-row__body">
                        <span className="pth-row__top">
                          <strong>{r.title}</strong>
                          <time dateTime={r.dueAt || undefined}>{reminderWhen(r)}</time>
                        </span>
                        {r.dueAt ? <p>{clock(new Date(r.dueAt))}</p> : <p>Your own reminder</p>}
                        <Tag tone={reminderTone(k)}>{reminderTagLabel(k)}</Tag>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {m.latest ? (
          <div className="pth-group">
            <h2>Latest message</h2>
            <ul className="pth-rows">
              <li>
                <button type="button" className="pth-row" onClick={m.joinVisit}>
                  <Avatar name={m.latest.from} size="sm" tone="info" />
                  <span className="pth-row__body">
                    <span className="pth-row__top">
                      <strong>{m.latest.from}</strong>
                      <time dateTime={m.latest.at}>{timeAgo(m.latest.at)}</time>
                    </span>
                    <p>{m.latest.text}</p>
                  </span>
                </button>
              </li>
            </ul>
          </div>
        ) : null}
        <p className="pth-list__foot">Not for emergencies. In an emergency, call 112.</p>
      </section>

      <div className="pth-detail">
        <PtBar crumbs={crumbs} />
        <div className="pth-body">
          {m.marketplace ? (
            m.visit ? (
              <section className="hh-hero" aria-labelledby="hh-visit">
                <div className="hh-hero__grid">
                  <div>
                    <div className="hh-hero__meta">
                      <Tag tone={m.visit.row.status === "REQUESTED" ? "warn" : "info"}>
                        {m.visit.row.status === "REQUESTED" ? "Requested" : "Upcoming"}
                      </Tag>
                      <PtIcon name="video" size={15} />
                      <span>Online consultation · {m.visit.minutes} minutes</span>
                    </div>
                    <h2 className="hh-hero__title" id="hh-visit">
                      {longDay(m.visit.when)}
                    </h2>
                    <p className="hh-hero__time pt-num">{timeRange(m.visit.when, m.visit.minutes)}</p>
                  </div>
                  {m.visit.daysAway > 0 ? (
                    <p className="hh-count">
                      <strong className="pt-num">{m.visit.daysAway}</strong>
                      <span>
                        {m.visit.daysAway === 1 ? "day" : "days"}
                        <br />
                        to go
                      </span>
                    </p>
                  ) : (
                    <p className="hh-count hh-count--today">
                      <strong>{m.visit.daysAway === 0 ? "Today" : "Now"}</strong>
                    </p>
                  )}
                </div>
                <WeekStrip m={m} />
                <div className="hh-hero__foot">
                  <div className="hh-person">
                    <Avatar name={m.visit.other?.name} photo={m.visit.other?.doctor?.avatarUrl} tone="info" />
                    <div>
                      <strong>{m.visit.other?.name || "Care team"}</strong>
                      <span>
                        {roleLine(m.visit.other)}
                        {m.visit.other?.doctor?.verified ? " · Verified" : ""}
                      </span>
                    </div>
                  </div>
                  <button type="button" className="pt-btn pt-btn--ghost" onClick={m.reschedule}>
                    {m.role === "patient" ? "Reschedule" : "All appointments"}
                  </button>
                  <button type="button" className="pt-btn pt-btn--primary" onClick={m.joinVisit}>
                    View details
                  </button>
                </div>
              </section>
            ) : (
              <section className="hh-hero hh-hero--empty" aria-labelledby="hh-novisit">
                <h2 className="hh-hero__title" id="hh-novisit">
                  {m.hydrated ? "No visit booked yet" : "Looking for your next visit…"}
                </h2>
                <p className="hh-hero__time">
                  {m.canBook ? "Pick a doctor and a time that suits you." : "New visits will show here."}
                </p>
                <div className="hh-hero__foot">
                  <button type="button" className="pt-btn pt-btn--primary" onClick={m.canBook ? m.book : () => m.go("consult")}>
                    {m.canBook ? "Book appointment" : "View appointments"}
                  </button>
                </div>
              </section>
            )
          ) : (
            <section className="hh-hero hh-hero--empty" aria-labelledby="hh-today">
              <h2 className="hh-hero__title" id="hh-today">
                {m.hero.headline}
              </h2>
              <p className="hh-hero__time">{m.hero.description}</p>
              <div className="hh-hero__foot">
                <button type="button" className="pt-btn pt-btn--primary" data-hero-action="primary" onClick={() => m.heroGo(m.hero.primaryIntent)}>
                  {m.hero.primaryLabel}
                </button>
              </div>
            </section>
          )}

          <div className="hh-two">
            {m.role === "patient" && m.marketplace ? (
              <section className="pt-card" aria-labelledby="hh-bill">
                <div className="pt-card__head">
                  <h2 className="pt-card__title" id="hh-bill">
                    {m.visit ? "Bill for this visit" : "Billing"}
                  </h2>
                  {m.amountDue ? (
                    <Tag tone="warn">{m.payReminder?.dueAt ? `Due ${shortDay(new Date(m.payReminder.dueAt))}` : "Due"}</Tag>
                  ) : m.amountDue === 0 ? (
                    <Tag tone="ok">All paid</Tag>
                  ) : null}
                </div>
                <div className="hh-amount">
                  <strong className="pt-num">{m.amountDue == null ? "—" : rupees(m.amountDue)}</strong>
                  <span>{m.amountDue ? "Amount due" : m.amountDue === 0 ? "Nothing due" : "Not available"}</span>
                </div>
                <div className="hh-actions">
                  {m.amountDue && m.canPay ? (
                    <button type="button" className="pt-btn pt-btn--primary" onClick={() => m.go("billing")}>
                      Pay in Billing
                    </button>
                  ) : null}
                  <button type="button" className="pt-link" onClick={() => m.go("billing")}>
                    View invoices
                  </button>
                </div>
                <p className="pt-note">
                  <PtIcon name="lock" size={13} />
                  {m.payNote}
                </p>
              </section>
            ) : null}

            {m.role === "doctor" && m.stats ? (
              <section className="pt-card" aria-labelledby="hh-stats">
                <div className="pt-card__head">
                  <h2 className="pt-card__title" id="hh-stats">
                    Your practice
                  </h2>
                  <button type="button" className="pt-link" onClick={() => m.go("earnings")}>
                    Earnings
                  </button>
                </div>
                <dl className="hh-stats">
                  <div>
                    <dt>Consultations</dt>
                    <dd className="pt-num">{m.stats.consultations}</dd>
                  </div>
                  <div>
                    <dt>Active</dt>
                    <dd className="pt-num">{m.stats.activeConsultations}</dd>
                  </div>
                  <div>
                    <dt>Board replies</dt>
                    <dd className="pt-num">{m.stats.replies}</dd>
                  </div>
                  <div>
                    <dt>Tips</dt>
                    <dd className="pt-num">{rupees(m.stats.tipsReceivedTotal)}</dd>
                  </div>
                </dl>
              </section>
            ) : null}

            {m.marketplace && m.visit ? (
              <section className="pt-card" aria-labelledby="hh-chat">
                <div className="pt-card__head">
                  <h2 className="pt-card__title" id="hh-chat">
                    Messages with {m.visit.other?.name || "your care team"}
                  </h2>
                </div>
                {m.latest ? (
                  <>
                    <p className="hh-bubble">{m.latest.text}</p>
                    <p className="hh-bubble__time">{timeAgo(m.latest.at)}</p>
                  </>
                ) : (
                  <p className="pt-muted">No messages yet. You can write before the visit.</p>
                )}
                <div className="hh-actions">
                  <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={m.joinVisit}>
                    {m.latest ? "Reply" : "Write a message"}
                  </button>
                </div>
              </section>
            ) : null}

            {!m.marketplace || (!m.visit && m.role === "patient") ? (
              <section className="pt-card" aria-labelledby="hh-list2">
                <div className="pt-card__head">
                  <h2 className="pt-card__title" id="hh-list2">
                    Today’s signal
                  </h2>
                </div>
                <p className="hh-signal">{signalText(m)}</p>
                <div className="hh-actions">
                  <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => m.go("reminders")}>
                    Open your list
                  </button>
                </div>
              </section>
            ) : null}
          </div>
        </div>
        <p className="pth-foot">Agents Assemble · Doctors &amp; Patients</p>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageHome({ m }: { m: HomeModel }) {
  const kicker = `Today · ${m.now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`;
  return (
    <div className="sh">
      <div className="sh-top">
        <section className="sh-hero" aria-label="Today">
          <SageVine className="sh-hero__art" />
          <div className="sh-hero__copy">
            <p className="pt-kicker">{kicker}</p>
            <h1 className="sh-greet" id="sh-greet">
              {m.greeting}
              {m.name ? `, ${m.name}` : ""}.
            </h1>
            <p className="sh-headline">{m.hero.headline}</p>
            <div className="sh-rule" aria-hidden />
            <p className="sh-desc">{m.hero.description}</p>
            <div className="sh-actions">
              <button type="button" className="pt-btn pt-btn--primary" data-hero-action="primary" onClick={() => m.heroGo(m.hero.primaryIntent)}>
                {m.hero.primaryLabel}
                <PtIcon name="arrowRight" size={16} strokeWidth={2} />
              </button>
              {m.heroAllowed(m.hero.secondaryIntent) ? (
                <button type="button" className="pt-btn pt-btn--ghost sh-soft" data-hero-action="secondary" onClick={() => m.heroGo(m.hero.secondaryIntent)}>
                  {m.hero.secondaryLabel}
                </button>
              ) : null}
            </div>
            <button type="button" className="sh-signal" onClick={() => m.go("reminders")}>
              <span>
                <small>Today’s signal</small>
                <strong>{signalText(m)}</strong>
              </span>
              <em>Open your list →</em>
            </button>
          </div>
        </section>

        <div className="sh-rail">
          {m.marketplace ? (
            <article className="pt-card sh-card" aria-labelledby="sh-next" aria-busy={m.loading || undefined}>
              <div className="pt-card__head">
                <span className="sh-ico sh-ico--sage" aria-hidden>
                  <PtIcon name="calendar" size={17} />
                </span>
                <h2 className="sh-card__title" id="sh-next">
                  {m.role === "doctor" ? "Next appointment" : "Next visit"}
                </h2>
                {m.visit && m.visit.daysAway >= 0 ? <Tag tone="ok">{relativeDay(m.visit.when, m.now)}</Tag> : null}
              </div>
              {!m.hydrated && m.loading ? (
                <p className="pt-muted">Preparing your next visit…</p>
              ) : m.visit ? (
                <>
                  <div className="sh-person">
                    <Avatar name={m.visit.other?.name} photo={m.visit.other?.doctor?.avatarUrl} />
                    <div>
                      <strong>{m.visit.other?.name || "Care team"}</strong>
                      <span>{roleLine(m.visit.other)}</span>
                    </div>
                  </div>
                  <p className="sh-when">
                    <PtIcon name="calendar" size={16} />
                    {m.visit.when.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric" })}
                  </p>
                  <p className="sh-when">
                    <PtIcon name="clock" size={16} />
                    {timeRange(m.visit.when, m.visit.minutes)}
                  </p>
                  <button type="button" className="pt-btn pt-btn--primary pt-btn--block" onClick={m.joinVisit}>
                    View details →
                  </button>
                </>
              ) : (
                <>
                  <p className="pt-muted">No visit scheduled yet.</p>
                  <button type="button" className="pt-btn pt-btn--primary pt-btn--block" onClick={m.canBook ? m.book : () => m.go("consult")}>
                    {m.canBook ? "Book appointment →" : "View appointments →"}
                  </button>
                </>
              )}
            </article>
          ) : null}

          <article className="pt-card sh-card" aria-labelledby="sh-rem">
            <div className="pt-card__head">
              <span className="sh-ico sh-ico--butter" aria-hidden>
                <PtIcon name="bell" size={17} />
              </span>
              <h2 className="sh-card__title" id="sh-rem">
                Reminders
              </h2>
              <button type="button" className="pt-link" onClick={() => m.go("reminders")}>
                View all
              </button>
            </div>
            {m.reminders.length === 0 ? (
              <p className="pt-muted">{m.hydrated ? "No reminders right now." : "Checking your list…"}</p>
            ) : (
              <ul className="sh-list">
                {m.reminders.slice(0, 3).map((r) => {
                  const k = reminderKind(r.body);
                  return (
                    <li key={r.id}>
                      <div>
                        <strong>{r.title}</strong>
                        <span>{r.dueAt ? `${shortDay(new Date(r.dueAt))}, ${clock(new Date(r.dueAt))}` : "Anytime"}</span>
                      </div>
                      <Tag tone={reminderTone(k)}>{reminderTagLabel(k)}</Tag>
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        </div>
      </div>

      <div className="sh-quick" role="list">
        {m.role === "patient" ? (
          <>
            {m.canBook ? (
              <QuickCard icon="calendarPlus" tone="sage" title="Book a visit" sub="Pick a doctor and a time" onClick={m.book} />
            ) : null}
            {m.marketplace ? (
              <QuickCard icon="message" tone="sky" title="Write one question" sub="For your care team" onClick={m.ask} />
            ) : null}
            {m.marketplace && m.amountDue ? (
              <QuickCard
                icon="file"
                tone="blush"
                title={`${rupees(m.amountDue)} due`}
                sub={m.payReminder?.dueAt ? `Due ${shortDay(new Date(m.payReminder.dueAt))}` : "Amount due"}
                onClick={() => m.go("billing")}
              />
            ) : m.marketplace ? (
              <QuickCard icon="file" tone="blush" title="Billing" sub="All paid up" onClick={() => m.go("billing")} />
            ) : null}
            {!m.marketplace ? (
              <QuickCard icon="alarm" tone="sage" title="Your reminders" sub="Gentle nudges for your care" onClick={() => m.go("reminders")} />
            ) : null}
          </>
        ) : (
          <>
            {m.marketplace ? (
              <QuickCard
                icon="calendar"
                tone="sage"
                title={m.requests.length ? `Review ${m.requests.length} ${m.requests.length === 1 ? "request" : "requests"}` : "Your appointments"}
                sub={m.requests.length ? "Patients waiting for an answer" : "Visits and requests"}
                onClick={() => m.go("consult")}
              />
            ) : null}
            {m.marketplace ? (
              <QuickCard icon="messages" tone="sky" title="Answer questions" sub="The patient question board" onClick={() => m.go("messages")} />
            ) : null}
            {m.marketplace ? (
              <QuickCard
                icon="wallet"
                tone="blush"
                title="Earnings"
                sub={m.stats ? `${rupees(m.stats.tipsReceivedTotal)} in tips so far` : "Tips and fees"}
                onClick={() => m.go("earnings")}
              />
            ) : (
              <QuickCard icon="alarm" tone="sage" title="Your reminders" sub="Gentle nudges for your care" onClick={() => m.go("reminders")} />
            )}
          </>
        )}
      </div>
      <p className="sh-foot">Soft Wellness by Agents Assemble · Not for emergencies — call 112.</p>
    </div>
  );
}

function QuickCard({
  icon,
  tone,
  title,
  sub,
  onClick,
}: {
  icon: PtIconName;
  tone: "sage" | "sky" | "blush" | "butter";
  title: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <div role="listitem">
      <button type="button" className="sh-qcard" onClick={onClick}>
        <span className={`sh-ico sh-ico--${tone} sh-ico--lg`} aria-hidden>
          <PtIcon name={icon} size={19} />
        </span>
        <span className="sh-qcard__text">
          <strong>{title}</strong>
          <span>{sub}</span>
        </span>
        <PtIcon name="arrowRight" size={18} className="sh-qcard__go" />
      </button>
    </div>
  );
}
