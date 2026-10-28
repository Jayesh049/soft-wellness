"use client";

/**
 * Messages: your consultation chats, and the question board (patients ask, doctors reply, everyone
 * can comment and like; patients can tip or consult a doctor from a reply), in three layouts:
 *   Nordic Morning — a header with typographic tabs; chats as one hairline list; the board as a list
 *                    of questions beside the open question on a white "ticket".
 *   Deep Harbor    — like a mail app: chats or questions in the list pane, the open question
 *                    (or the chat hint) in the detail pane.
 *   Sage Journal   — a page header with pill tabs, then cards: the list and the open question.
 * Same data and actions as the Soft Wellness version: GET /consultations for the chats (opening one
 * goes to the consultation chat), and the board from PlatformApp (posts, like, reply, comment, tip,
 * consult from a reply, ask a question).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { platformApi, type BoardPost, type Role } from "../platform-api";
import { useMinLoader } from "../../../lib/use-min-loader";
import { useTrackedLoading } from "../../../lib/loading-gate";
import { PANEL_LOADER_MIN_MS } from "../../../lib/min-loader";
import { usePtTheme } from "../pt/theme";
import { PtIcon } from "../pt/PtIcon";
import { PtBar } from "../pt/PtShell";
import { timeAgo } from "../pt/format";
import { Avatar, PtView, SageSprig, Tag } from "./common";
import { otherOf, roleLine, type ApptRow } from "./appt";
import { usePayments } from "../payments";

type DoctorReply = BoardPost["doctorReplies"][number];

export type BoardProps = {
  role: Role;
  posts: BoardPost[];
  error: string | null;
  openPosts: Set<string>;
  replyInputs: Record<string, string>;
  commentInputs: Record<string, string>;
  onReplyInput: (id: string, v: string) => void;
  onCommentInput: (id: string, v: string) => void;
  onToggle: (id: string) => void;
  onLike: (id: string) => void;
  onSubmitReply: (id: string) => void;
  onSubmitComment: (id: string) => void;
  /** Tip the doctor who wrote a reply: the tip goes to that doctor and names the reply. */
  onOpenTip: (target: { receiverId: string; doctorName: string; replyId: string }) => void;
  onConsultFromReply: (postId: string, reply: DoctorReply) => void;
  onNewPost: () => void;
};

export type MessagesViewProps = {
  active: boolean;
  userId: string;
  role: Role;
  /** Show the board (after asking a question, for example). */
  boardActive: boolean;
  posts: BoardPost[];
  postsError: string | null;
  boardCount: number;
  onOpenChat: (consultId: string) => void | Promise<void>;
  onShowBoard: () => void;
  board: BoardProps;
  /** Patients: where a new conversation starts (the care team). */
  onFindDoctor?: () => void;
};

type MsgTab = "chats" | "board";

const CHAT_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "line" }> = {
  ACTIVE: { label: "Open", tone: "ok" },
  REQUESTED: { label: "Requested", tone: "warn" },
  CLOSED: { label: "Closed", tone: "line" },
  REJECTED: { label: "Declined", tone: "danger" },
};
const chatStatus = (s: string) => CHAT_STATUS[s] ?? { label: s, tone: "line" as const };

