"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useTheme } from "../../lib/theme";
import { clearPlatformAuth } from "../../lib/platform-client";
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
import { SoftCareTeam } from "./SoftCareTeam";
import { SoftBilling } from "./SoftBilling";
import { SoftAppointments, type ApptRow } from "./SoftAppointments";
import { SoftConversationList } from "./SoftConversationList";
import { SoftMessages } from "./SoftMessages";
import { SoftReminders } from "./SoftReminders";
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
import { SectionArt, type SectionKey } from "../../lib/section-art";
import { TourLauncher } from "../tour/TourLauncher";
import { PLATFORM_TOUR, DOCTORS_TOUR, CHATS_TOUR } from "../../lib/tour/tours";

type NotifRow = {
  id: string;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  read: boolean;
  createdAt: string;
};

type DashStats = {
  consultations: number;
  activeConsultations: number;
  posts: number;
  replies: number;
  tipsReceivedTotal: number;
  tipsReceivedCount: number;
  tipsGivenTotal: number;
  tipsGivenCount: number;
  rating: number | null;
  ratingCount: number;
};

type EarningsAgg = { total: number; thisMonth: number; count: number; avg: number };

/** Razorpay Checkout constructor, loaded lazily from the gateway script. */
type RazorpayCtor = new (opts: Record<string, unknown>) => { open: () => void };
function loadRazorpay(): Promise<RazorpayCtor | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  const existing = (window as unknown as { Razorpay?: RazorpayCtor }).Razorpay;
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve((window as unknown as { Razorpay?: RazorpayCtor }).Razorpay ?? null);
    s.onerror = () => resolve(null);
    document.body.appendChild(s);
  });
}

const rupee = (n: number) => "₹" + (n || 0).toLocaleString("en-IN");

/* ─────────────────────────── demo / static data ──────────────────────────
 * Reproduced verbatim from the legacy inline <script> so the dashboard,
 * doctor profile, settings and the initial consultation view look identical.
 */
type PanelName =
  | "dashboard"
  | "profile"
  | "board"
  | "doctors"
  | "consult"
  | "earnings"
  | "settings"
  | "billing"
  | "messages"
  | "reminders";

const TIP_AMOUNTS: { value: number | "custom"; label: string; val: string }[] = [
  { value: 50, label: "Small thanks", val: "₹50" },
  { value: 100, label: "Good help", val: "₹100" },
  { value: 200, label: "Great advice", val: "₹200" },
  { value: 500, label: "Excellent!", val: "₹500" },
  { value: 1000, label: "Life-changing", val: "₹1,000" },
  { value: "custom", label: "Custom", val: "✏️" },
];

const PANEL_META: Record<PanelName, { t: string; s: string }> = {
  dashboard: { t: "Dashboard", s: "Your activity at a glance" },
  profile: { t: "My Profile", s: "Personal and professional details" },
  board: { t: "Disease Board", s: "Patients post conditions — doctors reply with advice" },
  doctors: { t: "", s: "" },
  consult: { t: "Appointments", s: "View, book, and join your visits" },
  earnings: { t: "Earnings", s: "Tips and consultation fees received" },
  settings: { t: "Settings", s: "Manage your account preferences" },
  billing: { t: "Billing", s: "Invoices, payments, and tips" },
  messages: { t: "Messages", s: "Chats and board questions" },
  reminders: { t: "Reminders", s: "Gentle nudges for your care" },
};

const PANEL_ART: Record<PanelName, SectionKey> = {
  dashboard: "dashboard",
  profile: "profile",
  board: "board",
  doctors: "doctors",
  consult: "consult",
  earnings: "earnings",
  settings: "settings",
  billing: "earnings",
  messages: "board",
  reminders: "settings",
};

/* render-model for consultation messages (demo or live) */
type RenderMsg = { mine: boolean; text: string; time: string; avatar?: "doc" | "pat"; avatarText?: string };

type ConsultStatus = "REQUESTED" | "ACTIVE" | "REJECTED" | "CLOSED";

type ConsultParticipant = {
  id: string;
  name: string;
  role?: string;
  doctor?: { specialty?: string | null; hospital?: string | null } | null;
  patient?: {
    age?: number | null;
    bloodGroup?: string | null;
    conditions?: string[] | null;
    allergies?: string[] | null;
  } | null;
};

type ConsultApiRow = {
  id: string;
  status: ConsultStatus;
  requestedById?: string | null;
  notes?: string | null;
  startedAt?: string | null;
  closedAt?: string | null;
  messages?: ConsultMessage[];
  user1?: ConsultParticipant | null;
  user2?: ConsultParticipant | null;
};

type ConsultDetail = { lbl: string; val: string };

type ConsultState = {
  id: string | null;
  name: string;
  sub: string;
  cardTitle: string;
  avatar: string;
  status: string;
  consultStatus: ConsultStatus | null;
  requestedById: string | null;
  details: ConsultDetail[];
  notes: string;
  messages: RenderMsg[];
};

function otherConsultParticipant(consult: ConsultApiRow, myId: string) {
  if (consult.user1?.id === myId) return consult.user2;
  return consult.user1;
}

function consultMetaFromApi(consult: ConsultApiRow, myId: string, myRole: Role): Omit<ConsultState, "messages"> {
  const other = otherConsultParticipant(consult, myId);
  const otherRole = (other?.role || "").toLowerCase();
  const initials = authorInitials(other?.name);
  const sub =
    otherRole === "doctor"
      ? other?.doctor?.specialty || "Physician"
      : other?.patient?.age != null
        ? `${other.patient.age} yrs`
        : "Patient";
  const statusLabel =
    consult.status === "ACTIVE"
      ? "Online"
      : consult.status === "REQUESTED"
        ? "Awaiting approval"
        : consult.status === "REJECTED"
          ? "Declined"
          : consult.status === "CLOSED"
            ? "Closed"
            : consult.status;
  const details: ConsultDetail[] = [];
  if (otherRole === "doctor") {
    if (other?.doctor?.specialty) details.push({ lbl: "Specialty", val: other.doctor.specialty });
    if (other?.doctor?.hospital) details.push({ lbl: "Hospital", val: other.doctor.hospital });
  } else {
    const conds = (other?.patient?.conditions ?? []).filter(Boolean) as string[];
    const allergies = (other?.patient?.allergies ?? []).filter(Boolean) as string[];
    if (other?.patient?.age != null) details.push({ lbl: "Age", val: `${other.patient.age} yrs` });
    if (other?.patient?.bloodGroup) details.push({ lbl: "Blood group", val: other.patient.bloodGroup });
    if (conds.length) details.push({ lbl: "Conditions", val: conds.join(", ") });
    // Allergies are safety-critical — always shown, even when empty.
    details.push({ lbl: "Known allergies", val: allergies.length ? allergies.join(", ") : "None on file" });
  }
  details.push({ lbl: "Messages", val: String(consult.messages?.length ?? 0) });
  if (consult.startedAt) {
    details.push({ lbl: "Started", val: new Date(consult.startedAt).toLocaleDateString([], { day: "numeric", month: "short" }) });
  }
  return {
    id: consult.id,
    name: other?.name || "Participant",
    sub,
    avatar: initials,
    cardTitle: myRole === "patient" ? "Doctor details" : "Patient health card",
    status: statusLabel,
    consultStatus: consult.status,
    requestedById: consult.requestedById ?? null,
    details,
    notes: consult.notes ?? "",
  };
}

function demoConsultFor(role: Role): ConsultState {
  // Live messages are loaded from the backend; no demo seed.
  const messages: RenderMsg[] = [];
  if (role === "patient") {
    return {
      id: null,
      name: "No active consultation",
      sub: "Start one from a board reply or the doctors list",
      cardTitle: "Doctor Details",
      avatar: "—",
      status: "No consultation yet",
      consultStatus: null,
      requestedById: null,
      details: [],
      notes: "",
      messages,
    };
  }
  return {
    id: null,
    name: "No active consultation",
    sub: "Patient requests will appear here",
    cardTitle: "Patient Details",
    avatar: "—",
    status: "No consultation yet",
    consultStatus: null,
    requestedById: null,
    details: [],
    notes: "",
    messages,
  };
}

function hasThread(p: BoardPost): boolean {
  return (p.doctorReplies?.length || 0) + (p.comments?.length || 0) > 0;
}

