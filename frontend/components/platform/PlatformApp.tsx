"use client";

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
import { SIGN_OUT_FAILED, clearPlatformAuth, setOrChangePassword, signOut } from "../../lib/platform-client";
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
import { SoftHomeDashboard } from "./SoftHomeDashboard";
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
import { MARKETPLACE_ENABLED } from "../../lib/features";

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
  | "reminders"
  | "records";

/** Patient sidebar: set true to show Health Records in the menu again. */
const SHOW_HEALTH_RECORDS_NAV = false;

const TIP_AMOUNTS: { value: number | "custom"; label: string; val: string }[] = [
  { value: 50, label: "Small thanks", val: "₹50" },
  { value: 100, label: "Good help", val: "₹100" },
  { value: 200, label: "Great advice", val: "₹200" },
  { value: 500, label: "Excellent!", val: "₹500" },
  { value: 1000, label: "Life-changing", val: "₹1,000" },
  { value: "custom", label: "Custom", val: "Edit" },
];

const PANEL_META: Record<PanelName, { t: string; s: string }> = {
  dashboard: { t: "Dashboard", s: "Your activity at a glance" },
  profile: { t: "My Profile", s: "Personal and professional details" },
  board: { t: "Disease Board", s: "Patients post conditions — doctors reply with advice" },
  doctors: { t: "", s: "" },
  consult: { t: "Appointments", s: "View, book, and join your visits" },
  earnings: { t: "Earnings", s: "Tips and consultation fees received" },
  settings: { t: "Settings", s: "Manage your account and security preferences" },
  billing: { t: "Billing", s: "Invoices, payments, and tips — simple and secure" },
  messages: { t: "Messages", s: "Chats and board questions" },
  reminders: { t: "Reminders", s: "Gentle nudges for your care" },
  records: { t: "Health Records", s: "Reports, journal, and Medical Hub" },
};

/** Soft Wellness URL for each panel (same routes for patient and doctor). */
const PATIENT_PANEL_PATH: Record<PanelName, string> = {
  dashboard: "/platform",
  profile: "/platform/profile",
  board: "/platform/messages",
  doctors: "/platform/care-team",
  consult: "/platform/appointments",
  earnings: "/platform",
  settings: "/platform/settings",
  billing: "/platform/billing",
  messages: "/platform/messages",
  reminders: "/platform/reminders",
  records: "/platform/health-records",
};

/** Marketplace panels. While parked they stay mounted but can never become active. */
const MARKETPLACE_PANELS: ReadonlySet<PanelName> = new Set<PanelName>([
  "board",
  "doctors",
  "consult",
  "earnings",
  "billing",
  "messages",
]);

function isParked(name: PanelName): boolean {
  return !MARKETPLACE_ENABLED && MARKETPLACE_PANELS.has(name);
}

function panelFromPathname(pathname: string): PanelName | null {
  if (pathname === "/platform" || pathname === "/platform/dashboard") return "dashboard";
  if (pathname === "/platform/profile") return "profile";
  if (pathname === "/platform/care-team") return "doctors";
  if (pathname === "/platform/billing") return "billing";
  if (pathname === "/platform/messages") return "messages";
  if (pathname === "/platform/reminders") return "reminders";
  if (pathname === "/platform/settings") return "settings";
  if (pathname === "/platform/health-records") return "records";
  if (pathname.startsWith("/platform/appointments")) return "consult";
  return null;
}

/* render-model for consultation messages (demo or live) */
type RenderMsg = { id?: string; mine: boolean; text: string; time: string; avatar?: "doc" | "pat"; avatarText?: string };

type ConsultStatus = "REQUESTED" | "ACTIVE" | "REJECTED" | "CLOSED";