function snippetText(text: string, max = 118) {
  const t = (text || "").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

const isUrgent = (p: BoardPost) => (p.tags || []).some((t) => /urgent/i.test(t));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const SAFETY = "Board replies are general guidance, not a diagnosis. Not for emergencies — call 112.";

/* ═══════════════════════ the model every layout reads ═══════════════════════ */

function useMessagesModel(props: MessagesViewProps) {
  const { active, userId, role, boardActive, posts, postsError, boardCount, onOpenChat, onShowBoard, board, onFindDoctor } = props;
  const uid = "msg" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [tab, setTab] = useState<MsgTab>(boardActive ? "board" : "chats");
  const [rows, setRows] = useState<ApptRow[]>([]);
  const [q, setQ] = useState("");
  const [bq, setBq] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Seed from the same condition the load effect uses, so the chats open on a loader.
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
      // eslint-disable-next-line react-hooks/set-state-in-effect -- active is the parent's prop; hiding the section mid-request drops its spinner
      setLoading(false);
      setOpeningId(null);
    }
  }, [active]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the parent opening the board (a prop) switches to its tab; the user can still change tabs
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
    if (!qq) return rows;
    return rows.filter((r) => (otherOf(r, userId)?.name || "").toLowerCase().includes(qq));
  }, [rows, q, userId]);

  const openingRow = openingId ? rows.find((r) => r.id === openingId) : null;
  const openingName = openingRow ? otherOf(openingRow, userId)?.name : undefined;

  /* Board: one question is open at a time; a question that was not there before (one you just asked) opens. */
  const [spotId, setSpotId] = useState<string | null>(null);
  const knownRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const known = knownRef.current;
    if (known && known.size) {
      const fresh = posts.find((p) => !known.has(p.id));
      if (fresh) setSpotId(fresh.id);
    }
    knownRef.current = new Set(posts.map((p) => p.id));
  }, [posts]);
  useEffect(() => {
    if (!posts.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps the spotlit post one that still exists after the board list changes
      setSpotId(null);
      return;
    }
    if (!spotId || !posts.some((p) => p.id === spotId)) setSpotId(posts[0]!.id);
  }, [posts, spotId]);

  const filteredPosts = useMemo(() => {
    const qq = bq.trim().toLowerCase();
    if (!qq) return posts;
    return posts.filter(
      (p) =>
        p.title.toLowerCase().includes(qq) ||
        p.body.toLowerCase().includes(qq) ||
        (p.author || "").toLowerCase().includes(qq) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(qq))
    );
  }, [posts, bq]);

  const spot = posts.find((p) => p.id === spotId) || posts[0] || null;

  const switchTab = (t: MsgTab) => {
    setTab(t);
    if (t === "board") onShowBoard();
  };

  const pickPost = (id: string) => {
    setSpotId(id);
    // When the panes stack (phones), bring the question into view.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 860px)").matches) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      requestAnimationFrame(() =>
        document.getElementById(`${uid}-spot`)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" })
      );
    }
  };

  return {
    uid,
    role,
    isDoctor: role === "doctor",
    userId,
    tab,
    switchTab,
    // chats
    rows,
    chats,
    q,
    setQ,
    chatsLoading: showChatLoader,
    error,
    retry: () => void load(),
    openingId,
    openingName,
    openChat: (id: string) => void openChat(id),
    onFindDoctor: role === "patient" ? onFindDoctor : undefined,
    // board
    b: board,
    posts,
    postsError,
    boardCount,
    filteredPosts,
    bq,
    setBq,
    spot,
    pickPost,
    boardSub:
      role === "doctor"
        ? "Patients post their conditions — doctors reply with advice."
        : "Real questions from our community. Expert advice from our care team.",
  };
}

type M = ReturnType<typeof useMessagesModel>;

export function MessagesView(props: MessagesViewProps) {
  const { theme } = usePtTheme();
  const m = useMessagesModel(props);
  return (
    <PtView active={props.active} label="Messages" className={`pt-messages pt-messages--${theme}`}>
      {theme === "harbor" ? <HarborMessages m={m} /> : theme === "sage" ? <SageMessages m={m} /> : <NordicMessages m={m} />}
    </PtView>
  );
}

/* ═══════════════════════ shared pieces ═══════════════════════ */

function Tabs({ m, className = "" }: { m: M; className?: string }) {
  return (
    <div className={`pt-seg msg-tabs ${className}`.trim()} role="group" aria-label="Show">
      <button type="button" aria-pressed={m.tab === "chats"} onClick={() => m.switchTab("chats")}>
        <PtIcon name="messages" size={15} />
        Chats
      </button>
      <button type="button" aria-pressed={m.tab === "board"} onClick={() => m.switchTab("board")}>
        <PtIcon name="clipboard" size={15} />
        Board questions
        {m.boardCount > 0 ? <span className="msg-tabs__n">{m.boardCount}</span> : null}
      </button>
    </div>
  );
}

