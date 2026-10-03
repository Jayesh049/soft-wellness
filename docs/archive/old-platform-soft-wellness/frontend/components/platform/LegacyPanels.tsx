"use client";

/* Sections still drawn in the Soft Wellness style while they move to the three new themes. */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import "../../styles/soft-wellness-shell.css";
import { clearPlatformAuth, setOrChangePassword } from "../../lib/platform-client";
import { InlineLoader } from "../ui/Loader";
import {
  platformApi,
  mapUser,
  authorInitials,
  POST_TAGS,
  type Role,
  type PlatformUser,
  type BoardPost,
  type DoctorCard,
  type PatientCard,
  type ConsultMessage,
  type ProfileData,
  type ProfileStats,
  type ReceivedTip,
} from "./platform-api";
import { SoftWellnessProfile } from "./SoftWellnessProfile";
import { SoftDoctorProfile } from "./SoftDoctorProfile";
import { SoftIcons, IconAlert, IconBell, IconBilling, IconBoardAsk, IconCalendar, IconChat, IconCheck, IconChevronDown, IconClipboard, IconEdit, IconEye, IconEyeOff, IconHeart, IconHub, IconLeaf, IconLock, IconMail, IconMessages, IconMoon, IconPhone, IconSave, IconShieldLeaf, IconSparkle, IconStethoscope, IconSun, IconUser, SoftIconBadge, SoftNavGlyph } from "./SoftNavIcons";
import { SoftWellnessCircledBrand, SprigCorner, SprigThree, SprigTiny, VineHeader, AvatarLeaf, CircleLeafBadge, useDailyBotany, useDailyBreathQuote } from "./botany/LeafProps";
import { SoftCareTeam } from "./SoftCareTeam";
import { SoftBilling } from "./SoftBilling";
import { SoftAppointments, type ApptRow } from "./SoftAppointments";
import { SoftConversationList } from "./SoftConversationList";
import { DeskChatBlotter } from "./desk/DeskChatBlotter";
import { DeskDoctorClipboard } from "./desk/DeskDoctorClipboard";
import { DeskNameplate } from "./desk/DeskNameplate";
import { DeskPropsLayer } from "./desk/DeskPropsLayer";
import { useDailyDeskScene } from "./desk/useDailyDeskScene";
import { SoftMessages } from "./SoftMessages";
import { SoftReminders } from "./SoftReminders";
import { SoftHealthRecords } from "./SoftHealthRecords";
import { useModalA11y } from "../../lib/use-modal-a11y";
import { AppLoadingOverlay } from "../ui/AppLoadingOverlay";
import {
  LOADER_MAX_MS,
  MIN_LOADER_MS,
  ROUTE_LOADER_MIN_MS,
  sleep,
  waitAtLeast
} from "../../lib/min-loader";
import { usePendingCount } from "../../lib/loading-gate";
import {
  joinConsult,
  leaveConsult,
  sendConsultMessage,
  emitTyping,
  onMessage,
  onTyping,
  onPresence,
  onNotification,
  isSocketConnected,
  type LiveMessage,
} from "../../lib/consult-socket";
import { loadReportOrganSession } from "../../lib/report-organ-session";
import { nutritionForReport, foodsSummaryText } from "../../lib/nutrition-kb";
import { MARKETPLACE_ENABLED, PLATFORM_LABEL } from "../../lib/features";
import { PtShell, type PtNavItem } from "./pt/PtShell";
import { usePtTheme } from "./pt/theme";
import { personInitials } from "./pt/format";

import type { EarningsAgg, ConsultState } from "./views/types";

const TIP_AMOUNTS: { value: number | "custom"; label: string; val: string }[] = [
  { value: 50, label: "Small thanks", val: "₹50" },
  { value: 100, label: "Good help", val: "₹100" },
  { value: 200, label: "Great advice", val: "₹200" },
  { value: 500, label: "Excellent!", val: "₹500" },
  { value: 1000, label: "Life-changing", val: "₹1,000" },
  { value: "custom", label: "Custom", val: "Edit" },
];

const rupee = (n: number) => "₹" + (n || 0).toLocaleString("en-IN");


