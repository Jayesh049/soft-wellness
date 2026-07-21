"use client";

import { useMemo, useState } from "react";
import { authorInitials } from "./platform-api";
import type { ApptRow } from "./SoftAppointments";

type CvTab = "all" | "doctors" | "care";

function otherOf(row: ApptRow, userId: string) {
  return row.participants.find((p) => p.id !== userId) || row.participants[0];
}

function relTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diff = Date.now() - d.getTime();
  const day = 86_400_000;
  if (diff < 0) return d.toLocaleDateString([], { day: "numeric", month: "short" });
  if (diff < 60_000) return "now";
  if (diff < day) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (diff < 2 * day) return "Yesterday";
  if (diff < 7 * day) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}

function previewOf(row: ApptRow, userId: string): string {
  const o = otherOf(row, userId);
  const spec = o?.doctor?.specialty;
  const count = row.messageCount ?? 0;
  if (spec) return spec;
  if (count > 0) return `${count} message${count === 1 ? "" : "s"}`;
  return row.status === "REQUESTED" ? "Awaiting approval" : "Start the conversation";
}

export function SoftConversationList({
  rows,
  userId,
  activeId,
  onSelect,
  onNew,
}: {
  rows: ApptRow[];
  userId: string;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew?: () => void;
}) {
  const [tab, setTab] = useState<CvTab>("all");
  const [q, setQ] = useState("");

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return rows.filter((row) => {
      const o = otherOf(row, userId);
      if (tab === "doctors" && !o?.doctor?.specialty) return false;
      if (!qq) return true;
      return (o?.name || "").toLowerCase().includes(qq);
    });
  }, [rows, userId, tab, q]);

  return (
    <aside className="sw-cv" aria-label="Conversations">
      <div className="sw-cv-head">
        <h3 className="sw-cv-title">Conversations</h3>
        <button
          type="button"
          className="sw-cv-new"
          title="New message"
          aria-label="New message"
          onClick={onNew}
        >
          ✎
        </button>
      </div>

      <div className="sw-cv-tabs" role="tablist">
        <button type="button" className={tab === "all" ? "on" : ""} onClick={() => setTab("all")}>
          All
        </button>
        <button
          type="button"
          className={tab === "doctors" ? "on" : ""}
          onClick={() => setTab("doctors")}
        >
          Doctors
        </button>
        <button type="button" className={tab === "care" ? "on" : ""} onClick={() => setTab("care")}>
          Care Team
        </button>
      </div>

      <input
        className="sw-cv-search"
        placeholder="Search conversations…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />

      <div className="sw-cv-list">
        {filtered.length === 0 ? (
          <p className="sw-cv-empty">No conversations yet. Book a visit to start chatting.</p>
        ) : (
          filtered.map((row) => {
            const o = otherOf(row, userId);
            const on = row.id === activeId;
            const when = relTime(row.updatedAt || row.scheduledAt || row.startedAt);
            const unread = !on && (row.messageCount ?? 0) > 0 && row.status === "ACTIVE";
            return (
              <button
                type="button"
                key={row.id}
                className={`sw-cv-item${on ? " on" : ""}`}
                onClick={() => onSelect(row.id)}
              >
                <span className="sw-cv-av">{authorInitials(o?.name)}</span>
                <span className="sw-cv-body">
                  <span className="sw-cv-row1">
                    <strong className="sw-cv-name">{o?.name || "Care team"}</strong>
                    {when && <span className="sw-cv-time">{when}</span>}
                  </span>
                  <span className="sw-cv-row2">
                    <span className="sw-cv-preview">{previewOf(row, userId)}</span>
                    {unread && <span className="sw-cv-dot" aria-label="Unread" />}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>

      <button type="button" className="sw-cv-all" onClick={onNew}>
        See all conversations <span aria-hidden>›</span>
      </button>
    </aside>
  );
}