/* ════════════════════════════ MAIN COMPONENT ════════════════════════════ */
export default function PlatformApp() {
  const { theme } = useTheme();

  const [user, setUser] = useState<PlatformUser | null>(null);
  const [role, setRole] = useState<Role>("patient");
  const accountRole = user?.role ?? null;

  const [panel, setPanel] = useState<PanelName>("dashboard");

  const [posts, setPosts] = useState<BoardPost[]>([]);
  const [boardCount, setBoardCount] = useState(0);
  const [postsError, setPostsError] = useState<string | null>(null);
  const expandedRef = useRef<Set<string>>(new Set());
  const [openPosts, setOpenPosts] = useState<Set<string>>(new Set());

  const [doctors, setDoctors] = useState<DoctorCard[]>([]);
  const [patients, setPatients] = useState<PatientCard[]>([]);
  const [listError, setListError] = useState<string | null>(null);

  const [tips, setTips] = useState<ReceivedTip[]>([]);
  const [tipsError, setTipsError] = useState<string | null>(null);

  const [profile, setProfile] = useState<ProfileData>({});
  const [profileStats, setProfileStats] = useState<ProfileStats>({});
  const [savingProfile, setSavingProfile] = useState(false);

  const [consult, setConsult] = useState<ConsultState>(() => demoConsultFor("patient"));
  const [conversations, setConversations] = useState<ApptRow[]>([]);
  const activeConsultId = useRef<string | null>(null);
  const activeOtherUserId = useRef<string | null>(null);
  const [consultInput, setConsultInput] = useState("");
  const chatBoxRef = useRef<HTMLDivElement | null>(null);
  const [otherOnline, setOtherOnline] = useState(false);
  const [otherTyping, setOtherTyping] = useState(false);
  const seenMsgIds = useRef<Set<string>>(new Set());
  const seenClientIds = useRef<Set<string>>(new Set());
  const consultPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [consultKey, setConsultKey] = useState<string | null>(null);
  const [ratedConsultId, setRatedConsultId] = useState<string | null>(null);
  const [savingConsult, setSavingConsult] = useState(false);
  const [notifs, setNotifs] = useState<NotifRow[]>([]);
  const [unread, setUnread] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dashStats, setDashStats] = useState<DashStats | null>(null);
  const [earnings, setEarnings] = useState<EarningsAgg | null>(null);
  /** Patient appointments: hub/book vs live chat */
  const [apptMode, setApptMode] = useState<"hub" | "book">("hub");
  const [bookDoctorId, setBookDoctorId] = useState<string | null>(null);
  const [consultView, setConsultView] = useState<"hub" | "chat">("hub");

  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({});

  const [toast, setToast] = useState<{ msg: string; type: string; key: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [tipModal, setTipModal] = useState<{ open: boolean; doctorName: string; amount: number; custom: string }>(
    { open: false, doctorName: "Dr. Arjun Sharma", amount: 50, custom: "" }
  );
  const [newPost, setNewPost] = useState<{ open: boolean; title: string; body: string; tags: Set<string>; posting: boolean }>(
    { open: false, title: "", body: "", tags: new Set(), posting: false }
  );

  const showToast = useCallback((msg: string, type = "") => {
    setToast({ msg, type, key: Date.now() });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  /* ── notifications ── */
  const loadNotifications = useCallback(async () => {
    try {
      const d = await platformApi<{ notifications: NotifRow[]; unread: number }>("/notifications");
      setNotifs(d.notifications || []);
      setUnread(d.unread || 0);
    } catch {
      /* ignore */
    }
  }, []);

  const markAllNotifsRead = useCallback(async () => {
    setUnread(0);
    setNotifs((n) => n.map((x) => ({ ...x, read: true })));
    try {
      await platformApi("/notifications/read", { method: "POST", body: JSON.stringify({ all: true }) });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadNotifications();
    const off = onNotification((raw) => {
      const n = raw as unknown as NotifRow;
      setNotifs((arr) => [n, ...arr].slice(0, 50));
      setUnread((u) => u + 1);
    });
    return off;
  }, [user, loadNotifications]);

  const loadDashboard = useCallback(async () => {
    try {
      const d = await platformApi<{ stats: DashStats }>("/dashboard");
      setDashStats(d.stats);
    } catch {
      /* ignore */
    }
  }, []);

  const loadEarningsAgg = useCallback(async () => {
    try {
      const d = await platformApi<EarningsAgg>("/earnings");
      setEarnings({ total: d.total, thisMonth: d.thisMonth, count: d.count, avg: d.avg });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    if (panel === "dashboard") void loadDashboard();
    if (panel === "earnings") void loadEarningsAgg();
  }, [user, panel, loadDashboard, loadEarningsAgg]);

  /* ── data loaders ── */
  const applyPosts = useCallback((list: BoardPost[]) => {
    const open = new Set<string>();
    list.forEach((p) => {
      if (hasThread(p) || expandedRef.current.has(p.id)) open.add(p.id);
    });
    setOpenPosts(open);
    setPosts(list);
    setBoardCount(list.length);
  }, []);

  const loadPosts = useCallback(async () => {
    try {
      const data = await platformApi<{ posts: BoardPost[] }>("/posts");
      setPostsError(null);
      applyPosts(data.posts || []);
    } catch (e) {
      setPostsError((e as Error).message);
    }
  }, [applyPosts]);

  const loadDoctorsOrPatients = useCallback(async (r: Role) => {
    try {
      setListError(null);
      if (r === "patient") {
        const data = await platformApi<{ doctors: DoctorCard[] }>("/doctors");
        setDoctors(data.doctors || []);
      } else {
        const data = await platformApi<{ patients: PatientCard[] }>("/patients");
        setPatients(data.patients || []);
      }
    } catch (e) {
      setListError((e as Error).message);
    }
  }, []);

  const loadEarnings = useCallback(async () => {
    try {
      setTipsError(null);
      const data = await platformApi<{ tips: ReceivedTip[]; total?: number }>("/tips/received");
      setTips(data.tips || []);
    } catch (e) {
      setTipsError((e as Error).message);
    }
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      const data = await platformApi<{ profile?: ProfileData; stats?: ProfileStats; user?: { name: string; role?: string } }>(
        "/profile"
      );
      if (data.profile) {
        const p = data.profile;
        const toList = (v: unknown): string[] => {
          if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
          if (typeof v === "string")
            return v
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean);
          return [];
        };
        setProfile({
          ...p,
          conditions: toList(p.conditions),
          allergies: toList(p.allergies),
        });
        setProfileStats(data.stats || {});
      }
    } catch (e) {
      showToast((e as Error).message || "Could not load profile");
    }
  }, [showToast]);

  /* ── boot ── */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await platformApi<{ valid?: boolean; user: { id: string; name: string; email?: string; role?: string; initials?: string } }>(
          "/auth/me"
        );
        if (cancelled) return;
        const u = mapUser(data.user);
        setUser(u);
        setRole(u.role);
        setConsult(demoConsultFor(u.role));
        await Promise.all([
          loadPosts(),
          loadDoctorsOrPatients(u.role),
          u.role === "doctor" ? loadEarnings() : Promise.resolve(),
        ]);
      } catch {
        clearPlatformAuth();
        window.location.href = "/login";
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* keep chat scrolled to bottom */
  useEffect(() => {
    if (chatBoxRef.current) chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
  }, [consult.messages, panel]);

  /* ── navigation ── */
  const goPanel = useCallback(
    (name: PanelName) => {
      setPanel(name);
      if (name === "board" || name === "messages") loadPosts();
      if (name === "profile" && role === "patient") loadProfile();
      if (name === "doctors") loadDoctorsOrPatients(role);
      if (name === "earnings" && role === "doctor") loadEarnings();
      if (name === "consult") {
        if (role === "patient") {
          setConsultView("hub");
          setApptMode("hub");
        }
      }
    },
    [role, loadPosts, loadProfile, loadDoctorsOrPatients, loadEarnings]
  );

  const onLogout = useCallback(() => {
    clearPlatformAuth();
    window.location.href = "/login";
  }, []);

  const onOpenHub = useCallback(() => {
    const r = role || accountRole || "patient";
    try {
      sessionStorage.setItem("aa_hub_role", r);
    } catch {
      /* ignore */
    }
    window.location.href = "/hub?role=" + r;
  }, [role, accountRole]);

  const onSwitchRole = useCallback(
    (r: Role) => {
      if (accountRole && accountRole !== r) {
        showToast(
          "Your account is registered as " +
            (accountRole === "doctor" ? "Doctor" : "Patient") +
            ". Sign out and use a " +
            (r === "doctor" ? "doctor" : "patient") +
            " account to open that view.",
          "gold"
        );
      }
    },
    [accountRole, showToast]
  );

  /* ── board actions ── */
  const toggleReplies = useCallback((id: string) => {
    setOpenPosts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        expandedRef.current.delete(id);
      } else {
        next.add(id);
        expandedRef.current.add(id);
      }
      return next;
    });
  }, []);

  const likePost = useCallback(
    async (id: string) => {
      try {
        await platformApi("/posts/" + id + "/like", { method: "POST" });
        loadPosts();
      } catch (e) {
        showToast((e as Error).message || "Like failed");
      }
    },
    [loadPosts, showToast]
  );

  const submitReply = useCallback(
    async (id: string) => {
      const text = (replyInputs[id] || "").trim();
      if (!text) {
        showToast("Please write your response");
        return;
      }
      try {
        await platformApi("/posts/" + id + "/reply", { method: "POST", body: JSON.stringify({ body: text }) });
        showToast("Reply posted", "success");
        setReplyInputs((p) => ({ ...p, [id]: "" }));
        expandedRef.current.add(id);
        await loadPosts();
      } catch (e) {
        showToast((e as Error).message || "Reply failed");
      }
    },
    [replyInputs, loadPosts, showToast]
  );

  const submitComment = useCallback(
    async (id: string) => {
      const text = (commentInputs[id] || "").trim();
      if (!text) {
        showToast("Please write a comment");
        return;
      }
      try {
        await platformApi("/posts/" + id + "/comment", { method: "POST", body: JSON.stringify({ body: text }) });
        showToast("Comment posted", "success");
        setCommentInputs((p) => ({ ...p, [id]: "" }));
        expandedRef.current.add(id);
        await loadPosts();
      } catch (e) {
        showToast((e as Error).message || "Comment failed");
      }
    },
    [commentInputs, loadPosts, showToast]
  );

  /* ── new post modal ── */
  const submitPost = useCallback(async () => {
    const title = newPost.title.trim();
    const body = newPost.body.trim();
    const tags = Array.from(newPost.tags);
    if (!title || !body) {
      showToast("Please fill title and description");
      return;
    }
    if (!tags.length) {
      showToast("Select at least one tag");
      return;
    }
    setNewPost((p) => ({ ...p, posting: true }));
    try {
      await platformApi("/posts", { method: "POST", body: JSON.stringify({ title, body, tags }) });
      setNewPost({ open: false, title: "", body: "", tags: new Set(), posting: false });
      showToast("Question posted — showing on My Questions", "success");
      setPanel("board");
      await loadPosts();
      requestAnimationFrame(() => {
        document.querySelector(".platform-root #posts-container .post-card")?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      });
    } catch (e) {
      showToast((e as Error).message || "Post failed");
      setNewPost((p) => ({ ...p, posting: false }));
    }
  }, [newPost, loadPosts, showToast]);

  /* ── consultation ── */
  const renderConsultMessages = useCallback(
    (msgs: ConsultMessage[]): RenderMsg[] =>
      msgs.map((m) => {
        const mine = m.senderId === user?.id;
        const senderRole = mine ? role : role === "doctor" ? "patient" : "doctor";
        return {
          mine,
          text: m.body,
          time: new Date(m.sentAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          avatar: senderRole === "doctor" ? "doc" : "pat",
          avatarText: senderRole === "doctor" ? "Dr" : "Pt",
        };
      }),
    [user, role]
  );

  const startConsult = useCallback(
    async (otherUserId: string, name: string, initials: string, sub: string, postId?: string, replyId?: string) => {
      activeOtherUserId.current = otherUserId;
      try {
        const payload: Record<string, unknown> = { otherUserId };
        if (postId) payload.postId = postId;
        if (replyId) payload.replyId = replyId;
        const data = await platformApi<{ consultation?: ConsultApiRow }>(
          "/consultations/start",
          { method: "POST", body: JSON.stringify(payload) }
        );
        const row = data.consultation;
        const cid = row?.id ?? null;
        activeConsultId.current = cid;
        seenMsgIds.current = new Set(
          (row?.messages ?? []).map((m) => (m as { id?: string }).id ?? "")
        );
        seenClientIds.current = new Set();
        setOtherTyping(false);
        setConsult((c) => ({
          ...c,
          ...(row && user ? consultMetaFromApi(row, user.id, role) : { name, sub, avatar: initials }),
          name: row && user ? consultMetaFromApi(row, user.id, role).name : name,
          sub: row && user ? consultMetaFromApi(row, user.id, role).sub : sub,
          avatar: row && user ? consultMetaFromApi(row, user.id, role).avatar : initials,
          messages: renderConsultMessages(row?.messages || []),
        }));
        setConsultKey(cid);
        setConsultView("chat");
        setPanel("consult");
      } catch (e) {
        showToast((e as Error).message || "Could not start consultation");
      }
    },
    [role, user, renderConsultMessages, showToast]
  );

  const loadConsultById = useCallback(
    async (id: string) => {
      if (!user) return;
      const data = await platformApi<{ consultation?: ConsultApiRow }>("/consultations/" + id);
      const row = data.consultation;
      if (!row) return;
      const other = otherConsultParticipant(row, user.id);
      activeConsultId.current = row.id;
      activeOtherUserId.current = other?.id ?? null;
      seenMsgIds.current = new Set(
        (row.messages ?? []).map((m) => (m as { id?: string }).id ?? "").filter(Boolean)
      );
      setConsult((c) => ({
        ...c,
        ...consultMetaFromApi(row, user.id, role),
        messages: renderConsultMessages(row.messages || []),
      }));
      setConsultKey(row.id);
      setConsultView("chat");
      setPanel("consult");
    },
    [user, role, renderConsultMessages]
  );

  const openConsultChat = useCallback(
    async (id: string) => {
      try {
        await loadConsultById(id);
      } catch (e) {
        showToast((e as Error).message || "Could not open chat");
      }
    },
    [loadConsultById, showToast]
  );

  const loadConversations = useCallback(async () => {
    if (!user) return;
    try {
      const data = await platformApi<{ consultations?: ApptRow[] }>("/consultations");
      setConversations(data.consultations || []);
    } catch {
      /* keep the current list */
    }
  }, [user]);

  const ensureConsultLoaded = useCallback(async () => {
    if (!user) return;
    if (activeConsultId.current) {
      try {
        await loadConsultById(activeConsultId.current);
      } catch {
        /* keep current thread */
      }
      return;
    }
    try {
      const data = await platformApi<{
        consultations?: Array<{ id: string; status: ConsultStatus; requestedById?: string | null }>;
      }>("/consultations");
      const rows = data.consultations ?? [];
      const pick =
        (role === "doctor"
          ? rows.find((c) => c.status === "REQUESTED" && c.requestedById !== user.id)
          : undefined) ||
        rows.find((c) => c.status === "ACTIVE" || c.status === "REQUESTED");
      if (pick) await loadConsultById(pick.id);
    } catch {
      /* empty consult view */
    }
  }, [user, role, loadConsultById]);

  const respondToConsult = useCallback(
    async (decision: "ACCEPT" | "REJECT") => {
      const cid = activeConsultId.current;
      if (!cid) return;
      try {
        const data = await platformApi<{ consultation?: ConsultApiRow }>(
          "/consultations/" + cid + "/respond",
          { method: "POST", body: JSON.stringify({ decision }) }
        );
        const row = data.consultation;
        if (row && user) {
          setConsult((c) => ({
            ...c,
            ...consultMetaFromApi(row, user.id, role),
            messages: c.messages,
          }));
        }
        showToast(
          decision === "ACCEPT" ? "Consultation approved — you can reply now" : "Consultation declined",
          decision === "ACCEPT" ? "success" : ""
        );
      } catch (e) {
        showToast((e as Error).message || "Could not update consultation");
      }
    },
    [user, role, showToast]
  );

  const closeConsult = useCallback(async () => {
    const cid = activeConsultId.current;
    if (!cid) return;
    try {
      const data = await platformApi<{ consultation?: ConsultApiRow }>(
        "/consultations/" + cid + "/close",
        { method: "POST" }
      );
      setConsult((c) => ({ ...c, consultStatus: data.consultation?.status ?? "CLOSED", status: "Closed" }));
      showToast("Consultation closed — you can now leave a rating", "success");
    } catch (e) {
      showToast((e as Error).message || "Could not close consultation");
    }
  }, [showToast]);

  const saveConsultNotes = useCallback(async (notes: string) => {
    const cid = activeConsultId.current;
    if (!cid) return;
    setSavingConsult(true);
    try {
      await platformApi("/consultations/" + cid + "/notes", {
        method: "PUT",
        body: JSON.stringify({ notes }),
      });
      setConsult((c) => ({ ...c, notes }));
      showToast("Notes saved", "success");
    } catch (e) {
      showToast((e as Error).message || "Could not save notes");
    } finally {
      setSavingConsult(false);
    }
  }, [showToast]);

  const shareReport = useCallback(async () => {
    const cid = activeConsultId.current;
    if (!cid) {
      showToast("Open a consultation first");
      return;
    }
    const session = loadReportOrganSession();
    if (!session) {
      showToast("No analyzed report found — run the Report Analyzer first");
      return;
    }
    const r = session.organReport;
    const flagged = r.organs
      .filter((o) => o.hasData && o.overallStatus !== "normal")
      .map((o) => `${o.organName} (${o.overallStatus})`);
    const lines = [
      `📋 Shared report${session.filename ? `: ${session.filename}` : ""}`,
      `${r.organsWithData} organ system(s) measured · ${r.totalMeasured} values.`,
      flagged.length ? `Flagged: ${flagged.join(", ")}` : "No out-of-range organ systems.",
    ];
    const foods = foodsSummaryText(nutritionForReport(r, null));
    if (foods) lines.push("", foods);
    const text = lines.join("\n");
    const clientId =
      typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    seenClientIds.current.add(clientId);
    const myAvatar: "doc" | "pat" = role === "doctor" ? "doc" : "pat";
    setConsult((c) => ({
      ...c,
      messages: [
        ...c.messages,
        {
          mine: true,
          text,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          avatar: myAvatar,
          avatarText: role === "doctor" ? "Dr" : "Pt",
        },
      ],
    }));
    const viaSocket = await sendConsultMessage(cid, text, clientId);
    if (viaSocket.ok && viaSocket.message?.id) {
      seenMsgIds.current.add(viaSocket.message.id);
      showToast("Report shared in chat", "success");
      return;
    }
    try {
      const resp = await platformApi<{ message?: { id?: string } }>(
        "/consultations/" + cid + "/message",
        { method: "POST", body: JSON.stringify({ body: text }) }
      );
      if (resp.message?.id) seenMsgIds.current.add(resp.message.id);
      showToast("Report shared in chat", "success");
    } catch (e) {
      showToast((e as Error).message || "Could not share report");
    }
  }, [role, showToast]);

  const submitConsultRating = useCallback(async (score: number, answers: Record<string, boolean>) => {
    const cid = activeConsultId.current;
    const otherId = activeOtherUserId.current;
    if (!cid || !otherId) return;
    setSavingConsult(true);
    try {
      if (role === "patient") {
        await platformApi("/ratings/doctor", {
          method: "POST",
          body: JSON.stringify({ consultationId: cid, doctorId: otherId, score, formAnswers: answers }),
        });
      } else {
        await platformApi("/ratings/patient", {
          method: "POST",
          body: JSON.stringify({ consultationId: cid, patientId: otherId, score, formAnswers: answers }),
        });
      }
      setRatedConsultId(cid);
      showToast("Thanks — your rating was submitted", "success");
    } catch (e) {
      showToast((e as Error).message || "Could not submit rating");
    } finally {
      setSavingConsult(false);
    }
  }, [role, showToast]);

  const onNotifClick = useCallback(
    (n: NotifRow) => {
      setNotifs((arr) => arr.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      if (!n.read) setUnread((u) => Math.max(0, u - 1));
      void platformApi("/notifications/read", { method: "POST", body: JSON.stringify({ id: n.id }) }).catch(() => {});
      if (n.link?.startsWith("consult:")) {
        const cid = n.link.slice("consult:".length);
        if (cid) void loadConsultById(cid);
        else setPanel("consult");
      }
      setNotifOpen(false);
    },
    [loadConsultById]
  );

  const handleConsultInput = useCallback((v: string) => {
    setConsultInput(v);
    const cid = activeConsultId.current;
    if (!cid) return;
    emitTyping(cid, true);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => emitTyping(cid, false), 1500);
  }, []);

  const sendConsultMsg = useCallback(async () => {
    const text = consultInput.trim();
    const cid = activeConsultId.current;
    if (!text || !cid) return;
    setConsultInput("");
    const clientId =
      typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    seenClientIds.current.add(clientId);
    const myAvatar: "doc" | "pat" = role === "doctor" ? "doc" : "pat";
    setConsult((c) => ({
      ...c,
      messages: [
        ...c.messages,
        {
          mine: true,
          text,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          avatar: myAvatar,
          avatarText: role === "doctor" ? "Dr" : "Pt",
        },
      ],
    }));
    emitTyping(cid, false);
    // Socket-first; fall back to REST if the socket isn't connected.
    const viaSocket = await sendConsultMessage(cid, text, clientId);
    if (viaSocket.ok && viaSocket.message?.id) {
      seenMsgIds.current.add(viaSocket.message.id);
      return;
    }
    try {
      const r = await platformApi<{ message?: { id?: string } }>(
        "/consultations/" + cid + "/message",
        { method: "POST", body: JSON.stringify({ body: text }) }
      );
      if (r.message?.id) seenMsgIds.current.add(r.message.id);
    } catch (e) {
      showToast((e as Error).message || "Send failed");
    }
  }, [consultInput, role, showToast]);

  // Live consultation: socket subscribe + polling fallback while the panel is open.
  useEffect(() => {
    if (panel !== "consult" || !consultKey || !user) return;
    if (role === "patient" && consultView !== "chat") return;
    const cid = consultKey;
    let cancelled = false;

    void joinConsult(cid);
    setOtherOnline(isSocketConnected());

    const offMsg = onMessage((m: LiveMessage) => {
      if (m.consultationId !== cid) return;
      if (m.id && seenMsgIds.current.has(m.id)) return;
      if (m.clientId && seenClientIds.current.has(m.clientId)) {
        if (m.id) seenMsgIds.current.add(m.id);
        return;
      }
      if (m.id) seenMsgIds.current.add(m.id);
      setConsult((c) => ({
        ...c,
        messages: [...c.messages, ...renderConsultMessages([{ id: m.id, senderId: m.senderId, body: m.body, sentAt: m.sentAt }])],
      }));
    });
    const offTyping = onTyping((p) => {
      if (p.userId !== user.id) setOtherTyping(p.typing);
    });
    const offPresence = onPresence((p) => {
      if (p.userId !== user.id) setOtherOnline(p.online);
    });

    const poll = async () => {
      try {
        const data = await platformApi<{
          consultation?: ConsultApiRow & { messages?: Array<ConsultMessage & { id?: string }> };
        }>("/consultations/" + cid);
        const row = data.consultation;
        const msgs = row?.messages ?? [];
        const fresh = msgs.filter((m) => m.id && !seenMsgIds.current.has(m.id));
        if (fresh.length && !cancelled) {
          fresh.forEach((m) => m.id && seenMsgIds.current.add(m.id));
          setConsult((c) => ({ ...c, messages: [...c.messages, ...renderConsultMessages(fresh)] }));
        }
        if (row && user && !cancelled) {
          setConsult((c) => ({
            ...c,
            ...consultMetaFromApi(row, user.id, role),
            messages: c.messages,
          }));
        }
      } catch {
        /* offline — socket will catch up */
      }
    };
    consultPollRef.current = setInterval(poll, 4000);

    return () => {
      cancelled = true;
      offMsg();
      offTyping();
      offPresence();
      if (consultPollRef.current) clearInterval(consultPollRef.current);
      leaveConsult(cid);
      setOtherTyping(false);
    };
  }, [panel, user, consultKey, renderConsultMessages, role, consultView]);

  useEffect(() => {
    if (panel === "consult" && user && (role === "doctor" || consultView === "chat")) {
      void ensureConsultLoaded();
      void loadConversations();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, user?.id, role, consultView]);

  /* ── tips ── */
  const openTipModal = useCallback((doctorName?: string) => {
    setTipModal((t) => ({ ...t, open: true, doctorName: doctorName || t.doctorName }));
  }, []);

  const sendTip = useCallback(async () => {
    const amount = tipModal.custom ? parseInt(tipModal.custom, 10) : tipModal.amount;
    if (!amount || amount < 1) {
      showToast("Select tip amount");
      return;
    }
    if (!activeOtherUserId.current) {
      showToast("Open a doctor consultation first", "gold");
      setTipModal((t) => ({ ...t, open: false }));
      return;
    }
    const receiverId = activeOtherUserId.current;
    try {
      const order = await platformApi<{
        simulated: boolean; tipId: string; orderId: string | null; keyId: string; amount: number; currency: string;
      }>("/tips/order", { method: "POST", body: JSON.stringify({ receiverId, amount, note: "Patient tip" }) });

      // Simulated mode (no Razorpay keys) — recorded as paid.
      if (order.simulated || !order.orderId || !order.keyId) {
        setTipModal((t) => ({ ...t, open: false }));
        showToast(`₹${amount} sent${order.simulated ? " (demo)" : ""}`, "gold");
        void loadEarnings?.();
        return;
      }

      // Real Razorpay Checkout.
      const Razorpay = await loadRazorpay();
      if (!Razorpay) {
        showToast("Could not load the payment gateway");
        return;
      }
      setTipModal((t) => ({ ...t, open: false }));
      const rzp = new Razorpay({
        key: order.keyId,
        amount: order.amount * 100,
        currency: order.currency,
        name: "Dr. Jungle · Tip",
        description: "Thank-you tip",
        order_id: order.orderId,
        theme: { color: "#6b7f67" },
        handler: async (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            await platformApi("/tips/verify", {
              method: "POST",
              body: JSON.stringify({ tipId: order.tipId, ...resp })
            });
            showToast(`₹${amount} sent — thank you!`, "gold");
            void loadEarnings?.();
          } catch (e) {
            showToast((e as Error).message || "Payment verification failed");
          }
        }
      });
      rzp.open();
    } catch (e) {
      showToast((e as Error).message || "Tip failed");
    }
  }, [tipModal, showToast, loadEarnings, theme]);

  /* ── profile save (patient) ── */
  const saveProfile = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setSavingProfile(true);
      try {
        const data = await platformApi<{ user?: { name: string; role?: string }; message?: string }>("/profile", {
          method: "PUT",
          body: JSON.stringify({
            name: profile.name,
            age: profile.age ?? undefined,
            bloodGroup: profile.bloodGroup,
            city: profile.city,
            languages: profile.languages,
            medications: profile.medications,
            conditions: Array.isArray(profile.conditions) ? profile.conditions.join(", ") : profile.conditions,
            allergies: Array.isArray(profile.allergies) ? profile.allergies.join(", ") : profile.allergies,
            gender: profile.gender,
            dob: profile.dob,
            phone: profile.phone,
            maritalStatus: profile.maritalStatus,
            occupation: profile.occupation,
            heightCm: profile.heightCm ?? undefined,
            weightKg: profile.weightKg ?? undefined,
            sleepHours: profile.sleepHours,
            energyLevel: profile.energyLevel,
            diet: profile.diet,
            exercise: profile.exercise,
            waterIntake: profile.waterIntake,
            smoking: profile.smoking,
            alcohol: profile.alcohol,
            goals: profile.goals,
            notes: profile.notes,
            about: profile.about,
            specialty: profile.specialty,
            regNo: profile.regNo,
            hospital: profile.hospital,
            experience: profile.experience,
            bio: profile.bio,
            fee: profile.fee,
          }),
        });
        if (data.user) setUser(mapUser(data.user as { id: string; name: string; role?: string }));
        showToast(data.message || "Profile updated", "success");
        await loadProfile();
      } catch (err) {
        showToast((err as Error).message || "Save failed");
      } finally {
        setSavingProfile(false);
      }
    },
    [profile, loadProfile, showToast]
  );

  const meta = PANEL_META[panel];
  const isPatientProfile = panel === "profile" && role === "patient";
  const title = isPatientProfile
    ? "Patient Profile"
    : panel === "doctors" || panel === "billing" || (panel === "consult" && role === "patient" && consultView === "hub")
      ? ""
      : panel === "consult" && role === "patient" && consultView === "chat"
        ? "Online Consultation"
        : meta.t || panel;
  const sub = isPatientProfile
    ? "View and manage your health profile"
    : panel === "doctors" || panel === "billing" || (panel === "consult" && role === "patient" && consultView === "hub")
      ? ""
      : panel === "consult" && role === "patient" && consultView === "chat"
        ? "Secure encrypted messaging"
        : meta.s;

  if (!user) {
    return (
      <div className="platform-root" data-theme={theme} data-wellness="soft">
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <p className="muted">Loading platform…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="platform-root" data-theme={theme} data-wellness="soft">
      <div className="app-shell">
        <Sidebar
          user={user}
          role={role}
          panel={panel}
          boardCount={boardCount}
          onNav={goPanel}
          onLogout={onLogout}
          onOpenHub={onOpenHub}
          onComingSoon={(label) => showToast(`${label} is coming soon.`, "gold")}
        />

        <main className="app-main">
          <Topbar
            title={title}
            sub={sub}
            section={PANEL_ART[panel]}
            role={role}
            accountRole={accountRole}
            onSwitchRole={onSwitchRole}
            onOpenHub={onOpenHub}
            unread={unread}
            notifs={notifs}
            notifOpen={notifOpen}
            onToggleNotif={() => setNotifOpen((o) => !o)}
            onReadAll={markAllNotifsRead}
            onNotifClick={onNotifClick}
            showSaveProfile={panel === "profile" && role === "patient"}
            savingProfile={savingProfile}
            onSaveProfile={() => {
              const fake = { preventDefault() {} } as React.FormEvent;
              void saveProfile(fake);
            }}
          />

          <div className="app-content">
            <DashboardPanel active={panel === "dashboard"} role={role} onNav={goPanel} stats={dashStats} posts={posts} tips={tips} />

            <ProfilePanel
              active={panel === "profile"}
              role={role}
              profile={profile}
              stats={profileStats}
              user={user}
              saving={savingProfile}
              onChange={setProfile}
              onSave={saveProfile}
              onToast={showToast}
            />

            <BoardPanel
              active={panel === "board"}
              role={role}
              posts={posts}
              error={postsError}
              openPosts={openPosts}
              replyInputs={replyInputs}
              commentInputs={commentInputs}
              onReplyInput={(id, v) => setReplyInputs((p) => ({ ...p, [id]: v }))}
              onCommentInput={(id, v) => setCommentInputs((p) => ({ ...p, [id]: v }))}
              onToggle={toggleReplies}
              onLike={likePost}
              onSubmitReply={submitReply}
              onSubmitComment={submitComment}
              onOpenTip={openTipModal}
              onConsultFromReply={(postId, r) =>
                startConsult(r.doctorId, r.doctor || "Doctor", r.initials || "DR", r.specialty || "Physician", postId, r.id)
              }
              onNewPost={() => setNewPost((p) => ({ ...p, open: true }))}
            />

            <SoftCareTeam
              active={panel === "doctors"}
              role={role}
              doctors={doctors}
              patients={patients}
              error={listError}
              onMessage={(id, name, initials, subText) => {
                if (role === "doctor") {
                  void startConsult(id, name, initials, subText);
                  return;
                }
                void (async () => {
                  try {
                    const data = await platformApi<{ consultation?: { id: string } }>("/consultations/book", {
                      method: "POST",
                      body: JSON.stringify({ doctorId: id }),
                    });
                    if (data.consultation?.id) await openConsultChat(data.consultation.id);
                  } catch (e) {
                    showToast((e as Error).message || "Could not open message");
                  }
                })();
              }}
              onBook={(id) => {
                setBookDoctorId(id);
                setApptMode("book");
                setConsultView("hub");
                setPanel("consult");
              }}
            />

            {role === "patient" && (
              <SoftAppointments
                active={panel === "consult" && consultView === "hub"}
                userId={user.id}
                doctors={doctors}
                mode={apptMode}
                bookDoctorId={bookDoctorId}
                onMode={setApptMode}
                onJoin={(id) => void openConsultChat(id)}
                onToast={showToast}
                onLoadDoctors={() => loadDoctorsOrPatients("patient")}
              />
            )}

            <ConsultPanel
              active={panel === "consult" && (role === "doctor" || consultView === "chat")}
              consult={consult}
              conversations={conversations}
              onSelectConsult={(id) => void openConsultChat(id)}
              onBackToHub={() => setConsultView("hub")}
              chatRef={chatBoxRef}
              input={consultInput}
              onInput={handleConsultInput}
              onSend={sendConsultMsg}
              onOpenTip={() => openTipModal()}
              role={role}
              userId={user?.id}
              otherOnline={otherOnline}
              otherTyping={otherTyping}
              onApprove={() => respondToConsult("ACCEPT")}
              onReject={() => respondToConsult("REJECT")}
              onClose={closeConsult}
              onSaveNotes={saveConsultNotes}
              onShareReport={shareReport}
              onSubmitRating={submitConsultRating}
              alreadyRated={ratedConsultId === consult.id}
              busy={savingConsult}
            />

            {role === "patient" && (
              <>
                <SoftBilling active={panel === "billing"} onToast={showToast} />
                <SoftMessages
                  active={panel === "messages"}
                  userId={user.id}
                  role={role}
                  boardActive={false}
                  posts={posts}
                  postsError={postsError}
                  boardCount={boardCount}
                  onOpenChat={(id) => void openConsultChat(id)}
                  onShowBoard={() => loadPosts()}
                  boardSlot={
                    <BoardPanel
                      active={panel === "messages"}
                      role={role}
                      posts={posts}
                      error={postsError}
                      openPosts={openPosts}
                      replyInputs={replyInputs}
                      commentInputs={commentInputs}
                      onReplyInput={(id, v) => setReplyInputs((p) => ({ ...p, [id]: v }))}
                      onCommentInput={(id, v) => setCommentInputs((p) => ({ ...p, [id]: v }))}
                      onToggle={toggleReplies}
                      onLike={likePost}
                      onSubmitReply={submitReply}
                      onSubmitComment={submitComment}
                      onOpenTip={openTipModal}
                      onConsultFromReply={(postId, r) =>
                        startConsult(
                          r.doctorId,
                          r.doctor || "Doctor",
                          r.initials || "DR",
                          r.specialty || "Physician",
                          postId,
                          r.id
                        )
                      }
                      onNewPost={() => setNewPost((p) => ({ ...p, open: true }))}
                    />
                  }
                />
                <SoftReminders active={panel === "reminders"} onToast={showToast} />
              </>
            )}

            <EarningsPanel active={panel === "earnings"} tips={tips} error={tipsError} agg={earnings} />

            <SettingsPanel active={panel === "settings"} onToast={showToast} />
          </div>
        </main>
      </div>

      <TourLauncher
        def={panel === "doctors" ? DOCTORS_TOUR : panel === "consult" ? CHATS_TOUR : PLATFORM_TOUR}
        onNavigate={(k) => goPanel(k as PanelName)}
        label="Take a tour"
        auto
      />

      <TipModal
        state={tipModal}
        onClose={() => setTipModal((t) => ({ ...t, open: false }))}
        onSelect={(amount, custom) => setTipModal((t) => ({ ...t, amount, custom }))}
        onSend={sendTip}
      />

      <NewPostModal
        state={newPost}
        onClose={() => setNewPost((p) => ({ ...p, open: false }))}
        onChange={(patch) => setNewPost((p) => ({ ...p, ...patch }))}
        onToggleTag={(tag) =>
          setNewPost((p) => {
            const tags = new Set(p.tags);
            if (tags.has(tag)) tags.delete(tag);
            else tags.add(tag);
            return { ...p, tags };
          })
        }
        onSubmit={submitPost}
      />

      <Toast toast={toast} />
    </div>
  );
}