/* Stat tile used by the earnings panel. */
function StatCard({
  icon,
  bg,
  val,
  lbl,
  chg,
  chgColor,
}: {
  icon: React.ReactNode;
  bg: string;
  val: string;
  lbl: string;
  chg?: string;
  chgColor?: string;
}) {
  return (
    <div className="stat-card">
      <div className="stat-icon" style={{ background: bg }}>
        {icon}
      </div>
      <div className="stat-val">{val}</div>
      <div className="stat-lbl">{lbl}</div>
      {chg && (
        <div className="stat-chg" style={{ color: chgColor }}>
          {chg}
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════ PROFILE ════════════════════════════ */
export function ProfilePanel({
  active,
  role,
  profile,
  stats,
  user,
  saving,
  onChange,
  onSave,
  onToast,
}: {
  active: boolean;
  role: Role;
  profile: ProfileData;
  stats: ProfileStats;
  user: PlatformUser;
  saving: boolean;
  onChange: (p: ProfileData) => void;
  onSave: (e: React.FormEvent) => void;
  onToast: (m: string, t?: string) => void;
}) {
  /* DigiLocker / credentials live inside SoftDoctorProfile; patient book unchanged. */
  return (
    <div className={`panel${active ? " active" : ""}`}>
      {role === "doctor" ? (
        <SoftDoctorProfile
          profile={profile}
          stats={stats}
          user={user}
          saving={saving}
          onChange={onChange}
          onSave={onSave}
          onToast={onToast}
        />
      ) : (
        <SoftWellnessProfile
          profile={profile}
          stats={stats}
          user={user}
          saving={saving}
          onChange={onChange}
          onSave={onSave}
        />
      )}
    </div>
  );
}

/* ════════════════════════════ BOARD (E1 reply-stack) ════════════════════════════ */
function snippetText(text: string, max = 118) {
  const t = (text || "").trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

function postIsUrgent(post: BoardPost) {
  return (post.tags || []).some((t) => /urgent/i.test(t));
}

export function BoardPanel({
  active,
  role,
  posts,
  error,
  openPosts,
  replyInputs,
  commentInputs,
  onReplyInput,
  onCommentInput,
  onToggle,
  onLike,
  onSubmitReply,
  onSubmitComment,
  onOpenTip,
  onConsultFromReply,
  onNewPost,
}: {
  active: boolean;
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
  onOpenTip: (doctorName?: string) => void;
  onConsultFromReply: (postId: string, reply: BoardPost["doctorReplies"][number]) => void;
  onNewPost: () => void;
}) {
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [communityScroll, setCommunityScroll] = useState(0);
  const communityRef = useRef<HTMLDivElement | null>(null);
  const [dailyLeaf, setDailyLeaf] = useState<{
    primarySrc: string;
    leafOrder: string[];
    hue: number;
    rotation: number;
    dayKey: string;
  } | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void (async () => {
      try {
        const data = await platformApi<{
          leaf?: {
            primarySrc: string;
            leafOrder: string[];
            hue: number;
            rotation: number;
            dayKey: string;
          };
        }>("/board-leaves/daily");
        if (!cancelled && data.leaf) setDailyLeaf(data.leaf);
      } catch {
        if (!cancelled) {
          // Client fallback: deterministic daily pick from local catalog.
          const catalog = [
            "/soft-wellness/care-team/leaves/leaf-01.png",
            "/soft-wellness/care-team/leaves/leaf-02.png",
            "/soft-wellness/care-team/leaves/leaf-03.png",
            "/soft-wellness/care-team/leaves/leaf-04.png",
            "/soft-wellness/care-team/leaves/leaf-05.png",
            "/soft-wellness/care-team/leaves/leaf-06.png",
            "/soft-wellness/care-team/leaves/leaf-07.png",
            "/clinic-desk/leaf-sprig.svg",
          ];
          const d = new Date();
          const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          const idx = Math.abs(
            [...dayKey].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261)
          );
          const primarySrc = catalog[idx % catalog.length]!;
          setDailyLeaf({
            primarySrc,
            leafOrder: catalog,
            hue: (idx % 49) - 24,
            rotation: (idx % 17) - 6,
            dayKey,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  useEffect(() => {
    if (!posts.length) {
      setSpotlightId(null);
      return;
    }
    if (!spotlightId || !posts.some((p) => p.id === spotlightId)) {
      setSpotlightId(posts[0].id);
    }
  }, [posts, spotlightId]);

  const featured = posts.find((p) => p.id === spotlightId) || posts[0] || null;
  const others = featured ? posts.filter((p) => p.id !== featured.id) : posts;
  const doctorReplies = featured?.doctorReplies || [];
  const comments = featured?.comments || [];
  const featuredOpen = featured ? openPosts.has(featured.id) : false;
  const replyLabel = (n: number) => (n === 1 ? "reply" : "replies");
  const leafHue = dailyLeaf?.hue ?? 0;
  const leafRot = dailyLeaf?.rotation ?? 8;
  const accentLeaves = (dailyLeaf?.leafOrder || []).slice(1, 3);

  const scrollCommunity = (dir: 1 | -1) => {
    const el = communityRef.current;
    if (!el) return;
    const next = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + dir * 280));
    el.scrollTo({ left: next, behavior: "smooth" });
    setCommunityScroll(next);
  };

  return (
    <div className={`panel sw-board-e1${active ? " active" : ""}`}>
      <div className="sw-board-e1-head">
        <div className="sw-board-e1-title">
          <span className="sw-board-e1-ico" aria-hidden>
            <IconBoardAsk size={22} />
          </span>
          <div>
            <h2>Board Questions</h2>
            <p>
              {role === "doctor"
                ? "Patients post their conditions — doctors reply with advice."
                : "Real questions from our community. Expert advice from our care team."}
            </p>
          </div>
        </div>
        <div className="sw-board-e1-post-wrap">
          <div className="sw-board-e1-leaves-cluster" aria-hidden>
            {accentLeaves.map((src, i) => (
              <img
                key={`${src}-${i}`}
                className={`sw-board-e1-leaves accent a${i}`}
                src={src}
                alt=""
                style={{
                  filter: `hue-rotate(${leafHue + (i + 1) * 12}deg)`,
                  transform: `rotate(${leafRot + (i === 0 ? -18 : 22)}deg)`,
                }}
              />
            ))}
          </div>
          {role === "patient" && (
            <button type="button" className="sw-board-e1-post" onClick={onNewPost}>
              + Post a question
            </button>
          )}
        </div>
      </div>

      <div id="posts-container" className="sw-board-e1-body">
        {error ? (
          <p className="sw-board-e1-err">{error}</p>
        ) : !featured ? (
          <p className="sw-board-e1-empty">
            {role === "patient" ? (
              <>
                No questions yet. Click <strong>+ Post a question</strong> to ask doctors.
              </>
            ) : (
              "No patient questions on the board yet."
            )}
          </p>
        ) : (
          <>
            <div className="sw-board-e1-spotlight-grid">
              <section className="sw-board-e1-spotlight" id={`post-${featured.id}`}>
                <div className="sw-board-e1-spot-label">
                  <span aria-hidden className="sw-board-e1-spot-ico">
                    <IconSparkle size={12} />
                  </span>{" "}
                  Magazine Spotlight
                </div>
                <div className="sw-board-e1-spot-card">
                  <div className="sw-board-e1-spot-who">
                    <div className="sw-board-e1-av">{authorInitials(featured.author)}</div>
                    <div>
                      <strong>{featured.author || "Patient"}</strong>
                      <span>{new Date(featured.time).toLocaleString()}</span>
                    </div>
                  </div>
                  <h3 className="sw-board-e1-spot-title">{featured.title}</h3>
                  <p className="sw-board-e1-spot-body">{featured.body}</p>
                  <div className="sw-board-e1-spot-tags">
                    {postIsUrgent(featured) && (
                      <span className="sw-board-e1-urgent">
                        <IconAlert size={12} /> Urgent
                      </span>
                    )}
                    {(featured.tags || [])
                      .filter((t) => !/urgent/i.test(t))
                      .slice(0, 3)
                      .map((t) => (
                        <span className="sw-board-e1-tag" key={t}>
                          {t}
                        </span>
                      ))}
                  </div>
                  <div className="sw-board-e1-spot-stats">
                    <span className="sw-board-e1-stat">
                      <IconChat size={14} /> {featured.replies} {replyLabel(featured.replies)}
                    </span>
                    <span
                      className="sw-board-e1-stat"
                      onClick={() => onToggle(featured.id)}
                      role="button"
                      tabIndex={0}
                    >
                      <IconMessages size={14} /> {comments.length} comments
                    </span>
                    <span className="sw-board-e1-stat">
                      <IconHeart size={14} /> {featured.likes || 0} likes
                    </span>
                    <span className="sw-board-e1-stat">
                      <IconEye size={14} /> {featured.views || 0} views
                    </span>
                  </div>
                  <div className="sw-board-e1-spot-actions">
                    <button type="button" className="sw-board-e1-like" onClick={() => onLike(featured.id)}>
                      {featured.likedByMe ? "Unlike" : "Like"}
                    </button>
                    <button
                      type="button"
                      className={`sw-board-e1-view${role === "doctor" ? " doc" : ""}`}
                      onClick={() => onToggle(featured.id)}
                    >
                      {featuredOpen
                        ? "Hide replies"
                        : role === "doctor"
                          ? "Add reply"
                          : "View replies"}
                    </button>
                  </div>
                </div>
              </section>

              <aside className="sw-board-e1-replies">
                <div className="sw-board-e1-replies-hd">
                  <h4>Doctor replies ({doctorReplies.length})</h4>
                  <button type="button" className="sw-board-e1-link" onClick={() => onToggle(featured.id)}>
                    {featuredOpen ? "Hide replies →" : "View all replies →"}
                  </button>
                </div>
                {doctorReplies.length === 0 ? (
                  <div className="sw-board-e1-reply-empty">
                    <p>
                      No doctor replies yet.
                      {role === "doctor" ? " Be the first to respond." : " Our care team will answer soon."}
                    </p>
                    {role === "doctor" && (
                      <button type="button" className="sw-board-e1-view doc" onClick={() => onToggle(featured.id)}>
                        Write a reply
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="sw-board-e1-reply-stack">
                    {doctorReplies.map((r) => (
                      <article className="sw-board-e1-reply-card" key={r.id}>
                        <div className="sw-board-e1-reply-top">
                          <div className="sw-board-e1-reply-who">
                            <div className="sw-board-e1-av doc">{r.initials}</div>
                            <div>
                              <strong>{r.doctor}</strong>
                              <em>{r.specialty || "Physician"}</em>
                            </div>
                          </div>
                          <time>{r.time || ""}</time>
                        </div>
                        <p>{snippetText(r.text)}</p>
                        <div className="sw-board-e1-reply-foot">
                          <button type="button" className="sw-board-e1-link" onClick={() => onToggle(featured.id)}>
                            Read more →
                          </button>
                          {role === "patient" && (
                            <div className="sw-board-e1-reply-acts">
                              <button type="button" onClick={() => onOpenTip(r.doctor)}>
                                Tip
                              </button>
                              <button type="button" onClick={() => onConsultFromReply(featured.id, r)}>
                                Consult
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </aside>
            </div>

            {featuredOpen && (
              <div className="sw-board-e1-expanded">
                <PostCard
                  post={featured}
                  role={role}
                  open
                  replyValue={replyInputs[featured.id] || ""}
                  commentValue={commentInputs[featured.id] || ""}
                  onReplyInput={onReplyInput}
                  onCommentInput={onCommentInput}
                  onToggle={onToggle}
                  onLike={onLike}
                  onSubmitReply={onSubmitReply}
                  onSubmitComment={onSubmitComment}
                  onOpenTip={onOpenTip}
                  onConsultFromReply={onConsultFromReply}
                  compact
                />
              </div>
            )}

            {others.length > 0 && (
              <section className="sw-board-e1-community">
                <div className="sw-board-e1-community-hd">
                  <h4>Other Questions from the Community</h4>
                  <span className="sw-board-e1-muted">{others.length} more</span>
                </div>
                <div className="sw-board-e1-community-row">
                  <div
                    className="sw-board-e1-community-track"
                    ref={communityRef}
                    onScroll={(e) => setCommunityScroll((e.target as HTMLDivElement).scrollLeft)}
                  >
                    {others.map((post) => {
                      const n = (post.doctorReplies || []).length;
                      return (
                        <button
                          type="button"
                          key={post.id}
                          className="sw-board-e1-mini"
                          id={`post-${post.id}`}
                          onClick={() => setSpotlightId(post.id)}
                        >
                          <div className="sw-board-e1-mini-who">
                            <div className="sw-board-e1-av sm">{authorInitials(post.author)}</div>
                            <div>
                              <strong>{post.author || "Patient"}</strong>
                              <span>{new Date(post.time).toLocaleString()}</span>
                            </div>
                          </div>
                          <h5>{post.title}</h5>
                          <p>{snippetText(post.body, 90)}</p>
                          {(post.tags || [])[0] && (
                            <span className="sw-board-e1-tag">{(post.tags || [])[0]}</span>
                          )}
                          <div className="sw-board-e1-mini-foot">
                            <span>
                              {n} {replyLabel(n)}
                            </span>
                            <span className="heart">♥</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {others.length > 2 && (
                    <button
                      type="button"
                      className="sw-board-e1-community-next"
                      aria-label="Scroll questions"
                      onClick={() => scrollCommunity(1)}
                      disabled={communityScroll > 4000}
                    >
                      →
                    </button>
                  )}
                </div>
              </section>
            )}

            <footer className="sw-board-e1-footer">
              <img src="/clinic-desk/logo-leaf.svg" alt="" aria-hidden />
              <em>Wellness is a journey. We&apos;re here to walk with you.</em>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}

function PostCard({
  post,
  role,
  open,
  replyValue,
  commentValue,
  onReplyInput,
  onCommentInput,
  onToggle,
  onLike,
  onSubmitReply,
  onSubmitComment,
  onOpenTip,
  onConsultFromReply,
  compact = false,
}: {
  post: BoardPost;
  role: Role;
  open: boolean;
  replyValue: string;
  commentValue: string;
  onReplyInput: (id: string, v: string) => void;
  onCommentInput: (id: string, v: string) => void;
  onToggle: (id: string) => void;
  onLike: (id: string) => void;
  onSubmitReply: (id: string) => void;
  onSubmitComment: (id: string) => void;
  onOpenTip: (doctorName?: string) => void;
  onConsultFromReply: (postId: string, reply: BoardPost["doctorReplies"][number]) => void;
  compact?: boolean;
}) {
  const doctorReplies = post.doctorReplies || [];
  const comments = post.comments || [];
  const thread = doctorReplies.length + comments.length > 0;
  const replyLabel = post.replies === 1 ? "reply" : "replies";
  const toggleLabel = open ? "Hide replies" : thread ? "View replies" : role === "doctor" ? "Add reply" : "View replies";

  const repliesBlock = open ? (
    <div className={`replies-section${compact ? " sw-board-e1-thread" : ""}`}>
      <div style={{ margin: "12px 0 8px" }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ink)", marginBottom: 8 }}>
          Doctor replies ({doctorReplies.length})
        </div>
        {doctorReplies.length ? (
          doctorReplies.map((r) => (
            <div className="reply-item" key={r.id}>
              <div className="reply-avatar avatar-doc">{r.initials}</div>
              <div className="reply-content">
                <div className="reply-author">
                  {r.doctor} <span className="badge badge-verified">{r.specialty}</span>{" "}
                  <span style={{ fontSize: "10.5px", color: "var(--ink3)", fontWeight: 400 }}>{r.time || ""}</span>
                </div>
                <div className="reply-text">{r.text}</div>
                {role === "patient" && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                    <button className="tip-btn" type="button" onClick={() => onOpenTip(r.doctor)}>
                      Tip
                    </button>
                    <button className="tip-btn" type="button" onClick={() => onConsultFromReply(post.id, r)}>
                      <IconChat size={14} /> Consult
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))
        ) : (
          <p style={{ fontSize: "12.5px", color: "var(--ink3)", margin: "0 0 12px" }}>
            No doctor replies yet.{role === "doctor" ? " Be the first to respond below." : ""}
          </p>
        )}
        {role === "doctor" && (
          <>
            <textarea
              className="reply-textarea"
              placeholder="Write your medical response…"
              style={{ height: 80, marginTop: 4 }}
              value={replyValue}
              onChange={(e) => onReplyInput(post.id, e.target.value)}
            />
            <button
              onClick={() => onSubmitReply(post.id)}
              style={{
                marginTop: 8,
                padding: "8px 14px",
                background: "var(--teal)",
                color: "#fff",
                border: "none",
                borderRadius: 8,
                cursor: "pointer",
                fontWeight: 500,
              }}
            >
              Post doctor reply
            </button>
          </>
        )}
      </div>
      <div style={{ margin: "8px 0 12px", paddingTop: 12, borderTop: "1px solid var(--paper2)" }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ink)", marginBottom: 8 }}>
          Comments ({comments.length})
        </div>
        {comments.map((c) => (
          <div className="reply-item" key={c.id} style={{ marginBottom: 8 }}>
            <div className="reply-avatar">{c.initials}</div>
            <div className="reply-content">
              <div className="reply-author">
                {c.author} <span className="badge">{c.role}</span>{" "}
                <span style={{ fontSize: "10.5px", color: "var(--ink3)", fontWeight: 400 }}>{c.time || ""}</span>
              </div>
              <div className="reply-text">{c.text}</div>
            </div>
          </div>
        ))}
        <textarea
          className="reply-textarea"
          placeholder="Add a comment on this post…"
          style={{ height: 60, marginTop: 6 }}
          value={commentValue}
          onChange={(e) => onCommentInput(post.id, e.target.value)}
        />
        <button
          onClick={() => onSubmitComment(post.id)}
          style={{
            marginTop: 6,
            padding: "7px 12px",
            background: "var(--teal)",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            cursor: "pointer",
            fontWeight: 500,
          }}
        >
          Post comment
        </button>
      </div>
    </div>
  ) : null;

  if (compact) {
    return <div className="sw-board-e1-expanded-inner">{repliesBlock}</div>;
  }

  return (
    <div className="post-card" id={`post-${post.id}`}>
      <div className="post-header">
        <div className="post-avatar">{authorInitials(post.author)}</div>
        <div className="post-meta">
          <div className="post-author">{post.author || "Patient"}</div>
          <div className="post-time">{new Date(post.time).toLocaleString()}</div>
        </div>
        <span className="badge badge-new">
          {post.replies} {replyLabel}
        </span>
      </div>
      <div className="post-body">
        <div className="post-title">{post.title}</div>
        <div className="post-text">{post.body}</div>
        <div className="post-tags">
          {(post.tags || []).map((t, i) => (
            <span className="post-tag" key={i}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <div className="post-footer">
        <div className="post-stats">
          <span className="post-stat sw-board-e1-stat">
            <IconChat size={14} /> {post.replies} {replyLabel}
          </span>
          <span className="post-stat sw-board-e1-stat" onClick={() => onToggle(post.id)} title="Show replies">
            <IconMessages size={14} /> {comments.length} comments
          </span>
          <span className="post-stat sw-board-e1-stat">
            <IconHeart size={14} /> {post.likes || 0} likes
          </span>
          <span className="post-stat sw-board-e1-stat">
            <IconEye size={14} /> {post.views || 0} views
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="reply-btn" onClick={() => onLike(post.id)}>
            {post.likedByMe ? "Unlike" : "Like"}
          </button>
          <button className={`reply-btn ${role === "doctor" ? "doctor" : ""}`} onClick={() => onToggle(post.id)}>
            {role === "doctor" && !open ? <IconEdit size={14} /> : <IconChat size={14} />}
            {toggleLabel}
          </button>
        </div>
      </div>
      {repliesBlock}
    </div>
  );
}

/* ════════════════════════════ CONSULT ════════════════════════════ */
export function ConsultPanel({
  active,
  consult,
  conversations,
  onSelectConsult,
  onBackToHub,
  chatRef,
  input,
  onInput,
  onSend,
  onOpenTip,
  role,
  userId,
  otherOnline,
  otherTyping,
  onApprove,
  onReject,
  onClose,
  onSaveNotes,
  onShareReport,
  onSubmitRating,
  alreadyRated,
  busy,
}: {
  active: boolean;
  consult: ConsultState;
  conversations: ApptRow[];
  onSelectConsult: (id: string) => void;
  onBackToHub: () => void;
  chatRef: React.RefObject<HTMLDivElement | null>;
  input: string;
  onInput: (v: string) => void;
  onSend: () => void;
  onOpenTip: () => void;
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
}) {
  void onSaveNotes;
  const isClosed = consult.consultStatus === "CLOSED";
  const isActive = consult.consultStatus === "ACTIVE";
  const hasConsult = !!consult.id;
  const needsApproval =
    role === "doctor" &&
    consult.consultStatus === "REQUESTED" &&
    !!userId &&
    consult.requestedById !== userId;
  const chatLocked =
    needsApproval || consult.consultStatus === "REJECTED" || consult.consultStatus === "CLOSED";
  const deskScene = useDailyDeskScene(active);
  const deskSpecialty =
    consult.details.find((d) => d.lbl === "Specialty")?.val || consult.sub;
  const deskHospital = consult.details.find((d) => d.lbl === "Hospital")?.val;
  const deskStarted = consult.details.find((d) => d.lbl === "Started")?.val;
  const deskExperience = consult.details.find((d) => d.lbl === "Experience")?.val;
  const deskDateLabel = (() => {
    const started = consult.details.find((d) => d.lbl === "Started")?.val;
    if (started) return started;
    return new Date().toLocaleString([], {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  })();
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sw-clinic-desk-stage">
        <DeskPropsLayer scene={deskScene} />
        <DeskNameplate
          initials={consult.avatar}
          name={consult.name}
          specialty={deskSpecialty}
          hospital={deskHospital}
          leafSrc={deskScene.nameplateLeaf.src}
        />

        <div className="consult-layout willow-consult sw-consult sw-clinic-desk">
          <SoftConversationList
            rows={conversations}
            userId={userId || ""}
            activeId={consult.id}
            onSelect={onSelectConsult}
            onNew={onBackToHub}
            leafOrder={deskScene.leafOrder}
          />

          <DeskChatBlotter
            dateLabel={deskDateLabel}
            messages={consult.messages}
            chatRef={chatRef}
            empty={consult.messages.length === 0}
            otherTyping={otherTyping}
            input={input}
            placeholder={
              needsApproval
                ? "Approve the consultation to reply…"
                : consult.consultStatus === "REJECTED"
                  ? "Consultation declined"
                  : "Type your message…"
            }
            locked={chatLocked}
            onInput={onInput}
            onSend={onSend}
            onShareReport={onShareReport}
            onClose={onClose}
            canShare={hasConsult && !isClosed}
            showClose={isActive}
            botanicalSrc={deskScene.leaf.src}
            banners={
              <>
                {needsApproval && (
                  <div className="consult-pending-banner">
                    <div className="consult-pending-text">
                      <strong>Consultation request</strong>
                      <span>
                        {consult.name} wants to consult with you. Approve to start secure messaging.
                      </span>
                    </div>
                    <div className="consult-pending-actions">
                      <button type="button" className="consult-approve-btn" onClick={onApprove}>
                        Approve
                      </button>
                      <button type="button" className="consult-reject-btn" onClick={onReject}>
                        Decline
                      </button>
                    </div>
                  </div>
                )}
                {consult.consultStatus === "REJECTED" && (
                  <div className="consult-pending-banner consult-pending-rejected">
                    <span>This consultation was declined.</span>
                  </div>
                )}
                {isClosed && (
                  <div className="consult-pending-banner consult-pending-rejected">
                    <span>
                      This consultation is closed.
                      {alreadyRated ? " Thanks for your rating." : " You can leave a rating on the clipboard."}
                    </span>
                  </div>
                )}
              </>
            }
          />

          <DeskDoctorClipboard
            initials={consult.avatar}
            name={consult.name}
            specialty={deskSpecialty}
            experience={deskExperience}
            started={deskStarted}
            hospital={deskHospital}
            status={otherOnline ? "Online" : consult.status}
            tipLeafSrc={deskScene.leafOrder[2] || deskScene.leaf.src}
            onOpenTip={onOpenTip}
            tipDisabled={!hasConsult || role === "doctor"}
            footer={
              isClosed && !alreadyRated ? (
                <RatingCard role={role} busy={busy} onSubmit={onSubmitRating} />
              ) : null
            }
          />
        </div>
      </div>
    </div>
  );
}

/* ──────────────────────────── RATING CARD ──────────────────────────── */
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

function RatingCard({ role, busy, onSubmit }: { role: Role; busy: boolean; onSubmit: (score: number, answers: Record<string, boolean>) => void }) {
  const questions = role === "patient" ? DOCTOR_RATING_Q : PATIENT_RATING_Q;
  const [checks, setChecks] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(questions.map((q) => [q, true]))
  );
  const yes = Object.values(checks).filter(Boolean).length;
  const score = Math.round((yes / questions.length) * 10);
  return (
    <div className="consult-card">
      <div className="consult-card-title">Rate this consultation</div>
      <div style={{ fontSize: 11, color: "var(--ink3)", marginBottom: 8 }}>
        Tick what applied — your score is {score}/10.
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" }}>
        {questions.map((q) => (
          <label key={q} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--ink2)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={!!checks[q]}
              onChange={(e) => setChecks((c) => ({ ...c, [q]: e.target.checked }))}
            />
            {q}
          </label>
        ))}
      </div>
      <button
        className="pay-btn"
        style={{ marginTop: 10 }}
        disabled={busy}
        onClick={() => onSubmit(score, checks)}
      >
        {busy ? "Submitting…" : `Submit rating (${score}/10)`}
      </button>
    </div>
  );
}

/* ════════════════════════════ EARNINGS ════════════════════════════ */
export function EarningsPanel({ active, tips, error, agg }: { active: boolean; tips: ReceivedTip[]; error: string | null; agg: EarningsAgg | null }) {
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="grid4" style={{ marginBottom: 20 }}>
        <StatCard icon={<IconBilling size={18} />} bg="var(--gold-l)" val={agg ? rupee(agg.total) : "—"} lbl="Total earned" />
        <StatCard icon={<IconCalendar size={18} />} bg="var(--teal-l)" val={agg ? rupee(agg.thisMonth) : "—"} lbl="This month" />
        <StatCard icon={<IconCheck size={18} />} bg="var(--green-l)" val={agg ? String(agg.count) : "—"} lbl="Tips received" />
        <StatCard icon={<IconSparkle size={18} />} bg="var(--sky-l)" val={agg ? rupee(agg.avg) : "—"} lbl="Avg tip size" />
      </div>
      <div className="card card-pad">
        <div className="section-title">Recent tips</div>
        <div>
          {error ? (
            <p>{error}</p>
          ) : tips.length === 0 ? (
            <p>No tips yet</p>
          ) : (
            tips.map((t, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid var(--paper2)" }}>
                <span>
                  {t.patient} · {t.type}
                </span>
                <strong>{t.amount}</strong>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════ SETTINGS ════════════════════════════ */
export function SettingsPanel({
  active,
  onToast,
  onProfile,
}: {
  active: boolean;
  onToast: (m: string, t?: string) => void;
  onProfile: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [memberSince, setMemberSince] = useState("");
  /** null = not loaded yet — never assume a password exists before the API answers. */
  const [passwordSet, setPasswordSet] = useState<boolean | null>(null);
  const [hasGoogle, setHasGoogle] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const { cornerBlSrc, cornerTrSrc, vineSrc } = useDailyBotany();

  const reloadSettings = useCallback(async () => {
    setLoadError(null);
    try {
      const d = await platformApi<{
        settings: {
          name?: string;
          email?: string;
          passwordSet?: boolean;
          hasGoogle?: boolean;
          phone?: string | null;
          createdAt?: string | null;
        };
      }>("/settings");
      setName(d.settings.name ?? "");
      if (d.settings.name?.trim()) {
        const { syncJournalProfileName } = await import("../../lib/use-health-journal-session");
        syncJournalProfileName(d.settings.name);
      }
      setEmail(d.settings.email ?? "");
      setPhone(d.settings.phone ?? "");
      setMemberSince(
        d.settings.createdAt
          ? new Date(d.settings.createdAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })
          : ""
      );
      const hasPw = d.settings.passwordSet === true;
      setPasswordSet(hasPw);
      setHasGoogle(Boolean(d.settings.hasGoogle));
      if (!hasPw) setCurrentPassword("");
    } catch (e) {
      setLoadError((e as Error).message || "Could not load settings");
      setPasswordSet(null);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    setLoaded(false);
    void reloadSettings();
  }, [active, reloadSettings]);

  const savePassword = async () => {
    if (passwordSet === null && !hasGoogle) return;
    if (newPassword.length < 8) {
      onToast("New password must be at least 8 characters");
      return;
    }
    if (newPassword !== confirmPassword) {
      onToast("New password and confirmation do not match");
      return;
    }
    // Email/password accounts need the current password; Google-linked accounts do not.
    const needsCurrent = passwordSet === true && !hasGoogle;
    if (needsCurrent && !currentPassword.trim()) {
      onToast("Enter your current password");
      return;
    }
    setPwBusy(true);
    try {
      const res = await setOrChangePassword({
        newPassword,
        ...(needsCurrent ? { currentPassword } : {}),
      });
      setPasswordSet(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onToast(res.message || (needsCurrent ? "Password updated" : "Password set"), "success");
      await reloadSettings();
    } catch (e) {
      onToast((e as Error).message || "Could not update password");
    } finally {
      setPwBusy(false);
    }
  };

  const pwField = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    autoComplete: string,
    shown: boolean,
    onToggle: () => void
  ) => (
    <div className="sw-set-field">
      <label htmlFor={id}>{label}</label>
      <div className="sw-set-pw">
        <IconLock size={16} />
        <input
          id={id}
          type={shown ? "text" : "password"}
          name={id}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          minLength={8}
        />
        <button type="button" className="sw-set-eye" onClick={onToggle} aria-label={shown ? "Hide password" : "Show password"}>
          {shown ? <IconEyeOff size={16} /> : <IconEye size={16} />}
        </button>
      </div>
    </div>
  );

  if (active && !loaded) {
    return (
      <div className={`panel${active ? " active" : ""}`}>
        <InlineLoader label="Loading settings…" />
      </div>
    );
  }

  return (
    <div className={`panel${active ? " active" : ""}`}>
      {loadError ? (
        <div className="sw-muted" style={{ marginBottom: 12 }}>
          {loadError}{" "}
          <button type="button" className="sw-btn-ghost" onClick={() => void reloadSettings()}>
            Retry
          </button>
        </div>
      ) : null}
      <div className="sw-settings">
        <VineHeader src={vineSrc} className="sw-settings-bg-vine" />
        <article className="sw-set-card sw-set-account">
          <SprigCorner src={cornerBlSrc} corner="bl" />
          <div className="sw-set-id">
            <CircleLeafBadge size={96} className="sw-set-circle-badge" />
            <h3>Soft Wellness</h3>
            <p>Gentle care. Naturally you.</p>
            <SprigTiny size={14} className="sw-set-ornament" />
          </div>
          <dl className="sw-set-dl">
            <div>
              <IconUser size={16} />
              <dt>Full Name</dt>
              <dd>{name || "—"}</dd>
            </div>
            <div>
              <IconMail size={16} />
              <dt>Email Address</dt>
              <dd>{email || "—"}</dd>
            </div>
            <div>
              <IconPhone size={16} />
              <dt>Phone Number</dt>
              <dd>{phone || "—"}</dd>
            </div>
            <div>
              <IconCalendar size={16} />
              <dt>Member Since</dt>
              <dd>{memberSince || "—"}</dd>
            </div>
          </dl>
          <button type="button" className="sw-set-edit" onClick={onProfile}>
            <IconEdit size={14} /> Edit Profile
          </button>
        </article>

        <article className="sw-set-card sw-set-password">
          <SprigCorner src={cornerTrSrc} corner="tr" className="sw-set-wash" />
          <div className="sw-set-head">
            <span className="sw-set-ico-circle" aria-hidden>
              <IconShieldLeaf size={20} />
            </span>
            <div>
              {passwordSet === true && !hasGoogle ? (
                <>
                  <h3>Change password</h3>
                  <p>Enter your current password, then choose a new one.</p>
                </>
              ) : (
                <>
                  <h3>Set a password</h3>
                  <p>
                    {hasGoogle
                      ? "You signed up with Google. Set a password here so you can also sign in with email — no current password needed."
                      : "Create a strong password to keep your account secure."}
                  </p>
                </>
              )}
            </div>
          </div>
          {passwordSet === true && !hasGoogle
            ? pwField(
                "sw-current-password",
                "Current password",
                currentPassword,
                setCurrentPassword,
                "current-password",
                showCurrent,
                () => setShowCurrent((v) => !v)
              )
            : null}
          {pwField("sw-new-password", "New password", newPassword, setNewPassword, "new-password", showNew, () => setShowNew((v) => !v))}
          {pwField(
            "sw-confirm-password",
            "Confirm password",
            confirmPassword,
            setConfirmPassword,
            "new-password",
            showConfirm,
            () => setShowConfirm((v) => !v)
          )}
          <div className="sw-set-hint">
            <SprigTiny size={16} />
            <p>Use at least 8 characters with a mix of letters, numbers, and symbols.</p>
          </div>
          <button
            type="button"
            className="sw-set-solid"
            onClick={() => void savePassword()}
            disabled={pwBusy || (passwordSet === null && !hasGoogle)}
          >
            <IconLeaf size={14} />
            {pwBusy
              ? "Saving…"
              : passwordSet === true && !hasGoogle
                ? "Update Password"
                : "Set password"}
          </button>
        </article>
      </div>
    </div>
  );
}

/* ════════════════════════════ MODALS + TOAST ════════════════════════════ */
export function TipModal({
  state,
  onClose,
  onSelect,
  onSend,
}: {
  state: { open: boolean; doctorName: string; amount: number; custom: string };
  onClose: () => void;
  onSelect: (amount: number, custom: string) => void;
  onSend: () => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  useModalA11y(state.open, onClose, boxRef);
  const display = state.custom ? state.custom : state.amount === 0 ? "…" : String(state.amount);
  const isCustom = state.custom !== "" || state.amount === 0;
  const node = (
    <div className={`modal-bg${state.open ? " open" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-box" ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="tip-modal-title">
        <div className="modal-top">
          <SoftIconBadge tone="sun" size={48}>
            <IconHeart size={22} />
          </SoftIconBadge>
          <h3 id="tip-modal-title">Send a tip</h3>
          <p>Show your gratitude to {state.doctorName || "your doctor"}</p>
        </div>
        <div className="modal-body">
          <div className="amount-grid">
            {TIP_AMOUNTS.map((a) => {
              const selected = a.value === "custom" ? isCustom : !isCustom && state.amount === a.value;
              return (
                <div
                  key={String(a.value)}
                  className={`amount-btn${selected ? " selected" : ""}`}
                  onClick={() => (a.value === "custom" ? onSelect(0, "") : onSelect(a.value as number, ""))}
                >
                  <div className="amount-val">{a.val}</div>
                  <div className="amount-lbl">{a.label}</div>
                </div>
              );
            })}
          </div>
          {isCustom && (
            <input
              className="custom-amount"
              type="number"
              placeholder="Enter custom amount (₹)"
              value={state.custom}
              onChange={(e) => onSelect(0, e.target.value)}
            />
          )}
          <div style={{ background: "var(--paper)", borderRadius: "var(--r2)", padding: 12, marginBottom: 16, fontSize: "12.5px", color: "var(--ink3)", lineHeight: 1.55, display: "flex", gap: 8, alignItems: "flex-start" }}>
            <IconHeart size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>Tips are entirely voluntary. 100% goes to the doctor. This unlocks direct consultation access.</span>
          </div>
          <div className="modal-footer">
            <button className="modal-close" onClick={onClose}>Cancel</button>
            <button className="modal-pay" onClick={onSend}>Send ₹{display}</button>
          </div>
        </div>
      </div>
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(<div className="platform-root platform-portal">{node}</div>, document.body);
}

export function NewPostModal({
  state,
  onClose,
  onTitleChange,
  onBodyChange,
  onToggleTag,
  onSubmit,
}: {
  state: { open: boolean; title: string; body: string; tags: Set<string>; posting: boolean };
  onClose: () => void;
  onTitleChange: (title: string) => void;
  onBodyChange: (body: string) => void;
  onToggleTag: (tag: string) => void;
  onSubmit: () => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  useModalA11y(state.open, onClose, boxRef);
  const node = (
    <div className={`modal-bg${state.open ? " open" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-box np-modal" ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="new-post-title">
        <div className="modal-top modal-top-tip">
          <SoftIconBadge tone="sage" size={44} className="np-modal-ico">
            <IconClipboard size={22} />
          </SoftIconBadge>
          <h3 id="new-post-title">Post your question</h3>
          <p>Describe your condition — verified doctors will reply</p>
        </div>
          <div className="modal-body">
          <div className="np-field">
            <label className="np-field-label" htmlFor="np-question-title">
              Question title
            </label>
            <input
              id="np-question-title"
              name="title"
              className="np-input"
              type="text"
              autoComplete="off"
              maxLength={200}
              placeholder="e.g. Persistent fatigue and elevated ALT levels"
              value={state.title}
              onChange={(e) => onTitleChange(e.target.value)}
            />
          </div>
          <div className="np-field">
            <label className="np-field-label" htmlFor="np-question-details">
              Details
            </label>
            <textarea
              id="np-question-details"
              name="body"
              className="np-textarea"
              maxLength={5000}
              placeholder="Describe your symptoms, duration, and any existing diagnoses or test results…"
              value={state.body}
              onChange={(e) => onBodyChange(e.target.value)}
            />
          </div>
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12, color: "var(--ink3)", marginBottom: 6, fontWeight: 500 }}>Tags (select all that apply)</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {POST_TAGS.map((tag) => (
                <span
                  key={tag}
                  className={`post-tag np-tag${state.tags.has(tag) ? " selected" : ""}`}
                  onClick={() => onToggleTag(tag)}
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>
          <div className="modal-footer">
            <button className="modal-close" type="button" onClick={onClose}>Cancel</button>
            <button className="modal-pay" type="button" style={{ background: "var(--teal)" }} disabled={state.posting} onClick={onSubmit}>
              {state.posting ? "Posting…" : "Post question →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(<div className="platform-root platform-portal">{node}</div>, document.body);
}

export function Toast({ toast }: { toast: { msg: string; type: string; key: number } | null }) {
  const node = (
    <div className={`toast${toast ? " show" : ""}${toast?.type ? " " + toast.type : ""}`} key={toast?.key}>
      {toast?.msg}
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(<div className="platform-root platform-portal">{node}</div>, document.body);
}
