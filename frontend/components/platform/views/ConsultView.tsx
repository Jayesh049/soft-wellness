"use client";

/**
 * One consultation: the live chat with the other person, the visit details and the actions around it.
 *   Nordic Morning — a centred column: the person, then the conversation beside hairline modules.
 *   Deep Harbor    — the conversations in the list pane, the open thread in the detail pane.
 *   Sage Journal   — a page header, a white chat card on paper and a rail of cards.
 * Behaviour is the Soft Wellness desk's (ConsultPanel): Enter sends and Shift+Enter adds a line, every
 * keystroke goes to onInput (typing), presence and "typing…", Approve / Decline when a patient's request
 * waits for this doctor, Close while active, share the latest analyzed report, a tip (patients), the
 * rating once the visit is closed, plus the doctor's visit notes (onSaveNotes, which the desk never drew).
 */
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Role } from "../platform-api";
import { usePtTheme } from "../pt/theme";
import { PtIcon } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { longDay, shortDay, timeAgo, timeRange } from "../pt/format";
import { Avatar, PtView, SageSprig, Tag } from "./common";
import { otherOf, roleLine, type ApptRow } from "./appt";
import type { ConsultDetail, ConsultState, ConsultStatus } from "./types";
import { usePayments } from "../payments";

export type ConsultViewProps = {
  active: boolean;
  consult: ConsultState;
  conversations: ApptRow[];
  onSelectConsult: (id: string) => void;
  onBackToHub: () => void;
  chatRef: RefObject<HTMLDivElement | null>;
  input: string;
  onInput: (v: string) => void;
  onSend: () => void;
  /** Tip the other person in this consultation (consult.otherId), never whoever another screen opened last. */
  onOpenTip: (target: { receiverId: string; doctorName: string }) => void;
  role: Role;
  userId?: string;
  otherOnline: boolean;
  otherTyping: boolean;
  onApprove: () => void;
  onReject: () => void;
  onClose: () => void;
  onSaveNotes: (notes: string) => void;
  onShareReport: () => void;
  onSubmitRating: (score: number, answers: Record<string, boolean>) => void;
  alreadyRated: boolean;
  busy: boolean;
};

/* The desk's rating questions: a patient rates the doctor, a doctor rates the patient. */
const DOCTOR_RATING_Q = [
  "Listened carefully to my concerns",
  "Explained things clearly",
  "Was punctual and responsive",
  "Showed empathy and respect",
  "Gave a clear management plan",
  "Answered all my questions",
  "Reviewed my reports thoroughly",
  "Recommended appropriate tests",
  "Made me feel comfortable",
  "I would consult again",
];
const PATIENT_RATING_Q = [
  "Described symptoms clearly",
  "Shared relevant reports",
  "Was respectful and courteous",
  "Responded promptly",
  "Followed the advice given",
  "Asked relevant questions",
  "Provided accurate history",
  "Was cooperative",
  "Communication was easy",
  "I would consult again",
];

type Tone = "info" | "warn" | "ok" | "danger" | "neutral" | "line";

const STATUS: Record<ConsultStatus, { label: string; tone: Tone }> = {
  REQUESTED: { label: "Awaiting approval", tone: "warn" },
  ACTIVE: { label: "Active", tone: "ok" },
  REJECTED: { label: "Declined", tone: "danger" },
  CLOSED: { label: "Closed", tone: "line" },
};

function statusOf(s?: string | null) {
  return s && s in STATUS ? STATUS[s as ConsultStatus] : null;
}

type PendingKey = "approve" | "reject" | "close" | "share";

type ConvItem = {
  id: string;
  name: string;
  photo: string | null;
  sub: string;
  label: string;
  tone: Tone;
  when: string;
  whenIso?: string;
  open: boolean;
  current: boolean;
};

type Model = {
  p: ConsultViewProps;
  has: boolean;
  name: string;
  initials: string;
  photo: string | null;
  /** "General Physician · Agents Assemble Clinic" or "Patient · 42 yrs". */
  who: string;
  visitText: string | null;
  status: { label: string; tone: Tone } | null;
  presence: "typing" | "online" | null;
  needsApproval: boolean;
  /** A patient's own request, still waiting for the doctor. */
  waiting: boolean;
  locked: boolean;
  isClosed: boolean;
  isRejected: boolean;
  placeholder: string;
  canClose: boolean;
  canShare: boolean;
  canTip: boolean;
  hasActions: boolean;
  showRating: boolean;
  showNotes: boolean;
  details: ConsultDetail[];
  started: string | null;
  convs: ConvItem[];
  pending: PendingKey | null;
  run: (key: PendingKey, fn: () => unknown) => void;
  notesBusy: boolean;
  ratingBusy: boolean;
  saveNotes: (notes: string) => void;
  submitRating: (score: number, answers: Record<string, boolean>) => void;
};