/* ════════════════════════════ SIDEBAR ════════════════════════════ */
function Sidebar({
  user,
  role,
  panel,
  boardCount,
  onNav,
  onLogout,
  onOpenHub,
  onComingSoon,
}: {
  user: PlatformUser;
  role: Role;
  panel: PanelName;
  boardCount: number;
  onNav: (p: PanelName) => void;
  onLogout: () => void;
  onOpenHub: () => void;
  onComingSoon: (label: string) => void;
}) {
  const isDoctor = role === "doctor";
  const navBtn = (name: PanelName, _icon: string, label: string, badge?: number, extra?: CSSProperties) => (
    <button className={`sni${panel === name ? " on" : ""}`} onClick={() => onNav(name)} style={extra} data-tour={`nav-${name}`}>
      <span className="sni-icon"><SectionArt section={PANEL_ART[name]} size={20} /></span>
      {label}
      {badge != null && <span className="sni-badge">{badge}</span>}
    </button>
  );
  /** Nav item with no page of its own yet — announces itself rather than dead-ending. */
  const softBtn = (icon: string, label: string) => (
    <button className="sni" onClick={() => onComingSoon(label)}>
      <span className="sni-icon">{icon}</span>
      {label}
    </button>
  );
  const boardBtn = (
    <button className={`sni${panel === "board" ? " on" : ""}`} onClick={() => onNav("board")} data-tour="nav-board">
      <span className="sni-icon"><SectionArt section="board" size={20} /></span>
      <span>{isDoctor ? "Disease Board" : "Messages"}</span>
      <span className="sni-badge">{boardCount}</span>
    </button>
  );
  return (
    <aside className="app-sidebar">
      <div className="sidebar-header">
        <div className="sw-brand">
          <div className="sw-lotus" aria-hidden>
            ❦
          </div>
          <div className="sw-brand-text">
            <strong>SOFT WELLNESS</strong>
            <span>Wellness. Nurtured Softly.</span>
          </div>
        </div>
        <div className="sidebar-user">
          <div className="user-avatar">{user.initials}</div>
          <div>
            <div className="user-name">{user.name}</div>
            <div className="user-role">
              <span className={`role-badge ${isDoctor ? "rb-doctor" : "rb-patient"}`}>
                {isDoctor ? "🩺 Doctor" : "👤 Patient"}
              </span>
            </div>
          </div>
        </div>
      </div>
      <nav className="sidebar-nav">
        {isDoctor ? (
          <>
            <div className="nav-sec-lbl">Main</div>
            {navBtn("dashboard", "📊", "Dashboard")}
            {navBtn("profile", "👤", "My Profile")}
            {boardBtn}
            {navBtn("doctors", "🩺", "My Patients")}
            {navBtn("consult", "💬", "Consultations")}
            <div className="nav-sec-lbl" style={{ marginTop: 6 }}>
              Account
            </div>
            {navBtn("earnings", "💰", "Earnings")}
            {navBtn("settings", "⚙️", "Settings")}
          </>
        ) : (
          <>
            {navBtn("profile", "👤", "Patient Profile")}
            {navBtn("dashboard", "📊", "Dashboard")}
            {navBtn("consult", "💬", "Appointments")}
            <button className="sni" onClick={onOpenHub}>
              <span className="sni-icon">🧬</span>Health Records
            </button>
            {navBtn("doctors", "🩺", "Care Team")}
            {softBtn("🌱", "Programs")}
            {navBtn("billing", "💳", "Billing")}
            {navBtn("messages", "💬", "Messages", boardCount)}
            {navBtn("reminders", "🔔", "Reminders")}
            {navBtn("settings", "⚙️", "Settings")}
          </>
        )}
        <button className="sni" onClick={onLogout}>
          <span className="sni-icon">🚪</span>Log out
        </button>
      </nav>
      {!isDoctor ? (
        <div className="sw-tip-card">
          <div className="sw-tip-art" />
          <p>Take care, inside and out.</p>
        </div>
      ) : null}
      <div className="sidebar-footer">
        <div
          className="verified-badge"
          style={isDoctor ? undefined : { background: "var(--violet-l)" }}
        >
          <span className="vb-dot" style={isDoctor ? undefined : { background: "var(--violet)" }} />
          <span>{isDoctor ? "Verified Doctor" : "Active patient"}</span>
        </div>
        {!isDoctor ? <div className="sw-copy">© Soft Wellness {new Date().getFullYear()}</div> : null}
      </div>
    </aside>
  );
}