function Search({ m, className = "" }: { m: M; className?: string }) {
  const id = `${m.uid}-q-${m.tab}`;
  const chats = m.tab === "chats";
  const label = chats ? "Search conversations" : "Search questions";
  return (
    <div className={`msg-search ${className}`.trim()}>
      <label htmlFor={id} className="pt-sr">
        {label}
      </label>
      <span className="msg-search__ico" aria-hidden>
        <PtIcon name="search" size={16} />
      </span>
      <input
        id={id}
        className="msg-search__input"
        type="search"
        placeholder={`${label}…`}
        value={chats ? m.q : m.bq}
        onChange={(e) => (chats ? m.setQ(e.target.value) : m.setBq(e.target.value))}
        disabled={chats && Boolean(m.openingId)}
      />
    </div>
  );
}

function AskButton({ m, className = "pt-btn pt-btn--primary" }: { m: M; className?: string }) {
  if (m.isDoctor) return null;
  return (
    <button type="button" className={className} onClick={m.b.onNewPost}>
      <PtIcon name="plus" size={16} strokeWidth={2.2} />
      Post a question
    </button>
  );
}

function ChatError({ m }: { m: M }) {
  if (!m.error) return null;
  return (
    <div className="msg-error" role="alert">
      <PtIcon name="alert" size={17} />
      <span>{m.error}</span>
      <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={m.retry}>
        Retry
      </button>
    </div>
  );
}

/** Loading and empty states of the chat list. */
function ChatState({ m }: { m: M }) {
  if (m.chatsLoading) {
    return (
      <p className="msg-state" role="status">
        Loading chats…
      </p>
    );
  }
  if (m.rows.length === 0 && !m.error) {
    return (
      <div className="msg-state msg-state--empty">
        <p>No chats yet. Book a visit or message your care team.</p>
        {m.onFindDoctor ? (
          <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={m.onFindDoctor}>
            <PtIcon name="stethoscope" size={15} />
            Find a doctor
          </button>
        ) : null}
      </div>
    );
  }
  if (m.rows.length > 0 && m.chats.length === 0) {
    return (
      <div className="msg-state msg-state--empty">
        <p>No conversations match “{m.q.trim()}”.</p>
        <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => m.setQ("")}>
          Clear search
        </button>
      </div>
    );
  }
  return null;
}

/** "Select a conversation…", or the chat being opened. */
function ChatHint({ m, className = "" }: { m: M; className?: string }) {
  if (m.openingId) {
    return (
      <p className={`msg-opening ${className}`.trim()} role="status" aria-live="polite">
        <span className="msg-spin" aria-hidden />
        {m.openingName ? `Opening chat with ${m.openingName}…` : "Opening secure chat…"}
      </p>
    );
  }
  return (
    <div className={`msg-hint ${className}`.trim()}>
      <p>Select a conversation to open the secure chat.</p>
      {m.role === "patient" && m.posts.length > 0 ? <p className="pt-muted">Or switch to Board questions to see community replies.</p> : null}
      {m.postsError ? <p className="msg-errline">{m.postsError}</p> : null}
    </div>
  );
}

