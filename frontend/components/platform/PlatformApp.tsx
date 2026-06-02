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
  | "settings";

const DEMO_PENDING = [
  { title: "Persistent elevated ALT and fatigue for 3 months", author: "Priya Rajan", time: "2 hours ago", icon: "🍃" },
  { title: "Unexplained shortness of breath and chest tightness at rest", author: "Rajesh Kumar", time: "5 hours ago", icon: "❤️" },
  { title: "HbA1c 9.4 despite being on Metformin 1000mg for 6 months", author: "Sunita Nair", time: "1 day ago", icon: "🩸" },
];

const DEMO_EARNINGS = [
  { patient: "Priya Rajan", initials: "PR", amount: "₹200", type: "Consultation tip", time: "Today, 10:15 AM" },
  { patient: "Rajesh Kumar", initials: "RK", amount: "₹500", type: "Board reply tip", time: "Yesterday, 3:20 PM" },
  { patient: "Sunita Nair", initials: "SN", amount: "₹100", type: "Board reply tip", time: "2 days ago" },
  { patient: "Ankit Gupta", initials: "AG", amount: "₹1,000", type: "Consultation tip", time: "3 days ago" },
  { patient: "Deepa Verma", initials: "DV", amount: "₹200", type: "Board reply tip", time: "4 days ago" },
];

type DemoMsg = { from: "doctor" | "patient"; text: string; time: string };
const DEMO_CONSULT_MSGS: DemoMsg[] = [
  { from: "patient", text: "Hello Dr. Sharma, thank you for your detailed reply on the board. I have been concerned about my liver test results. Can you help me understand what the next steps should be?", time: "10:02 AM" },
  { from: "doctor", text: "Hello Priya, of course. I reviewed your case — the combination of Type 2 Diabetes with elevated ALT at 78 is very suggestive of NAFLD (non-alcoholic fatty liver disease). This is very common in diabetic patients. Tell me, have you done an abdominal ultrasound recently?", time: "10:05 AM" },
  { from: "patient", text: "No, I have not. My GP only did the blood tests. Should I get one done urgently?", time: "10:07 AM" },
  { from: "doctor", text: "Yes — an ultrasound is the first step. It is non-invasive, inexpensive, and will tell us if there is fat in the liver and whether the liver size is enlarged. In parallel, I would like you to get an AST test alongside your ALT, and a fasting lipid profile. These together will give us the full picture.", time: "10:09 AM" },
  { from: "patient", text: "Okay, I will schedule that this week. One more thing — my HbA1c is 7.2. Is that contributing to the liver issue?", time: "10:12 AM" },
  { from: "doctor", text: "Absolutely. Elevated blood glucose over time leads to fat deposition in liver cells (hepatocytes). The good news is that improving your HbA1c to below 7 often leads to significant improvement in liver enzymes as well. So controlling your diabetes IS treating your liver. I will send you a brief management plan.", time: "10:14 AM" },
];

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
  consult: { t: "Online Consultation", s: "Secure encrypted messaging" },
  earnings: { t: "Earnings", s: "Tips and consultation fees received" },
  settings: { t: "Settings", s: "Manage your account preferences" },
};

/* render-model for consultation messages (demo or live) */
type RenderMsg = { mine: boolean; text: string; time: string; avatar?: "doc" | "pat"; avatarText?: string };

type ConsultState = {
  name: string;
  sub: string;
  cardTitle: string;
  avatar: string;
  status: string;
  messages: RenderMsg[];
};

function demoConsultFor(role: Role): ConsultState {
  const messages: RenderMsg[] = DEMO_CONSULT_MSGS.map((m) => ({
    mine: m.from === role,
    text: m.text,
    time: m.time,
    avatar: m.from === "doctor" ? "doc" : "pat",
    avatarText: m.from === "doctor" ? "AS" : "PR",
  }));
  if (role === "patient") {
    return {
      name: "Dr. Arjun Sharma",
      sub: "Hepatologist · Delhi",
      cardTitle: "Doctor Details",
      avatar: "AS",
      status: "Online — Hepatologist",
      messages,
    };
  }
  return {
    name: "Priya Rajan",
    sub: "28 yrs · Mumbai",
    cardTitle: "Patient Details",
    avatar: "PR",
    status: "Online — Hepatologist",
    messages,
  };
}