/* ════════════════════════════ TOPBAR ════════════════════════════ */
function Topbar({
  title,
  sub,
  section,
  role,
  accountRole,
  onSwitchRole,
  onOpenHub,
  unread,
  notifs,
  notifOpen,
  onToggleNotif,
  onReadAll,
  onNotifClick,
  showSaveProfile,
  savingProfile,
  onSaveProfile,
}: {
  title: string;
  sub: string;
  section: SectionKey;
  role: Role;
  accountRole: Role | null;
  onSwitchRole: (r: Role) => void;
  onOpenHub: () => void;
  unread: number;
  notifs: NotifRow[];
  notifOpen: boolean;
  onToggleNotif: () => void;
  onReadAll: () => void;
  onNotifClick: (n: NotifRow) => void;
  showSaveProfile?: boolean;
  savingProfile?: boolean;
  onSaveProfile?: () => void;
}) {
  const trsBtn = (r: Role, label: string) => {
    const on = r === role;
    const locked = Boolean(accountRole && accountRole !== r);
    return (
      <button
        type="button"
        className={`trs-btn${on ? " on" : ""}${r === "patient" ? " pat-on" : ""}${locked ? " locked-off" : ""}`}
        onClick={() => onSwitchRole(r)}
      >
        {label}
      </button>
    );
  };
  return (
    <header className="app-topbar">
      {title ? (
        <div className="page-title-area" style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <SectionArt section={section} size={40} bob />
          <div>
            <h2>{title}</h2>
            <p>{sub}</p>
          </div>
        </div>
      ) : (
        <div className="page-title-area" aria-hidden />
      )}
      <div className="topbar-actions">
        {showSaveProfile ? (
          <button type="button" className="sw-save-btn" disabled={savingProfile} onClick={onSaveProfile}>
            {savingProfile ? "Saving…" : "💾 Save health profile"}
          </button>
        ) : null}
        <button type="button" className="topbar-hub-btn" onClick={onOpenHub} title="Disease Hub & MCP tools">
          🧬 Medical Hub
        </button>
        <div className="topbar-role-switch" role="group" aria-label="Doctor or Patient view">
          {trsBtn("doctor", "🩺 Doctor")}
          {trsBtn("patient", "👤 Patient")}
        </div>
        <div style={{ position: "relative" }}>
          <button type="button" className="notif-btn" title="Notifications" onClick={onToggleNotif}>
            🔔
            {unread > 0 && (
              <span
                style={{
                  position: "absolute", top: -4, right: -4, minWidth: 16, height: 16, padding: "0 4px",
                  borderRadius: 999, background: "var(--rose)", color: "#fff", fontSize: 9.5,
                  fontWeight: 700, display: "grid", placeItems: "center", lineHeight: 1
                }}
              >
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
          {notifOpen && (
            <div
              style={{
                position: "absolute", top: "calc(100% + 8px)", right: 0, width: 320, maxHeight: 380,
                overflowY: "auto", background: "var(--card-bg)", border: "1px solid var(--paper2)",
                borderRadius: "var(--r2)", boxShadow: "var(--shadow-lg)", zIndex: 50
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", borderBottom: "1px solid var(--paper2)" }}>
                <strong style={{ fontSize: 13, color: "var(--ink)" }}>Notifications</strong>
                {unread > 0 && (
                  <button type="button" onClick={onReadAll} style={{ border: "none", background: "none", color: "var(--teal)", fontSize: 11.5, cursor: "pointer", fontFamily: "inherit" }}>
                    Mark all read
                  </button>
                )}
              </div>
              {notifs.length === 0 ? (
                <div style={{ padding: "20px 14px", textAlign: "center", color: "var(--ink3)", fontSize: 12 }}>No notifications yet</div>
              ) : (
                notifs.map((n) => (
                  <button
                    key={n.id} type="button" onClick={() => onNotifClick(n)}
                    style={{
                      display: "block", width: "100%", textAlign: "left", border: "none", cursor: "pointer",
                      padding: "10px 14px", borderBottom: "1px solid var(--paper2)", fontFamily: "inherit",
                      background: n.read ? "transparent" : "var(--teal-l)"
                    }}
                  >
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink)" }}>{n.title}</div>
                    {n.body && <div style={{ fontSize: 11.5, color: "var(--ink3)", marginTop: 2 }}>{n.body}</div>}
                    <div style={{ fontSize: 10, color: "var(--ink3)", marginTop: 3 }}>{new Date(n.createdAt).toLocaleString()}</div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

/* ════════════════════════════ DASHBOARD ════════════════════════════ */
function StatCard({ icon, bg, val, lbl, chg, chgColor }: { icon: string; bg: string; val: string; lbl: string; chg?: string; chgColor?: string }) {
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

function DashboardPanel({ active, role, onNav, stats, posts, tips }: { active: boolean; role: Role; onNav: (p: PanelName) => void; stats: DashStats | null; posts: BoardPost[]; tips: ReceivedTip[] }) {
  const v = (n?: number | null) => (stats && n != null ? String(n) : "—");
  const tagIcon = (t?: string) => {
    const s = (t || "").toLowerCase();
    if (s.includes("liver")) return "🍃";
    if (s.includes("heart")) return "❤️";
    if (s.includes("diabet") || s.includes("blood")) return "🩸";
    if (s.includes("kidney")) return "💧";
    return "🩺";
  };
  const pendingQ = posts.filter((p) => (p.doctorReplies?.length || 0) === 0).slice(0, 4);
  const repliedPosts = posts.filter((p) => (p.doctorReplies?.length || 0) > 0).slice(0, 4);
  return (
    <div className={`panel${active ? " active" : ""}`}>
      {role === "doctor" ? (
        <div>
          <div className="grid4" style={{ marginBottom: 20 }}>
            <StatCard icon="🏥" bg="var(--teal-l)" val={v(stats?.consultations)} lbl="Total consultations" chg={`${stats?.activeConsultations ?? 0} active`} chgColor="var(--green)" />
            <StatCard icon="💬" bg="var(--violet-l)" val={v(stats?.replies)} lbl="Board replies given" chgColor="var(--green)" />
            <StatCard icon="💰" bg="var(--gold-l)" val={stats ? rupee(stats.tipsReceivedTotal) : "—"} lbl="Total tips received" chg={`${stats?.tipsReceivedCount ?? 0} tips`} chgColor="var(--green)" />
            <StatCard icon="⭐" bg="var(--rose-l)" val={stats?.rating != null ? String(stats.rating) : "—"} lbl="Patient rating" chg={`Based on ${stats?.ratingCount ?? 0} reviews`} chgColor="var(--ink3)" />
          </div>
          <div className="grid2">
            <div className="card card-pad">
              <div className="section-title">Pending board questions</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {pendingQ.length === 0 && (
                  <div style={{ fontSize: 12, color: "var(--ink3)", padding: "6px 0" }}>No open questions right now.</div>
                )}
                {pendingQ.map((p) => (
                  <div
                    key={p.id}
                    style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 10, background: "var(--paper)", borderRadius: "var(--r2)", cursor: "pointer" }}
                    onClick={() => onNav("board")}
                  >
                    <div style={{ fontSize: 20 }}>{tagIcon(p.tags?.[0])}</div>
                    <div>
                      <div style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--ink)", lineHeight: 1.3 }}>{p.title}</div>
                      <div style={{ fontSize: 11, color: "var(--ink3)", marginTop: 3 }}>
                        {p.author} · {p.time}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="card card-pad">
              <div className="section-title">Recent tips received</div>
              <div>
                {tips.length === 0 && (
                  <div style={{ fontSize: 12, color: "var(--ink3)", padding: "6px 0" }}>No tips received yet.</div>
                )}
                {tips.slice(0, 5).map((t, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid var(--paper2)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--violet-l)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, color: "var(--violet-d)" }}>
                        {authorInitials(t.patient)}
                      </div>
                      <div>
                        <div style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--ink)" }}>{t.patient}</div>
                        <div style={{ fontSize: "10.5px", color: "var(--ink3)" }}>{t.type}</div>
                      </div>
                    </div>
                    <span style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 16, fontWeight: 600, color: "var(--gold-d)" }}>{t.amount}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div>
          <div className="grid3" style={{ marginBottom: 20 }}>
            <StatCard icon="📋" bg="var(--teal-l)" val={v(stats?.posts)} lbl="My disease posts" chgColor="var(--sky)" />
            <StatCard icon="💬" bg="var(--violet-l)" val={v(stats?.activeConsultations)} lbl="Active consultations" chgColor="var(--green)" />
            <StatCard icon="💸" bg="var(--gold-l)" val={stats ? rupee(stats.tipsGivenTotal) : "—"} lbl="Tips given" chg={`${stats?.tipsGivenCount ?? 0} doctors thanked`} chgColor="var(--ink3)" />
          </div>
          <div className="grid2">
            <div className="card card-pad">
              <div className="section-title">Recent replies on the board</div>
              {repliedPosts.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--ink3)", padding: "6px 0" }}>No doctor replies yet — post a question on the board.</div>
              ) : (
                repliedPosts.map((p) => {
                  const r = p.doctorReplies[p.doctorReplies.length - 1];
                  return (
                    <div
                      key={p.id}
                      style={{ display: "flex", gap: 10, padding: 10, background: "var(--teal-l)", borderRadius: "var(--r2)", marginBottom: 8, cursor: "pointer" }}
                      onClick={() => onNav("board")}
                    >
                      <div style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--teal)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, color: "#fff", flexShrink: 0 }}>{r?.initials || "DR"}</div>
                      <div>
                        <div style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--teal-d)" }}>{r?.doctor || "A doctor"} replied to “{p.title}”</div>
                        <div style={{ fontSize: "11.5px", color: "var(--teal-d)", marginTop: 3, opacity: 0.8 }}>{(r?.text || "").slice(0, 90)}{(r?.text?.length || 0) > 90 ? "…" : ""}</div>
                        <div style={{ fontSize: 11, color: "var(--teal-d)", opacity: 0.6, marginTop: 4 }}>{r?.time}</div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <div className="card card-pad">
              <div className="section-title">My active consultations</div>
              {(stats?.activeConsultations ?? 0) > 0 ? (
                <div
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: 10, background: "var(--paper)", borderRadius: "var(--r2)", cursor: "pointer", border: "1px solid var(--paper2)" }}
                  onClick={() => onNav("consult")}
                >
                  <div className="reply-avatar avatar-doc">🧑‍⚕️</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>{stats?.activeConsultations} active consultation{(stats?.activeConsultations ?? 0) > 1 ? "s" : ""}</div>
                    <div style={{ fontSize: 11, color: "var(--teal)" }}>● Tap to open secure chat</div>
                  </div>
                  <div style={{ fontSize: "11.5px", color: "var(--ink3)" }}>Open →</div>
                </div>
              ) : (
                <div style={{ fontSize: 12, color: "var(--ink3)", padding: "6px 0" }}>No active consultations. Start one from the Doctors tab.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════ PROFILE ════════════════════════════ */
function ProfilePanel({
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
  const set = (patch: Partial<ProfileData>) => onChange({ ...profile, ...patch });
  const [editing, setEditing] = useState(false);
  const [verifs, setVerifs] = useState<Array<{ id: string; provider: string; status: string; createdAt: string; documentUri?: string | null }>>([]);
  const [credLoaded, setCredLoaded] = useState(false);
  const [digiConfigured, setDigiConfigured] = useState(true);
  const [simulating, setSimulating] = useState(false);

  const loadCreds = useCallback(async () => {
    try {
      const d = await platformApi<{ verifications?: Array<{ id: string; provider: string; status: string; createdAt: string; documentUri?: string | null }>; configured?: boolean }>("/doctors/verification-status");
      setVerifs(d.verifications ?? []);
      setDigiConfigured(d.configured ?? false);
    } catch {
      /* ignore */
    } finally {
      setCredLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (role !== "doctor" || !active || credLoaded) return;
    void loadCreds();
  }, [role, active, credLoaded, loadCreds]);

  const simulateVerification = useCallback(async () => {
    setSimulating(true);
    try {
      await platformApi("/doctors/verification/simulate", { method: "POST" });
      onToast("Demo verification added — marked Verified", "success");
      await loadCreds();
    } catch (e) {
      onToast((e as Error).message || "Could not simulate verification", "");
    } finally {
      setSimulating(false);
    }
  }, [loadCreds, onToast]);

  const startDigilocker = useCallback(async () => {
    try {
      const d = await platformApi<{ authUrl?: string }>("/doctors/digilocker/start");
      if (d.authUrl) {
        window.open(d.authUrl, "_blank", "noopener,noreferrer");
        onToast("Complete DigiLocker verification in the new tab, then refresh", "");
      } else {
        onToast("DigiLocker is not configured on this server", "");
      }
    } catch (e) {
      onToast((e as Error).message || "Could not start DigiLocker", "");
    }
  }, [onToast]);
  const initials = user.initials || authorInitials(profile.name || user.name);
  return (
    <div className={`panel${active ? " active" : ""}`}>
      {role === "doctor" ? (
        <div>
          <div className="profile-hero">
            <div className="profile-hero-inner">
              <div className="profile-avatar-lg">{initials}</div>
              <div className="profile-hero-info">
                <div className="profile-hero-name">{user.name}</div>
                <div className="profile-hero-spec">
                  {(profile.specialty || "General Physician")}
                  {profile.hospital ? ` · ${profile.hospital}` : ""}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <span className="badge badge-verified">✓ Degree verified</span>
                  <span className="badge badge-online">● Online</span>
                </div>
                <div className="profile-hero-stats">
                  <div className="phs"><div className="phs-val">{stats.consultations ?? "—"}</div><div className="phs-lbl">Consultations</div></div>
                  <div className="phs"><div className="phs-val">{profile.experience ?? "—"}</div><div className="phs-lbl">Yrs exp.</div></div>
                  <div className="phs"><div className="phs-val">{profile.fee != null ? `₹${profile.fee}` : "—"}</div><div className="phs-lbl">Fee</div></div>
                </div>
              </div>
              <div className="profile-actions" style={{ display: "flex", gap: 8 }}>
                {editing ? (
                  <>
                    <button className="btn-outline-white" onClick={(e) => { onSave(e as unknown as React.FormEvent); setEditing(false); }} disabled={saving}>
                      {saving ? "Saving…" : "Save"}
                    </button>
                    <button className="btn-outline-white" onClick={() => setEditing(false)}>Cancel</button>
                  </>
                ) : (
                  <button className="btn-outline-white" onClick={() => setEditing(true)}>Edit profile</button>
                )}
              </div>
            </div>
          </div>
          <div className="grid2">
            <div className="card card-pad">
              <div className="section-title">Professional details</div>
              {editing ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <label style={{ fontSize: 11, color: "var(--ink3)" }}>Specialisation
                    <input className="np-input" value={profile.specialty ?? ""} onChange={(e) => set({ specialty: e.target.value })} />
                  </label>
                  <label style={{ fontSize: 11, color: "var(--ink3)" }}>Hospital
                    <input className="np-input" value={profile.hospital ?? ""} onChange={(e) => set({ hospital: e.target.value })} />
                  </label>
                  <label style={{ fontSize: 11, color: "var(--ink3)" }}>Experience (years)
                    <input className="np-input" type="number" min={0} value={profile.experience ?? ""} onChange={(e) => set({ experience: e.target.value ? parseInt(e.target.value, 10) : undefined })} />
                  </label>
                  <label style={{ fontSize: 11, color: "var(--ink3)" }}>Consultation fee (₹)
                    <input className="np-input" type="number" min={0} value={profile.fee ?? ""} onChange={(e) => set({ fee: e.target.value ? parseInt(e.target.value, 10) : undefined })} />
                  </label>
                  <label style={{ fontSize: 11, color: "var(--ink3)" }}>Languages
                    <input className="np-input" value={profile.languages ?? ""} onChange={(e) => set({ languages: e.target.value })} />
                  </label>
                  <label style={{ fontSize: 11, color: "var(--ink3)" }}>Bio
                    <textarea className="np-textarea" rows={2} value={profile.bio ?? ""} onChange={(e) => set({ bio: e.target.value })} />
                  </label>
                </div>
              ) : (
                <>
                  <div className="info-row"><span className="info-lbl">Specialisation</span><span className="info-val">{profile.specialty || "—"}</span></div>
                  <div className="info-row"><span className="info-lbl">Registration no.</span><span className="info-val">{profile.regNo || "—"}</span></div>
                  <div className="info-row"><span className="info-lbl">Experience</span><span className="info-val">{profile.experience != null ? `${profile.experience} years` : "—"}</span></div>
                  <div className="info-row"><span className="info-lbl">Hospital</span><span className="info-val">{profile.hospital || "—"}</span></div>
                  <div className="info-row"><span className="info-lbl">Consultation fee</span><span className="info-val">{profile.fee != null ? `₹${profile.fee} / session` : "—"}</span></div>
                  <div className="info-row"><span className="info-lbl">Languages</span><span className="info-val">{profile.languages || "—"}</span></div>
                  {profile.bio ? <div className="info-row"><span className="info-lbl">Bio</span><span className="info-val">{profile.bio}</span></div> : null}
                </>
              )}
            </div>
            <div className="card card-pad">
              <div className="section-title">Verified credentials</div>
              {!credLoaded ? (
                <div style={{ fontSize: 12, color: "var(--ink3)", padding: "6px 0" }}>Loading…</div>
              ) : verifs.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--ink3)", padding: "6px 0", lineHeight: 1.6 }}>
                  No credentials verified yet. Verify your medical degree securely via DigiLocker below.
                </div>
              ) : (
                verifs.map((c) => (
                  <div className="degree-card" key={c.id} style={{ marginBottom: 10 }}>
                    <div className="degree-icon">{c.status === "VERIFIED" ? "📜" : "⏳"}</div>
                    <div className="degree-info">
                      <div className="degree-name">{c.provider === "digilocker" ? "DigiLocker degree" : c.provider}</div>
                      <div className="degree-meta">
                        {new Date(c.createdAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })} · {c.status}
                      </div>
                    </div>
                    <span className={`badge ${c.status === "VERIFIED" ? "badge-verified" : "badge-new"}`}>
                      {c.status === "VERIFIED" ? "✓ Verified" : c.status}
                    </span>
                  </div>
                ))
              )}
              <div
                className="upload-area"
                style={{ marginTop: 12, background: "var(--paper)", border: "1px dashed var(--paper3)", borderRadius: "var(--r2)", padding: 14, textAlign: "center", cursor: "pointer" }}
                onClick={startDigilocker}
              >
                <div style={{ fontSize: 13, color: "var(--ink3)" }}>🔐 Verify a credential via DigiLocker</div>
              </div>
              {credLoaded && !digiConfigured && (
                <button
                  type="button"
                  onClick={simulateVerification}
                  disabled={simulating}
                  style={{ marginTop: 8, width: "100%", padding: 12, background: "var(--paper)", border: "1px dashed var(--paper3)", borderRadius: "var(--r2)", fontSize: 13, color: "var(--ink3)", cursor: "pointer", fontFamily: "'DM Sans',sans-serif" }}
                >
                  {simulating ? "Verifying…" : "🧪 Simulate verification (demo — DigiLocker keys not set)"}
                </button>
              )}
            </div>
          </div>
        </div>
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

/* ════════════════════════════ BOARD ════════════════════════════ */
function BoardPanel({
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
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="board-header">
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>
            {role === "doctor" ? "Disease Board" : "My Questions"}
          </div>
          <div style={{ fontSize: "12.5px", color: "var(--ink3)" }}>
            {role === "doctor"
              ? "Patients post their conditions — doctors reply with advice"
              : "Your posted questions appear here — doctors can reply with advice"}
          </div>
        </div>
        {role === "patient" && (
          <button className="btn-post" onClick={onNewPost}>
            + Post a question
          </button>
        )}
      </div>

      <div id="posts-container" className="posts-feed">
        {error ? (
          <p style={{ color: "var(--rose)" }}>{error}</p>
        ) : posts.length === 0 ? (
          <p style={{ color: "var(--ink3)", padding: 20 }}>
            {role === "patient" ? (
              <>No questions yet. Click <strong>+ Post a question</strong> to ask doctors.</>
            ) : (
              "No patient questions on the board yet."
            )}
          </p>
        ) : (
          posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              role={role}
              open={openPosts.has(post.id)}
              replyValue={replyInputs[post.id] || ""}
              commentValue={commentInputs[post.id] || ""}
              onReplyInput={onReplyInput}
              onCommentInput={onCommentInput}
              onToggle={onToggle}
              onLike={onLike}
              onSubmitReply={onSubmitReply}
              onSubmitComment={onSubmitComment}
              onOpenTip={onOpenTip}
              onConsultFromReply={onConsultFromReply}
            />
          ))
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
}) {
  const doctorReplies = post.doctorReplies || [];
  const comments = post.comments || [];
  const thread = doctorReplies.length + comments.length > 0;
  const replyLabel = post.replies === 1 ? "reply" : "replies";
  const toggleLabel = open ? "Hide replies" : thread ? "View replies" : role === "doctor" ? "Add reply" : "View replies";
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
          <span className="post-stat">💬 {post.replies} {replyLabel}</span>
          <span className="post-stat" onClick={() => onToggle(post.id)} title="Show replies">🗨️ {comments.length} comments</span>
          <span className="post-stat">❤️ {post.likes || 0} likes</span>
          <span className="post-stat">👁 {post.views || 0} views</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="reply-btn" onClick={() => onLike(post.id)}>
            {post.likedByMe ? "💔 Unlike" : "❤️ Like"}
          </button>
          <button className={`reply-btn ${role === "doctor" ? "doctor" : ""}`} onClick={() => onToggle(post.id)}>
            {role === "doctor" && !open ? "✍️ " : "💬 "}
            {toggleLabel}
          </button>
        </div>
      </div>

      {open && (
        <div className="replies-section">
          <div style={{ margin: "12px 0 8px" }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ink)", marginBottom: 8 }}>
              Doctor replies ({doctorReplies.length})
            </div>
            {doctorReplies.length ? (
              doctorReplies.map((r) => (
                <div className="reply-item" key={r.id}>
                  <div className="reply-avatar avatar-doc">
                    {r.initials}
                  </div>
                  <div className="reply-content">
                    <div className="reply-author">
                      {r.doctor} <span className="badge badge-verified">{r.specialty}</span>{" "}
                      <span style={{ fontSize: "10.5px", color: "var(--ink3)", fontWeight: 400 }}>{r.time || ""}</span>
                    </div>
                    <div className="reply-text">{r.text}</div>
                    {role === "patient" && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                        <button className="tip-btn" type="button" onClick={() => onOpenTip(r.doctor)}>💛 Tip</button>
                        <button className="tip-btn" type="button" onClick={() => onConsultFromReply(post.id, r)}>💬 Consult</button>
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
                  style={{ marginTop: 8, padding: "8px 14px", background: "var(--teal)", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 500 }}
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
              style={{ marginTop: 6, padding: "7px 12px", background: "var(--teal)", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 500 }}
            >
              Post comment
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════ DOCTORS / PATIENTS ════════════════════════════ */
function DoctorsPanel({
  active,
  role,
  doctors,
  patients,
  error,
  onConsult,
}: {
  active: boolean;
  role: Role;
  doctors: DoctorCard[];
  patients: PatientCard[];
  error: string | null;
  onConsult: (id: string, name: string, initials: string, sub: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [spec, setSpec] = useState("all");
  const specialties = Array.from(new Set(doctors.map((d) => d.specialty).filter(Boolean))).sort();
  const q = query.trim().toLowerCase();
  const filteredDoctors = doctors.filter((d) => {
    if (spec !== "all" && d.specialty !== spec) return false;
    if (!q) return true;
    return (`${d.name} ${d.specialty} ${d.hospital}`).toLowerCase().includes(q);
  });
  const filteredPatients = patients.filter((p) =>
    !q ? true : (`${p.name} ${p.condition}`).toLowerCase().includes(q)
  );
  const availDot = (status?: string) => {
    const s = (status || "online").toLowerCase();
    const color = s === "online" ? "var(--green)" : s === "away" ? "var(--gold-d)" : "var(--ink3)";
    const label = s === "online" ? "Online" : s === "away" ? "Away" : "Offline";
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--ink3)" }}>
        <span style={{ width: 7, height: 7, borderRadius: "50%", background: color, display: "inline-block" }} />
        {label}
      </span>
    );
  };
  const inputStyle: CSSProperties = {
    flex: 1, minWidth: 180, border: "1px solid var(--paper2)", borderRadius: "var(--r2)",
    padding: "9px 12px", fontSize: 13, fontFamily: "'DM Sans',sans-serif", color: "var(--ink)",
    outline: "none", background: "transparent",
  };
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="sec-row">
        <div>
          <div className="section-title" style={{ marginBottom: 4 }}>
            {role === "doctor" ? "My Patients" : "Find Doctors"}
          </div>
          <div style={{ fontSize: "12.5px", color: "var(--ink3)" }}>
            {role === "doctor" ? "Patients you are consulting with" : "Connect with verified specialists"}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
        <input
          style={inputStyle}
          data-tour="doctor-search"
          placeholder={role === "doctor" ? "Search patients by name or condition…" : "Search by name, specialty or hospital…"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {role === "patient" && (
          <select style={{ ...inputStyle, flex: "0 0 auto", minWidth: 160 }} value={spec} onChange={(e) => setSpec(e.target.value)}>
            <option value="all">All specialties</option>
            {specialties.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {error && <p style={{ color: "var(--rose)" }}>{error}</p>}
        {role === "patient" ? (
          filteredDoctors.length === 0 ? (
            <p style={{ color: "var(--ink3)", fontSize: 13 }}>No doctors match your search.</p>
          ) : (
            filteredDoctors.map((d, i) => (
              <div className="doctor-card" key={d.id} data-tour={i === 0 ? "doctor-card" : undefined}>
                <div className="doctor-avatar">{d.initials}</div>
                <div className="doctor-info">
                  <div className="doctor-name" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {d.name}
                    {d.verified && <span className="badge badge-verified" style={{ fontSize: 9 }}>✓</span>}
                  </div>
                  <div className="doctor-spec">{d.specialty} · {d.hospital}</div>
                  <div className="doctor-stats">
                    <span className="ds">⭐ {d.rating}</span>
                    <span className="ds">💬 {d.consults}</span>
                    {availDot(d.status)}
                  </div>
                </div>
                <button className="doctor-action" onClick={() => onConsult(d.id, d.name, d.initials, d.specialty)}>
                  💬 Consult
                </button>
              </div>
            ))
          )
        ) : filteredPatients.length === 0 ? (
          <p style={{ color: "var(--ink3)", fontSize: 13 }}>No patients match your search.</p>
        ) : (
          filteredPatients.map((p) => (
            <div className="doctor-card" key={p.id}>
              <div className="doctor-avatar avatar-pat">
                {p.initials}
              </div>
              <div className="doctor-info">
                <div className="doctor-name">{p.name}</div>
                <div className="doctor-spec">{p.condition}</div>
              </div>
              <button className="doctor-action" onClick={() => onConsult(p.id, p.name, p.initials, p.condition)}>
                💬 Message
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════ CONSULT ════════════════════════════ */
const CHAT_EMOJIS = ["😀","😊","🙏","👍","👌","❤️","🩺","💊","🤒","🤕","😷","🥗","🏃","💧","😴","✅","⚠️","🙂","😢","🎉"];
function consultRoleEmoji(a?: "doc" | "pat"): string {
  return a === "doc" ? "🧑‍⚕️" : "🙂";
}

function ConsultPanel({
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState(consult.notes);
  useEffect(() => { setNotesDraft(consult.notes); }, [consult.id, consult.notes]);
  const isClosed = consult.consultStatus === "CLOSED";
  const isActive = consult.consultStatus === "ACTIVE";
  const hasConsult = !!consult.id;
  const otherEmoji = role === "patient" ? "🧑‍⚕️" : "🙂";
  const needsApproval =
    role === "doctor" &&
    consult.consultStatus === "REQUESTED" &&
    !!userId &&
    consult.requestedById !== userId;
  const chatLocked =
    needsApproval || consult.consultStatus === "REJECTED" || consult.consultStatus === "CLOSED";
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className={`consult-layout willow-consult${role === "patient" ? " sw-consult" : ""}`}>
        {role === "patient" && (
          <SoftConversationList
            rows={conversations}
            userId={userId || ""}
            activeId={consult.id}
            onSelect={onSelectConsult}
            onNew={onBackToHub}
          />
        )}
        <div className="chat-area">
          <div className="chat-top">
            <div className="msg-av doc" style={{ width: 38, height: 38, fontSize: 20 }} title={consult.avatar}>
              {otherEmoji}
            </div>
            <div className="chat-user-info">
              <div className="chat-username">{consult.name}</div>
              <div className="chat-userstatus">
                <span className="online-dot" style={{ background: otherOnline ? "var(--green)" : "var(--ink3)" }} />
                {otherTyping ? "typing…" : otherOnline ? "Online" : consult.status}
              </div>
            </div>
            <div className="chat-actions" style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="chat-action-btn"
                data-tour="consult-share"
                title="Share latest analyzed report"
                onClick={onShareReport}
                disabled={!hasConsult || isClosed}
                style={{ border: "none", background: "none", cursor: hasConsult && !isClosed ? "pointer" : "not-allowed" }}
              >
                📎
              </button>
              {isActive && (
                <button
                  type="button"
                  className="chat-action-btn"
                  title="Close consultation"
                  onClick={onClose}
                  style={{ border: "none", background: "none", cursor: "pointer", fontSize: 12, color: "var(--ink3)" }}
                >
                  ✕ Close
                </button>
              )}
            </div>
          </div>
          <div className="chat-messages" ref={chatRef} data-tour="consult-thread">
            {consult.messages.length === 0 && (
              <div style={{ textAlign: "center", color: "var(--ink3)", fontSize: 12, padding: "28px 0" }}>
                No messages yet — say hello 👋
              </div>
            )}
            {consult.messages.map((m, i) => (
              <div className={`msg-row${m.mine ? " sent" : ""}`} key={i}>
                {m.avatar && (
                  <div className={`msg-av ${m.avatar}`} title={m.avatarText} style={{ fontSize: 18 }}>
                    {consultRoleEmoji(m.avatar)}
                  </div>
                )}
                <div>
                  <div className={`msg-bubble ${m.mine ? "sent" : "received"}`}>{m.text}</div>
                  <div className="msg-time" style={{ textAlign: m.mine ? "right" : "left", color: "var(--ink3)" }}>
                    {m.time}
                  </div>
                </div>
              </div>
            ))}
            {otherTyping && (
              <div className="msg-row">
                <div className="msg-av pat" style={{ fontSize: 18 }}>{otherEmoji}</div>
                <div className="msg-bubble received" style={{ opacity: 0.6 }}>…</div>
              </div>
            )}
          </div>
          {needsApproval && (
            <div className="consult-pending-banner">
              <div className="consult-pending-text">
                <strong>Consultation request</strong>
                <span>{consult.name} wants to consult with you. Approve to start secure messaging.</span>
              </div>
              <div className="consult-pending-actions">
                <button type="button" className="consult-approve-btn" onClick={onApprove}>
                  ✓ Approve
                </button>
                <button type="button" className="consult-reject-btn" onClick={onReject}>
                  ✕ Decline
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
              <span>This consultation is closed.{alreadyRated ? " Thanks for your rating." : " You can leave a rating in the sidebar."}</span>
            </div>
          )}
          <div className="chat-input-area" style={{ position: "relative", opacity: chatLocked ? 0.55 : 1 }}>
            {pickerOpen && (
              <div
                style={{
                  position: "absolute", bottom: "100%", left: 8, marginBottom: 8,
                  background: "var(--card-bg)", border: "1px solid var(--paper2)",
                  borderRadius: "var(--r2)", padding: 8, display: "grid",
                  gridTemplateColumns: "repeat(10, 1fr)", gap: 2,
                  boxShadow: "var(--shadow-md)", zIndex: 5
                }}
              >
                {CHAT_EMOJIS.map((e) => (
                  <button
                    key={e} type="button"
                    style={{ border: "none", background: "none", fontSize: 18, cursor: "pointer", padding: 2 }}
                    onClick={() => { onInput(input + e); setPickerOpen(false); }}
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button" className="chat-action-btn" title="Emoji"
              onClick={() => setPickerOpen((o) => !o)} style={{ marginRight: 4 }}
            >
              😊
            </button>
            <textarea
              className="chat-textarea"
              data-tour="consult-input"
              rows={1}
              placeholder={
                needsApproval
                  ? "Approve the consultation to reply…"
                  : consult.consultStatus === "REJECTED"
                    ? "Consultation declined"
                    : "Type your message…"
              }
              value={input}
              disabled={chatLocked}
              onChange={(e) => onInput(e.target.value)}
              onKeyDown={(e) => {
                if (chatLocked) return;
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  onSend();
                }
              }}
            />
            <button className="chat-send" onClick={onSend} disabled={chatLocked}>
              ↑
            </button>
          </div>
        </div>

        <div className="consult-sidebar">
          {role === "patient" ? (
            (() => {
              const specialty =
                consult.details.find((d) => d.lbl === "Specialty")?.val || consult.sub;
              const hospital = consult.details.find((d) => d.lbl === "Hospital")?.val;
              const started = consult.details.find((d) => d.lbl === "Started")?.val;
              const firstName = consult.name.split(" ")[0] || consult.name;
              return (
                <>
                  <div className="consult-card sw-doc-card">
                    <div className="sw-doc-av">{consult.avatar}</div>
                    <div className="sw-doc-name">{consult.name}</div>
                    <div className="sw-doc-spec">{specialty}</div>
                    {hospital && <div className="sw-doc-cred">{hospital}</div>}
                    <div className="sw-doc-status">
                      <span
                        className="online-dot"
                        style={{ background: otherOnline ? "var(--green)" : "var(--ink3)" }}
                      />
                      {otherTyping ? "typing…" : otherOnline ? "Online" : consult.status}
                    </div>
                    <div className="sw-doc-replies">Typically replies in a few hours</div>
                    <button
                      className="sw-doc-tip"
                      data-tour="consult-tip"
                      onClick={onOpenTip}
                      disabled={!hasConsult}
                    >
                      ♡ Send a tip
                    </button>
                  </div>

                  <div className="consult-card sw-about-card">
                    <div className="sw-about-title">About {firstName}</div>
                    <p className="sw-about-text">
                      {firstName} focuses on whole-person care — helping you find balance, feel
                      heard, and build lasting well-being.
                    </p>
                    <span className="sw-about-link">
                      View full profile <span aria-hidden>›</span>
                    </span>
                  </div>

                  <div className="consult-card sw-cd-card">
                    <div className="sw-about-title">Conversation details</div>
                    <div className="sw-cd-row">
                      <span className="sw-cd-ico" aria-hidden>
                        🗓
                      </span>
                      <span className="sw-cd-meta">
                        <span className="sw-cd-lbl">Started</span>
                        <strong>{started || "—"}</strong>
                      </span>
                    </div>
                    <div className="sw-cd-row">
                      <span className="sw-cd-ico" aria-hidden>
                        🏷
                      </span>
                      <span className="sw-cd-meta">
                        <span className="sw-cd-lbl">Category</span>
                        <strong>{specialty}</strong>
                      </span>
                    </div>
                  </div>

                  {isClosed && !alreadyRated && (
                    <RatingCard role={role} busy={busy} onSubmit={onSubmitRating} />
                  )}
                </>
              );
            })()
          ) : (
            <>
          <div className={`consult-card health-card-sage`}>
            <div className="consult-card-title">{consult.cardTitle}</div>
            <div className="patient-brief">
              <div className="pb-avatar">{consult.avatar}</div>
              <div>
                <div className="pb-name">{consult.name}</div>
                <div className="pb-age">{consult.sub}</div>
                {consult.details.filter((d) => d.lbl === "Blood group" || d.lbl === "Conditions").length > 0 ? (
                  <div className="pb-meta-pills">
                    {consult.details
                      .filter((d) => d.lbl === "Blood group" || d.lbl === "Conditions" || d.lbl === "Age")
                      .map((d) => (
                        <span className="pb-pill" key={d.lbl}>
                          {d.lbl === "Blood group" ? `Blood ${d.val}` : d.lbl === "Age" ? d.val : d.val}
                        </span>
                      ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="info-row"><span className="info-lbl">Status</span><span className="info-val">{consult.status}</span></div>
            {consult.details
              .filter((d) => d.lbl !== "Blood group" && d.lbl !== "Conditions" && d.lbl !== "Age")
              .map((d, i) => (
              <div className="info-row" key={i}><span className="info-lbl">{d.lbl}</span><span className="info-val">{d.val}</span></div>
            ))}
            {consult.details.length === 0 && (
              <div style={{ fontSize: 12, color: "var(--ink3)", padding: "6px 0" }}>No health details on file yet.</div>
            )}
          </div>

          {isClosed && !alreadyRated && (
            <RatingCard role={role} busy={busy} onSubmit={onSubmitRating} />
          )}

          {role === "doctor" && (
            <div className="consult-card">
              <div className="consult-card-title">Consultation notes</div>
              <textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                disabled={!hasConsult}
                style={{ width: "100%", border: "1px solid var(--paper2)", borderRadius: "var(--r2)", padding: "8px 10px", fontSize: 12, fontFamily: "'DM Sans',sans-serif", color: "var(--ink)", resize: "none", outline: "none", height: 80, background: "var(--paper)" }}
                placeholder="Add private session notes…"
              />
              <button
                onClick={() => onSaveNotes(notesDraft)}
                disabled={!hasConsult || busy || notesDraft === consult.notes}
                style={{ marginTop: 8, width: "100%", padding: 8, background: "var(--paper)", border: "1px solid var(--paper2)", borderRadius: "var(--r2)", fontSize: 12, cursor: hasConsult ? "pointer" : "not-allowed", fontFamily: "'DM Sans',sans-serif", color: "var(--ink2)" }}
              >
                {busy ? "Saving…" : "Save notes"}
              </button>
            </div>
          )}
            </>
          )}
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
function EarningsPanel({ active, tips, error, agg }: { active: boolean; tips: ReceivedTip[]; error: string | null; agg: EarningsAgg | null }) {
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="grid4" style={{ marginBottom: 20 }}>
        <StatCard icon="💰" bg="var(--gold-l)" val={agg ? rupee(agg.total) : "—"} lbl="Total earned" />
        <StatCard icon="📅" bg="var(--teal-l)" val={agg ? rupee(agg.thisMonth) : "—"} lbl="This month" />
        <StatCard icon="✓" bg="var(--green-l)" val={agg ? String(agg.count) : "—"} lbl="Tips received" />
        <StatCard icon="⭐" bg="var(--sky-l)" val={agg ? rupee(agg.avg) : "—"} lbl="Avg tip size" />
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
function SettingsPanel({ active, onToast }: { active: boolean; onToast: (m: string, t?: string) => void }) {
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [availability, setAvailability] = useState("ONLINE");
  const [prefs, setPrefs] = useState<Record<string, boolean>>({ board: true, messages: true, tips: true, consults: false });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!active || loaded) return;
    void platformApi<{ settings: { name?: string; email?: string; availability?: string; notifPrefs?: Record<string, boolean> | null } }>("/settings")
      .then((d) => {
        setName(d.settings.name ?? "");
        setEmail(d.settings.email ?? "");
        setAvailability(d.settings.availability ?? "ONLINE");
        if (d.settings.notifPrefs) setPrefs((p) => ({ ...p, ...d.settings.notifPrefs }));
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [active, loaded]);

  const save = async () => {
    setSaving(true);
    try {
      await platformApi("/settings", { method: "PUT", body: JSON.stringify({ availability, notifPrefs: prefs }) });
      onToast("Settings saved", "success");
    } catch (e) {
      onToast((e as Error).message || "Could not save settings");
    } finally {
      setSaving(false);
    }
  };

  const inputStyle: CSSProperties = {
    width: "100%", border: "1px solid var(--paper2)", borderRadius: "var(--r2)",
    padding: "9px 12px", fontSize: 13, fontFamily: "'DM Sans',sans-serif",
    color: "var(--ink)", outline: "none", background: "transparent",
  };
  const toggle = (key: string) => (
    <span
      onClick={() => setPrefs((p) => ({ ...p, [key]: !p[key] }))}
      style={{ width: 40, height: 22, background: prefs[key] ? "var(--teal)" : "var(--paper2)", borderRadius: 20, cursor: "pointer", position: "relative", flexShrink: 0, transition: "background .15s" }}
    >
      <span style={{ position: "absolute", top: 2, left: prefs[key] ? 20 : 2, width: 18, height: 18, borderRadius: "50%", background: "#fff", transition: "left .15s" }} />
    </span>
  );

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="grid2">
        <div className="card card-pad">
          <div className="section-title">Account settings</div>
          <div className="form-group">
            <label style={{ display: "block", fontSize: 12, color: "var(--ink3)", marginBottom: 5 }}>Full name</label>
            <input style={{ ...inputStyle, opacity: 0.7 }} value={name} readOnly />
          </div>
          <div className="form-group">
            <label style={{ display: "block", fontSize: 12, color: "var(--ink3)", marginBottom: 5 }}>Email</label>
            <input style={{ ...inputStyle, opacity: 0.7 }} value={email} readOnly />
          </div>
          <div className="form-group">
            <label style={{ display: "block", fontSize: 12, color: "var(--ink3)", marginBottom: 5 }}>Availability status</label>
            <select style={{ ...inputStyle, appearance: "none" }} value={availability} onChange={(e) => setAvailability(e.target.value)}>
              <option value="ONLINE">Online — available now</option>
              <option value="AWAY">Away</option>
              <option value="OFFLINE">Offline</option>
            </select>
          </div>
          <button
            style={{ padding: "10px 18px", background: "var(--teal)", color: "#fff", border: "none", borderRadius: "var(--r2)", fontSize: 13, fontWeight: 500, cursor: saving ? "default" : "pointer", opacity: saving ? 0.7 : 1, fontFamily: "'DM Sans',sans-serif" }}
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
        <div className="card card-pad">
          <div className="section-title">Notifications</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="info-row"><span className="info-lbl">New board questions</span>{toggle("board")}</div>
            <div className="info-row"><span className="info-lbl">Direct messages</span>{toggle("messages")}</div>
            <div className="info-row"><span className="info-lbl">Tips received</span>{toggle("tips")}</div>
            <div className="info-row"><span className="info-lbl">Consultation reminders</span>{toggle("consults")}</div>
          </div>
          <button
            style={{ marginTop: 14, padding: "10px 18px", background: "var(--paper)", color: "var(--ink2)", border: "1px solid var(--paper2)", borderRadius: "var(--r2)", fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "'DM Sans',sans-serif" }}
            onClick={() => void save()}
          >
            Save notification prefs
          </button>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════ MODALS + TOAST ════════════════════════════ */
function TipModal({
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
  const display = state.custom ? state.custom : state.amount === 0 ? "…" : String(state.amount);
  const isCustom = state.custom !== "" || state.amount === 0;
  return (
    <div className={`modal-bg${state.open ? " open" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-box">
        <div className="modal-top">
          <div style={{ fontSize: 28, marginBottom: 8 }}>💛</div>
          <h3>Send a tip</h3>
          <p>Show your gratitude to {state.doctorName}</p>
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
          <div style={{ background: "var(--paper)", borderRadius: "var(--r2)", padding: 12, marginBottom: 16, fontSize: "12.5px", color: "var(--ink3)", lineHeight: 1.55 }}>
            💛 Tips are entirely voluntary. 100% goes to the doctor. This unlocks direct consultation access.
          </div>
          <div className="modal-footer">
            <button className="modal-close" onClick={onClose}>Cancel</button>
            <button className="modal-pay" onClick={onSend}>Send ₹{display}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function NewPostModal({
  state,
  onClose,
  onChange,
  onToggleTag,
  onSubmit,
}: {
  state: { open: boolean; title: string; body: string; tags: Set<string>; posting: boolean };
  onClose: () => void;
  onChange: (patch: Partial<{ title: string; body: string }>) => void;
  onToggleTag: (tag: string) => void;
  onSubmit: () => void;
}) {
  return (
    <div className={`modal-bg${state.open ? " open" : ""}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-box np-modal">
        <div className="modal-top modal-top-tip">
          <div style={{ fontSize: 26, marginBottom: 8 }}>📋</div>
          <h3>Post your question</h3>
          <p>Describe your condition — verified doctors will reply</p>
        </div>
        <div className="modal-body">
          <input
            className="np-input"
            placeholder="Title — e.g. Persistent fatigue and elevated ALT levels"
            value={state.title}
            onChange={(e) => onChange({ title: e.target.value })}
          />
          <textarea
            className="np-textarea"
            placeholder="Describe your symptoms, duration, and any existing diagnoses or test results…"
            value={state.body}
            onChange={(e) => onChange({ body: e.target.value })}
          />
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
            <button className="modal-close" onClick={onClose}>Cancel</button>
            <button className="modal-pay" style={{ background: "var(--teal)" }} disabled={state.posting} onClick={onSubmit}>
              {state.posting ? "Posting…" : "Post question →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Toast({ toast }: { toast: { msg: string; type: string; key: number } | null }) {
  return (
    <div className={`toast${toast ? " show" : ""}${toast?.type ? " " + toast.type : ""}`} key={toast?.key}>
      {toast?.msg}
    </div>
  );
}
