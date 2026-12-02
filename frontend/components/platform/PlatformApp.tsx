"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SIGN_OUT_FAILED, clearPlatformAuth, signOut } from "../../lib/platform-client";
import {
  platformApi,
  PlatformApiError,
  mapUser,
  authorInitials,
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
import { HomeView } from "./views/HomeView";
import { NewPostModal, TestPaymentModal, TipModal, Toast, tipAmount } from "./views/PtModals";
import {
  MAX_TIP_INR,
  NO_PAYMENTS,
  PAYMENTS_OFF,
  PaymentsActionsContext,
  PaymentsContext,
  LONG_TOAST_MS,
  PAYMENT_CONFIRM_RETRY_MS,
  hasPaymentsStatus,
  isFinalRefusal,
  isPaymentsUnavailable,
  isUnknownOutcome,
  paymentsFrom,
  tipPaymentNote,
  type PaymentsActions,
  type PaymentsStatus,
} from "./payments";
import { AppointmentsView } from "./views/AppointmentsView";
import { BillingView } from "./views/BillingView";
import { CareTeamView } from "./views/CareTeamView";
import { ConsultView } from "./views/ConsultView";
import { EarningsView } from "./views/EarningsView";
import { HealthRecordsView } from "./views/HealthRecordsView";
import { MessagesView } from "./views/MessagesView";
import { ProfileView } from "./views/ProfileView";
import { RemindersView } from "./views/RemindersView";
import { SettingsView } from "./views/SettingsView";
import type { ApptRow } from "./views/appt";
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
import { reportNutritionContext } from "../report/ElementFoods";
import { MARKETPLACE_ENABLED, PLATFORM_LABEL } from "../../lib/features";
import type { NotifRow, DashStats, EarningsAgg, RenderMsg, ConsultStatus, ConsultApiRow, ConsultDetail, ConsultState } from "./views/types";
import { PtShell, type PtNavItem } from "./pt/PtShell";
import { usePtTheme } from "./pt/theme";
import { personInitials } from "./pt/format";




/** Razorpay Checkout constructor, loaded lazily from the gateway script. */
type RazorpayCtor = new (opts: Record<string, unknown>) => { open: () => void; on?: (event: string, cb: () => void) => void };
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

/** What Razorpay Checkout hands back when it reports a payment as successful. */
type RazorpayResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };

/** Waits before each retry of GET /billing/config; the last one repeats until it answers. */
const PAYMENTS_CONFIG_RETRY_MS = [2000, 5000, 10000, 30000];
/** Razorpay took the payment but the server has not confirmed it yet (a retry or the webhook settles it). */
const TIP_CONFIRMING = "Payment received by Razorpay, still confirming. Do not pay again; it will show in Billing shortly.";
const TIP_NOT_CONFIRMED =
  "Razorpay reported the payment, but it is not confirmed yet. Do not pay again; it will show in Billing once it is confirmed.";
/**
 * The Razorpay window was closed. That proves nothing about the money: a UPI collect or QR payment
 * can still be approved afterwards, and the webhook then settles the tip.
 */
