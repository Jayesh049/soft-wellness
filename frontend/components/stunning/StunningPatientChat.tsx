"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl } from "@/lib/api-base";
import { getPlatformToken } from "@/lib/platform-client";
import { InlineLoader } from "../ui/Loader";
import {
  PatientHealthFields,
  GENDERS,
  formatDob,
} from "../platform/PatientHealthFields";
import { platformApi, type ProfileData } from "../platform/platform-api";

type ChatTurn = { role: "user" | "assistant"; content: string };

type PatientChatApi = {
  ok: boolean;
  patientText?: string;
  sourcesUsed?: string[];
  llmProvider?: string;
  error?: string;
};

type Msg = { role: "user" | "ai"; text: string; time: string };

type CardUser = { id: string; name: string; email: string; createdAt?: string };

const WELCOME_TEXT =
  "Hello — I'm your care assistant. Ask me anything about your health, symptoms or medications. This is educational support, not a clinical diagnosis.";

const EMPTY_HEALTH: ProfileData = {
  name: "",
  age: null,
  bloodGroup: "",
  city: "",
  languages: "",
  medications: "",
  conditions: [],
  allergies: [],
  gender: "",
  dob: "",
  phone: "",
};

/** Client-only — calling this during SSR would desync the hydrated markup. */
function nowTime() {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function memberSince(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function CardRow({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="willow-row">
      <span className="willow-row-lbl">
        <span className="willow-row-ico" aria-hidden>
          {icon}
        </span>
        {label}
      </span>
      <strong className="willow-row-val">{value}</strong>
    </div>
  );
}

export function StunningPatientChat() {
  const [messages, setMessages] = useState<Msg[]>([{ role: "ai", text: WELCOME_TEXT, time: "" }]);
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement | null>(null);

  const [authed, setAuthed] = useState(false);
  const [health, setHealth] = useState<ProfileData>(EMPTY_HEALTH);
  const [cardUser, setCardUser] = useState<CardUser | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [healthSaving, setHealthSaving] = useState(false);
  const [healthMsg, setHealthMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Stamp the welcome time after mount so server and client markup agree.
  useEffect(() => {
    setMessages((m) => (m[0] && !m[0].time ? [{ ...m[0], time: nowTime() }, ...m.slice(1)] : m));
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    let cancelled = false;
    if (!getPlatformToken()) {
      setAuthed(false);
      setHealthLoading(false);
      return;
    }
    setAuthed(true);
    void platformApi<{ profile?: ProfileData; user?: CardUser }>("/profile")
      .then((d) => {
        if (cancelled) return;
        const p = d.profile ?? {};
        setHealth({
          ...EMPTY_HEALTH,
          ...p,
          conditions: Array.isArray(p.conditions) ? p.conditions : [],
          allergies: Array.isArray(p.allergies) ? p.allergies : [],
        });
        if (d.user) setCardUser(d.user);
      })
      .catch(() => {
        if (!cancelled) setAuthed(false);
      })
      .finally(() => {
        if (!cancelled) setHealthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const saveHealth = useCallback(async () => {
    if (!getPlatformToken()) {
      setHealthMsg({ kind: "error", text: "Sign in on Platform to save." });
      return;
    }
    setHealthSaving(true);
    setHealthMsg(null);
    try {
      await platformApi("/profile", {
        method: "PUT",
        body: JSON.stringify({
          name: health.name,
          age: health.age ?? undefined,
          bloodGroup: health.bloodGroup,
          city: health.city,
          languages: health.languages,
          medications: health.medications,
          conditions: (health.conditions ?? []).join(", "),
          allergies: (health.allergies ?? []).join(", "),
          gender: health.gender,
          dob: health.dob,
          phone: health.phone,
        }),
      });
      setHealthMsg({ kind: "ok", text: "Profile updated" });
      setEditing(false);
    } catch (e) {
      setHealthMsg({ kind: "error", text: (e as Error).message || "Save failed" });
    } finally {
      setHealthSaving(false);
    }
  }, [health]);

  const send = useCallback(async () => {
    const msg = input.trim();
    if (!msg || loading) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", text: msg, time: nowTime() }]);
    const nextHistory: ChatTurn[] = [...history, { role: "user", content: msg }];
    setHistory(nextHistory);
    setLoading(true);

    try {
      const res = await fetch(apiUrl("/api/chat/patient"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, history: nextHistory.slice(-6) }),
      });
      const data = (await res.json()) as PatientChatApi;
      const text = data.patientText ?? data.error ?? "No response.";
      setHistory((h) => [...h, { role: "assistant", content: text }]);
      setMessages((m) => [...m, { role: "ai", text, time: nowTime() }]);
    } catch {
      setMessages((m) => [
        ...m,
        {
          role: "ai",
          text: "Could not reach the care assistant. If you are running locally, start the API with `npm run dev` (port 3333).",
          time: nowTime(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  }, [input, loading, history]);

  const displayName = health.name || cardUser?.name || "Guest";
  const initials = displayName
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const memberId = cardUser ? `SW-${cardUser.id.slice(-6).toUpperCase()}` : "Not signed in";
  const allergies = (health.allergies ?? []).filter(Boolean);

  const softNav = (label: string) => (
    <button type="button" className="willow-nav-item" onClick={() => setNotice(`${label} is coming soon.`)}>
      {label}
    </button>
  );

  return (
    <div className="willow-root">
      {/* ─── Left nav ─────────────────────────────────────────────── */}
      <aside className="willow-nav" aria-label="Willow navigation">
        <div className="willow-brand">
          <span className="willow-leaf" aria-hidden>
            🌿
          </span>
          <span className="willow-brand-text">
            <strong>Willow</strong>
            <em>WELLNESS STUDIO</em>
          </span>
        </div>

        <nav className="willow-nav-list">
          <button type="button" className="willow-nav-item on">
            💬 Patient Chat
          </button>
          <Link href="/platform" className="willow-nav-item">
            📅 Appointments
          </Link>
          <button
            type="button"
            className="willow-nav-item"
            onClick={() => cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
          >
            🪪 Health Card
          </button>
          <Link href="/platform" className="willow-nav-item">
            🩺 Care Team
          </Link>
          {softNav("📄 Documents")}
          {softNav("💳 Billing")}
          <Link href="/platform" className="willow-nav-item">
            ⚙️ Settings
          </Link>
        </nav>

        <Link href="/login" className="willow-nav-item willow-logout">
          ⎋ Log out
        </Link>
      </aside>

      {/* ─── Chat ─────────────────────────────────────────────────── */}
      <section className="willow-chat">
        <header className="willow-chat-hd">
          <h1>Patient Chat</h1>
          <div className="willow-who">
            <span className="willow-who-av" aria-hidden>
              ✦
            </span>
            <span className="willow-who-name">Care Assistant</span>
            <span className="willow-online">
              <span className="willow-online-dot" aria-hidden /> Online
            </span>
          </div>
        </header>

        <div className="willow-msgs" ref={scrollRef}>
          <div className="willow-date">
            <span>Today</span>
          </div>

          {messages.map((m, i) => (
            <div key={i} className={`willow-msg ${m.role === "user" ? "mine" : "theirs"}`}>
              <span className={`willow-msg-av ${m.role === "user" ? "u" : "ai"}`} aria-hidden>
                {m.role === "user" ? initials : "✦"}
              </span>
              <div className="willow-msg-body">
                <div className="willow-bub">{m.text}</div>
                {m.time ? (
                  <div className="willow-time">
                    {m.time}
                    {m.role === "user" ? <span className="willow-ticks"> ✓✓</span> : null}
                  </div>
                ) : null}
              </div>
            </div>
          ))}

          {loading ? (
            <div className="willow-msg theirs">
              <span className="willow-msg-av ai" aria-hidden>
                ✦
              </span>
              <div className="willow-msg-body">
                <div className="willow-bub willow-typing">
                  <InlineLoader label="Typing…" />
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="willow-compose">
          <button type="button" className="willow-attach" title="Attachments are coming soon" disabled>
            📎
          </button>
          <textarea
            rows={1}
            value={input}
            placeholder="Type your message..."
            aria-label="Type your message"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button type="button" className="willow-send" onClick={() => void send()} disabled={loading}>
            Send
          </button>
        </div>

        <p className="willow-privacy">
          <span aria-hidden>🛡️</span> Your privacy is important to us. Messages are secure — and this is
          health education, not a medical diagnosis.
        </p>
      </section>

      {/* ─── Health card ──────────────────────────────────────────── */}
      <aside className="willow-panel" ref={cardRef} aria-label="Your health card">
        <h2 className="willow-panel-title">Your health card</h2>

        <div className="willow-card">
          <div className="willow-seal" aria-hidden>
            <span>MEMBER</span>
            <em>★ ★ ★</em>
          </div>

          <div className="willow-card-who">
            <div className="willow-card-av">{initials}</div>
            <div>
              <div className="willow-card-name">{displayName}</div>
              <div className="willow-card-id">
                Member ID
                <strong>{memberId}</strong>
              </div>
            </div>
          </div>

          {healthLoading ? (
            <p className="willow-card-msg">Loading your card…</p>
          ) : editing ? (
            <div className="willow-card-edit">
              <label className="willow-field">
                <span>Date of birth</span>
                <input
                  type="date"
                  value={health.dob ?? ""}
                  onChange={(e) => setHealth((h) => ({ ...h, dob: e.target.value }))}
                />
              </label>
              <label className="willow-field">
                <span>Gender</span>
                <select
                  value={health.gender ?? ""}
                  onChange={(e) => setHealth((h) => ({ ...h, gender: e.target.value }))}
                >
                  <option value="">Select…</option>
                  {GENDERS.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
              <PatientHealthFields
                compact
                showName
                idPrefix="willow-hc"
                value={health}
                onChange={(patch) => setHealth((h) => ({ ...h, ...patch }))}
              />
            </div>
          ) : (
            <div className="willow-rows">
              <CardRow icon="📅" label="Date of Birth" value={formatDob(health.dob) || "—"} />
              <CardRow icon="👤" label="Gender" value={health.gender || "—"} />
              <CardRow icon="🩸" label="Blood Type" value={health.bloodGroup || "—"} />
              <CardRow
                icon="🛡️"
                label="Allergies"
                value={allergies.length ? allergies.join(", ") : "None on file"}
              />
              <CardRow icon="📍" label="Location" value={health.city || "—"} />
              <CardRow icon="🌐" label="Languages" value={health.languages || "—"} />
              <CardRow icon="✅" label="Member Since" value={memberSince(cardUser?.createdAt)} />
            </div>
          )}

          <div className="willow-tip">
            <span className="willow-tip-leaf" aria-hidden>
              🌿
            </span>
            <p>
              We&apos;re here for your wellness journey.
              <br />
              <strong>Live healthy. Live well.</strong>
            </p>
          </div>

          {authed ? (
            editing ? (
              <div className="willow-card-actions">
                <button
                  type="button"
                  className="willow-cta"
                  disabled={healthSaving}
                  onClick={() => void saveHealth()}
                >
                  {healthSaving ? "Saving…" : "💾 Save health profile"}
                </button>
                <button type="button" className="willow-cta ghost" onClick={() => setEditing(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="willow-cta" onClick={() => setEditing(true)}>
                ✎ Edit health card
              </button>
            )
          ) : (
            <>
              {!healthLoading ? (
                <p className="willow-card-msg">
                  <Link href="/platform">Sign in on Platform</Link> to load and save your health card.
                </p>
              ) : null}
              <Link href="/platform" className="willow-cta">
                📅 Book an Appointment
              </Link>
            </>
          )}

          {healthMsg ? <p className={`willow-card-msg ${healthMsg.kind}`}>{healthMsg.text}</p> : null}
        </div>
      </aside>

      {notice ? <div className="willow-toast">{notice}</div> : null}
    </div>
  );
}