type ConsultParticipant = {
  id: string;
  name: string;
  role?: string;
  doctor?: { specialty?: string | null; hospital?: string | null; experience?: number | null } | null;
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
    if (other?.doctor?.experience != null) {
      details.push({
        lbl: "Experience",
        val: `${other.doctor.experience}+ Years Experience`,
      });
    }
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

function emptyConsultState(role: Role): ConsultState {
  // Empty shell until a live consultation is loaded from the API.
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

type ApptRoute = {
  consultView: "hub" | "chat";
  apptMode: "hub" | "book";
  consultId: string | null;
};

function parseAppointmentsRoute(pathname: string): ApptRoute | null {
  if (pathname === "/platform/appointments") {
    return { consultView: "hub", apptMode: "hub", consultId: null };
  }
  if (pathname === "/platform/appointments/book") {
    return { consultView: "hub", apptMode: "book", consultId: null };
  }
  if (pathname.startsWith("/platform/appointments/")) {
    const id = pathname.slice("/platform/appointments/".length);
    if (id && id !== "book") {
      return { consultView: "chat", apptMode: "hub", consultId: id };
    }
  }
  return null;
}

const SW_MODE_KEY = "sw_color_mode_v1";
type SwColorMode = "light" | "dark";
/** Keep dark theme code; hide the toggle until we re-enable it. */
const SHOW_SW_THEME_TOGGLE = false;

function readSwColorMode(): SwColorMode {
  if (!SHOW_SW_THEME_TOGGLE) return "light";
  if (typeof window === "undefined") return "light";
  try {
    return localStorage.getItem(SW_MODE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/* ════════════════════════════ MAIN COMPONENT ════════════════════════════ */
/**
 * The gate must wrap the component that reads `usePendingCount()`, so the route
 * overlay can see loads registered by the panels rendered inside it.
 */
export default function PlatformApp() {
  return <PlatformAppInner />;
}

function PlatformAppInner() {
  const pathname = usePathname();
  const router = useRouter();

  const [user, setUser] = useState<PlatformUser | null>(null);
  const [role, setRole] = useState<Role>("patient");
  const accountRole = user?.role ?? null;

  const [swMode, setSwMode] = useState<SwColorMode>("light");
  useEffect(() => {
    setSwMode(readSwColorMode());
  }, []);
  const toggleSwMode = useCallback(() => {
    setSwMode((prev) => {
      const next: SwColorMode = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(SW_MODE_KEY, next);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const [panel, setPanel] = useState<PanelName>(() => {
    const fromPath = panelFromPathname(pathname);
    return fromPath && !isParked(fromPath) ? fromPath : "dashboard";
  });
  /** Latest panel, readable inside pathname-driven effects without re-running them. */
  const panelRef = useRef<PanelName>("dashboard");
  useEffect(() => {
    panelRef.current = panel;
  }, [panel]);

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

  const [consult, setConsult] = useState<ConsultState>(() => emptyConsultState("patient"));
  const [conversations, setConversations] = useState<ApptRow[]>([]);
  const activeConsultId = useRef<string | null>(null);
  const consultLoadGen = useRef(0);
  const sendingConsult = useRef(false);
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
    { open: false, doctorName: "", amount: 50, custom: "" }
  );
  const [billingVerifySession, setBillingVerifySession] = useState<string | null>(null);
  const [routeBusy, setRouteBusy] = useState<{
    label: string;
    sub?: string;
    /** Path we're navigating to; the overlay waits until we actually arrive. */
    target?: string;
    startedAt: number;
    floorMs: number;
  } | null>(null);
  /** In-flight loads registered by the panels (see lib/loading-gate). */
  const pendingLoads = usePendingCount();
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
    if (!MARKETPLACE_ENABLED) return;
    try {
      const d = await platformApi<{ stats: DashStats }>("/dashboard");
      setDashStats(d.stats);
    } catch {
      /* ignore */
    }
  }, []);

  const loadEarningsAgg = useCallback(async () => {
    if (!MARKETPLACE_ENABLED) return;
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
    if (!MARKETPLACE_ENABLED) return;
    try {
      const data = await platformApi<{ posts: BoardPost[] }>("/posts");
      setPostsError(null);
      applyPosts(data.posts || []);
    } catch (e) {
      setPostsError((e as Error).message);
    }
  }, [applyPosts]);

  const loadDoctorsOrPatients = useCallback(async (r: Role) => {
    if (!MARKETPLACE_ENABLED) return;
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

  const loadDoctorsForPatient = useCallback(() => {
    void loadDoctorsOrPatients("patient");
  }, [loadDoctorsOrPatients]);

  const loadEarnings = useCallback(async () => {
    if (!MARKETPLACE_ENABLED) return;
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
      const started = Date.now();
      try {
        const data = await platformApi<{
          valid?: boolean;
          user: { id: string; name: string; email?: string; role?: string; initials?: string };
        }>("/auth/me");
        if (cancelled) return;
        const u = mapUser(data.user);
        const { syncJournalProfileName } = await import("../../lib/use-health-journal-session");
        syncJournalProfileName(u.name);
        await Promise.all([
          loadPosts(),
          loadDoctorsOrPatients(u.role),
          u.role === "doctor" ? loadEarnings() : Promise.resolve(),
        ]);
        await waitAtLeast(started);
        if (cancelled) return;
        setUser(u);
        setRole(u.role);
        setConsult(emptyConsultState(u.role));
      } catch {
        await waitAtLeast(started);
        if (cancelled) return;
        clearPlatformAuth();
        window.location.href = "/login";
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Stripe return from Checkout (invoices + tips) */
  useEffect(() => {
    if (typeof window === "undefined" || !MARKETPLACE_ENABLED) return;
    const params = new URLSearchParams(window.location.search);
    const billing = params.get("billing");
    const panelParam = params.get("panel");
    const sessionId = params.get("session_id");
    if (panelParam === "billing" || billing) setPanel("billing");
    if (billing === "success" && sessionId) {
      setBillingVerifySession(sessionId);
    } else if (billing === "cancel") {
      showToast("Payment cancelled", "gold");
    }
    if (billing || panelParam) {
      // Keep the billing path; only strip query params.
      window.history.replaceState({}, "", "/platform/billing");
    }
  }, [showToast]);

  /**
   * Hide the nav loader only once the destination is genuinely ready.
   *
   * Previously this was `setTimeout(hide, MIN_LOADER_MS)` — a fixed 2s cap that
   * fired whether or not the section had loaded, dropping the overlay onto a
   * half-rendered page on slow networks. The floor is now a minimum, and the
   * real conditions are: we arrived at the target route AND no panel load is
   * still in flight. `LOADER_MAX_MS` guarantees it can never pin forever.
   */
  useEffect(() => {
    if (!routeBusy) return;

    const elapsed = () => Date.now() - routeBusy.startedAt;
    const arrived = !routeBusy.target || pathname === routeBusy.target;
    const settled = pendingLoads === 0;

    // Safety cap — always armed, regardless of load state.
    const capTimer = setTimeout(
      () => setRouteBusy(null),
      Math.max(0, LOADER_MAX_MS - elapsed())
    );

    if (arrived && settled) {
      // Ready: wait out whatever remains of the minimum beat, then hide.
      const floorTimer = setTimeout(
        () => setRouteBusy(null),
        Math.max(0, routeBusy.floorMs - elapsed())
      );
      return () => {
        clearTimeout(capTimer);
        clearTimeout(floorTimer);
      };
    }

    // Not ready — a `pathname` or `pendingLoads` change re-runs this effect.
    return () => clearTimeout(capTimer);
  }, [routeBusy, pathname, pendingLoads]);

  /* keep chat scrolled to bottom */
  useEffect(() => {
    if (chatBoxRef.current) chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
  }, [consult.messages, panel]);

  /* ── navigation ── */
  /**
   * Start the route change immediately and let the calm loader play its beat
   * *during* the transition. Previously this awaited MIN_LOADER_MS before even
   * calling router.push, so every section change froze for 2s on the old panel
   * before anything happened.
   */
  const navigateTo = useCallback(
    (path: string, label: string) => {
      setRouteBusy({
        label,
        sub: "settle",
        target: path,
        startedAt: Date.now(),
        floorMs: ROUTE_LOADER_MIN_MS
      });
      router.push(path);
    },
    [router]
  );

  const goPanel = useCallback(
    (requested: PanelName) => {
      const name: PanelName = isParked(requested) ? "dashboard" : requested;
      setPanel(name);
      if (name === "board" || name === "messages") loadPosts();
      if (name === "profile") loadProfile();
      if (name === "doctors") loadDoctorsOrPatients(role);
      if (name === "earnings" && role === "doctor") loadEarnings();

      const meta = PANEL_META[name];
      const startBusy = (target?: string) => {
        setRouteBusy({
          label: meta.t || "Loading…",
          sub: "settle",
          target,
          startedAt: Date.now(),
          floorMs: ROUTE_LOADER_MIN_MS,
        });
      };

      if (name === "consult") {
        // Always snap back to the hub — clicking "Appointments" from an
        // appointment detail page must return to the list.
        setConsultView("hub");
        setApptMode("hub");
        if (pathname !== "/platform/appointments") {
          startBusy("/platform/appointments");
          router.push("/platform/appointments");
        } else {
          startBusy();
        }
        return;
      }
      const path = PATIENT_PANEL_PATH[name];
      if (path && pathname !== path && panelFromPathname(pathname) !== name) {
        startBusy(path);
        router.push(path);
        return;
      }
      startBusy();
    },
    [role, loadPosts, loadProfile, loadDoctorsOrPatients, loadEarnings, router, pathname]
  );

  const onLogout = useCallback(() => {
    // Leaving the app entirely — keep the full branded beat, no target to await.
    setRouteBusy({
      label: "Signing out…",
      sub: "See you soon",
      startedAt: Date.now(),
      floorMs: MIN_LOADER_MS
    });
    void (async () => {
      // The server revokes the session and clears the httpOnly cookies.
      const [ok] = await Promise.all([signOut(), sleep(MIN_LOADER_MS)]);
      if (ok) {
        window.location.href = "/login";
        return;
      }
      window.alert(SIGN_OUT_FAILED);
    })();
  }, []);

  const onOpenHub = useCallback(() => {
    const r = role || accountRole || "patient";
    try {
      sessionStorage.setItem("aa_hub_role", r);
    } catch {
      /* ignore */
    }
    // Full page navigation out to the hub — branded beat, no in-app target.
    setRouteBusy({
      label: "Opening Medical Hub…",
      sub: "settle",
      startedAt: Date.now(),
      floorMs: MIN_LOADER_MS
    });
    void (async () => {
      await sleep(MIN_LOADER_MS);
      window.location.href = "/hub?role=" + r;
    })();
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
        return;
      }
      setRole(r);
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
    const details = newPost.body.trim();
    const tags = Array.from(newPost.tags);
    if (!title) {
      showToast("Add a question title");
      return;
    }
    if (!details) {
      showToast("Add details in the description field");
      return;
    }
    if (!tags.length) {
      showToast("Select at least one tag");
      return;
    }
    setNewPost((p) => ({ ...p, posting: true }));
    try {
      await platformApi("/posts", {
        method: "POST",
        body: JSON.stringify({ title, body: details, tags }),
      });
      setNewPost({ open: false, title: "", body: "", tags: new Set(), posting: false });
      showToast("Question posted — showing on My Questions", "success");
      setPanel("messages");
      if (pathname !== "/platform/messages") router.push("/platform/messages");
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
  }, [newPost, loadPosts, showToast, pathname, router]);

  /* ── consultation ── */
  const renderConsultMessages = useCallback(
    (msgs: ConsultMessage[]): RenderMsg[] =>
      msgs.map((m) => {
        const mine = m.senderId === user?.id;
        const senderRole = mine ? role : role === "doctor" ? "patient" : "doctor";
        return {
          id: m.id,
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
      if (!user) throw new Error("Sign in to open chat");
      const gen = ++consultLoadGen.current;
      const data = await platformApi<{ consultation?: ConsultApiRow }>("/consultations/" + id);
      if (gen !== consultLoadGen.current) return;
      const row = data.consultation;
      if (!row) throw new Error("Conversation not found");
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
      if (pathname !== `/platform/appointments/${id}`) {
        router.push(`/platform/appointments/${id}`);
      }
    },
    [user, role, renderConsultMessages, pathname, router]
  );

  /* sync URL → panel (+ appointments sub-state) */
  useEffect(() => {
    // A direct URL to a parked panel falls back to home.
    const urlPanel = panelFromPathname(pathname);
    if (urlPanel && isParked(urlPanel)) {
      setPanel("dashboard");
      router.replace("/platform");
      return;
    }

    const appt = parseAppointmentsRoute(pathname);
    if (appt) {
      setPanel("consult");
      if (appt.consultView === "hub") {
        setConsultView("hub");
        setApptMode(appt.apptMode);
      }
      if (appt.consultId && appt.consultId !== activeConsultId.current) {
        void loadConsultById(appt.consultId);
      }
      return;
    }

    // While router.push is in flight, keep the panel goPanel already selected.
    // Without this, the old URL would snap the UI back to the previous section.
    if (routeBusy?.target && pathname !== routeBusy.target) {
      const targetPanel = panelFromPathname(routeBusy.target);
      if (targetPanel && panelRef.current !== targetPanel) setPanel(targetPanel);
      return;
    }

    const fromPath = panelFromPathname(pathname);
    if (!fromPath) return;
    // Several panels share one URL (board/messages, earnings/dashboard). If the
    // panel we're already on maps to this same path, keep it — otherwise landing
    // on /platform/messages would silently kick "board" over to "messages".
    if (PATIENT_PANEL_PATH[panelRef.current] === pathname) return;
    setPanel(fromPath);
    if (fromPath === "messages" || fromPath === "board") loadPosts();
    if (fromPath === "profile") loadProfile();
    if (fromPath === "doctors") loadDoctorsOrPatients(role);
  }, [pathname, routeBusy, loadConsultById, loadPosts, loadProfile, loadDoctorsOrPatients, role, router]);

  const openConsultChat = useCallback(
    async (id: string) => {
      await loadConsultById(id);
    },
    [loadConsultById]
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
      `Shared report${session.filename ? `: ${session.filename}` : ""}`,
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
      if (MARKETPLACE_ENABLED && n.link?.startsWith("consult:")) {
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
    if (!text || !cid || sendingConsult.current) return;
    sendingConsult.current = true;
    setConsultInput("");
    const clientId =
      typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
    seenClientIds.current.add(clientId);
    const myAvatar: "doc" | "pat" = role === "doctor" ? "doc" : "pat";
    const optimistic: RenderMsg = {
      id: clientId,
      mine: true,
      text,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      avatar: myAvatar,
      avatarText: role === "doctor" ? "Dr" : "Pt",
    };
    setConsult((c) => ({ ...c, messages: [...c.messages, optimistic] }));
    emitTyping(cid, false);
    const rollback = () => {
      setConsult((c) => ({ ...c, messages: c.messages.filter((m) => m.id !== clientId) }));
      seenClientIds.current.delete(clientId);
    };
    try {
      const viaSocket = await sendConsultMessage(cid, text, clientId);
      if (viaSocket.ok && viaSocket.message?.id) {
        seenMsgIds.current.add(viaSocket.message.id);
        return;
      }
      const r = await platformApi<{ message?: { id?: string } }>(
        "/consultations/" + cid + "/message",
        { method: "POST", body: JSON.stringify({ body: text }) }
      );
      if (r.message?.id) seenMsgIds.current.add(r.message.id);
    } catch (e) {
      rollback();
      showToast((e as Error).message || "Send failed");
    } finally {
      sendingConsult.current = false;
    }
  }, [consultInput, role, showToast]);

  // Live consultation: socket subscribe + polling fallback while the chat is open.
  useEffect(() => {
    if (panel !== "consult" || !consultKey || !user) return;
    if (consultView !== "chat") return;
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
    if (panel === "consult" && user && consultView === "chat") {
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
        simulated: boolean;
        stripe?: boolean;
        url?: string;
        tipId: string;
        orderId: string | null;
        keyId: string;
        amount: number;
        currency: string;
      }>("/tips/order", { method: "POST", body: JSON.stringify({ receiverId, amount, note: "Patient tip" }) });

      if (order.url && order.stripe) {
        setTipModal((t) => ({ ...t, open: false }));
        window.location.href = order.url;
        return;
      }

      // Simulated mode (no payment keys) — recorded as paid.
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
  }, [tipModal, showToast, loadEarnings]);

  /* ── profile save (patient + doctor) ── */
  const saveProfile = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setSavingProfile(true);
      try {
        const data = await platformApi<{ user?: { name: string; role?: string }; message?: string; profile?: ProfileData }>("/profile", {
          method: "PUT",
          body: JSON.stringify({
            name: profile.name ?? "",
            age: profile.age ?? null,
            bloodGroup: profile.bloodGroup ?? "",
            city: profile.city ?? "",
            languages: profile.languages ?? "",
            medications: profile.medications ?? "",
            conditions: Array.isArray(profile.conditions) ? profile.conditions : [],
            allergies: Array.isArray(profile.allergies) ? profile.allergies : [],
            gender: profile.gender ?? "",
            dob: profile.dob ?? "",
            phone: profile.phone ?? "",
            maritalStatus: profile.maritalStatus ?? "",
            occupation: profile.occupation ?? "",
            heightCm: profile.heightCm ?? null,
            weightKg: profile.weightKg ?? null,
            sleepHours: profile.sleepHours ?? "",
            energyLevel: profile.energyLevel ?? "",
            diet: profile.diet ?? "",
            exercise: profile.exercise ?? "",
            waterIntake: profile.waterIntake ?? "",
            smoking: profile.smoking ?? "",
            alcohol: profile.alcohol ?? "",
            goals: profile.goals ?? "",
            notes: profile.notes ?? "",
            about: profile.about ?? "",
            specialty: profile.specialty,
            regNo: profile.regNo,
            hospital: profile.hospital,
            experience: profile.experience,
            bio: profile.bio,
            fee: profile.fee,
          }),
        });
        if (data.user) setUser(mapUser(data.user as { id: string; name: string; role?: string }));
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
        }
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
  const softChrome =
    (panel === "dashboard") ||
    panel === "doctors" ||
    panel === "billing" ||
    panel === "records" ||
    panel === "messages" ||
    panel === "reminders" ||
    (panel === "consult" && consultView === "hub") ||
    (panel === "consult" && consultView === "chat");
  const title = isPatientProfile
    ? "Patient Profile"
    : softChrome
      ? ""
      : meta.t || panel;
  const sub = isPatientProfile
    ? "View and manage your health profile"
    : softChrome
      ? ""
      : meta.s;

  if (!user) {
    return <AppLoadingOverlay busy label="Loading platform…" />;
  }

  return (
    <div
      className="platform-root"
      data-theme="light"
      data-wellness="soft"
      data-sw-mode={SHOW_SW_THEME_TOGGLE ? swMode : "light"}
      data-role={role}
      data-bill-lifestyle={panel === "billing" ? "1" : undefined}
      data-soft-fit={
        panel === "dashboard" || (panel === "consult" && consultView === "hub")
          ? "1"
          : undefined
      }
      style={
        panel === "billing"
          ? {
              color: "var(--sw-ink)",
              height: "100dvh",
              maxHeight: "100dvh",
              overflow: "hidden",
              ["--sw-bill-desk" as string]: 'url("/soft-wellness/billing-scene/fallback/desk.jpg")',
            }
          : panel === "dashboard" || (panel === "consult" && consultView === "hub")
            ? {
                background: "var(--sw-bg)",
                color: "var(--sw-ink)",
                height: "100dvh",
                maxHeight: "100dvh",
                overflow: "hidden",
              }
            : panel === "settings"
              ? {
                  background: "var(--sw-bg)",
                  color: "var(--sw-ink)",
                  height: "100dvh",
                  maxHeight: "100dvh",
                  overflow: "hidden",
                }
              : { background: "var(--sw-bg)", color: "var(--sw-ink)", minHeight: "100vh" }
      }
    >
      <AppLoadingOverlay
        busy={Boolean(routeBusy) || pendingLoads > 0}
        label={routeBusy?.label || "Loading…"}
        sub={routeBusy?.sub || "settle"}
      />
      <div
        className="app-shell"
        style={
          panel === "billing"
            ? {
                display: "flex",
                flexDirection: "row",
                alignItems: "stretch",
                height: "100%",
                maxHeight: "100%",
                overflow: "hidden",
              }
            : panel === "consult" && consultView === "hub"
              ? {
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "stretch",
                  height: "100%",
                  maxHeight: "100%",
                  overflow: "hidden",
                  background: "var(--sw-bg)",
                }
              : panel === "settings"
                ? {
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "stretch",
                    height: "100%",
                    maxHeight: "100%",
                    overflow: "hidden",
                    background: "var(--sw-bg)",
                  }
                : {
                    display: "flex",
                    flexDirection: "row",
                    alignItems: "stretch",
                    minHeight: "100vh",
                    background: "var(--sw-bg)",
                  }
        }
      >
        <Sidebar
          user={user}
          role={role}
          panel={panel}
          boardCount={boardCount}
          onNav={goPanel}
          onLogout={onLogout}
          swMode={swMode}
          clinicDesk={panel === "consult" && consultView === "chat"}
          onAppointmentsHub={() => {
            setPanel("consult");
            setConsultView("hub");
            setApptMode("hub");
            router.push("/platform/appointments");
          }}
        />

        <main
          className={`app-main${panel === "consult" && consultView === "chat" ? " sw-clinic-main" : ""}`}
          style={{
            flex: "1 1 auto",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            background:
              panel === "consult" && consultView === "chat"
                ? undefined
                : "var(--sw-bg)",
          }}
        >
          {!(panel === "consult" && consultView === "chat") && (
          <Topbar
            title={title}
            sub={sub}
            panel={panel}
            role={role}
            user={user}
            swMode={swMode}
            onToggleSwMode={toggleSwMode}
            onProfile={() => goPanel("profile")}
            onBackToSettings={() => goPanel("settings")}
            accountRole={accountRole}
            onSwitchRole={onSwitchRole}
            onOpenHub={onOpenHub}
            unread={unread}
            notifs={notifs}
            notifOpen={notifOpen}
            onToggleNotif={() => setNotifOpen((o) => !o)}
            onReadAll={markAllNotifsRead}
            onNotifClick={onNotifClick}
            showSaveProfile={panel === "profile"}
            savingProfile={savingProfile}
            onSaveProfile={() => {
              const fake = { preventDefault() {} } as React.FormEvent;
              void saveProfile(fake);
            }}
          />
          )}

          <div className="app-content">
            <DashboardPanel
              active={panel === "dashboard"}
              role={role}
              user={user}
              doctors={doctors}
              notifs={notifs}
              onNav={goPanel}
              stats={dashStats}
              posts={posts}
              tips={tips}
              onJoinVisit={(id) => {
                setConsultView("chat");
                setPanel("consult");
                void openConsultChat(id);
              }}
              onReschedule={(doctorId) => {
                if (role === "doctor") {
                  setApptMode("hub");
                  setConsultView("hub");
                  setPanel("consult");
                  router.push("/platform/appointments");
                  return;
                }
                setBookDoctorId(doctorId || null);
                setApptMode("book");
                setConsultView("hub");
                setPanel("consult");
              }}
              onNotifClick={onNotifClick}
              onLoadDoctors={role === "patient" ? loadDoctorsForPatient : () => loadDoctorsOrPatients(role)}
            />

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
                router.push("/platform/appointments/book");
              }}
            />

            <SoftAppointments
              active={panel === "consult" && consultView === "hub"}
              userId={user.id}
              doctors={doctors}
              mode={apptMode}
              bookDoctorId={bookDoctorId}
              canBook={role === "patient"}
              onMode={(m) => {
                setApptMode(m);
                router.push(m === "book" ? "/platform/appointments/book" : "/platform/appointments");
              }}
              onJoin={(id) => void openConsultChat(id)}
              onToast={showToast}
              onLoadDoctors={loadDoctorsForPatient}
            />

            <ConsultPanel
              active={panel === "consult" && consultView === "chat"}
              consult={consult}
              conversations={conversations}
              onSelectConsult={(id) => void openConsultChat(id)}
              onBackToHub={() => {
                setConsultView("hub");
                router.push("/platform/appointments");
              }}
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
              <SoftHealthRecords active={panel === "records"} onOpenHub={onOpenHub} />
            )}
            <SoftReminders active={panel === "reminders"} onToast={showToast} />
            <SoftBilling
              active={panel === "billing"}
              onToast={showToast}
              verifySessionId={billingVerifySession}
              userName={user.name}
            />
            <SoftMessages
              active={panel === "messages"}
              userId={user.id}
              role={role}
              boardActive={false}
              posts={posts}
              postsError={postsError}
              boardCount={boardCount}
              onOpenChat={(id) => openConsultChat(id)}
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

            <EarningsPanel active={panel === "earnings"} tips={tips} error={tipsError} agg={earnings} />

            <SettingsPanel
              active={panel === "settings"}
              onToast={showToast}
              onProfile={() => goPanel("profile")}
            />
          </div>
        </main>
      </div>

      <TipModal
        state={tipModal}
        onClose={() => setTipModal((t) => ({ ...t, open: false }))}
        onSelect={(amount, custom) => setTipModal((t) => ({ ...t, amount, custom }))}
        onSend={sendTip}
      />

      <NewPostModal
        state={newPost}
        onClose={() => setNewPost((p) => ({ ...p, open: false }))}
        onTitleChange={(title) => setNewPost((p) => ({ ...p, title }))}
        onBodyChange={(body) => setNewPost((p) => ({ ...p, body }))}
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
  user: _user,
  role,
  panel,
  boardCount,
  onNav,
  onLogout,
  clinicDesk = false,
  onAppointmentsHub,
  swMode = "light",
}: {
  user: PlatformUser;
  role: Role;
  panel: PanelName;
  boardCount: number;
  onNav: (p: PanelName) => void;
  onLogout: () => void;
  clinicDesk?: boolean;
  onAppointmentsHub?: () => void;
  swMode?: SwColorMode;
}) {
  const { navSrc } = useDailyBotany();
  const breathQuote = useDailyBreathQuote();
  const softIcon = (name: keyof typeof SoftIcons) => (
    <span className="sni-icon sw-line-ico">{SoftIcons[name]}</span>
  );
  const softNav = (
    name: PanelName,
    icon: keyof typeof SoftIcons,
    label: string,
    badge?: number,
    opts?: { onClick?: () => void; active?: boolean }
  ) => {
    const on = Boolean(opts?.active || (opts?.active == null && panel === name && !opts?.onClick));
    return (
      <button
        type="button"
        className={`sni${on ? " on" : ""}`}
        onClick={() => (opts?.onClick ? opts.onClick() : onNav(name))}
        data-tour={`nav-${name}`}
      >
        {softIcon(icon)}
        {label}
        {badge != null && badge > 0 ? <span className="sni-badge">{badge}</span> : null}
        {on && !clinicDesk ? (
          // eslint-disable-next-line @next/next/no-img-element -- daily botanical prop
          <img src={navSrc} alt="" className="sw-nav-sprig" aria-hidden draggable={false} />
        ) : null}
      </button>
    );
  };

  return (
    <aside className={`app-sidebar sw-patient-side${clinicDesk ? " sw-clinic-side" : ""}`}>
      {clinicDesk && (
        <div className="sw-clinic-clip-note" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/clinic-desk/paperclip.svg" alt="" className="sw-clinic-clip" />
          <span>Option 2 Clinic Desk</span>
        </div>
      )}
      <div className="sidebar-header">
        {clinicDesk ? (
          <div className="sw-brand">
            <div className="sw-lotus" aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/clinic-desk/logo-leaf.svg" alt="" width={28} height={40} />
            </div>
            <div className="sw-brand-text">
              <strong>Soft Wellness</strong>
              <span>Online Consultation</span>
            </div>
          </div>
        ) : (
          <div className="sw-brand sw-brand-wreath-wrap" aria-label="Soft Wellness">
            <SoftWellnessCircledBrand size={148} dark={swMode === "dark"} />
          </div>
        )}
      </div>
      <nav className="sidebar-nav">
        {clinicDesk ? (
          <>
            {softNav("consult", "appointments", "Consultation", undefined, { active: true })}
            {softNav("consult", "appointments", "My Appointments", undefined, {
              onClick: onAppointmentsHub,
              active: false,
            })}
          </>
        ) : (
          <>
            {softNav("dashboard", "dashboard", "Dashboard")}
            {MARKETPLACE_ENABLED ? softNav("consult", "appointments", "Appointments") : null}
            {SHOW_HEALTH_RECORDS_NAV && role === "patient"
              ? softNav("records", "records", "Health Records")
              : null}
            {MARKETPLACE_ENABLED
              ? softNav("doctors", "careTeam", role === "doctor" ? "My Patients" : "Care Team")
              : null}
            {MARKETPLACE_ENABLED ? softNav("billing", "billing", "Billing") : null}
            {MARKETPLACE_ENABLED ? softNav("messages", "messages", "Messages", boardCount) : null}
            {softNav("reminders", "reminders", "Reminders")}
            {softNav("settings", "settings", "Settings")}
            <button type="button" className="sni" onClick={onLogout}>
              {softIcon("logout")}
              Log out
            </button>
          </>
        )}
      </nav>
      {clinicDesk ? (
        <div className="sw-clinic-side-foot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/clinic-desk/leaf-mark.svg" alt="" width={18} height={18} />
          <span>You matter. We&apos;re here.</span>
        </div>
      ) : (
        <div className="sw-breath-card">
          <p>{breathQuote}</p>
          <SprigThree size={28} />
        </div>
      )}
    </aside>
  );
}

/* ════════════════════════════ TOPBAR ════════════════════════════ */
function Topbar({
  title,
  sub,
  panel,
  role,
  user,
  swMode = "light",
  onToggleSwMode,
  onProfile,
  onBackToSettings,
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
  panel: PanelName;
  role: Role;
  user: PlatformUser;
  swMode?: SwColorMode;
  onToggleSwMode?: () => void;
  onProfile: () => void;
  onBackToSettings?: () => void;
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
  const trsBtn = (r: Role, label: React.ReactNode) => {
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
  const softTitleMap: Partial<Record<PanelName, Parameters<typeof SoftNavGlyph>[0]["name"]>> = {
    dashboard: "dashboard",
    consult: "appointments",
    records: "records",
    doctors: "careTeam",
    billing: "billing",
    messages: "messages",
    reminders: "reminders",
    settings: "settings",
    profile: "settings",
    board: "messages",
    earnings: "billing",
  };
  const softTitleName = softTitleMap[panel] || "dashboard";
  const { vineSrc } = useDailyBotany();
  /** Settings + Profile match the calm mock: title + who menu (no hub clutter). */
  const quietChrome = panel === "settings" || panel === "profile";
  const showBack = panel === "profile" && Boolean(onBackToSettings);

  return (
    <header className={`app-topbar sw-botany-topbar${quietChrome ? " sw-topbar-quiet" : ""}`}>
      <VineHeader src={vineSrc} />
      {title ? (
        <div className="page-title-area sw-top-title">
          {showBack ? (
            <button type="button" className="sw-top-back" onClick={onBackToSettings} aria-label="Back to Settings">
              <span aria-hidden>←</span>
              <span className="sw-top-back-text">Settings</span>
            </button>
          ) : null}
          <span className="sw-topbar-mod-ico" aria-hidden>
            <SoftNavGlyph name={softTitleName} size={22} />
          </span>
          <div className="sw-top-title-copy">
            <h2>{title}</h2>
            <p>{sub}</p>
          </div>
        </div>
      ) : (
        <div className="page-title-area" aria-hidden />
      )}
      <div className="topbar-actions">
        {!quietChrome && showSaveProfile ? (
          <button type="button" className="sw-save-btn" disabled={savingProfile} onClick={onSaveProfile}>
            {savingProfile ? (
              "Saving…"
            ) : (
              <>
                <IconSave size={14} /> Save health profile
              </>
            )}
          </button>
        ) : null}
        {!quietChrome ? (
          <>
            <button type="button" className="topbar-hub-btn" onClick={onOpenHub} title="Disease Hub & MCP tools">
              <IconHub size={14} /> Medical Hub
            </button>
            {MARKETPLACE_ENABLED ? (
              <div className="topbar-role-switch" role="group" aria-label="Doctor or Patient view">
                {trsBtn(
                  "doctor",
                  <>
                    <IconStethoscope size={14} /> Doctor
                  </>
                )}
                {trsBtn(
                  "patient",
                  <>
                    <IconUser size={14} /> Patient
                  </>
                )}
              </div>
            ) : null}
            <div className="sw-notif-wrap" style={{ position: "relative" }}>
              <button type="button" className="notif-btn" title="Notifications" onClick={onToggleNotif}>
                <IconBell size={18} />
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
                <div className="sw-notif-panel" role="dialog" aria-label="Notifications">
                  <div className="sw-notif-panel-head">
                    <strong>Notifications</strong>
                    {unread > 0 && (
                      <button type="button" onClick={onReadAll}>
                        Mark all read
                      </button>
                    )}
                  </div>
                  {notifs.length === 0 ? (
                    <div className="sw-notif-empty">No notifications yet</div>
                  ) : (
                    notifs.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        className={`sw-notif-item${n.read ? "" : " unread"}`}
                        onClick={() => onNotifClick(n)}
                      >
                        <div className="sw-notif-item-title">{n.title}</div>
                        {n.body && <div className="sw-notif-item-body">{n.body}</div>}
                        <div className="sw-notif-item-time">{new Date(n.createdAt).toLocaleString()}</div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </>
        ) : null}
        {quietChrome && showSaveProfile ? (
          <button type="button" className="sw-save-btn sw-save-btn-quiet" disabled={savingProfile} onClick={onSaveProfile}>
            {savingProfile ? "Saving…" : "Save"}
          </button>
        ) : null}
        {SHOW_SW_THEME_TOGGLE ? (
          <button
            type="button"
            className="sw-theme-toggle"
            onClick={onToggleSwMode}
            title={swMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-label={swMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-pressed={swMode === "dark"}
          >
            {swMode === "dark" ? <IconSun size={16} /> : <IconMoon size={16} />}
            <span>{swMode === "dark" ? "Light" : "Dark"}</span>
          </button>
        ) : null}
        <button type="button" className="sw-top-who" onClick={onProfile} title="Open profile">
          <span className="sw-top-leaf-av" aria-hidden>
            <AvatarLeaf size={24} />
          </span>
          <span className="sw-top-who-text">
            <strong>{user.name || (role === "doctor" ? "Doctor" : "Patient")}</strong>
            <em>{role === "doctor" ? "Doctor" : "Patient"}</em>
          </span>
          <IconChevronDown size={14} />
        </button>
      </div>
    </header>
  );
}

/* ════════════════════════════ DASHBOARD ════════════════════════════ */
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

function DashboardPanel({
  active,
  role,
  user,
  doctors,
  notifs,
  onNav,
  stats,
  posts,
  tips,
  onJoinVisit,
  onReschedule,
  onNotifClick,
  onLoadDoctors,
}: {
  active: boolean;
  role: Role;
  user: PlatformUser | null;
  doctors: DoctorCard[];
  notifs: NotifRow[];
  onNav: (p: PanelName) => void;
  stats: DashStats | null;
  posts: BoardPost[];
  tips: ReceivedTip[];
  onJoinVisit: (consultId: string) => void;
  onReschedule: (doctorId?: string) => void;
  onNotifClick: (n: NotifRow) => void;
  onLoadDoctors: () => void;
}) {
  const v = (n?: number | null) => (stats && n != null ? String(n) : "—");
  const pendingQ = posts.filter((p) => (p.doctorReplies?.length || 0) === 0).slice(0, 4);

  if (user) {
    return (
      <SoftHomeDashboard
        active={active}
        userId={user.id}
        userName={user.name}
        doctors={doctors}
        notifs={notifs}
        canBook={role === "patient"}
        onNav={(p) => onNav(p)}
        onJoinVisit={onJoinVisit}
        onReschedule={onReschedule}
        onNotifClick={onNotifClick}
        onLoadDoctors={onLoadDoctors}
      />
    );
  }

  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div>
        <div className="grid4" style={{ marginBottom: 20 }}>
          <StatCard
            icon={<IconStethoscope size={18} />}
            bg="var(--teal-l)"
            val={v(stats?.consultations)}
            lbl="Total consultations"
            chg={`${stats?.activeConsultations ?? 0} active`}
            chgColor="var(--green)"
          />
          <StatCard
            icon={<IconChat size={18} />}
            bg="var(--violet-l)"
            val={v(stats?.replies)}
            lbl="Board replies given"
            chgColor="var(--green)"
          />
          <StatCard
            icon={<IconBilling size={18} />}
            bg="var(--gold-l)"
            val={stats ? rupee(stats.tipsReceivedTotal) : "—"}
            lbl="Total tips received"
            chg={`${stats?.tipsReceivedCount ?? 0} tips`}
            chgColor="var(--green)"
          />
          <StatCard
            icon={<IconSparkle size={18} />}
            bg="var(--rose-l)"
            val={stats?.rating != null ? String(stats.rating) : "—"}
            lbl="Patient rating"
            chg={`Based on ${stats?.ratingCount ?? 0} reviews`}
            chgColor="var(--ink3)"
          />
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
                  onClick={() => onNav("messages")}
                >
                  <SoftIconBadge tone="sage" size={28}>
                    <IconBoardAsk size={14} />
                  </SoftIconBadge>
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
                    <span className="ds" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <IconSparkle size={12} /> {d.rating}
                    </span>
                    <span className="ds" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <IconChat size={12} /> {d.consults}
                    </span>
                    {availDot(d.status)}
                  </div>
                </div>
                <button className="doctor-action" onClick={() => onConsult(d.id, d.name, d.initials, d.specialty)}>
                  Consult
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
                Message
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════ CONSULT ════════════════════════════ */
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
function EarningsPanel({ active, tips, error, agg }: { active: boolean; tips: ReceivedTip[]; error: string | null; agg: EarningsAgg | null }) {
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
function SettingsPanel({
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

  // Google-linked accounts confirm a change with a recent sign-in instead (older
  // ones carry a random password nobody knows), so only password-only accounts are asked.
  const asksCurrentPassword = passwordSet === true && !hasGoogle;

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
    // Without the current password the server accepts a sign-in from the last 10 minutes.
    const needsCurrent = asksCurrentPassword;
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
              {asksCurrentPassword ? (
                <>
                  <h3>Change password</h3>
                  <p>Enter your current password, then choose a new one.</p>
                </>
              ) : (
                <>
                  <h3>Set a password</h3>
                  <p>
                    {hasGoogle
                      ? "You signed up with Google. Set a password here so you can also sign in with email. For your safety this works within 10 minutes of signing in."
                      : "Create a strong password to keep your account secure."}
                  </p>
                </>
              )}
            </div>
          </div>
          {asksCurrentPassword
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
              : asksCurrentPassword
                ? "Update Password"
                : "Set password"}
          </button>
        </article>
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

function NewPostModal({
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

function Toast({ toast }: { toast: { msg: string; type: string; key: number } | null }) {
  const node = (
    <div className={`toast${toast ? " show" : ""}${toast?.type ? " " + toast.type : ""}`} key={toast?.key}>
      {toast?.msg}
    </div>
  );
  if (typeof document === "undefined") return node;
  return createPortal(<div className="platform-root platform-portal">{node}</div>, document.body);
}