const TIP_WINDOW_CLOSED = "Payment window closed. If you completed the payment, it will show in Billing once it is confirmed; do not pay again.";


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
        val: `${other.doctor.experience}+ years`,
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
    otherId: other?.id ?? null,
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
      otherId: null,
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
    otherId: null,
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
  /** Care team "Message" may create a consultation: one at a time, so a double click cannot make two. */
  const openingMessage = useRef(false);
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

  // A tip always names who receives it: the doctor of the open consultation, or the doctor who wrote a board reply.
  const [tipModal, setTipModal] = useState<{
    open: boolean;
    doctorName: string;
    receiverId: string | null;
    replyId?: string;
    amount: number;
    custom: string;
    busy: boolean;
  }>({ open: false, doctorName: "", receiverId: null, amount: 50, custom: "", busy: false });
  // Sandbox mode: the tip waits for the person to confirm a Test payment dialog.
  // unsure: a "Complete test payment" call failed without an answer (timeout, outage), so it may have been recorded.
  const [testTip, setTestTip] = useState<{
    open: boolean;
    title: string;
    amount: number;
    busy: boolean;
    unsure: boolean;
    tipId: string;
    orderId: string;
  }>({
    open: false,
    title: "",
    amount: 0,
    busy: false,
    unsure: false,
    tipId: "",
    orderId: "",
  });
  const [payments, setPayments] = useState<PaymentsStatus>(NO_PAYMENTS);
  const [billingVerifySession, setBillingVerifySession] = useState<string | null>(null);
  const [routeBusy, setRouteBusy] = useState<{
    label: string;
    sub?: string;
    /** Path we're navigating to; the overlay waits until we actually arrive. */
    target?: string;
    /** The panel that asked for the move. Several panels share a path (Earnings and Home are both /platform). */
    panel?: PanelName;
    startedAt: number;
    floorMs: number;
  } | null>(null);
  /** In-flight loads registered by the panels (see lib/loading-gate). */
  const pendingLoads = usePendingCount();
  const [newPost, setNewPost] = useState<{ open: boolean; title: string; body: string; tags: Set<string>; posting: boolean }>(
    { open: false, title: "", body: "", tags: new Set(), posting: false }
  );

  const showToast = useCallback((msg: string, type = "", ms = 2600) => {
    setToast({ msg, type, key: Date.now() });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), ms);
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the notifications on sign-in and subscribes to new ones from the socket
    void loadNotifications();
    const off = onNotification((raw) => {
      const n = raw as unknown as NotifRow;
      setNotifs((arr) => [n, ...arr].slice(0, 50));
      setUnread((u) => u + 1);
    });
    return off;
  }, [user, loadNotifications]);

  // What the server can take in payments, once per sign-in; every Pay and Tip button follows it.
  // A failed load is retried with backoff (an outage is not "payments off"); until the first answer
  // the views show a neutral "checking" line. /billing/summary and refused payment calls update it too.
  const signedInId = user?.id ?? null;
  const paymentsLoaded = useRef(false);
  const applyPayments = useCallback((next: PaymentsStatus) => {
    paymentsLoaded.current = next.loaded;
    setPayments(next);
  }, []);
  useEffect(() => {
    if (!signedInId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- signed out there is no payments answer; signed in, this effect fetches it with retries
      applyPayments(NO_PAYMENTS);
      return;
    }
    if (!MARKETPLACE_ENABLED) {
      applyPayments(PAYMENTS_OFF);
      return;
    }
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    const load = () => {
      platformApi<{ payments?: Partial<PaymentsStatus> }>("/billing/config")
        .then((d) => {
          if (!cancelled) applyPayments(paymentsFrom(d));
        })
        .catch((e) => {
          if (cancelled) return;
          // The server answered (for example 404 while the marketplace is parked): payments are off.
          if (isFinalRefusal(e)) {
            applyPayments(PAYMENTS_OFF);
            return;
          }
          // Another reply (GET /billing/summary) may have answered meanwhile.
          if (paymentsLoaded.current) return;
          retry = setTimeout(load, PAYMENTS_CONFIG_RETRY_MS[Math.min(attempt, PAYMENTS_CONFIG_RETRY_MS.length - 1)]);
          attempt += 1;
        });
    };
    applyPayments(NO_PAYMENTS);
    load();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
  }, [signedInId, applyPayments]);

  const paymentsActions = useMemo<PaymentsActions>(
    () => ({
      fromReply: (data) => {
        if (hasPaymentsStatus(data)) applyPayments(paymentsFrom(data));
      },
      noteFailure: (e) => {
        if (!isPaymentsUnavailable(e)) return false;
        applyPayments(PAYMENTS_OFF);
        return true;
      },
    }),
    [applyPayments]
  );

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
      const d = await platformApi<Partial<EarningsAgg>>("/earnings");
      // The totals count real payments only; test tips (no money moved) come back apart.
      setEarnings({
        total: d.total ?? 0,
        thisMonth: d.thisMonth ?? 0,
        count: d.count ?? 0,
        avg: d.avg ?? 0,
        testCount: d.testCount ?? 0,
        testTotal: d.testTotal ?? 0,
      });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches the open panel's figures; the loaders set state when the reply arrives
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

  /* Opening /platform/profile directly: load the profile once the user is known (the menu path loads it in goPanel). */
  useEffect(() => {
    if (user && panelRef.current === "profile") void loadProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  /* Stripe return from Checkout (invoices + tips) */
  useEffect(() => {
    if (typeof window === "undefined" || !MARKETPLACE_ENABLED) return;
    const params = new URLSearchParams(window.location.search);
    const billing = params.get("billing");
    const panelParam = params.get("panel");
    const sessionId = params.get("session_id");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the Stripe return parameters from the URL once, after mount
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
          panel: name,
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
      showToast("Question posted — it is now on the board", "success");
      // The board view of Messages; the new question opens there.
      setPanel("board");
      if (pathname !== "/platform/messages") router.push("/platform/messages");
      await loadPosts();
      requestAnimationFrame(() => {
        document.querySelector(".pt-messages .msg-detail")?.scrollIntoView({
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
          ...(row && user ? consultMetaFromApi(row, user.id, role) : { name, sub, avatar: initials, otherId: otherUserId }),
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
      // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the URL (links, back, forward) into the panel state, which the panel buttons also set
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
      // Wait for the signed-in user (a direct link loads before it); a bad link only shows a message.
      if (appt.consultId && appt.consultId !== activeConsultId.current && user) {
        loadConsultById(appt.consultId).catch((e) => showToast((e as Error).message || "Could not open chat"));
      }
      return;
    }

    // While router.push is in flight, keep the panel goPanel already selected.
    // Without this, the old URL would snap the UI back to the previous section.
    if (routeBusy?.target && pathname !== routeBusy.target) {
      // The requested panel wins over the path: /platform is both Home and Earnings.
      const targetPanel = routeBusy.panel ?? panelFromPathname(routeBusy.target);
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
  }, [pathname, routeBusy, loadConsultById, loadPosts, loadProfile, loadDoctorsOrPatients, role, router, user, showToast]);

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
    // The same foods, help levels and context (age, pregnancy, kidneys and the rest) as the Health Journal.
    const foods = foodsSummaryText(
      nutritionForReport(r, session.detectedDiseases ?? null, { ctx: reportNutritionContext(session) })
    );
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- takes the socket's state as this subscription starts; its presence events update it after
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
      // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches the conversation list when the consult chat opens
      void loadConversations();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, user?.id, role, consultView]);

  /* ── tips ── */
  const openTipModal = useCallback((target: { receiverId: string | null; doctorName?: string; replyId?: string }) => {
    setTipModal((t) => ({
      ...t,
      open: true,
      busy: false,
      receiverId: target.receiverId,
      replyId: target.replyId,
      doctorName: target.doctorName || "your doctor",
    }));
  }, []);

  /**
   * Razorpay reported a payment: confirm it with the server. A failure here never means "not paid"
   * (the money may have moved), so it retries with backoff and tells the person not to pay again.
   * 409 means the tip was already settled (an earlier try or the webhook); 202 means Razorpay has
   * authorized but not captured the payment yet, which the webhook settles later.
   */
  const confirmRazorpayTip = useCallback(
    async (tipId: string, amount: number, resp: RazorpayResult) => {
      const body = JSON.stringify({ tipId, ...resp });
      for (let attempt = 0; ; attempt += 1) {
        try {
          const v = await platformApi<{ status?: string; pending?: boolean }>("/tips/verify", { method: "POST", body });
          if (v.status === "PAID") showToast(`₹${amount} tip confirmed, thank you!`, "gold");
          else showToast(TIP_CONFIRMING, "gold", LONG_TOAST_MS);
          return;
        } catch (e) {
          if (e instanceof PlatformApiError && e.status === 409) {
            showToast(`₹${amount} tip confirmed, thank you!`, "gold");
            return;
          }
          // The server cannot confirm payments now, or refused this one for good: retrying will not help.
          if (paymentsActions.noteFailure(e) || isFinalRefusal(e) || attempt >= PAYMENT_CONFIRM_RETRY_MS.length) {
            showToast(`${TIP_NOT_CONFIRMED} Razorpay payment ID: ${resp.razorpay_payment_id}.`, "gold", LONG_TOAST_MS);
            return;
          }
          if (attempt === 0) showToast(TIP_CONFIRMING, "gold", LONG_TOAST_MS);
          await sleep(PAYMENT_CONFIRM_RETRY_MS[attempt]);
        }
      }
    },
    [showToast, paymentsActions]
  );

  const sendingTip = useRef(false);
  const sendTip = useCallback(async () => {
    const amount = tipAmount(tipModal);
    if (amount === null) {
      showToast(`Choose a whole amount from ₹1 to ₹${MAX_TIP_INR}`);
      return;
    }
    const receiverId = tipModal.receiverId;
    if (!receiverId) {
      showToast("Open a doctor's reply or consultation first", "gold");
      setTipModal((t) => ({ ...t, open: false }));
      return;
    }
    // A ref, not only state: a quick double click lands before the busy state renders.
    if (tipModal.busy || sendingTip.current) return;
    sendingTip.current = true;
    setTipModal((t) => ({ ...t, busy: true }));
    try {
      const order = await platformApi<{
        sandbox?: boolean;
        stripe?: boolean;
        url?: string | null;
        tipId: string;
        orderId?: string | null;
        keyId?: string;
        amount: number;
        currency: string;
      }>("/tips/order", {
        method: "POST",
        body: JSON.stringify({ receiverId, amount, replyId: tipModal.replyId, note: "Patient tip" }),
      });

      // Test mode: nothing is charged; the person confirms a Test payment dialog.
      if (order.sandbox && order.orderId) {
        setTipModal((t) => ({ ...t, open: false }));
        setTestTip({
          open: true,
          busy: false,
          unsure: false,
          title: `Tip for ${tipModal.doctorName || "your doctor"}`,
          amount: order.amount,
          tipId: order.tipId,
          orderId: order.orderId,
        });
        return;
      }

      if (order.stripe && order.url) {
        setTipModal((t) => ({ ...t, open: false }));
        window.location.href = order.url;
        return;
      }

      // No gateway order means nothing can be paid: say so, never report a tip as sent.
      if (!order.orderId || !order.keyId) {
        showToast("The tip could not be started. Nothing was charged.");
        return;
      }

      const Razorpay = await loadRazorpay();
      if (!Razorpay) {
        showToast("Could not load the payment gateway. Nothing was charged.");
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
        modal: {
          ondismiss: () => showToast(TIP_WINDOW_CLOSED, "gold", LONG_TOAST_MS),
        },
        // Razorpay has taken the payment: from here on never suggest paying again.
        handler: (resp: RazorpayResult) => void confirmRazorpayTip(order.tipId, order.amount, resp),
      });
      // One attempt failed; Checkout stays open for another try on the same order, so this says nothing about the tip.
      rzp.on?.("payment.failed", () => showToast("That payment attempt failed. You can try again in the payment window."));
      rzp.open();
    } catch (e) {
      // /tips/order refused or failed: no order exists, so nothing was charged.
      if (paymentsActions.noteFailure(e)) showToast("Tips are not available yet. Nothing was charged.", "gold");
      else showToast((e as Error).message || "The tip could not be started. Nothing was charged.");
    } finally {
      sendingTip.current = false;
      setTipModal((t) => ({ ...t, busy: false }));
    }
  }, [tipModal, showToast, confirmRazorpayTip, paymentsActions]);

  const completeTestTip = useCallback(async () => {
    if (!testTip.tipId || !testTip.orderId || testTip.busy) return;
    setTestTip((t) => ({ ...t, busy: true }));
    try {
      await platformApi("/tips/sandbox/complete", {
        method: "POST",
        body: JSON.stringify({ tipId: testTip.tipId, orderId: testTip.orderId }),
      });
      setTestTip((t) => ({ ...t, open: false, busy: false }));
      showToast(`Test tip of ₹${testTip.amount} recorded. No money moved.`, "gold");
    } catch (e) {
      if (paymentsActions.noteFailure(e)) {
        setTestTip((t) => ({ ...t, open: false, busy: false }));
        showToast("Tips are not available yet. No tip was recorded.", "gold");
        return;
      }
      // 409: the tip is no longer waiting for payment (an earlier try that timed out on this side, for example).
      if (e instanceof PlatformApiError && e.status === 409) {
        setTestTip((t) => ({ ...t, open: false, busy: false, unsure: false }));
        showToast("This test tip was already settled. Billing shows its status. No money moved.", "gold");
        return;
      }
      const unsure = isUnknownOutcome(e);
      setTestTip((t) => ({ ...t, busy: false, unsure: t.unsure || unsure }));
      showToast(
        unsure
          ? "The test payment could not be confirmed. Try again, or close this and check Billing."
          : (e as Error).message || "The test payment failed. No tip was recorded."
      );
    }
  }, [testTip, showToast, paymentsActions]);

  /** Closing the test payment dialog: ignored while a call is in flight, and honest when an earlier call went unanswered. */
  const closeTestTip = useCallback(() => {
    if (testTip.busy) return;
    setTestTip((t) => ({ ...t, open: false }));
    if (testTip.unsure) showToast("Test payment closed. If it went through, the tip shows in Billing. No money moved.", "gold");
    else showToast("Test payment cancelled. No tip was recorded.", "gold");
  }, [testTip.busy, testTip.unsure, showToast]);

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

  const { theme: ptTheme } = usePtTheme();
  const toggleNotifs = useCallback(() => setNotifOpen((o) => !o), []);
  const closeNotifs = useCallback(() => setNotifOpen(false), []);

  const navItems: PtNavItem[] = [
    { key: "dashboard", label: "Home", icon: "home" },
    ...(MARKETPLACE_ENABLED
      ? ([
          { key: "consult", label: "Appointments", icon: "calendar" },
          {
            key: "doctors",
            label: role === "doctor" ? "My patients" : "Care team",
            icon: role === "doctor" ? "users" : "stethoscope",
          },
          { key: "messages", label: "Messages", icon: "messages" },
          // Billing is patients' invoices; a doctor's own money (tips received) is under Earnings.
          role === "doctor"
            ? { key: "earnings", label: "Earnings", icon: "wallet" }
            : { key: "billing", label: "Billing", icon: "receipt" },
        ] as PtNavItem[])
      : []),
    ...(SHOW_HEALTH_RECORDS_NAV && role === "patient"
      ? ([{ key: "records", label: "Health records", icon: "file" }] as PtNavItem[])
      : []),
    { key: "reminders", label: "Reminders", icon: "alarm" },
  ];
  const accountNavItems: PtNavItem[] = [{ key: "settings", label: "Settings", icon: "settings" }];

  if (!user) {
    return <AppLoadingOverlay busy label="Loading platform…" />;
  }

  return (
    <PaymentsContext.Provider value={payments}>
    <PaymentsActionsContext.Provider value={paymentsActions}>
    <div className="pt" data-pt={ptTheme} data-role={role}>
      <AppLoadingOverlay
        busy={Boolean(routeBusy) || pendingLoads > 0}
        label={routeBusy?.label || "Loading…"}
        sub={routeBusy?.sub || "settle"}
      />
      <PtShell
        user={{ name: user.name, initials: personInitials(user.name, user.initials) }}
        role={role}
        accountRole={accountRole}
        nav={navItems}
        accountNav={accountNavItems}
        active={panel === "profile" ? "settings" : panel === "board" ? "messages" : panel}
        areaLabel={PLATFORM_LABEL}
        onNav={goPanel}
        onProfile={() => goPanel("profile")}
        onLogout={onLogout}
        onOpenHub={onOpenHub}
        showRoleSwitch={MARKETPLACE_ENABLED}
        onSwitchRole={onSwitchRole}
        notif={{
          unread,
          items: notifs,
          open: notifOpen,
          onToggle: toggleNotifs,
          onClose: closeNotifs,
          onReadAll: markAllNotifsRead,
          onItem: (n) => onNotifClick(n as NotifRow),
        }}
      >
        <HomeView
          active={panel === "dashboard"}
          role={role}
          userId={user.id}
          userName={user.name}
          doctors={doctors}
          stats={dashStats}
          onNav={(p) => goPanel(p)}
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
            router.push("/platform/appointments/book");
          }}
          onLoadDoctors={role === "patient" ? loadDoctorsForPatient : () => loadDoctorsOrPatients(role)}
          onAskQuestion={() => setNewPost((p) => ({ ...p, open: true }))}
        />
        <ProfileView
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

        <CareTeamView
          active={panel === "doctors"}
          role={role}
          doctors={doctors}
          patients={patients}
          error={listError}
          onMessage={(id, name, initials, subText) => {
            if (openingMessage.current) return;
            openingMessage.current = true;
            void (async () => {
              try {
                if (role === "doctor") {
                  await startConsult(id, name, initials, subText);
                  return;
                }
                const data = await platformApi<{ consultation?: { id: string } }>("/consultations/book", {
                  method: "POST",
                  body: JSON.stringify({ doctorId: id }),
                });
                if (data.consultation?.id) await openConsultChat(data.consultation.id);
              } catch (e) {
                showToast((e as Error).message || "Could not open message");
              } finally {
                openingMessage.current = false;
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

        <AppointmentsView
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

        <ConsultView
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
          onOpenTip={openTipModal}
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

        {role === "patient" && <HealthRecordsView active={panel === "records"} onOpenHub={onOpenHub} />}
        <RemindersView active={panel === "reminders"} onToast={showToast} />
        <BillingView
          active={panel === "billing"}
          onToast={showToast}
          verifySessionId={billingVerifySession}
          userName={user.name}
          role={role}
          onOpenEarnings={() => goPanel("earnings")}
        />
        <MessagesView
          active={panel === "messages" || panel === "board"}
          userId={user.id}
          role={role}
          boardActive={panel === "board"}
          posts={posts}
          postsError={postsError}
          boardCount={boardCount}
          onOpenChat={(id) => openConsultChat(id)}
          onShowBoard={() => loadPosts()}
          onFindDoctor={() => goPanel("doctors")}
          board={{
            role,
            posts,
            error: postsError,
            openPosts,
            replyInputs,
            commentInputs,
            onReplyInput: (id, v) => setReplyInputs((p) => ({ ...p, [id]: v })),
            onCommentInput: (id, v) => setCommentInputs((p) => ({ ...p, [id]: v })),
            onToggle: toggleReplies,
            onLike: likePost,
            onSubmitReply: submitReply,
            onSubmitComment: submitComment,
            onOpenTip: openTipModal,
            onConsultFromReply: (postId, r) =>
              startConsult(r.doctorId, r.doctor || "Doctor", r.initials || "DR", r.specialty || "Physician", postId, r.id),
            onNewPost: () => setNewPost((p) => ({ ...p, open: true })),
          }}
        />

        <EarningsView active={panel === "earnings"} tips={tips} error={tipsError} agg={earnings} />

        <SettingsView active={panel === "settings"} onToast={showToast} onProfile={() => goPanel("profile")} />
      </PtShell>

      <TipModal
        state={tipModal}
        available={payments.tips}
        note={tipPaymentNote(payments)}
        onClose={() => setTipModal((t) => ({ ...t, open: false }))}
        onSelect={(amount, custom) => setTipModal((t) => ({ ...t, amount, custom }))}
        onSend={sendTip}
      />

      <TestPaymentModal state={testTip} onClose={closeTestTip} onConfirm={completeTestTip} />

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
    </PaymentsActionsContext.Provider>
    </PaymentsContext.Provider>
  );
}
