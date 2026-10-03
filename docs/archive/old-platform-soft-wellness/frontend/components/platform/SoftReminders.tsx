"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { platformApi } from "./platform-api";
import {
  IconBell,
  IconBilling,
  IconCheck,
  IconClock,
  IconSearch,
  IconStethoscope,
  SoftIconBadge,
} from "./SoftNavIcons";
import { useMinLoader } from "../../lib/use-min-loader";
import { useTrackedLoading } from "../../lib/loading-gate";
import { PANEL_LOADER_MIN_MS } from "../../lib/min-loader";
import { MARKETPLACE_ENABLED } from "../../lib/features";

type Reminder = {
  id: string;
  title: string;
  body: string;
  dueAt: string | null;
  read: boolean;
  createdAt: string;
};

function displayBody(body: string): string {
  return body.replace(/^sw-auto:[^\n]+\n\n?/, "").trim();
}

function reminderKind(body: string): "visit" | "payment" | "personal" {
  const key = body.match(/^sw-auto:([^\n]+)/)?.[1] || "";
  if (key.startsWith("appt:")) return "visit";
  if (key.startsWith("pay:")) return "payment";
  return "personal";
}

function formatWhen(r: Reminder): string {
  const d = r.dueAt ? new Date(r.dueAt) : new Date(r.createdAt);
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return `Today, ${time}`;
  return d.toLocaleString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ReminderIcon({ kind, size = 18 }: { kind: ReturnType<typeof reminderKind>; size?: number }) {
  if (kind === "visit") return <IconStethoscope size={size} />;
  if (kind === "payment") return <IconBilling size={size} />;
  return <IconBell size={size} />;
}

function iconTone(kind: ReturnType<typeof reminderKind>): "sage" | "blue" | "peach" {
  if (kind === "visit") return "sage";
  if (kind === "payment") return "peach";
  return "blue";
}

export function SoftReminders({
  active,
  onToast,
}: {
  active: boolean;
  onToast: (msg: string, kind?: "ok" | "gold" | "err") => void;
}) {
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
  const showListLoader = useMinLoader(loading && rows.length === 0, PANEL_LOADER_MIN_MS);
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
    return rows.filter(
      (r) =>
        r.title.toLowerCase().includes(qq) ||
        displayBody(r.body).toLowerCase().includes(qq)
    );
  }, [rows, q]);

  const selected = rows.find((r) => r.id === selectedId) || filtered[0] || null;
  const unread = rows.filter((r) => !r.read).length;

  const markDone = async (id: string) => {
    setBusyId(id);
    const prev = rows;
    setRows((list) => list.filter((r) => r.id !== id));
    setSelectedId((cur) => (cur === id ? null : cur));
    try {
      await platformApi(`/reminders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ read: true, dismissed: true }),
      });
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
    setRows((list) =>
      list.map((r) => (r.id === id ? { ...r, dueAt: later, read: false } : r))
    );
    try {
      await platformApi(`/reminders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ dueAt: later, read: false }),
      });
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
      const dueAt = newDue
        ? new Date(newDue).toISOString()
        : new Date(Date.now() + 86400000).toISOString();
      const data = await platformApi<{ reminder?: Reminder }>("/reminders", {
        method: "POST",
        body: JSON.stringify({
          title: newTitle.trim(),
          body: "A gentle Soft Wellness reminder you created.",
          dueAt,
        }),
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

  const select = (r: Reminder) => {
    setSelectedId(r.id);
    if (!r.read) {
      setRows((list) => list.map((x) => (x.id === r.id ? { ...x, read: true } : x)));
      void platformApi(`/reminders/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({ read: true }),
      }).catch(() => {
        /* keep optimistic read */
      });
    }
  };

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-mod-head row">
        <div className="sw-mod-title">
          <SoftIconBadge tone="peach" size={36}>
            <IconBell size={18} />
          </SoftIconBadge>
          <div>
            <h2>Reminders</h2>
            <p>{MARKETPLACE_ENABLED ? "Gentle nudges from your visits, billing, and personal care." : "Gentle nudges for your personal care."}</p>
          </div>
        </div>
        <button type="button" className="sw-btn-primary" onClick={() => setShowNew((v) => !v)}>
          {showNew ? "Cancel" : "New Reminder"}
        </button>
      </div>

      {showNew ? (
        <div className="sw-rem-new-bar">
          <input
            className="sw-ct-search"
            placeholder="Reminder title…"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
            }}
            autoFocus
          />
          <input
            className="sw-ct-search sw-rem-due"
            type="datetime-local"
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            aria-label="Due date"
          />
          <button
            type="button"
            className="sw-btn-primary"
            disabled={creating || !newTitle.trim()}
            onClick={() => void create()}
          >
            {creating ? "Adding…" : "Add"}
          </button>
        </div>
      ) : null}

      {error && (
        <p className="sw-err">
          {error}{" "}
          <button type="button" className="sw-board-e1-link" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}

      <div className="sw-rem-studio" style={showListLoader ? { visibility: "hidden", minHeight: 280 } : undefined}>
        <div className="sw-rem-studio-list">
          <div className="sw-rem-studio-toolbar">
            <label className="sw-rem-search">
              <IconSearch size={16} />
              <input
                placeholder="Search reminders"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <span className="sw-rem-inbox-count">{unread} unread</span>
          </div>

          {filtered.length === 0 ? (
            <div className="sw-rem-empty-wrap">
              <p className="sw-muted sw-rem-empty">No reminders yet.</p>
              <button type="button" className="sw-btn-primary sm" onClick={() => setShowNew(true)}>
                Create your first reminder
              </button>
            </div>
          ) : (
            filtered.map((r) => {
              const kind = reminderKind(r.body);
              return (
                <button
                  type="button"
                  key={r.id}
                  className={`sw-rem-studio-item${!r.read ? " unread" : ""}${selected?.id === r.id ? " on" : ""}`}
                  onClick={() => select(r)}
                >
                  <SoftIconBadge tone={iconTone(kind)} size={36}>
                    <ReminderIcon kind={kind} size={16} />
                  </SoftIconBadge>
                  <div>
                    <strong>{r.title}</strong>
                    <span>{formatWhen(r)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <section className="sw-rem-studio-detail">
          {!selected ? (
            <p className="sw-muted">Select a reminder to read it — or create a new one.</p>
          ) : (
            <>
              <SoftIconBadge
                tone={iconTone(reminderKind(selected.body))}
                size={56}
                className="sw-rem-detail-ico"
              >
                <ReminderIcon kind={reminderKind(selected.body)} size={26} />
              </SoftIconBadge>
              <h3>{selected.title}</h3>
              <p className="sw-rem-meta">
                {reminderKind(selected.body) === "visit"
                  ? "Appointment"
                  : reminderKind(selected.body) === "payment"
                    ? "Billing"
                    : "Personal"}{" "}
                · {formatWhen(selected)}
              </p>
              <div className="sw-rem-body">{displayBody(selected.body)}</div>
              <div className="sw-rem-detail-actions">
                <button
                  type="button"
                  className="sw-btn-primary"
                  disabled={busyId === selected.id}
                  onClick={() => void markDone(selected.id)}
                >
                  <IconCheck size={16} />
                  Mark as Done
                </button>
                <button
                  type="button"
                  className="sw-rem-snooze"
                  disabled={busyId === selected.id}
                  onClick={() => void snooze(selected.id)}
                >
                  <IconClock size={16} />
                  Snooze 1h
                </button>
                <button
                  type="button"
                  className="sw-rem-snooze"
                  disabled={busyId === selected.id}
                  onClick={() => void remove(selected.id)}
                >
                  Remove
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
