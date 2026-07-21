"use client";

import { useCallback, useEffect, useState } from "react";
import { platformApi } from "./platform-api";

type Reminder = {
  id: string;
  title: string;
  body: string;
  dueAt: string | null;
  read: boolean;
  createdAt: string;
};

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
  const [title, setTitle] = useState("");

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await platformApi<{ reminders?: Reminder[] }>("/reminders");
      const list = data.reminders || [];
      setRows(list);
      if (!selectedId && list[0]) setSelectedId(list[0].id);
    } catch (e) {
      setError((e as Error).message || "Could not load reminders");
    }
  }, [selectedId]);

  useEffect(() => {
    if (active) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const selected = rows.find((r) => r.id === selectedId) || rows[0] || null;

  const markRead = async (id: string) => {
    try {
      await platformApi(`/reminders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ read: true }),
      });
      await load();
    } catch (e) {
      onToast((e as Error).message || "Update failed", "err");
    }
  };

  const dismiss = async (id: string) => {
    try {
      await platformApi(`/reminders/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ dismissed: true }),
      });
      setSelectedId(null);
      onToast("Reminder dismissed", "ok");
      await load();
    } catch (e) {
      onToast((e as Error).message || "Could not dismiss", "err");
    }
  };

  const create = async () => {
    if (!title.trim()) return;
    try {
      await platformApi("/reminders", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          body: "A gentle Soft Wellness reminder you created.",
          dueAt: new Date(Date.now() + 86400000).toISOString(),
        }),
      });
      setTitle("");
      onToast("Reminder added", "ok");
      await load();
    } catch (e) {
      onToast((e as Error).message || "Could not create", "err");
    }
  };

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-mod-head row">
        <div>
          <h2>Reminders</h2>
          <p>Gentle nudges so care stays simple.</p>
        </div>
      </div>
      {error && <p className="sw-err">{error}</p>}

      <div className="sw-rem-shell">
        <aside className="sw-rem-rail">
          <button type="button" className="sw-btn-primary block" onClick={() => void create()}>
            New Reminder
          </button>
          <input
            className="sw-ct-search"
            placeholder="Reminder title…"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
            }}
          />
          <div className="sw-rem-folders">
            <span className="on">Inbox ({rows.filter((r) => !r.read).length} unread)</span>
            <span>Gentle Reminders</span>
          </div>
          <div className="sw-msg-tip">You matter. Take things one breath at a time.</div>
        </aside>

        <div className="sw-rem-list">
          <div className="sw-rem-list-h">
            <strong>Inbox</strong>
            <span>{rows.filter((r) => !r.read).length} unread</span>
          </div>
          {rows.length === 0 ? (
            <p className="sw-muted">No reminders yet.</p>
          ) : (
            rows.map((r) => (
              <button
                type="button"
                key={r.id}
                className={`sw-rem-item${!r.read ? " unread" : ""}${selected?.id === r.id ? " on" : ""}`}
                onClick={() => {
                  setSelectedId(r.id);
                  if (!r.read) void markRead(r.id);
                }}
              >
                <strong>{r.title}</strong>
                <span>{r.body.slice(0, 80)}{r.body.length > 80 ? "…" : ""}</span>
                <em>
                  {r.dueAt
                    ? new Date(r.dueAt).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : new Date(r.createdAt).toLocaleDateString()}
                </em>
              </button>
            ))
          )}
        </div>

        <section className="sw-rem-detail">
          {!selected ? (
            <p className="sw-muted">Select a reminder to read it.</p>
          ) : (
            <>
              <h3>{selected.title}</h3>
              <p className="sw-rem-meta">
                Soft Wellness ·{" "}
                {selected.dueAt
                  ? `Due ${new Date(selected.dueAt).toLocaleString()}`
                  : new Date(selected.createdAt).toLocaleString()}
              </p>
              <div className="sw-rem-body">{selected.body}</div>
              <button
                type="button"
                className="sw-btn-primary"
                onClick={() => void dismiss(selected.id)}
              >
                Dismiss
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