function useConsultModel(p: ConsultViewProps): Model {
  const { consult, role, userId, conversations, otherOnline, otherTyping, busy } = p;
  const [pending, setPending] = useState<PendingKey | null>(null);
  const pendingRef = useRef<PendingKey | null>(null);
  const [lastSave, setLastSave] = useState<"notes" | "rating" | null>(null);

  // Approve, decline, close and share return the parent's promise: hold the buttons until it settles.
  const run = useCallback((key: PendingKey, fn: () => unknown) => {
    if (pendingRef.current) return;
    const result = fn();
    if (result && typeof (result as PromiseLike<unknown>).then === "function") {
      pendingRef.current = key;
      setPending(key);
      void Promise.resolve(result).finally(() => {
        pendingRef.current = null;
        setPending(null);
      });
    }
  }, []);

  const has = Boolean(consult.id);
  const payments = usePayments();
  const st = consult.consultStatus;
  const isClosed = st === "CLOSED";
  const isRejected = st === "REJECTED";
  // Same rule as the desk: only the doctor answers a request someone else made.
  const needsApproval = role === "doctor" && st === "REQUESTED" && !!userId && consult.requestedById !== userId;
  const waiting = role === "patient" && st === "REQUESTED" && !!userId && consult.requestedById === userId;
  const locked = needsApproval || isRejected || isClosed;

  const row = has ? conversations.find((r) => r.id === consult.id) : undefined;
  const other = row && userId ? otherOf(row, userId) : undefined;
  const when = row?.scheduledAt ? new Date(row.scheduledAt) : null;
  const visitText =
    when && Number.isFinite(when.getTime()) ? `${shortDay(when)} · ${timeRange(when, row?.durationMin || 30)}` : null;
  const detail = (lbl: string) => consult.details.find((d) => d.lbl === lbl)?.val;
  const startedAt = row?.startedAt ? new Date(row.startedAt) : null;
  const started = startedAt && Number.isFinite(startedAt.getTime()) ? longDay(startedAt) : detail("Started") || null;
  const who =
    role === "patient"
      ? [consult.sub, detail("Hospital")].filter(Boolean).join(" · ")
      : ["Patient", consult.sub !== "Patient" ? consult.sub : ""].filter(Boolean).join(" · ");

  const convs = useMemo<ConvItem[]>(
    () =>
      conversations.map((r) => {
        const o = userId ? otherOf(r, userId) : undefined;
        const current = r.id === consult.id;
        // The open visit may have changed since the list loaded (approved, closed): show its live status.
        const status = current && consult.consultStatus ? consult.consultStatus : r.status;
        const s = statusOf(status);
        const at = r.scheduledAt || r.updatedAt || r.startedAt || null;
        return {
          id: r.id,
          name: o?.name || "Participant",
          photo: o?.doctor?.avatarUrl || null,
          sub: roleLine(o),
          label: s?.label || status,
          tone: s?.tone || "neutral",
          when: r.scheduledAt ? shortDay(new Date(r.scheduledAt)) : at ? timeAgo(at) : "",
          whenIso: at || undefined,
          open: status === "REQUESTED" || status === "ACTIVE",
          current,
        };
      }),
    [conversations, userId, consult.id, consult.consultStatus]
  );

  const canClose = st === "ACTIVE";
  // The desk offered sharing until the visit closed; the API also refuses messages while declined or unapproved.
  const canShare = has && !locked;
  // Only offered when the server can actually take a tip (src/payments/mode.ts) and the doctor is known.
  const canTip = has && role === "patient" && payments.tips && Boolean(consult.otherId);

  return {
    p,
    has,
    name: consult.name,
    initials: consult.avatar,
    photo: other?.doctor?.avatarUrl || null,
    who,
    visitText,
    status: has ? statusOf(st) : null,
    presence: !has ? null : otherTyping ? "typing" : otherOnline ? "online" : null,
    needsApproval,
    waiting,
    locked,
    isClosed,
    isRejected,
    placeholder: needsApproval
      ? "Approve the consultation to reply…"
      : isRejected
        ? "Consultation declined"
        : isClosed
          ? "This consultation is closed"
          : "Type your message…",
    canClose,
    canShare,
    canTip,
    hasActions: canClose || canShare || canTip,
    showRating: isClosed && !p.alreadyRated,
    showNotes: has && role === "doctor",
    details: [...(visitText ? [{ lbl: "Visit", val: visitText }] : []), ...consult.details],
    started,
    convs,
    pending,
    run,
    notesBusy: busy && lastSave === "notes",
    ratingBusy: busy && lastSave === "rating",
    saveNotes: (notes) => {
      setLastSave("notes");
      p.onSaveNotes(notes);
    },
    submitRating: (score, answers) => {
      setLastSave("rating");
      p.onSubmitRating(score, answers);
    },
  };
}