function hasThread(p: BoardPost): boolean {
  return (p.doctorReplies?.length || 0) + (p.comments?.length || 0) > 0;
}

/* ════════════════════════════ MAIN COMPONENT ════════════════════════════ */
export default function PlatformApp() {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === "light";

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
  const activeConsultId = useRef<string | null>(null);
  const activeOtherUserId = useRef<string | null>(null);
  const [consultInput, setConsultInput] = useState("");
  const chatBoxRef = useRef<HTMLDivElement | null>(null);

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
        setProfile(data.profile);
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
      if (name === "board") loadPosts();
      if (name === "profile" && role === "patient") loadProfile();
      if (name === "doctors") loadDoctorsOrPatients(role);
      if (name === "earnings" && role === "doctor") loadEarnings();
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
    (msgs: ConsultMessage[]) =>
      msgs.map<RenderMsg>((m) => ({
        mine: m.senderId === user?.id,
        text: m.body,
        time: new Date(m.sentAt).toLocaleString(),
      })),
    [user]
  );

  const startConsult = useCallback(
    async (otherUserId: string, name: string, initials: string, sub: string, postId?: string, replyId?: string) => {
      activeOtherUserId.current = otherUserId;
      try {
        const payload: Record<string, unknown> = { otherUserId };
        if (postId) payload.postId = postId;
        if (replyId) payload.replyId = replyId;
        const data = await platformApi<{ consultation?: { id: string; messages?: ConsultMessage[] } }>(
          "/consultations/start",
          { method: "POST", body: JSON.stringify(payload) }
        );
        activeConsultId.current = data.consultation?.id ?? null;
        setConsult((c) => ({
          ...c,
          name,
          sub,
          avatar: initials,
          cardTitle: role === "patient" ? "Doctor Details" : "Patient Details",
          messages: renderConsultMessages(data.consultation?.messages || []),
        }));
        setPanel("consult");
      } catch (e) {
        showToast((e as Error).message || "Could not start consultation");
      }
    },
    [role, renderConsultMessages, showToast]
  );

  const sendConsultMsg = useCallback(async () => {
    const text = consultInput.trim();
    if (!text || !activeConsultId.current) return;
    setConsultInput("");
    try {
      await platformApi("/consultations/" + activeConsultId.current + "/message", {
        method: "POST",
        body: JSON.stringify({ body: text }),
      });
      setConsult((c) => ({ ...c, messages: [...c.messages, { mine: true, text, time: "Just now" }] }));
    } catch (e) {
      showToast((e as Error).message || "Send failed");
    }
  }, [consultInput, showToast]);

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
    try {
      await platformApi("/tips", {
        method: "POST",
        body: JSON.stringify({ receiverId: activeOtherUserId.current, amount, note: "Patient tip" }),
      });
      setTipModal((t) => ({ ...t, open: false }));
      showToast("₹" + amount + " sent", "gold");
    } catch (e) {
      showToast((e as Error).message || "Tip failed");
    }
  }, [tipModal, showToast]);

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
          }),
        });
        if (data.user) setUser(mapUser(data.user as { id: string; name: string; role?: string }));
        showToast(data.message || "Saved to database", "success");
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
  const title = panel === "doctors" ? (role === "doctor" ? "My Patients" : "Find Doctors") : meta.t || panel;
  const sub =
    panel === "doctors"
      ? role === "doctor"
        ? "Patients you are consulting with"
        : "Connect with verified specialists"
      : meta.s;

  if (!user) {
    return (
      <div className="platform-root" data-theme={theme}>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <p className="muted">Loading platform…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="platform-root" data-theme={theme}>
      <div className="app-shell">
        <Sidebar
          user={user}
          role={role}
          panel={panel}
          boardCount={boardCount}
          onNav={goPanel}
          onLogout={onLogout}
        />

        <main className="app-main">
          <Topbar
            title={title}
            sub={sub}
            isLight={isLight}
            onToggleTheme={toggleTheme}
            role={role}
            accountRole={accountRole}
            onSwitchRole={onSwitchRole}
            onOpenHub={onOpenHub}
          />

          <div className="app-content">
            <DashboardPanel active={panel === "dashboard"} role={role} onNav={goPanel} />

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

            <DoctorsPanel
              active={panel === "doctors"}
              role={role}
              doctors={doctors}
              patients={patients}
              error={listError}
              onConsult={(id, name, initials, subText) => startConsult(id, name, initials, subText)}
            />

            <ConsultPanel
              active={panel === "consult"}
              consult={consult}
              chatRef={chatBoxRef}
              input={consultInput}
              onInput={setConsultInput}
              onSend={sendConsultMsg}
              onOpenTip={() => openTipModal()}
            />

            <EarningsPanel active={panel === "earnings"} tips={tips} error={tipsError} />

            <SettingsPanel active={panel === "settings"} onToast={showToast} />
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
}: {
  user: PlatformUser;
  role: Role;
  panel: PanelName;
  boardCount: number;
  onNav: (p: PanelName) => void;
  onLogout: () => void;
}) {
  const isDoctor = role === "doctor";
  const navBtn = (name: PanelName, icon: string, label: string, badge?: number, extra?: CSSProperties) => (
    <button className={`sni${panel === name ? " on" : ""}`} onClick={() => onNav(name)} style={extra}>
      <span className="sni-icon">{icon}</span>
      {label}
      {badge != null && <span className="sni-badge">{badge}</span>}
    </button>
  );
  return (
    <aside className="app-sidebar">
      <div className="sidebar-header">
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
        <div className="nav-sec-lbl">Main</div>
        {navBtn("dashboard", "📊", "Dashboard")}
        {navBtn("profile", "👤", "My Profile")}
        <button className={`sni${panel === "board" ? " on" : ""}`} onClick={() => onNav("board")}>
          <span className="sni-icon">📋</span>
          <span>{isDoctor ? "Disease Board" : "My Questions"}</span>
          <span className="sni-badge">{boardCount}</span>
        </button>
        {navBtn("doctors", "🩺", isDoctor ? "My Patients" : "Find Doctors")}
        {navBtn("consult", "💬", "Consultations")}
        <div className="nav-sec-lbl" style={{ marginTop: 6 }}>
          Account
        </div>
        {isDoctor && navBtn("earnings", "💰", "Earnings")}
        {navBtn("settings", "⚙️", "Settings")}
        <button className="sni" onClick={onLogout}>
          <span className="sni-icon">🚪</span>Sign out
        </button>
      </nav>
      <div className="sidebar-footer">
        <div
          className="verified-badge"
          style={isDoctor ? undefined : { background: "var(--violet-l)" }}
        >
          <span className="vb-dot" style={isDoctor ? undefined : { background: "var(--violet)" }} />
          <span>{isDoctor ? "Verified Doctor" : "Active patient"}</span>
        </div>
      </div>
    </aside>
  );
}

