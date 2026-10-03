"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { authorInitials, platformApi } from "./platform-api";
import type { ApptRow } from "./SoftAppointments";
import type { BoardPost, Role } from "./platform-api";
import { IconMessages, SoftIconBadge } from "./SoftNavIcons";
import { InlineLoader } from "../ui/Loader";
import { useMinLoader } from "../../lib/use-min-loader";
import { useTrackedLoading } from "../../lib/loading-gate";
import { PANEL_LOADER_MIN_MS } from "../../lib/min-loader";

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
  onOpenChat: (consultId: string) => void | Promise<void>;
  onShowBoard: () => void;
  boardSlot: ReactNode;
}) {
  const [tab, setTab] = useState<MsgTab>(boardActive ? "board" : "chats");
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Seed from the same condition the load effect uses (`active && tab==="chats"`),
  // so the chats list opens on a loader rather than a flash of "no chats".
  const [loading, setLoading] = useState(active && !boardActive);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const hasRowsRef = useRef(false);
  const showChatLoader = useMinLoader(active && loading && rows.length === 0, PANEL_LOADER_MIN_MS);
  useTrackedLoading(active && ((loading && rows.length === 0) || Boolean(openingId)));

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    try {
      setError(null);
      if (!opts?.silent) setLoading(true);
      const data = await platformApi<{ consultations?: ApptRow[] }>("/consultations");
      setRows(data.consultations || []);
      if ((data.consultations || []).length > 0) hasRowsRef.current = true;
    } catch (e) {
      setError((e as Error).message || "Could not load chats");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active && tab === "chats") void load({ silent: hasRowsRef.current });
  }, [active, tab, load]);

  useEffect(() => {
    if (!active) {
      setLoading(false);
      setOpeningId(null);
    }
  }, [active]);

  useEffect(() => {
    if (boardActive) setTab("board");
  }, [boardActive]);

  const openChat = useCallback(
    async (consultId: string) => {
      if (openingId) return;
      setOpeningId(consultId);
      setError(null);
      try {
        await onOpenChat(consultId);
      } catch (e) {
        setError((e as Error).message || "Could not open chat");
        setOpeningId(null);
      }
    },
    [onOpenChat, openingId]
  );

  const chats = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return rows.filter((r) => {
      const other = r.participants.find((p) => p.id !== userId);
      if (!qq) return true;
      return (other?.name || "").toLowerCase().includes(qq);
    });
  }, [rows, q, userId]);

  const openingRow = useMemo(
    () => (openingId ? rows.find((r) => r.id === openingId) : null),
    [openingId, rows]
  );
  const openingOther = openingRow?.participants.find((p) => p.id !== userId);

  return (
    <div className={`panel${active ? " active" : ""}`}>
      {tab !== "board" && (
        <div className="sw-mod-head row">
          <div className="sw-mod-title">
            <SoftIconBadge tone="sage" size={36}>
              <IconMessages size={18} />
            </SoftIconBadge>
            <div>
              <h2>Messages</h2>
              <p>Chats with your care team and board questions in one place.</p>
            </div>
          </div>
        </div>
      )}

      <div className={`sw-msg-shell${tab === "board" ? " board-mode" : ""}`}>
        {tab !== "board" && (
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
        )}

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
                  disabled={Boolean(openingId)}
                />
                {error && <p className="sw-err">{error}</p>}
                {showChatLoader ? null : chats.length === 0 ? (
                  <p className="sw-muted">No chats yet. Book a visit or message your care team.</p>
                ) : (
                  chats.map((row) => {
                    const other = row.participants.find((p) => p.id !== userId);
                    const opening = openingId === row.id;
                    return (
                      <button
                        type="button"
                        key={row.id}
                        className={`sw-msg-item${opening ? " on" : ""}`}
                        disabled={Boolean(openingId)}
                        aria-busy={opening || undefined}
                        onClick={() => void openChat(row.id)}
                      >
                        <div className="sw-ct-av">{authorInitials(other?.name)}</div>
                        <div className="sw-ct-meta">
                          <strong>{other?.name || "Care team"}</strong>
                          <span>
                            {opening
                              ? "Opening chat…"
                              : `${row.messageCount || 0} messages · ${row.status}`}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
              <div className="sw-msg-empty">
                {openingId ? (
                  <div className="sw-msg-opening" role="status" aria-live="polite">
                    <InlineLoader
                      label={
                        openingOther?.name
                          ? `Opening chat with ${openingOther.name}…`
                          : "Opening secure chat…"
                      }
                    />
                  </div>
                ) : (
                  <>
                    <p>Select a conversation to open the secure chat.</p>
                    {role === "patient" && posts.length > 0 && (
                      <p className="sw-muted">Or switch to Board questions to see community replies.</p>
                    )}
                    {postsError && <p className="sw-err">{postsError}</p>}
                  </>
                )}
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
