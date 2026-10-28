"use client";

/**
 * Reminders: visit and payment nudges plus your own reminders, in three layouts chosen by the theme:
 *   Nordic Morning — a header with the unread count, then the list beside a white "ticket"
 *                    for the reminder you opened, all on hairlines.
 *   Deep Harbor    — like a mail app: the reminders in the list pane, the open one in the detail pane.
 *   Sage Journal   — a page header, then a card with your reminders beside a card for the open one.
 * Same data and actions as the Soft Wellness version: GET /reminders when the section opens,
 * search over title and text, opening an unread reminder marks it read (PATCH read), Mark as done
 * (PATCH read + dismissed), Snooze 1 h (PATCH dueAt), Remove (DELETE) and New reminder (POST, due
 * this time tomorrow unless you pick a time), each with the same messages.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { platformApi } from "../platform-api";
import { useMinLoader } from "../../../lib/use-min-loader";
import { useTrackedLoading } from "../../../lib/loading-gate";
import { PANEL_LOADER_MIN_MS } from "../../../lib/min-loader";
import { MARKETPLACE_ENABLED } from "../../../lib/features";
import { usePtTheme } from "../pt/theme";
import { PtIcon, type PtIconName } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { PtView, SageSprig, Tag } from "./common";
import { reminderKind, reminderText, type ReminderKind, type ReminderRow } from "./appt";

export type RemindersViewProps = {
  active: boolean;
  onToast: (msg: string, kind?: "ok" | "gold" | "err") => void;
};

type Reminder = ReminderRow;

const NEW_BODY = "A gentle Soft Wellness reminder you created.";

function formatWhen(r: Reminder): string {
  const d = r.dueAt ? new Date(r.dueAt) : new Date(r.createdAt);
  const now = new Date();
  const sameDay = d.getDate() === now.getDate() && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const text = sameDay
    ? `Today, ${time}`
    : d.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  // Without a due time the date shown is when the reminder was made.
  return r.dueAt ? text : `Added ${sameDay ? text.charAt(0).toLowerCase() + text.slice(1) : text}`;
}

const KIND_LABEL: Record<ReminderKind, string> = { visit: "Appointment", payment: "Billing", personal: "Personal" };
const KIND_ICON: Record<ReminderKind, PtIconName> = { visit: "stethoscope", payment: "receipt", personal: "bell" };
const KIND_TONE: Record<ReminderKind, "info" | "warn" | "ok"> = { visit: "info", payment: "warn", personal: "ok" };

/* ═══════════════════════ the model every layout reads ═══════════════════════ */