export function ConsultView(props: ConsultViewProps) {
  const { theme } = usePtTheme();
  const m = useConsultModel(props);
  return (
    <PtView active={props.active} label="Consultation" className={`pt-consult pt-consult--${theme}`}>
      {theme === "harbor" ? <HarborConsult m={m} /> : theme === "sage" ? <SageConsult m={m} /> : <NordicConsult m={m} />}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

function StatusLine({ m }: { m: Model }) {
  if (!m.status && !m.presence) return null;
  return (
    <span className="cv-status">
      {m.status ? <Tag tone={m.status.tone}>{m.status.label}</Tag> : null}
      {m.presence === "typing" ? (
        <span className="cv-presence cv-presence--typing">typing…</span>
      ) : m.presence === "online" ? (
        <span className="cv-presence">
          <i aria-hidden />
          Online
        </span>
      ) : null}
    </span>
  );
}

/** The messages. `chatRef` goes on this scrolling box; the parent keeps it at the newest message. */
function Thread({ m, className = "", tone }: { m: Model; className?: string; tone?: "info" }) {
  const { consult, chatRef, otherTyping } = m.p;
  const msgs = consult.messages;

  // A theme switch or another conversation mounts a new box: start at the newest message.
  useLayoutEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatRef, consult.id]);

  // Keep the typing dots in view when the reader is already at the bottom.
  useLayoutEffect(() => {
    const el = chatRef.current;
    if (!el || !otherTyping) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
  }, [chatRef, otherTyping]);

  return (
    <div
      ref={chatRef}
      className={`cv-thread ${className}`.trim()}
      role="log"
      aria-label={`Messages with ${m.name}`}
      tabIndex={0}
      data-tour="consult-thread"
    >
      {m.started ? (
        <p className="cv-day">
          <span>Started {m.started}</span>
        </p>
      ) : null}
      {msgs.length === 0 ? (
        <p className="cv-thread__empty">{m.locked ? "No messages yet." : "No messages yet — say hello"}</p>
      ) : (
        <ol className="cv-msgs">
          {msgs.map((msg, i) => {
            const prev = msgs[i - 1];
            const first = !prev || prev.mine !== msg.mine;
            return (
              <li
                key={msg.id || `${msg.time}-${i}`}
                className={`cv-msg ${msg.mine ? "cv-msg--mine" : "cv-msg--theirs"}${first ? " is-first" : ""}`}
              >
                {msg.mine ? null : first ? (
                  <Avatar name={m.name} initials={m.initials} photo={m.photo} size="sm" tone={tone} />
                ) : (
                  <span className="cv-msg__gap" aria-hidden />
                )}
                <div className="cv-msg__col">
                  <p className="cv-bubble">
                    <span className="pt-sr">{msg.mine ? "You" : m.name}: </span>
                    {msg.text}
                  </p>
                  <p className="cv-msg__time">{msg.time}</p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {otherTyping ? (
        <div className="cv-msg cv-msg--theirs is-first cv-typing" aria-hidden>
          <Avatar name={m.name} initials={m.initials} photo={m.photo} size="sm" tone={tone} />
          <span className="cv-bubble cv-typing__dots">
            <i />
            <i />
            <i />
          </span>
        </div>
      ) : null}
    </div>
  );
}

function Composer({ m, emergency = true }: { m: Model; emergency?: boolean }) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const { input, onInput, onSend } = m.p;
  const canSend = !m.locked && input.trim().length > 0;
  const send = () => {
    if (!canSend) return;
    onSend();
    field.current?.focus();
  };
  const keys = !m.locked;
  return (
    <div className="cv-composer">
      <form
        className="cv-compose"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label className="pt-sr" htmlFor={id}>
          Message to {m.name}
        </label>
        <textarea
          id={id}
          ref={field}
          className="cv-compose__field"
          rows={1}
          value={input}
          placeholder={m.placeholder}
          disabled={m.locked}
          data-tour="consult-input"
          onChange={(e) => onInput(e.target.value)}
          onKeyDown={(e) => {
            if (m.locked) return;
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button type="submit" className="cv-compose__send" disabled={!canSend} aria-label="Send message">
          <PtIcon name="send" size={18} />
        </button>
      </form>
      {keys || emergency ? (
        <p className="cv-compose__foot">
          {keys ? <span className="cv-compose__keys">Enter sends · Shift + Enter adds a line</span> : null}
          {emergency ? <span>Not for emergencies — call 112.</span> : null}
        </p>
      ) : null}
    </div>
  );
}

/** The request banner (doctor), or one quiet line for declined, closed and waiting visits. */
function Notice({ m }: { m: Model }) {
  const { consult, alreadyRated, onApprove, onReject } = m.p;
  if (m.needsApproval) {
    return (
      <div className="cv-notice cv-notice--request">
        <p className="cv-notice__text">
          <strong>Consultation request</strong>
          <span>{consult.name} wants to consult with you. Approve to start secure messaging.</span>
        </p>
        <div className="cv-notice__actions">
          <button
            type="button"
            className="pt-btn pt-btn--primary pt-btn--sm"
            disabled={m.pending !== null}
            onClick={() => m.run("approve", onApprove)}
          >
            {m.pending === "approve" ? "Approving…" : "Approve"}
          </button>
          <button
            type="button"
            className="pt-btn pt-btn--ghost pt-btn--sm"
            disabled={m.pending !== null}
            onClick={() => m.run("reject", onReject)}
          >
            {m.pending === "reject" ? "Declining…" : "Decline"}
          </button>
        </div>
      </div>
    );
  }
  if (m.isRejected) return <p className="cv-notice">This consultation was declined.</p>;
  if (m.isClosed) {
    return (
      <p className="cv-notice">
        This consultation is closed.{alreadyRated ? " Thanks for your rating." : " You can leave a rating."}
      </p>
    );
  }
  if (m.waiting) {
    return <p className="cv-notice">Waiting for {consult.name} to approve your request. You can already write a message.</p>;
  }
  return null;
}

function DetailsList({ m }: { m: Model }) {
  if (m.details.length === 0) return <p className="pt-muted">No details on file yet.</p>;
  return (
    <dl className="cv-dl">
      {m.details.map((d) => (
        <div key={d.lbl} className={d.lbl === "Known allergies" && d.val !== "None on file" ? "is-alert" : undefined}>
          <dt>{d.lbl}</dt>
          <dd>{d.val}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The doctor's notes for this visit (PUT /consultations/:id/notes through onSaveNotes). Keyed by consultation. */
function NotesEditor({ m }: { m: Model }) {
  const { consult, busy } = m.p;
  const id = useId();
  const [draft, setDraft] = useState(consult.notes);
  const [base, setBase] = useState(consult.notes);
  if (consult.notes !== base) {
    // The saved copy changed (a save, or the 4-second refresh): follow it unless there are unsaved edits.
    if (draft === base) setDraft(consult.notes);
    setBase(consult.notes);
  }
  const dirty = draft !== consult.notes;
  return (
    <form
      className="cv-notes"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !busy) m.saveNotes(draft);
      }}
    >
      <label className="pt-sr" htmlFor={id}>
        Visit notes
      </label>
      <textarea
        id={id}
        className="pt-textarea cv-notes__field"
        rows={5}
        maxLength={5000}
        value={draft}
        placeholder="Symptoms, advice, tests to review…"
        onChange={(e) => setDraft(e.target.value)}
      />
      <div className="cv-notes__foot">
        <span className="cv-notes__state">
          {m.notesBusy ? "Saving…" : dirty ? "Unsaved changes" : consult.notes ? "Saved" : ""}
        </span>
        <button type="submit" className="pt-btn pt-btn--ghost pt-btn--sm" disabled={!dirty || busy}>
          {m.notesBusy ? "Saving…" : "Save notes"}
        </button>
      </div>
    </form>
  );
}

/** The desk's rating card: ten statements, all ticked to start; the score is the share ticked. */
function RatingForm({ m }: { m: Model }) {
  const { role, busy } = m.p;
  const questions = role === "patient" ? DOCTOR_RATING_Q : PATIENT_RATING_Q;
  const [checks, setChecks] = useState<Record<string, boolean>>(() => Object.fromEntries(questions.map((q) => [q, true])));
  const yes = Object.values(checks).filter(Boolean).length;
  const score = Math.round((yes / questions.length) * 10);
  return (
    <form
      className="cv-rate"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) m.submitRating(score, checks);
      }}
    >
      <fieldset className="cv-rate__set">
        <legend className="cv-rate__lead">Tick what applied — your score is {score}/10.</legend>
        <div className="cv-rate__list">
          {questions.map((q) => (
            <label key={q} className="cv-check">
              <input
                type="checkbox"
                checked={!!checks[q]}
                onChange={(e) => setChecks((c) => ({ ...c, [q]: e.target.checked }))}
              />
              <span>{q}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" className="pt-btn pt-btn--primary pt-btn--block" disabled={busy}>
        {m.ratingBusy ? "Submitting…" : `Submit rating (${score}/10)`}
      </button>
    </form>
  );
}

function ActionButtons({ m, small = false }: { m: Model; small?: boolean }) {
  const { onClose, onShareReport, onOpenTip, consult } = m.p;
  const cls = `pt-btn pt-btn--ghost${small ? " pt-btn--sm" : ""}`;
  const tipTo = consult.otherId;
  return (
    <div className="cv-actions">
      {m.canClose ? (
        <button type="button" className={cls} disabled={m.pending !== null} onClick={() => m.run("close", onClose)}>
          <PtIcon name="checkCircle" size={16} />
          {m.pending === "close" ? "Closing…" : "Close consultation"}
        </button>
      ) : null}
      {m.canShare ? (
        <button
          type="button"
          className={cls}
          data-tour="consult-share"
          disabled={m.pending !== null}
          onClick={() => m.run("share", onShareReport)}
        >
          <PtIcon name="paperclip" size={16} />
          {m.pending === "share" ? "Sharing…" : "Share latest report"}
        </button>
      ) : null}
      {m.canTip && tipTo ? (
        <button
          type="button"
          className={cls}
          data-tour="consult-tip"
          onClick={() => onOpenTip({ receiverId: tipTo, doctorName: consult.name })}
        >
          <PtIcon name="gift" size={16} />
          Send a tip
        </button>
      ) : null}
    </div>
  );
}

function ActionNotes({ m }: { m: Model }) {
  return (
    <>
      {m.canClose ? <p className="pt-note">Closing ends messaging for both of you and opens the rating.</p> : null}
      {m.canShare ? <p className="pt-note">Sharing posts a summary of your latest analyzed report in this chat.</p> : null}
    </>
  );
}

/** Conversation switcher for Nordic and Sage (Harbor uses its list pane). */
function ConvList({ m, limit = 6 }: { m: Model; limit?: number }) {
  const { onSelectConsult, onBackToHub } = m.p;
  const shown = m.convs.slice(0, limit);
  const current = m.convs.find((c) => c.current);
  if (current && !shown.includes(current)) shown.push(current);
  return (
    <>
      <ul className="cv-convs">
        {shown.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="cv-conv"
              aria-current={c.current ? "true" : undefined}
              onClick={() => onSelectConsult(c.id)}
            >
              <Avatar name={c.name} photo={c.photo} size="sm" />
              <span className="cv-conv__body">
                <strong>{c.name}</strong>
                <span>{[c.sub, c.when].filter(Boolean).join(" · ")}</span>
                <Tag tone={c.tone}>{c.label}</Tag>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {m.convs.length > shown.length ? (
        <button type="button" className="pt-link" onClick={onBackToHub}>
          All appointments
          <PtIcon name="arrowRight" size={16} />
        </button>
      ) : null}
    </>
  );
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicConsult({ m }: { m: Model }) {
  const { consult, onBackToHub, role } = m.p;
  const uid = useId();
  return (
    <div className="ptn-wrap ncv">
      <button type="button" className="pt-link ncv-back" onClick={onBackToHub}>
        <PtIcon name="arrowLeft" size={16} />
        Back to appointments
      </button>

      {!m.has ? (
        <div className="ncv-empty">
          <p className="pt-kicker">Appointments</p>
          <h1 className="ncv-name">{consult.name}</h1>
          <p className="ncv-who">{consult.sub}</p>
          {m.convs.length ? (
            <section className="ncv-mod" aria-labelledby={`${uid}-convs`}>
              <h2 className="pt-kicker" id={`${uid}-convs`}>
                Your conversations
              </h2>
              <div className="ncv-mod__body">
                <ConvList m={m} />
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <>
          <header className="ncv-head">
            <Avatar name={m.name} initials={m.initials} photo={m.photo} size="lg" />
            <div className="ncv-head__text">
              <p className="pt-kicker">{role === "patient" ? "Your doctor" : "Your patient"}</p>
              <h1 className="ncv-name">{m.name}</h1>
              {m.who ? <p className="ncv-who">{m.who}</p> : null}
              <div className="ncv-meta">
                <StatusLine m={m} />
                {m.visitText ? <span className="ncv-visit">Visit {m.visitText}</span> : null}
              </div>
            </div>
          </header>

          <div className="ncv-grid">
            <section className="ncv-convo" aria-labelledby={`${uid}-talk`}>
              <h2 className="pt-sr" id={`${uid}-talk`}>
                Conversation
              </h2>
              <Thread key={consult.id} m={m} className="ncv-thread" />
              <Notice m={m} />
              <Composer m={m} />
            </section>

            <div className="ncv-side">
              <section className="ncv-mod" aria-labelledby={`${uid}-det`}>
                <h2 className="pt-kicker" id={`${uid}-det`}>
                  {consult.cardTitle}
                </h2>
                <div className="ncv-mod__body">
                  <DetailsList m={m} />
                </div>
              </section>
              {m.showRating ? (
                <section className="ncv-mod" aria-labelledby={`${uid}-rate`}>
                  <h2 className="pt-kicker" id={`${uid}-rate`}>
                    Rate this consultation
                  </h2>
                  <div className="ncv-mod__body">
                    <RatingForm key={`${consult.id}-${role}`} m={m} />
                  </div>
                </section>
              ) : null}
              {m.hasActions ? (
                <section className="ncv-mod" aria-labelledby={`${uid}-act`}>
                  <h2 className="pt-kicker" id={`${uid}-act`}>
                    Actions
                  </h2>
                  <div className="ncv-mod__body">
                    <ActionButtons m={m} />
                    <ActionNotes m={m} />
                  </div>
                </section>
              ) : null}
              {m.showNotes ? (
                <section className="ncv-mod" aria-labelledby={`${uid}-notes`}>
                  <h2 className="pt-kicker" id={`${uid}-notes`}>
                    Visit notes
                  </h2>
                  <div className="ncv-mod__body">
                    <NotesEditor key={consult.id} m={m} />
                  </div>
                </section>
              ) : null}
              {m.convs.length > 1 ? (
                <section className="ncv-mod" aria-labelledby={`${uid}-convs`}>
                  <h2 className="pt-kicker" id={`${uid}-convs`}>
                    Conversations
                  </h2>
                  <div className="ncv-mod__body">
                    <ConvList m={m} />
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborGroup({ title, rows, m }: { title: string; rows: ConvItem[]; m: Model }) {
  return (
    <div className="pth-group">
      <h2>
        {title} <span>{rows.length}</span>
      </h2>
      <ul className="pth-rows">
        {rows.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="pth-row"
              aria-current={c.current ? "true" : undefined}
              onClick={() => m.p.onSelectConsult(c.id)}
            >
              <Avatar name={c.name} photo={c.photo} size="sm" tone="info" />
              <span className="pth-row__body">
                <span className="pth-row__top">
                  <strong>{c.name}</strong>
                  {c.when ? <time dateTime={c.whenIso}>{c.when}</time> : null}
                </span>
                <span className="hcv-row__sub">{c.sub}</span>
                <Tag tone={c.tone}>{c.label}</Tag>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HarborConsult({ m }: { m: Model }) {
  const { consult, onBackToHub, role } = m.p;
  const uid = useId();
  const [listOpen, setListOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const open = m.convs.filter((c) => c.open);
  const past = m.convs.filter((c) => !c.open);
  return (
    <div className="pth-split hcv">
      <section className="pth-list hcv-list" aria-labelledby={`${uid}-list`}>
        <div className="pth-list__head hcv-list__head">
          <button type="button" className="pt-link" onClick={onBackToHub}>
            <PtIcon name="arrowLeft" size={15} />
            All appointments
          </button>
          <h1 className="pt-h1" id={`${uid}-list`}>
            Conversations
          </h1>
          <p className="hcv-count">{m.convs.length === 1 ? "1 visit" : `${m.convs.length} visits`}</p>
          <button
            type="button"
            className="pt-btn pt-btn--ghost pt-btn--sm hcv-list__toggle"
            aria-expanded={listOpen}
            aria-controls={`${uid}-rows`}
            onClick={() => setListOpen((o) => !o)}
          >
            {listOpen ? "Hide conversations" : "Show conversations"}
            <PtIcon name={listOpen ? "chevronUp" : "chevronDown"} size={16} />
          </button>
        </div>
        <div className={`hcv-list__rows${listOpen ? " is-open" : ""}`} id={`${uid}-rows`}>
          {open.length ? <HarborGroup title="Open" rows={open} m={m} /> : null}
          {past.length ? <HarborGroup title="Past" rows={past} m={m} /> : null}
          {m.convs.length === 0 ? <p className="hcv-none">No conversations yet.</p> : null}
        </div>
        <p className="pth-list__foot">Not for emergencies. In an emergency, call 112.</p>
      </section>

      <div className="pth-detail">
        <PtBar crumbs={["Appointments", m.has ? m.name : "Conversation"]} />
        <div className="pth-body hcv-body">
          {!m.has ? (
            <div className="hcv-empty">
              <span className="pth-ico pth-ico--info" aria-hidden>
                <PtIcon name="messages" size={18} />
              </span>
              <h2 className="hcv-name">{consult.name}</h2>
              <p className="hcv-who">{consult.sub}</p>
              <button type="button" className="pt-btn pt-btn--primary" onClick={onBackToHub}>
                Back to appointments
              </button>
            </div>
          ) : (
            <>
              <header className="hcv-head">
                <Avatar name={m.name} initials={m.initials} photo={m.photo} size="lg" tone="info" />
                <div className="hcv-head__text">
                  <p className="hcv-kicker">{role === "patient" ? "Your doctor" : "Your patient"}</p>
                  <h2 className="hcv-name">{m.name}</h2>
                  <p className="hcv-who">{[m.who, m.visitText ? `Visit ${m.visitText}` : ""].filter(Boolean).join(" · ")}</p>
                  <StatusLine m={m} />
                </div>
                <button
                  type="button"
                  className="pt-btn pt-btn--ghost pt-btn--sm hcv-info-toggle"
                  aria-expanded={infoOpen}
                  aria-controls={`${uid}-info`}
                  onClick={() => setInfoOpen((o) => !o)}
                >
                  <PtIcon name="info" size={16} />
                  Details
                  <PtIcon name={infoOpen ? "chevronUp" : "chevronDown"} size={16} />
                </button>
              </header>
              {m.hasActions ? (
                <div className="hcv-tools">
                  <ActionButtons m={m} small />
                </div>
              ) : null}

              <div className="hcv-main">
                <div className={`hcv-info${infoOpen ? " is-open" : ""}`} id={`${uid}-info`}>
                  <section className="hcv-card" aria-labelledby={`${uid}-det`}>
                    <h3 className="hcv-card__title" id={`${uid}-det`}>
                      {consult.cardTitle}
                    </h3>
                    <DetailsList m={m} />
                  </section>
                  {m.showNotes ? (
                    <section className="hcv-card" aria-labelledby={`${uid}-notes`}>
                      <h3 className="hcv-card__title" id={`${uid}-notes`}>
                        Visit notes
                      </h3>
                      <NotesEditor key={consult.id} m={m} />
                    </section>
                  ) : null}
                </div>

                <section className="hcv-chat" aria-labelledby={`${uid}-talk`}>
                  <h3 className="pt-sr" id={`${uid}-talk`}>
                    Conversation
                  </h3>
                  <Thread key={consult.id} m={m} className="hcv-thread" tone="info" />
                  <Notice m={m} />
                  {m.showRating ? (
                    <section className="hcv-card" aria-labelledby={`${uid}-rate`}>
                      <h3 className="hcv-card__title" id={`${uid}-rate`}>
                        Rate this consultation
                      </h3>
                      <RatingForm key={`${consult.id}-${role}`} m={m} />
                    </section>
                  ) : null}
                  <Composer m={m} emergency={false} />
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageCardHead({ id, icon, tone, title }: { id: string; icon: "clipboard" | "notebook" | "star" | "sparkle" | "messages"; tone: "sage" | "butter" | "sky" | "blush"; title: string }) {
  return (
    <div className="pt-card__head">
      <span className={`scv-ico scv-ico--${tone}`} aria-hidden>
        <PtIcon name={icon} size={17} />
      </span>
      <h2 className="scv-card__title" id={id}>
        {title}
      </h2>
    </div>
  );
}

function SageConsult({ m }: { m: Model }) {
  const { consult, onBackToHub, role } = m.p;
  const uid = useId();
  return (
    <div className="scv">
      <header className="scv-head">
        <span className="scv-badge" aria-hidden>
          <PtIcon name="messages" size={22} strokeWidth={1.6} />
        </span>
        <div className="scv-head__text">
          <h1 className="scv-title">{consult.name}</h1>
          <p className="scv-sub">
            {m.has ? [m.who, m.visitText ? `Visit ${m.visitText}` : ""].filter(Boolean).join(" · ") : consult.sub}
          </p>
        </div>
        <button type="button" className="pt-btn pt-btn--ghost scv-back" onClick={onBackToHub}>
          <PtIcon name="arrowLeft" size={16} />
          Back to appointments
        </button>
      </header>

      {!m.has ? (
        m.convs.length ? (
          <section className="pt-card scv-card scv-empty" aria-labelledby={`${uid}-convs`}>
            <SageCardHead id={`${uid}-convs`} icon="messages" tone="sky" title="Your conversations" />
            <ConvList m={m} />
          </section>
        ) : null
      ) : (
        <div className="scv-grid">
          <section className="pt-card scv-chat" aria-labelledby={`${uid}-talk`}>
            <SageSprig className="scv-sprig" />
            <div className="scv-chat__head">
              <Avatar name={m.name} initials={m.initials} photo={m.photo} />
              <div>
                <h2 className="scv-chat__title" id={`${uid}-talk`}>
                  Conversation
                </h2>
                <StatusLine m={m} />
              </div>
            </div>
            <div className="scv-paper">
              <Thread key={consult.id} m={m} className="scv-thread" />
            </div>
            <Notice m={m} />
            <Composer m={m} />
          </section>

          <div className="scv-rail">
            <section className="pt-card scv-card" aria-labelledby={`${uid}-det`}>
              <SageCardHead id={`${uid}-det`} icon="clipboard" tone="sage" title={consult.cardTitle} />
              <DetailsList m={m} />
            </section>
            {m.showRating ? (
              <section className="pt-card scv-card" aria-labelledby={`${uid}-rate`}>
                <SageCardHead id={`${uid}-rate`} icon="star" tone="butter" title="Rate this consultation" />
                <RatingForm key={`${consult.id}-${role}`} m={m} />
              </section>
            ) : null}
            {m.hasActions ? (
              <section className="pt-card scv-card" aria-labelledby={`${uid}-act`}>
                <SageCardHead id={`${uid}-act`} icon="sparkle" tone="blush" title="Actions" />
                <ActionButtons m={m} />
                <ActionNotes m={m} />
              </section>
            ) : null}
            {m.showNotes ? (
              <section className="pt-card scv-card" aria-labelledby={`${uid}-notes`}>
                <SageCardHead id={`${uid}-notes`} icon="notebook" tone="sky" title="Visit notes" />
                <NotesEditor key={consult.id} m={m} />
              </section>
            ) : null}
            {m.convs.length > 1 ? (
              <section className="pt-card scv-card" aria-labelledby={`${uid}-convs`}>
                <SageCardHead id={`${uid}-convs`} icon="messages" tone="sky" title="Conversations" />
                <ConvList m={m} />
              </section>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