/* ════════════════════════════ TOPBAR ════════════════════════════ */
function Topbar({
  title,
  sub,
  isLight,
  onToggleTheme,
  role,
  accountRole,
  onSwitchRole,
  onOpenHub,
}: {
  title: string;
  sub: string;
  isLight: boolean;
  onToggleTheme: () => void;
  role: Role;
  accountRole: Role | null;
  onSwitchRole: (r: Role) => void;
  onOpenHub: () => void;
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
      <div className="page-title-area">
        <h2>{title}</h2>
        <p>{sub}</p>
      </div>
      <div className="topbar-actions">
        <button
          type="button"
          className="platform-theme-toggle"
          onClick={onToggleTheme}
          title="Toggle dark / light theme (syncs with Medical Hub)"
          aria-label="Toggle theme"
        >
          <span className="ptt-track" aria-hidden>
            <span className={`ptt-thumb${isLight ? " light" : ""}`} />
          </span>
          <span className="ptt-label">{isLight ? "Light" : "Dark"}</span>
          <span className="ptt-icon" aria-hidden>
            {isLight ? "☀" : "☽"}
          </span>
        </button>
        <button type="button" className="topbar-hub-btn" onClick={onOpenHub} title="Disease Hub & MCP tools">
          🧬 Medical Hub
        </button>
        <div className="topbar-role-switch" role="group" aria-label="Doctor or Patient view">
          {trsBtn("doctor", "🩺 Doctor")}
          {trsBtn("patient", "👤 Patient")}
        </div>
        <div className="notif-btn" title="Notifications">
          🔔<span className="notif-dot" />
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

function DashboardPanel({ active, role, onNav }: { active: boolean; role: Role; onNav: (p: PanelName) => void }) {
  return (
    <div className={`panel${active ? " active" : ""}`}>
      {role === "doctor" ? (
        <div>
          <div className="grid4" style={{ marginBottom: 20 }}>
            <StatCard icon="🏥" bg="var(--teal-l)" val="24" lbl="Total consultations" chg="↑ 4 this week" chgColor="var(--green)" />
            <StatCard icon="💬" bg="var(--violet-l)" val="12" lbl="Board replies given" chg="↑ 2 today" chgColor="var(--green)" />
            <StatCard icon="💰" bg="var(--gold-l)" val="₹4,800" lbl="Total tips received" chg="↑ ₹600 this week" chgColor="var(--green)" />
            <StatCard icon="⭐" bg="var(--rose-l)" val="4.9" lbl="Patient rating" chg="Based on 18 reviews" chgColor="var(--ink3)" />
          </div>
          <div className="grid2">
            <div className="card card-pad">
              <div className="section-title">Pending board questions</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {DEMO_PENDING.map((p, i) => (
                  <div
                    key={i}
                    style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 10, background: "var(--paper)", borderRadius: "var(--r2)", cursor: "pointer" }}
                    onClick={() => onNav("board")}
                  >
                    <div style={{ fontSize: 20 }}>{p.icon}</div>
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
                {DEMO_EARNINGS.slice(0, 4).map((t, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid var(--paper2)" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--violet-l)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, color: "var(--violet-d)" }}>
                        {t.initials}
                      </div>
                      <div>
                        <div style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--ink)" }}>{t.patient}</div>
                        <div style={{ fontSize: "10.5px", color: "var(--ink3)" }}>{t.time}</div>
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
            <StatCard icon="📋" bg="var(--teal-l)" val="3" lbl="My disease posts" chg="7 doctor replies" chgColor="var(--sky)" />
            <StatCard icon="💬" bg="var(--violet-l)" val="2" lbl="Active consultations" chg="1 online now" chgColor="var(--green)" />
            <StatCard icon="💸" bg="var(--gold-l)" val="₹1,200" lbl="Tips given" chg="3 doctors thanked" chgColor="var(--ink3)" />
          </div>
          <div className="grid2">
            <div className="card card-pad">
              <div className="section-title">Recent replies to my posts</div>
              <div style={{ display: "flex", gap: 10, padding: 10, background: "var(--teal-l)", borderRadius: "var(--r2)", marginBottom: 8 }}>
                <div style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--teal)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, color: "#fff", flexShrink: 0 }}>AS</div>
                <div>
                  <div style={{ fontSize: "12.5px", fontWeight: 500, color: "var(--teal-d)" }}>Dr. Arjun Sharma replied to your post</div>
                  <div style={{ fontSize: "11.5px", color: "var(--teal-d)", marginTop: 3, opacity: 0.8 }}>Hello Priya — elevated ALT in the context of T2DM is very suggestive of NAFLD…</div>
                  <div style={{ fontSize: 11, color: "var(--teal-d)", opacity: 0.6, marginTop: 4 }}>1 hour ago</div>
                </div>
              </div>
            </div>
            <div className="card card-pad">
              <div className="section-title">My active consultations</div>
              <div
                style={{ display: "flex", alignItems: "center", gap: 10, padding: 10, background: "var(--paper)", borderRadius: "var(--r2)", cursor: "pointer", border: "1px solid var(--paper2)" }}
                onClick={() => onNav("consult")}
              >
                <div style={{ width: 36, height: 36, borderRadius: "50%", background: "linear-gradient(135deg,var(--teal),#0e7490)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 600, color: "#fff", flexShrink: 0 }}>AS</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: "var(--ink)" }}>Dr. Arjun Sharma</div>
                  <div style={{ fontSize: 11, color: "var(--teal)" }}>● Online now · Hepatologist</div>
                </div>
                <div style={{ fontSize: "11.5px", color: "var(--ink3)" }}>Now →</div>
              </div>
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
  const asText = (v: string[] | string | undefined) => (Array.isArray(v) ? v.join(", ") : v ?? "");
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
                <div className="profile-hero-spec">Hepatologist · Mountain View Hospital, Delhi</div>
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <span className="badge badge-verified">✓ Degree verified</span>
                  <span className="badge badge-online">● Online</span>
                </div>
                <div className="profile-hero-stats">
                  <div className="phs"><div className="phs-val">24</div><div className="phs-lbl">Consultations</div></div>
                  <div className="phs"><div className="phs-val">4.9</div><div className="phs-lbl">Rating</div></div>
                  <div className="phs"><div className="phs-val">16</div><div className="phs-lbl">Yrs exp.</div></div>
                </div>
              </div>
              <div className="profile-actions">
                <button className="btn-outline-white" onClick={() => onToast("Profile editing coming soon", "")}>
                  Edit profile
                </button>
              </div>
            </div>
          </div>
          <div className="grid2">
            <div className="card card-pad">
              <div className="section-title">Professional details</div>
              <div className="info-row"><span className="info-lbl">Specialisation</span><span className="info-val">Hepatology</span></div>
              <div className="info-row"><span className="info-lbl">Registration no.</span><span className="info-val">MCI-48271</span></div>
              <div className="info-row"><span className="info-lbl">Experience</span><span className="info-val">16 years</span></div>
              <div className="info-row"><span className="info-lbl">Hospital</span><span className="info-val">Mountain View Hospital, Delhi</span></div>
              <div className="info-row"><span className="info-lbl">Consultation fee</span><span className="info-val">₹500 / session</span></div>
              <div className="info-row"><span className="info-lbl">Languages</span><span className="info-val">Hindi, English</span></div>
            </div>
            <div className="card card-pad">
              <div className="section-title">Uploaded credentials</div>
              {[
                { icon: "📜", name: "MBBS — AIIMS Delhi", meta: "Uploaded 12 Jan 2025 · Verified ✓" },
                { icon: "🎓", name: "MD (Hepatology) — PGI Chandigarh", meta: "Uploaded 12 Jan 2025 · Verified ✓" },
                { icon: "📋", name: "MCI Registration Certificate", meta: "Uploaded 12 Jan 2025 · Verified ✓" },
              ].map((c, i) => (
                <div className="degree-card" key={i} style={{ marginBottom: 10 }}>
                  <div className="degree-icon">{c.icon}</div>
                  <div className="degree-info">
                    <div className="degree-name">{c.name}</div>
                    <div className="degree-meta">{c.meta}</div>
                  </div>
                  <span className="badge badge-verified">✓ Verified</span>
                </div>
              ))}
              <div
                className="upload-area"
                style={{ marginTop: 12, background: "var(--paper)", border: "1px dashed var(--paper3)", borderRadius: "var(--r2)", padding: 14, textAlign: "center", cursor: "pointer" }}
                onClick={() => onToast("Upload new credential", "")}
              >
                <div style={{ fontSize: 13, color: "var(--ink3)" }}>+ Upload additional credential</div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div>
          <div className="profile-hero" style={{ background: "linear-gradient(135deg,#4c1d95,#6d28d9)" }}>
            <div className="profile-hero-inner">
              <div className="profile-avatar-lg" style={{ background: "linear-gradient(135deg,var(--violet),#7c3aed)" }}>
                {initials}
              </div>
              <div className="profile-hero-info">
                <div className="profile-hero-name">{profile.name || user.name || "Patient"}</div>
                <div className="profile-hero-spec">Patient · {profile.city || "—"}</div>
                <div style={{ marginTop: 10 }}>
                  <span className="badge badge-new">Member</span>
                </div>
                <div className="profile-hero-stats">
                  <div className="phs"><div className="phs-val">{stats.posts ?? 0}</div><div className="phs-lbl">Posts</div></div>
                  <div className="phs"><div className="phs-val">{stats.consultations ?? 0}</div><div className="phs-lbl">Consultations</div></div>
                  <div className="phs"><div className="phs-val">{stats.tipsGivenCount ?? 0}</div><div className="phs-lbl">Tips sent</div></div>
                </div>
              </div>
            </div>
          </div>
          <form className="grid2 profile-form" onSubmit={onSave}>
            <div className="card card-pad">
              <div className="section-title">Personal details</div>
              <p className="pf-hint">Saved to PostgreSQL when you click Save.</p>
              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-name">Full name</label>
                <input id="pf-name" className="np-input" type="text" required autoComplete="name" value={profile.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
              </div>
              <div className="form-row">
                <div className="pf-field">
                  <label className="pf-label" htmlFor="pf-age">Age</label>
                  <input id="pf-age" className="np-input" type="number" min={1} max={120} placeholder="28" value={profile.age ?? ""} onChange={(e) => set({ age: e.target.value ? parseInt(e.target.value, 10) : null })} />
                </div>
                <div className="pf-field">
                  <label className="pf-label" htmlFor="pf-blood">Blood group</label>
                  <input id="pf-blood" className="np-input" type="text" placeholder="B+" value={profile.bloodGroup ?? ""} onChange={(e) => set({ bloodGroup: e.target.value })} />
                </div>
              </div>
              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-city">City</label>
                <input id="pf-city" className="np-input" type="text" placeholder="Mumbai, Maharashtra" value={profile.city ?? ""} onChange={(e) => set({ city: e.target.value })} />
              </div>
              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-languages">Languages</label>
                <input id="pf-languages" className="np-input" type="text" placeholder="Hindi, English" value={profile.languages ?? ""} onChange={(e) => set({ languages: e.target.value })} />
              </div>
            </div>
            <div className="card card-pad">
              <div className="section-title">Medical summary</div>
              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-conditions">Known conditions</label>
                <textarea id="pf-conditions" className="np-textarea" rows={2} placeholder="Type 2 Diabetes (comma-separated)" value={asText(profile.conditions)} onChange={(e) => set({ conditions: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
              </div>
              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-medications">Current medications</label>
                <textarea id="pf-medications" className="np-textarea" rows={2} placeholder="Metformin 500mg" value={profile.medications ?? ""} onChange={(e) => set({ medications: e.target.value })} />
              </div>
              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-allergies">Allergies</label>
                <textarea id="pf-allergies" className="np-textarea" rows={2} placeholder="Penicillin" value={asText(profile.allergies)} onChange={(e) => set({ allergies: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
              </div>
              <button type="submit" className="profile-save-btn" disabled={saving}>
                {saving ? "Saving…" : "Save to database"}
              </button>
            </div>
          </form>
        </div>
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
                  <div className="reply-avatar" style={{ background: "linear-gradient(135deg,var(--teal),#0e7490)" }}>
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
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {error && <p style={{ color: "var(--rose)" }}>{error}</p>}
        {role === "patient"
          ? doctors.map((d) => (
              <div className="doctor-card" key={d.id}>
                <div className="doctor-avatar">{d.initials}</div>
                <div className="doctor-info">
                  <div className="doctor-name">{d.name}</div>
                  <div className="doctor-spec">{d.specialty} · {d.hospital}</div>
                  <div className="doctor-stats">
                    <span className="ds">⭐ {d.rating}</span>
                    <span className="ds">💬 {d.consults}</span>
                  </div>
                </div>
                <button className="doctor-action" onClick={() => onConsult(d.id, d.name, d.initials, d.specialty)}>
                  💬 Consult
                </button>
              </div>
            ))
          : patients.map((p) => (
              <div className="doctor-card" key={p.id}>
                <div className="doctor-avatar" style={{ background: "linear-gradient(135deg,var(--violet),#7c3aed)" }}>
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
            ))}
      </div>
    </div>
  );
}

/* ════════════════════════════ CONSULT ════════════════════════════ */
function ConsultPanel({
  active,
  consult,
  chatRef,
  input,
  onInput,
  onSend,
  onOpenTip,
}: {
  active: boolean;
  consult: ConsultState;
  chatRef: React.RefObject<HTMLDivElement | null>;
  input: string;
  onInput: (v: string) => void;
  onSend: () => void;
  onOpenTip: () => void;
}) {
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="consult-layout">
        <div className="chat-area">
          <div className="chat-top">
            <div className="msg-av doc" style={{ width: 38, height: 38, fontSize: 14 }}>
              {consult.avatar}
            </div>
            <div className="chat-user-info">
              <div className="chat-username">{consult.name}</div>
              <div className="chat-userstatus">
                <span className="online-dot" />
                {consult.status}
              </div>
            </div>
            <div className="chat-actions">
              <div className="chat-action-btn" title="Share report">📎</div>
            </div>
          </div>
          <div className="chat-messages" ref={chatRef}>
            {consult.messages.map((m, i) => (
              <div className={`msg-row${m.mine ? " sent" : ""}`} key={i}>
                {m.avatar && (
                  <div className={`msg-av ${m.avatar}`}>{m.avatarText}</div>
                )}
                <div>
                  <div className={`msg-bubble ${m.mine ? "sent" : "received"}`}>{m.text}</div>
                  <div className="msg-time" style={{ textAlign: m.mine ? "right" : "left", color: "var(--ink3)" }}>
                    {m.time}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="chat-input-area">
            <textarea
              className="chat-textarea"
              rows={1}
              placeholder="Type your message…"
              value={input}
              onChange={(e) => onInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  onSend();
                }
              }}
            />
            <button className="chat-send" onClick={onSend}>
              ↑
            </button>
          </div>
        </div>

        <div className="consult-sidebar">
          <div className="consult-card">
            <div className="consult-card-title">{consult.cardTitle}</div>
            <div className="patient-brief">
              <div className="pb-avatar">{consult.avatar}</div>
              <div>
                <div className="pb-name">{consult.name}</div>
                <div className="pb-age">{consult.sub}</div>
              </div>
            </div>
            <div className="info-row"><span className="info-lbl">Condition</span><span className="info-val">Type 2 Diabetes</span></div>
            <div className="info-row"><span className="info-lbl">Blood group</span><span className="info-val">B+</span></div>
            <div className="info-row"><span className="info-lbl">Last report</span><span className="info-val">2 days ago</span></div>
            <div className="info-row"><span className="info-lbl">Session</span><span className="info-val">23 min</span></div>
          </div>

          <div className="consult-card">
            <div className="consult-card-title">Send a tip</div>
            <div style={{ fontSize: 12, color: "var(--ink3)", lineHeight: 1.55, marginBottom: 10 }}>
              Happy with the consultation? Send a thank-you tip to the doctor.
            </div>
            <div className="payment-section">
              <div style={{ fontSize: 11, color: "var(--ink3)", textAlign: "center" }}>Suggested tip</div>
              <div className="pay-amount">₹200</div>
              <div className="pay-desc">for this session</div>
              <button className="pay-btn" onClick={onOpenTip}>💛 Send tip to doctor</button>
            </div>
          </div>

          <div className="consult-card">
            <div className="consult-card-title">Consultation notes</div>
            <textarea
              style={{ width: "100%", border: "1px solid var(--paper2)", borderRadius: "var(--r2)", padding: "8px 10px", fontSize: 12, fontFamily: "'DM Sans',sans-serif", color: "var(--ink)", resize: "none", outline: "none", height: 80, background: "var(--paper)" }}
              placeholder="Add session notes…"
            />
            <button style={{ marginTop: 8, width: "100%", padding: 8, background: "var(--paper)", border: "1px solid var(--paper2)", borderRadius: "var(--r2)", fontSize: 12, cursor: "pointer", fontFamily: "'DM Sans',sans-serif", color: "var(--ink2)" }}>
              Save notes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════ EARNINGS ════════════════════════════ */
function EarningsPanel({ active, tips, error }: { active: boolean; tips: ReceivedTip[]; error: string | null }) {
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="grid4" style={{ marginBottom: 20 }}>
        <StatCard icon="💰" bg="var(--gold-l)" val="₹4,800" lbl="Total earned" />
        <StatCard icon="📅" bg="var(--teal-l)" val="₹1,200" lbl="This month" />
        <StatCard icon="✓" bg="var(--green-l)" val="18" lbl="Tips received" />
        <StatCard icon="⭐" bg="var(--sky-l)" val="₹267" lbl="Avg tip size" />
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
  const inputStyle: CSSProperties = {
    width: "100%",
    border: "1px solid var(--paper2)",
    borderRadius: "var(--r2)",
    padding: "9px 12px",
    fontSize: 13,
    fontFamily: "'DM Sans',sans-serif",
    color: "var(--ink)",
    outline: "none",
    background: "transparent",
  };
  const toggle = (on: boolean) => (
    <span style={{ width: 40, height: 22, background: on ? "var(--teal)" : "var(--paper2)", borderRadius: 20, cursor: "pointer", position: "relative", flexShrink: 0 }} />
  );
  return (
    <div className={`panel${active ? " active" : ""}`}>
      <div className="grid2">
        <div className="card card-pad">
          <div className="section-title">Account settings</div>
          <div className="form-group">
            <label style={{ display: "block", fontSize: 12, color: "var(--ink3)", marginBottom: 5 }}>Full name</label>
            <input style={inputStyle} defaultValue="Dr. Arjun Sharma" />
          </div>
          <div className="form-group">
            <label style={{ display: "block", fontSize: 12, color: "var(--ink3)", marginBottom: 5 }}>Email</label>
            <input style={inputStyle} defaultValue="arjun@example.com" />
          </div>
          <div className="form-group">
            <label style={{ display: "block", fontSize: 12, color: "var(--ink3)", marginBottom: 5 }}>Availability status</label>
            <select style={{ ...inputStyle, appearance: "none" }}>
              <option>Online — available now</option>
              <option>Busy — in consultation</option>
              <option>Away</option>
              <option>Offline</option>
            </select>
          </div>
          <button
            style={{ padding: "10px 18px", background: "var(--teal)", color: "#fff", border: "none", borderRadius: "var(--r2)", fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "'DM Sans',sans-serif" }}
            onClick={() => onToast("Settings saved", "success")}
          >
            Save changes
          </button>
        </div>
        <div className="card card-pad">
          <div className="section-title">Notifications</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="info-row"><span className="info-lbl">New board questions</span>{toggle(true)}</div>
            <div className="info-row"><span className="info-lbl">Direct messages</span>{toggle(true)}</div>
            <div className="info-row"><span className="info-lbl">Tips received</span>{toggle(true)}</div>
            <div className="info-row"><span className="info-lbl">Consultation reminders</span>{toggle(false)}</div>
          </div>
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
        <div className="modal-top" style={{ background: "linear-gradient(135deg,#0f766e,#0e7490)" }}>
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