function ChatRows({ m, rowClass, variant }: { m: M; rowClass: string; variant: "nordic" | "harbor" | "sage" }) {
  if (m.chatsLoading || m.chats.length === 0) return null;
  return (
    <ul className="msg-rows">
      {m.chats.map((row) => {
        const other = otherOf(row, m.userId);
        const opening = m.openingId === row.id;
        const st = chatStatus(row.status);
        const count = plural(row.messageCount || 0, "message");
        const when = timeAgo(row.updatedAt || row.startedAt || null);
        return (
          <li key={row.id}>
            <button
              type="button"
              className={rowClass}
              disabled={Boolean(m.openingId)}
              aria-busy={opening || undefined}
              onClick={() => m.openChat(row.id)}
            >
              <Avatar name={other?.name} photo={other?.doctor?.avatarUrl ?? null} size={variant === "sage" ? "md" : "sm"} />
              <span className="msg-chat__text">
                <span className="msg-chat__top">
                  <strong>{other?.name || "Care team"}</strong>
                  {when ? <time dateTime={row.updatedAt || row.startedAt || undefined}>{when}</time> : null}
                </span>
                <span className="msg-chat__sub">{opening ? "Opening chat…" : `${roleLine(other) || "Care team"} · ${count}`}</span>
              </span>
              <span className="msg-chat__side">
                <Tag tone={st.tone}>{st.label}</Tag>
                {variant === "nordic" ? (
                  <span className="msg-chat__go" aria-hidden>
                    <PtIcon name="arrowRight" size={16} />
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Loading-free states of the board list. */
function BoardState({ m }: { m: M }) {
  if (m.b.error) return <p className="msg-errline">{m.b.error}</p>;
  if (m.posts.length === 0) {
    return (
      <p className="msg-state">
        {m.isDoctor ? "No patient questions on the board yet." : "No questions yet. Post a question to ask doctors."}
      </p>
    );
  }
  if (m.filteredPosts.length === 0) {
    return (
      <div className="msg-state msg-state--empty">
        <p>No questions match “{m.bq.trim()}”.</p>
        <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm" onClick={() => m.setBq("")}>
          Clear search
        </button>
      </div>
    );
  }
  return null;
}

function PostRows({ m, rowClass, variant }: { m: M; rowClass: string; variant: "nordic" | "harbor" | "sage" }) {
  if (m.b.error || m.filteredPosts.length === 0) return null;
  return (
    <ul className="msg-rows">
      {m.filteredPosts.map((p) => {
        const n = (p.doctorReplies || []).length;
        return (
          <li key={p.id}>
            <button type="button" className={rowClass} aria-current={m.spot?.id === p.id ? "true" : undefined} onClick={() => m.pickPost(p.id)}>
              {variant === "harbor" ? (
                <span className={`pth-ico${isUrgent(p) ? " pth-ico--warn" : n ? " pth-ico--ok" : ""}`} aria-hidden>
                  <PtIcon name={isUrgent(p) ? "alert" : "clipboard"} size={16} />
                </span>
              ) : null}
              <span className="msg-q__text">
                <strong>{p.title}</strong>
                <span>
                  {p.author || "Patient"} · {timeAgo(p.time)}
                </span>
                <span className="msg-q__meta">
                  {isUrgent(p) ? <Tag tone="danger">Urgent</Tag> : null}
                  <span>
                    {plural(n, "doctor reply", "doctor replies")} · {plural(p.likes || 0, "like")}
                  </span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The open question: the post, the doctors' replies and, when open, comments and the forms. */
function PostDetail({ m, variant, className = "" }: { m: M; variant: "nordic" | "harbor" | "sage"; className?: string }) {
  const p = m.spot;
  const b = m.b;
  const payments = usePayments();
  const replyId = useId();
  const commentId = useId();
  if (!p) return null;
  const open = b.openPosts.has(p.id);
  const replies = p.doctorReplies || [];
  const comments = p.comments || [];
  const threadId = `${m.uid}-thread`;
  const hid = `${m.uid}-spot-title`;
  const toggleLabel = open ? "Hide replies" : m.isDoctor ? "Add reply" : "View replies";
  const tags = (p.tags || []).filter((t) => !/urgent/i.test(t)).slice(0, 3);
  const submit = (fn: (id: string) => void) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    fn(p.id);
  };
  return (
    <div className={`msg-detail msg-detail--${variant} ${className}`.trim()} id={`${m.uid}-spot`}>
      <article className="msg-post" aria-labelledby={hid}>
        <header className="msg-post__who">
          <Avatar name={p.author || "Patient"} size="sm" />
          <span>
            <strong>{p.author || "Patient"}</strong>
            <time dateTime={p.time}>
              {new Date(p.time).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
            </time>
          </span>
        </header>
        <h2 className="msg-post__title" id={hid}>
          {p.title}
        </h2>
        <p className="msg-post__body">{p.body}</p>
        {isUrgent(p) || tags.length ? (
          <ul className="msg-post__tags" aria-label="Tags">
            {isUrgent(p) ? (
              <li>
                <Tag tone="danger">Urgent</Tag>
              </li>
            ) : null}
            {tags.map((t) => (
              <li key={t}>
                <Tag tone="line">{t}</Tag>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="msg-post__stats">
          <span>
            <PtIcon name="message" size={14} />
            {plural(p.replies, "reply", "replies")}
          </span>
          <span>
            <PtIcon name="messages" size={14} />
            {plural(comments.length, "comment")}
          </span>
          <span>
            <PtIcon name="heart" size={14} />
            {plural(p.likes || 0, "like")}
          </span>
          <span>
            <PtIcon name="eye" size={14} />
            {plural(p.views || 0, "view")}
          </span>
        </p>
        <div className="msg-post__actions">
          <button type="button" className="pt-btn pt-btn--ghost pt-btn--sm msg-like" aria-pressed={p.likedByMe} onClick={() => b.onLike(p.id)}>
            <PtIcon name="heart" size={15} />
            Like
          </button>
          <button
            type="button"
            className="pt-btn pt-btn--ghost pt-btn--sm"
            aria-expanded={open}
            aria-controls={open ? threadId : undefined}
            onClick={() => b.onToggle(p.id)}
          >
            <PtIcon name={m.isDoctor && !open ? "pencil" : "message"} size={15} />
            {toggleLabel}
          </button>
        </div>
      </article>

      <section className="msg-replies" aria-labelledby={`${m.uid}-replies`}>
        <h3 className="msg-h3" id={`${m.uid}-replies`}>
          Doctor replies ({replies.length})
        </h3>
        {replies.length === 0 ? (
          <div className="msg-replies__empty">
            <p>
              No doctor replies yet.
              {m.isDoctor ? " Be the first to respond." : " Our care team will answer soon."}
            </p>
            {m.isDoctor && !open ? (
              <button type="button" className="pt-btn pt-btn--primary pt-btn--sm" onClick={() => b.onToggle(p.id)}>
                <PtIcon name="pencil" size={15} />
                Write a reply
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="msg-replies__list">
            {replies.map((r) => (
              <li key={r.id} className="msg-reply">
                <div className="msg-reply__who">
                  <Avatar name={r.doctor} initials={r.initials} size="sm" tone="accent" />
                  <span>
                    <strong>{r.doctor}</strong>
                    <span>{r.specialty || "Physician"}</span>
                  </span>
                  {r.time ? <span className="msg-reply__time">{r.time}</span> : null}
                </div>
                <p className="msg-reply__text">{open ? r.text : snippetText(r.text)}</p>
                <div className="msg-reply__acts">
                  {!open && r.text.trim().length > 118 ? (
                    <button type="button" className="pt-link msg-more" onClick={() => b.onToggle(p.id)}>
                      Read more
                    </button>
                  ) : null}
                  {!m.isDoctor ? (
                    <>
                      {payments.tips ? (
                        <button
                          type="button"
                          className="pt-btn pt-btn--quiet pt-btn--sm"
                          onClick={() => b.onOpenTip({ receiverId: r.doctorId, doctorName: r.doctor, replyId: r.id })}
                        >
                          <PtIcon name="gift" size={15} />
                          Tip
                        </button>
                      ) : null}
                      <button type="button" className="pt-btn pt-btn--quiet pt-btn--sm" onClick={() => b.onConsultFromReply(p.id, r)}>
                        <PtIcon name="message" size={15} />
                        Consult
                      </button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {open ? (
        <section className="msg-thread" id={threadId} aria-label="Replies and comments">
          {m.isDoctor ? (
            <form className="msg-form" onSubmit={submit(b.onSubmitReply)}>
              <label htmlFor={replyId}>Your reply as a doctor</label>
              <textarea
                id={replyId}
                className="pt-textarea"
                rows={4}
                placeholder="Write your medical response…"
                value={b.replyInputs[p.id] || ""}
                onChange={(e) => b.onReplyInput(p.id, e.target.value)}
              />
              <div className="msg-form__actions">
                <button type="submit" className="pt-btn pt-btn--primary pt-btn--sm">
                  Post doctor reply
                </button>
              </div>
            </form>
          ) : null}
          <h3 className="msg-h3">Comments ({comments.length})</h3>
          {comments.length ? (
            <ul className="msg-comments">
              {comments.map((c) => (
                <li key={c.id} className="msg-comment">
                  <Avatar name={c.author} initials={c.initials} size="sm" />
                  <div>
                    <p className="msg-comment__who">
                      <strong>{c.author}</strong>
                      {c.role ? <Tag tone="line">{c.role}</Tag> : null}
                      {c.time ? <span>{c.time}</span> : null}
                    </p>
                    <p className="msg-comment__text">{c.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          <form className="msg-form" onSubmit={submit(b.onSubmitComment)}>
            <label htmlFor={commentId}>Add a comment</label>
            <textarea
              id={commentId}
              className="pt-textarea"
              rows={3}
              placeholder="Add a comment on this post…"
              value={b.commentInputs[p.id] || ""}
              onChange={(e) => b.onCommentInput(p.id, e.target.value)}
            />
            <div className="msg-form__actions">
              <button type="submit" className="pt-btn pt-btn--primary pt-btn--sm">
                Post comment
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}

/* ═══════════════════════ Nordic Morning ═══════════════════════ */

function NordicMessages({ m }: { m: M }) {
  const chats = m.tab === "chats";
  return (
    <div className="ptn-wrap nmsg">
      <header className="nmsg-head">
        <div className="nmsg-head__text">
          <p className="pt-kicker">Messages</p>
          <h1 className="nmsg-title">{chats ? "Messages" : "Board questions"}</h1>
          <p className="nmsg-sub">{chats ? "Chats with your care team and board questions in one place." : m.boardSub}</p>
        </div>
        <div className="nmsg-head__side">{chats ? null : <AskButton m={m} />}</div>
      </header>
      <div className="nmsg-bar">
        <Tabs m={m} className="nmsg-tabs" />
        {(chats ? m.rows.length : m.posts.length) > 0 ? <Search m={m} className="nmsg-search" /> : null}
      </div>

      {chats ? (
        <section className="nmsg-chats" aria-label="Chats" aria-busy={m.chatsLoading || undefined}>
          <ChatError m={m} />
          <ChatHint m={m} className="nmsg-hint" />
          <ChatState m={m} />
          <ChatRows m={m} rowClass="nmsg-chat" variant="nordic" />
        </section>
      ) : (
        <div className="nmsg-cols">
          <section className="nmsg-list" aria-label="Questions">
            <BoardState m={m} />
            <PostRows m={m} rowClass="nmsg-q" variant="nordic" />
            <p className="msg-safety">{SAFETY}</p>
          </section>
          <section className="nmsg-detailcol" aria-label="Open question">
            {m.spot ? <PostDetail m={m} variant="nordic" className="nmsg-ticket" /> : null}
          </section>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════ Deep Harbor ═══════════════════════ */

function HarborMessages({ m }: { m: M }) {
  const chats = m.tab === "chats";
  return (
    <div className="pth-split hmsg">
      <div className="pth-list">
        <div className="pth-list__head">
          <p className="hmsg-kicker">Inbox</p>
          <h1 className="pt-h1">Messages</h1>
          <p className="hmsg-sub">{chats ? "Chats with your care team and board questions in one place." : m.boardSub}</p>
          <Tabs m={m} className="hmsg-tabs" />
          {(chats ? m.rows.length : m.posts.length) > 0 ? <Search m={m} className="hmsg-search" /> : null}
        </div>
        <div className="pth-group" aria-busy={(chats && m.chatsLoading) || undefined}>
          <h2>{chats ? "Conversations" : "Questions"}</h2>
          {chats ? (
            <>
              <ChatState m={m} />
              <ChatRows m={m} rowClass="pth-row hmsg-row" variant="harbor" />
            </>
          ) : (
            <>
              <BoardState m={m} />
              <PostRows m={m} rowClass="pth-row hmsg-row" variant="harbor" />
            </>
          )}
        </div>
        {chats ? null : <p className="pth-list__foot">{SAFETY}</p>}
      </div>

      <div className="pth-detail">
        <PtBar crumbs={["Messages", chats ? "Chats" : "Board questions"]} actions={chats ? undefined : <AskButton m={m} className="pt-btn pt-btn--primary pt-btn--sm" />} />
        <div className="pth-body hmsg-body">
          {chats ? (
            <>
              <ChatError m={m} />
              <section className="pt-card hmsg-hintcard" aria-label="Chat">
                <span className="pth-ico pth-ico--info hmsg-bigico" aria-hidden>
                  <PtIcon name="lock" size={20} />
                </span>
                <ChatHint m={m} />
              </section>
            </>
          ) : m.spot ? (
            <section className="pt-card hmsg-card" aria-label="Open question">
              <PostDetail m={m} variant="harbor" />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════ Sage Journal ═══════════════════════ */

function SageMessages({ m }: { m: M }) {
  const chats = m.tab === "chats";
  return (
    <div className="smsg">
      <div className="smsg-bar">
        <header className="smsg-head">
          <span className="smsg-head__ico" aria-hidden>
            <PtIcon name={chats ? "messages" : "clipboard"} size={22} strokeWidth={1.7} />
          </span>
          <div>
            <h1 className="smsg-title">{chats ? "Messages" : "Board questions"}</h1>
            <p className="smsg-sub">{chats ? "Chats with your care team and board questions in one place." : m.boardSub}</p>
          </div>
        </header>
        <div className="smsg-bar__side">
          <Tabs m={m} />
          {chats ? null : <AskButton m={m} />}
        </div>
      </div>

      {chats ? (
        <div className="smsg-grid smsg-grid--chats">
          <section className="smsg-card" aria-labelledby={`${m.uid}-s-chats`} aria-busy={m.chatsLoading || undefined}>
            <h2 className="smsg-h2" id={`${m.uid}-s-chats`}>
              Your conversations
            </h2>
            {m.rows.length > 0 ? <Search m={m} className="smsg-search" /> : null}
            <ChatError m={m} />
            <ChatState m={m} />
            <ChatRows m={m} rowClass="smsg-chat" variant="sage" />
          </section>
          <aside className="smsg-card smsg-note" aria-label="About chats">
            <span className="smsg-note__ico" aria-hidden>
              <PtIcon name="lock" size={20} />
            </span>
            <ChatHint m={m} />
            <SageSprig className="smsg-sprig" />
          </aside>
        </div>
      ) : (
        <div className="smsg-grid">
          <section className="smsg-card smsg-list" aria-labelledby={`${m.uid}-s-qs`}>
            <h2 className="smsg-h2" id={`${m.uid}-s-qs`}>
              Questions
            </h2>
            {m.posts.length > 0 ? <Search m={m} className="smsg-search" /> : null}
            <BoardState m={m} />
            <PostRows m={m} rowClass="smsg-q" variant="sage" />
            <p className="msg-safety">{SAFETY}</p>
          </section>
          <section className="smsg-card smsg-detailcard" aria-label="Open question">
            {m.spot ? <PostDetail m={m} variant="sage" /> : null}
          </section>
        </div>
      )}
    </div>
  );
}
