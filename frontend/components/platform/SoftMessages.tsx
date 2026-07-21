"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { authorInitials, platformApi } from "./platform-api";
import type { ApptRow } from "./SoftAppointments";
import type { BoardPost, Role } from "./platform-api";

type MsgTab = "chats" | "board";

export function SoftMessages({
  active,
  userId,
  role,
  boardActive,
  posts,
  postsError,
  boardCount,
  onOpenChat,
  onShowBoard,
  boardSlot,
}: {
  active: boolean;
  userId: string;
  role: Role;
  boardActive: boolean;
  posts: BoardPost[];
  postsError: string | null;
  boardCount: number;
  onOpenChat: (consultId: string) => void;
  onShowBoard: () => void;
  boardSlot: ReactNode;
}) {
  const [tab, setTab] = useState<MsgTab>(boardActive ? "board" : "chats");
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await platformApi<{ consultations?: ApptRow[] }>("/consultations");
      setRows(data.consultations || []);
    } catch (e) {
      setError((e as Error).message || "Could not load chats");
    }
  }, []);

  useEffect(() => {
    if (active && tab === "chats") void load();
  }, [active, tab, load]);

  useEffect(() => {
    if (boardActive) setTab("board");
  }, [boardActive]);

  const chats = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return rows.filter((r) => {
      const other = r.participants.find((p) => p.id !== userId);
      if (!qq) return true;
      return (other?.name || "").toLowerCase().includes(qq);
    });
  }, [rows, q, userId]);

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-mod-head row">
        <div>
          <h2>Messages</h2>
          <p>Chats with your care team and board questions in one place.</p>
        </div>
      </div>

      <div className="sw-msg-shell">
        <aside className="sw-msg-rail">
          <button type="button" className="sw-btn-primary block" onClick={() => setTab("chats")}>
            New message
          </button>
          <nav className="sw-msg-nav">
            <button
              type="button"
              className={tab === "chats" ? "on" : ""}
              onClick={() => setTab("chats")}
            >
              Unified inbox
            </button>
            <button
              type="button"
              className={tab === "board" ? "on" : ""}
              onClick={() => {
                setTab("board");
                onShowBoard();
              }}
            >
              Board {boardCount > 0 ? `(${boardCount})` : ""}
            </button>
          </nav>
          <div className="sw-msg-tip">You&apos;re doing great. Take a deep breath.</div>
        </aside>

        <div className="sw-msg-main">
          <div className="sw-appt-tabs">
            <button
              type="button"
              className={tab === "chats" ? "on" : ""}
              onClick={() => setTab("chats")}
            >
              Chats
            </button>
            <button
              type="button"
              className={tab === "board" ? "on" : ""}
              onClick={() => {
                setTab("board");
                onShowBoard();
              }}
            >
              Board questions
            </button>
          </div>

          {tab === "chats" ? (
            <div className="sw-msg-split">
              <div className="sw-msg-list">
                <input
                  className="sw-ct-search"
                  placeholder="Search conversations…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                {error && <p className="sw-err">{error}</p>}
                {chats.length === 0 ? (
                  <p className="sw-muted">No chats yet. Book a visit or message your care team.</p>
                ) : (
                  chats.map((row) => {
                    const other = row.participants.find((p) => p.id !== userId);
                    return (
                      <button
                        type="button"
                        key={row.id}
                        className="sw-msg-item"
                        onClick={() => onOpenChat(row.id)}
                      >
                        <div className="sw-ct-av">{authorInitials(other?.name)}</div>
                        <div className="sw-ct-meta">
                          <strong>{other?.name || "Care team"}</strong>
                          <span>
                            {row.messageCount || 0} messages · {row.status}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
              <div className="sw-msg-empty">
                <p>Select a conversation to open the secure chat.</p>
                {role === "patient" && posts.length > 0 && (
                  <p className="sw-muted">Or switch to Board questions to see community replies.</p>
                )}
                {postsError && <p className="sw-err">{postsError}</p>}
              </div>
            </div>
          ) : (
            <div className="sw-msg-board">{boardSlot}</div>
          )}
        </div>
      </div>
    </div>
  );
}