function useRemindersModel({ active, onToast }: RemindersViewProps) {
  const uid = "rem" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [rows, setRows] = useState<Reminder[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newDue, setNewDue] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const hasLoadedRef = useRef(false);
  const showListLoader = useMinLoader(active && loading && rows.length === 0, PANEL_LOADER_MIN_MS);
  useTrackedLoading(active && loading && rows.length === 0);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    try {
      setError(null);
      if (!opts?.silent) setLoading(true);
      const data = await platformApi<{ reminders?: Reminder[] }>("/reminders");
      const list = data.reminders || [];
      setRows(list);
      hasLoadedRef.current = true;
      setSelectedId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (e) {
      setError((e as Error).message || "Could not load reminders");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load({ silent: hasLoadedRef.current && rows.length > 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return rows;
    return rows.filter((r) => r.title.toLowerCase().includes(qq) || reminderText(r.body).toLowerCase().includes(qq));
  }, [rows, q]);

  const selected = rows.find((r) => r.id === selectedId) || filtered[0] || null;
  const unread = rows.filter((r) => !r.read).length;

  const markDone = async (id: string) => {
    setBusyId(id);
    const prev = rows;
    setRows((list) => list.filter((r) => r.id !== id));
    setSelectedId((cur) => (cur === id ? null : cur));
    try {
      await platformApi(`/reminders/${id}`, { method: "PATCH", body: JSON.stringify({ read: true, dismissed: true }) });
      onToast("Reminder completed", "ok");
      await load({ silent: true });
    } catch (e) {
      setRows(prev);
      onToast((e as Error).message || "Update failed", "err");
    } finally {
      setBusyId(null);
    }
  };

  const snooze = async (id: string) => {
    setBusyId(id);
    const later = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    setRows((list) => list.map((r) => (r.id === id ? { ...r, dueAt: later, read: false } : r)));
    try {
      await platformApi(`/reminders/${id}`, { method: "PATCH", body: JSON.stringify({ dueAt: later, read: false }) });
      onToast("Snoozed for 1 hour", "gold");
      await load({ silent: true });
    } catch (e) {
      onToast((e as Error).message || "Could not snooze", "err");
      await load({ silent: true });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (id: string) => {
    setBusyId(id);
    const prev = rows;
    setRows((list) => list.filter((r) => r.id !== id));
    setSelectedId((cur) => (cur === id ? null : cur));
    try {
      await platformApi(`/reminders/${id}`, { method: "DELETE" });
      onToast("Reminder removed", "ok");
      await load({ silent: true });
    } catch (e) {
      setRows(prev);
      onToast((e as Error).message || "Could not remove", "err");
    } finally {
      setBusyId(null);
    }
  };

  const create = async () => {
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    try {
      const dueAt = newDue ? new Date(newDue).toISOString() : new Date(Date.now() + 86400000).toISOString();
      const data = await platformApi<{ reminder?: Reminder }>("/reminders", {
        method: "POST",
        body: JSON.stringify({ title: newTitle.trim(), body: NEW_BODY, dueAt }),
      });
      if (data.reminder) {
        setRows((list) => [data.reminder!, ...list]);
        setSelectedId(data.reminder.id);
      }
      setNewTitle("");
      setNewDue("");
      setShowNew(false);
      onToast("Reminder added", "ok");
      await load({ silent: true });
    } catch (e) {
      onToast((e as Error).message || "Could not create", "err");
    } finally {
      setCreating(false);
    }
  };

  const submitNew = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void create();
  };

  const select = (r: Reminder) => {
    setSelectedId(r.id);
    if (!r.read) {
      setRows((list) => list.map((x) => (x.id === r.id ? { ...x, read: true } : x)));
      void platformApi(`/reminders/${r.id}`, { method: "PATCH", body: JSON.stringify({ read: true }) }).catch(() => {
        /* keep optimistic read */
      });
    }
  };

  /* The title field takes focus when the form opens; the toggle gets it back when it closes. */
  const titleRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (showNew) titleRef.current?.focus();
    else if (wasOpen.current) toggleRef.current?.focus();
    wasOpen.current = showNew;
  }, [showNew]);

  return {
    uid,
    loading: showListLoader,
    error,
    retry: () => void load(),
    rows,
    filtered,
    q,
    setQ,
    unread,
    selected,
    select,
    busyId,
    markDone: (id: string) => void markDone(id),
    snooze: (id: string) => void snooze(id),
    remove: (id: string) => void remove(id),
    showNew,
    openNew: () => setShowNew(true),
    toggleNew: () => setShowNew((v) => !v),
    newTitle,
    setNewTitle,
    newDue,
    setNewDue,
    creating,
    submitNew,
    titleRef,
    toggleRef,
    subtitle: MARKETPLACE_ENABLED
      ? "Gentle nudges from your visits, billing, and personal care."
      : "Gentle nudges for your personal care.",
  };
}

type M = ReturnType<typeof useRemindersModel>;

export function RemindersView(props: RemindersViewProps) {
  const { theme } = usePtTheme();
  const m = useRemindersModel(props);
  return (
    <PtView active={props.active} label="Reminders" className={`pt-reminders pt-reminders--${theme}`}>
      {theme === "harbor" ? <HarborReminders m={m} /> : theme === "sage" ? <SageReminders m={m} /> : <NordicReminders m={m} />}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

/* eslint-disable react-hooks/refs -- m carries two refs beside plain values, so the compiler reads every m.x as a ref; only toggleRef and titleRef are refs, and they go to ref= */
function NewToggle({ m, className = "pt-btn pt-btn--primary" }: { m: M; className?: string }) {
  return (
    <button
      type="button"
      ref={m.toggleRef}
      className={className}
      aria-expanded={m.showNew}
      aria-controls={m.showNew ? `${m.uid}-new` : undefined}
      onClick={m.toggleNew}
    >
      <PtIcon name={m.showNew ? "x" : "plus"} size={16} strokeWidth={2.2} />
      {m.showNew ? "Cancel" : "New reminder"}
    </button>
  );
}

function NewForm({ m, className = "" }: { m: M; className?: string }) {
  if (!m.showNew) return null;
  const t = `${m.uid}-new-title`;
  const d = `${m.uid}-new-due`;
  return (
    <form id={`${m.uid}-new`} className={`rem-new ${className}`.trim()} onSubmit={m.submitNew} aria-label="New reminder">
      <div className="rem-field rem-field--title">
        <label htmlFor={t}>Reminder</label>
        <input
          id={t}
          ref={m.titleRef}
          className="pt-input rem-input"
          type="text"
          autoComplete="off"
          placeholder="Reminder title…"
          value={m.newTitle}
          onChange={(e) => m.setNewTitle(e.target.value)}
        />
      </div>
      <div className="rem-field rem-field--due">
        <label htmlFor={d}>Due</label>
        <input
          id={d}
          className="pt-input rem-input"
          type="datetime-local"
          value={m.newDue}
          onChange={(e) => m.setNewDue(e.target.value)}
          aria-describedby={`${d}-hint`}
        />
      </div>
      <div className="rem-new__actions">
        <button type="submit" className="pt-btn pt-btn--primary" disabled={m.creating || !m.newTitle.trim()}>
          {m.creating ? "Adding…" : "Add"}
        </button>
      </div>
      <p className="rem-hint" id={`${d}-hint`}>
        No due time? It will be set for this time tomorrow.
      </p>
    </form>
  );
}
/* eslint-enable react-hooks/refs */

function LoadError({ m }: { m: M }) {
  if (!m.error) return null;
  return (
    <div className="rem-error" role="alert">
      <PtIcon name="alert" size={17} />
      <span>{m.error}</span>
      <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={m.retry}>
        Retry
      </button>
    </div>
  );
}

function Search({ m, className = "" }: { m: M; className?: string }) {
  const id = `${m.uid}-q`;
  return (
    <div className={`rem-search ${className}`.trim()}>
      <label htmlFor={id} className="pt-sr">
        Search reminders
      </label>
      <span className="rem-search__ico" aria-hidden>
        <PtIcon name="search" size={16} />
      </span>
      <input
        id={id}
        className="rem-search__input"
        type="search"
        placeholder="Search reminders"
        value={m.q}
        onChange={(e) => m.setQ(e.target.value)}
      />
    </div>
  );
}

/** Loading, empty and no-match states of the list (the rows themselves are drawn per theme). */
function ListState({ m }: { m: M }) {
  if (m.loading) {
    return (
      <p className="rem-state" role="status">
        Loading reminders…
      </p>
    );
  }
  if (m.rows.length === 0) {
    return (
      <div className="rem-state rem-state--empty">
        <p>No reminders yet.</p>
        {!m.showNew ? (
          <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={m.openNew}>
            Create your first reminder
          </button>
        ) : null}
      </div>
    );
  }
  if (m.filtered.length === 0) {
    return (
      <div className="rem-state rem-state--empty">
        <p>No reminders match “{m.q.trim()}”.</p>
        <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => m.setQ("")}>
          Clear search
        </button>
      </div>
    );
  }
  return null;
}

function UnreadMark({ r }: { r: Reminder }) {
  if (r.read) return null;
  return (
    <span className="rem-dot">
      <span className="pt-sr">Unread</span>
    </span>
  );
}

function Actions({ m, r, className = "" }: { m: M; r: Reminder; className?: string }) {
  const busy = m.busyId === r.id;
  return (
    <div className={`rem-actions ${className}`.trim()}>
      <button type="button" className="pt-btn pt-btn--primary" disabled={busy} onClick={() => m.markDone(r.id)}>
        <PtIcon name="check" size={16} strokeWidth={2.2} />
        Mark as done
      </button>
      <button type="button" className="pt-btn pt-btn--ghost" disabled={busy} onClick={() => m.snooze(r.id)}>
        <PtIcon name="clock" size={16} />
        Snooze 1 h
      </button>
      <button type="button" className="pt-btn pt-btn--quiet rem-remove" disabled={busy} onClick={() => m.remove(r.id)}>
        <PtIcon name="trash" size={16} />
        Remove
      </button>
    </div>
  );
}

const NOTHING_OPEN = "Select a reminder to read it — or create a new one.";

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicReminders({ m }: { m: M }) {
  const sel = m.selected;
  const kind = sel ? reminderKind(sel.body) : null;
  return (
    <div className="ptn-wrap nrem">
      <header className="nrem-head">
        <div className="nrem-head__text">
          <p className="pt-kicker">Your nudges</p>
          <h1 className="nrem-title">Reminders</h1>
          <p className="nrem-sub">{m.subtitle}</p>
        </div>
        <div className="nrem-head__side">
          {!m.loading && m.rows.length > 0 ? (
            <p className="nrem-count">
              <strong>{m.unread}</strong>
              <span>unread</span>
            </p>
          ) : null}
          <NewToggle m={m} />
        </div>
      </header>

      <NewForm m={m} className="nrem-new" />
      <LoadError m={m} />

      <div className="nrem-cols">
        <section className="nrem-list" aria-labelledby={`${m.uid}-n-all`} aria-busy={m.loading || undefined}>
          <div className="nrem-list__head">
            <h2 className="pt-kicker" id={`${m.uid}-n-all`}>
              All reminders {!m.loading ? <b>{m.rows.length}</b> : null}
            </h2>
          </div>
          {m.rows.length > 0 ? <Search m={m} className="nrem-search" /> : null}
          <ListState m={m} />
          {!m.loading && m.filtered.length > 0 ? (
            <ul className="nrem-rows">
              {m.filtered.map((r) => {
                const k = reminderKind(r.body);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className={`nrem-row${r.read ? "" : " is-unread"}`}
                      aria-current={sel?.id === r.id ? "true" : undefined}
                      onClick={() => m.select(r)}
                    >
                      <span className="nrem-row__top">
                        <Tag tone={KIND_TONE[k]}>{KIND_LABEL[k]}</Tag>
                        <UnreadMark r={r} />
                      </span>
                      <strong>{r.title}</strong>
                      <span className="nrem-row__when">{formatWhen(r)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>

        <section className="nrem-detail" aria-label="Open reminder">
          {sel && kind ? (
            <article className="nrem-ticket" aria-labelledby={`${m.uid}-n-sel`}>
              <p className="nrem-ticket__meta">
                <Tag tone={KIND_TONE[kind]}>{KIND_LABEL[kind]}</Tag>
                <span>{formatWhen(sel)}</span>
              </p>
              <h2 className="nrem-ticket__title" id={`${m.uid}-n-sel`}>
                {sel.title}
              </h2>
              {reminderText(sel.body) ? <p className="nrem-ticket__body">{reminderText(sel.body)}</p> : null}
              <Actions m={m} r={sel} className="nrem-actions" />
            </article>
          ) : !m.loading ? (
            <p className="rem-none">{NOTHING_OPEN}</p>
          ) : null}
        </section>
      </div>
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborReminders({ m }: { m: M }) {
  const sel = m.selected;
  const kind = sel ? reminderKind(sel.body) : null;
  return (
    <div className="pth-split hrem">
      <div className="pth-list">
        <div className="pth-list__head">
          <p className="hrem-kicker">Your nudges</p>
          <h1 className="pt-h1">Reminders</h1>
          <p className="hrem-sub">{m.subtitle}</p>
          <div className="hrem-tools">
            <span className="hrem-unread">{!m.loading && m.rows.length > 0 ? `${m.unread} unread` : ""}</span>
            <NewToggle m={m} className="pt-btn pt-btn--primary pt-btn--sm" />
          </div>
          <NewForm m={m} className="hrem-new" />
          {m.rows.length > 0 ? <Search m={m} className="hrem-search" /> : null}
        </div>
        <div className="pth-group" aria-busy={m.loading || undefined}>
          <h2>All reminders</h2>
          <ListState m={m} />
          {!m.loading && m.filtered.length > 0 ? (
            <ul className="pth-rows">
              {m.filtered.map((r) => {
                const k = reminderKind(r.body);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className={`pth-row hrem-row${r.read ? "" : " is-unread"}`}
                      aria-current={sel?.id === r.id ? "true" : undefined}
                      onClick={() => m.select(r)}
                    >
                      <span className={`pth-ico pth-ico--${KIND_TONE[k]}`} aria-hidden>
                        <PtIcon name={KIND_ICON[k]} size={16} />
                      </span>
                      <span className="pth-row__body">
                        <span className="pth-row__top">
                          <strong>{r.title}</strong>
                          <UnreadMark r={r} />
                        </span>
                        <span className="hrem-row__when">{formatWhen(r)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </div>

      <div className="pth-detail">
        <PtBar crumbs={["Reminders", sel && kind ? KIND_LABEL[kind] : "Nothing open"]} />
        <div className="pth-body hrem-body">
          <LoadError m={m} />
          {sel && kind ? (
            <article className="pt-card hrem-card" aria-labelledby={`${m.uid}-h-sel`}>
              <div className="hrem-card__head">
                <span className={`pth-ico pth-ico--${KIND_TONE[kind]} hrem-bigico`} aria-hidden>
                  <PtIcon name={KIND_ICON[kind]} size={22} />
                </span>
                <div>
                  <h2 id={`${m.uid}-h-sel`}>{sel.title}</h2>
                  <p className="hrem-card__meta">
                    <Tag tone={KIND_TONE[kind]}>{KIND_LABEL[kind]}</Tag>
                    <span>{formatWhen(sel)}</span>
                  </p>
                </div>
              </div>
              {reminderText(sel.body) ? <p className="hrem-card__body">{reminderText(sel.body)}</p> : null}
              <Actions m={m} r={sel} className="hrem-actions" />
            </article>
          ) : !m.loading ? (
            <section className="pt-card hrem-card" aria-label="Open reminder">
              <p className="rem-none">{NOTHING_OPEN}</p>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

const SAGE_TINT: Record<ReminderKind, string> = { visit: "sage", payment: "blush", personal: "sky" };

function SageReminders({ m }: { m: M }) {
  const sel = m.selected;
  const kind = sel ? reminderKind(sel.body) : null;
  return (
    <div className="srem">
      <div className="srem-bar">
        <header className="srem-head">
          <span className="srem-head__ico" aria-hidden>
            <PtIcon name="alarm" size={22} strokeWidth={1.7} />
          </span>
          <div>
            <h1 className="srem-title">Reminders</h1>
            <p className="srem-sub">{m.subtitle}</p>
          </div>
        </header>
        <NewToggle m={m} />
      </div>

      {m.showNew ? (
        <section className="srem-card srem-newcard" aria-label="New reminder">
          <NewForm m={m} className="srem-new" />
        </section>
      ) : null}
      <LoadError m={m} />

      <div className="srem-grid">
        <section className="srem-card srem-list" aria-labelledby={`${m.uid}-s-all`} aria-busy={m.loading || undefined}>
          <div className="srem-list__head">
            <h2 className="srem-h2" id={`${m.uid}-s-all`}>
              Your reminders
            </h2>
            {!m.loading && m.rows.length > 0 ? <Tag tone={m.unread ? "warn" : "ok"}>{m.unread} unread</Tag> : null}
          </div>
          {m.rows.length > 0 ? <Search m={m} className="srem-search" /> : null}
          <ListState m={m} />
          {!m.loading && m.filtered.length > 0 ? (
            <ul className="srem-rows">
              {m.filtered.map((r) => {
                const k = reminderKind(r.body);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className={`srem-row${r.read ? "" : " is-unread"}`}
                      aria-current={sel?.id === r.id ? "true" : undefined}
                      onClick={() => m.select(r)}
                    >
                      <span className={`srem-ico srem-ico--${SAGE_TINT[k]}`} aria-hidden>
                        <PtIcon name={KIND_ICON[k]} size={18} />
                      </span>
                      <span className="srem-row__text">
                        <strong>{r.title}</strong>
                        <span>{formatWhen(r)}</span>
                      </span>
                      <UnreadMark r={r} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>

        <section className="srem-card srem-detail" aria-label="Open reminder">
          {sel && kind ? (
            <article aria-labelledby={`${m.uid}-s-sel`}>
              <span className={`srem-ico srem-ico--${SAGE_TINT[kind]} srem-bigico`} aria-hidden>
                <PtIcon name={KIND_ICON[kind]} size={26} />
              </span>
              <h2 className="srem-detail__title" id={`${m.uid}-s-sel`}>
                {sel.title}
              </h2>
              <p className="srem-detail__meta">
                {KIND_LABEL[kind]} · {formatWhen(sel)}
              </p>
              {reminderText(sel.body) ? <p className="srem-detail__body">{reminderText(sel.body)}</p> : null}
              <Actions m={m} r={sel} className="srem-actions" />
            </article>
          ) : !m.loading ? (
            <p className="rem-none">{NOTHING_OPEN}</p>
          ) : null}
          <SageSprig className="srem-sprig" />
        </section>
      </div>
    </div>
  );
}
