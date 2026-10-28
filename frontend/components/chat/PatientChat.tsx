"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { apiUrl } from "@/lib/api-base";
import { sessionFetch } from "@/lib/session-fetch";
import { Icon } from "../ds/icons";
import { Button } from "../ds/Button";
import { LiveDot } from "../ds/Badge";
import { Drawer } from "../ds/Overlay";
import { TabPanel, Tabs } from "../ds/Segmented";
import { CopyButton } from "../ds/CodeBlock";
import { useToast } from "../ds/Toast";
import { useElapsed, usePrefersReducedMotion } from "../ds/hooks";
import { useSharedSystemHealth } from "../shell/hooks";
import { FormattedText } from "./FormattedText";
import { HealthCard } from "./HealthCard";
import { orderedSources, providerName, type SourceInfo } from "./sources";
import { useCareProfile, type TipCard } from "./useCareProfile";

type ChatTurn = { role: "user" | "assistant"; content: string };

/** The API's limits: a question and each earlier turn are at most 2,000 characters, at most 10 turns. */
const MAX_TURN_CHARS = 2000;
const HISTORY_TURNS_SENT = 6;

type PatientChatApi = {
  ok: boolean;
  patientText?: string;
  sourcesUsed?: string[];
  llmProvider?: string;
  ragSource?: string;
  stored?: boolean;
  suggestedReplies?: string[];
  error?: string;
  /** Set when the safety screen answered a possible emergency with a fixed template. */
  safety?: { redFlag?: string };
};

type Msg = {
  id: number;
  role: "user" | "ai";
  text: string;
  time: string;
  /** Provenance returned with an answer. */
  sources?: string[];
  ragSource?: string;
  provider?: string;
  stored?: boolean;
  /** "api": the service answered with an error; "network": it couldn't be reached. */
  error?: "api" | "network";
  /** The user text an error belongs to, so it can be retried. */
  retryOf?: string;
  /** An emergency template from the safety screen, shown so it cannot be missed. */
  urgent?: boolean;
};

type Panel = "tips" | "health" | "sources";

const WELCOME_TEXT =
  "Hello — I'm your care assistant. Ask me anything about your health, symptoms or medications. This is educational support, not a clinical diagnosis.";

const NETWORK_ERROR =
  "Could not reach the care assistant. If you are running locally, start the API with `npm run dev` (port 3333).";

const QUICK_REPLIES = ["Yes, please", "Start with vitamin D", "Start with cholesterol", "Share tips"] as const;

/** Composer grows with its text up to this height, then scrolls (matches max-height in chat.css). */
const COMPOSER_MAX_PX = 168;

function chipKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Swap one used chip for the first fresh topic suggestion; never reuse used text. */
function replaceUsedChip(current: string[], usedText: string, suggestions: string[], everUsed: string[]): string[] {
  const idx = current.findIndex((q) => chipKey(q) === chipKey(usedText));
  if (idx < 0) return current;
  const blocked = new Set([...everUsed, usedText].map(chipKey));
  const siblingKeys = new Set(current.filter((_, i) => i !== idx).map((c) => chipKey(c)));
  const replacement = suggestions.find((s) => {
    const k = chipKey(s);
    return Boolean(k) && !blocked.has(k) && !siblingKeys.has(k);
  });
  const next = [...current];
  if (replacement) next[idx] = replacement.trim();
  else next.splice(idx, 1);
  return next;
}

function nowTime() {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const TIP_ICON: Record<TipCard["icon"], "droplet" | "sun" | "heart" | "leaf" | "footprints"> = {
  droplet: "droplet",
  sun: "sun",
  heart: "heart",
  leaf: "leaf",
  walk: "footprints"
};

let msgSeq = 1;

export function PatientChat() {
  const { toast } = useToast();
  const reduced = usePrefersReducedMotion();
  const health = useSharedSystemHealth();
  const care = useCareProfile();

  const [messages, setMessages] = useState<Msg[]>([{ id: 0, role: "ai", text: WELCOME_TEXT, time: "" }]);
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [quickReplies, setQuickReplies] = useState<string[]>(() => [...QUICK_REPLIES]);
  const [usedChips, setUsedChips] = useState<string[]>([]);
  const [panel, setPanel] = useState<Panel>("tips");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const thinkingMs = useElapsed(loading);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- stamps the greeting with the browser's clock after mount; a server time would not match hydration
    setMessages((m) => (m[0] && !m[0].time ? [{ ...m[0], time: nowTime() }, ...m.slice(1)] : m));
  }, []);

  // Keep the newest message in view.
  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }, [messages, loading, reduced]);

  // Auto-grow the composer. The textarea is border-box, so the borders are added
  // back — otherwise the text overflows by a pixel or two and a scrollbar flashes.
  // It only scrolls once it reaches the cap. Re-fits on resize (placeholder re-wraps).
  useEffect(() => {
    const ta = inputRef.current;
    if (!ta) return;
    const fit = () => {
      const cs = getComputedStyle(ta);
      const borders = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
      ta.style.height = "auto";
      const full = Math.ceil(ta.scrollHeight + borders);
      ta.style.height = `${Math.min(full, COMPOSER_MAX_PX)}px`;
      ta.style.overflowY = full > COMPOSER_MAX_PX ? "auto" : "hidden";
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [input]);

  /** Sends one question. `appendUser` is false when retrying a failed turn. */
  const ask = useCallback(
    async (trimmed: string, baseHistory: ChatTurn[], appendUser: boolean) => {
      const matchedChip = quickReplies.find((q) => chipKey(q) === chipKey(trimmed));
      if (appendUser) {
        setMessages((m) => [...m, { id: msgSeq++, role: "user", text: trimmed, time: nowTime() }]);
      }
      const nextHistory: ChatTurn[] = appendUser ? [...baseHistory, { role: "user", content: trimmed }] : baseHistory;
      setHistory(nextHistory);
      setLoading(true);

      try {
        const res = await sessionFetch(apiUrl("/api/chat/patient"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: trimmed,
            // Earlier turns only (the question travels in `message`), each within the API's limit.
            history: baseHistory
              .slice(-HISTORY_TURNS_SENT)
              .map((t) => ({ role: t.role, content: t.content.slice(0, MAX_TURN_CHARS) })),
            avoidSuggestions: [...usedChips, ...quickReplies, trimmed]
          })
        });
        const data = (await res.json()) as PatientChatApi;
        const answered = typeof data.patientText === "string" && data.patientText.trim().length > 0;
        const text = data.patientText ?? data.error ?? "No response.";
        if (answered) setHistory((h) => [...h, { role: "assistant", content: text }]);
        setMessages((m) => [
          ...m,
          {
            id: msgSeq++,
            role: "ai",
            text,
            time: nowTime(),
            sources: Array.isArray(data.sourcesUsed) ? data.sourcesUsed : undefined,
            ragSource: data.ragSource,
            provider: data.llmProvider,
            stored: data.stored === true,
            urgent: Boolean(data.safety?.redFlag),
            error: answered ? undefined : "api",
            retryOf: answered ? undefined : trimmed
          }
        ]);

        const suggestions = Array.isArray(data.suggestedReplies) ? data.suggestedReplies : [];
        if (matchedChip) {
          setUsedChips((u) => (u.some((x) => chipKey(x) === chipKey(matchedChip)) ? u : [...u, matchedChip]));
          setQuickReplies((prev) => replaceUsedChip(prev, matchedChip, suggestions, [...usedChips, matchedChip]));
        } else if (suggestions.length >= 2) {
          const blocked = new Set([...usedChips, trimmed].map(chipKey));
          const fresh = suggestions.filter((s) => !blocked.has(chipKey(s))).slice(0, 4);
          if (fresh.length >= 2) setQuickReplies(fresh);
        }
      } catch {
        setMessages((m) => [...m, { id: msgSeq++, role: "ai", text: NETWORK_ERROR, time: nowTime(), error: "network", retryOf: trimmed }]);
      } finally {
        setLoading(false);
      }
    },
    [quickReplies, usedChips]
  );

  const sendText = useCallback(
    async (msg: string) => {
      const trimmed = msg.trim();
      if (!trimmed || loading) return;
      setInput("");
      await ask(trimmed, history, true);
    },
    [ask, history, loading]
  );

  // Hand-off from the home page's question box: /chat?q=… asks that question once,
  // then drops the parameter so a refresh does not ask it again.
  const handedOff = useRef(false);
  useEffect(() => {
    if (handedOff.current) return;
    handedOff.current = true;
    const q = new URLSearchParams(window.location.search).get("q")?.trim();
    if (!q) return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asks the ?q= question once on arrival; the URL is the outside input this syncs from
    void sendText(q.slice(0, 1000));
  }, [sendText]);

  const retry = useCallback(
    (m: Msg) => {
      if (!m.retryOf || loading) return;
      setMessages((list) => list.filter((x) => x.id !== m.id));
      void ask(m.retryOf, history, false);
    },
    [ask, history, loading]
  );

  const onLearnMoreTip = useCallback(
    (tip: TipCard) => {
      void sendText(`Tell me more about ${tip.title}`);
      void care.consumeTip(tip);
      setDrawerOpen(false);
    },
    [sendText, care]
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void sendText(input);
  }

  function newConversation() {
    const saved = messages.some((m) => m.stored);
    setMessages([{ id: msgSeq++, role: "ai", text: WELCOME_TEXT, time: nowTime() }]);
    setHistory([]);
    setQuickReplies([...QUICK_REPLIES]);
    setUsedChips([]);
    setInput("");
    inputRef.current?.focus();
    toast({
      tone: "info",
      title: "New conversation",
      description: saved ? "Earlier answers are still in History." : undefined
    });
  }

  /* ---- Session provenance (Sources tab) ------------------------------------------- */
  const sessionSources = useMemo(() => {
    const counts = new Map<string, { info: SourceInfo; n: number }>();
    for (const m of messages) {
      if (m.role !== "ai" || !m.sources) continue;
      for (const s of orderedSources(m.sources, m.ragSource)) {
        const cur = counts.get(s.id);
        if (cur) cur.n += 1;
        else counts.set(s.id, { info: s, n: 1 });
      }
    }
    return [...counts.values()];
  }, [messages]);
  const answers = messages.filter((m) => m.role === "ai" && m.sources).length;
  const storedCount = messages.filter((m) => m.stored).length;

  const userInitials =
    (care.health.name || care.cardUser?.name || "Guest")
      .split(/\s+/)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "G";

  const status =
    health.state === "checking"
      ? { tone: "idle" as const, text: "Checking…" }
      : health.state === "offline"
        ? { tone: "danger" as const, text: "Offline — API unreachable" }
        : health.llmProvider
          ? { tone: "success" as const, text: `Online · ${providerName(health.llmProvider)}` }
          : { tone: "warning" as const, text: "Online · no language model configured" };

  const showQuickReplies = !loading && messages.length > 0 && messages[messages.length - 1]?.role === "ai";

  const renderSide = (idBase: string) => (
    <>
      <Tabs<Panel>
        idBase={idBase}
        label="Assistant panel"
        value={panel}
        onChange={setPanel}
        tabs={[
          { id: "tips", label: "Tips", icon: "sparkles" },
          { id: "health", label: "Health card", icon: "id-card" },
          { id: "sources", label: "Sources", icon: "book-open-text", count: sessionSources.length || undefined }
        ]}
      />
      <TabPanel idBase={idBase} id="tips" active={panel === "tips"}>
        <div className="ds-chat-side__intro">
          <div className="ds-chat-side__title">Daily care tips</div>
          <p>A fresh set each day. “Learn more” asks the assistant and swaps in a new tip.</p>
        </div>
        <ul className="ds-tips ds-stagger">
          {care.tips.map((t, i) => (
            <li key={t.id} className={`ds-tip ds-tip--${t.tone}`} style={{ ["--ds-i" as string]: i }}>
              <span className="ds-tip__ico" aria-hidden>
                <Icon name={TIP_ICON[t.icon]} size={17} />
              </span>
              <div className="ds-tip__body">
                <div className="ds-tip__title">{t.title}</div>
                <p>{t.body}</p>
                <div className="ds-tip__foot">
                  <span className="ds-tip__tag">{t.tag}</span>
                  <button type="button" className="ds-tip__more" onClick={() => onLearnMoreTip(t)} disabled={loading}>
                    Learn more <Icon name="arrow-right" size={13} />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        {care.tips.length === 0 ? <p className="ds-tiny">You’ve explored today’s tips — a new set arrives tomorrow.</p> : null}
        <p className="ds-chat-side__note">General wellness education — not personalised medical advice.</p>
      </TabPanel>
      <TabPanel idBase={idBase} id="health" active={panel === "health"}>
        <HealthCard
          authed={care.authed}
          loading={care.loading}
          health={care.health}
          setHealth={care.setHealth}
          cardUser={care.cardUser}
          saving={care.saving}
          message={care.message}
          clearMessage={() => care.setMessage(null)}
          onSave={care.save}
        />
      </TabPanel>
      <TabPanel idBase={idBase} id="sources" active={panel === "sources"}>
        <div className="ds-chat-side__intro">
          <div className="ds-chat-side__title">How answers are grounded</div>
          <p>Every answer lists what the API used to write it. Nothing here is a diagnosis.</p>
        </div>
        {sessionSources.length ? (
          <ul className="ds-srcs">
            {sessionSources.map(({ info, n }) => (
              <li key={info.id} className={`ds-srcs__item ds-srcs__item--${info.kind}`}>
                <span className="ds-srcs__ico" aria-hidden>
                  <Icon name={info.icon} size={16} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="ds-srcs__label">{info.label}</div>
                  <p>{info.description}</p>
                </div>
                <span className="ds-srcs__n ds-num" title={`Used in ${n} answer${n === 1 ? "" : "s"}`}>
                  ×{n}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ds-chat-side__empty">
            <Icon name="book-open-text" size={16} /> Sources appear here after the first answer.
          </p>
        )}
        <dl className="ds-chat-side__stats">
          <div>
            <dt>Answers this session</dt>
            <dd className="ds-num">{answers}</dd>
          </div>
          <div>
            <dt>Saved to History</dt>
            <dd className="ds-num">{storedCount}</dd>
          </div>
          <div>
            <dt>Language model</dt>
            <dd>{providerName(health.llmProvider) ?? (health.state === "checking" ? "Checking…" : "Not configured")}</dd>
          </div>
        </dl>
        <Button variant="ghost" size="sm" href="/about#methodology" iconRight="arrow-right">
          Methodology &amp; sources
        </Button>
      </TabPanel>
    </>
  );

  return (
    <div className="ds-chat-page">
      <div className="ds-chat">
        <section className="ds-chat__main" aria-label="Conversation with the care assistant">
          <header className="ds-chat__head">
            <span className="ds-chat__av" aria-hidden>
              <Icon name="message-circle-heart" size={19} />
            </span>
            <div className="ds-chat__who">
              <h1 className="ds-chat__name">Care Assistant</h1>
              <div className="ds-chat__status" aria-live="polite">
                <LiveDot tone={status.tone} still={status.tone !== "success"} /> {status.text}
              </div>
            </div>
            <div className="ds-chat__head-actions">
              <Button
                variant="ghost"
                size="sm"
                iconLeft="plus"
                onClick={newConversation}
                disabled={loading || messages.length <= 1}
                aria-label="New chat"
              >
                <span className="ds-chat__btn-text">New chat</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                iconLeft="sparkles"
                onClick={() => setDrawerOpen(true)}
                className="ds-chat__panel-btn"
                aria-label="Tips, health card and sources"
              >
                <span className="ds-chat__btn-text">Tips &amp; card</span>
              </Button>
            </div>
          </header>

          <div ref={logRef} className="ds-chat__log" role="log" aria-label="Messages" aria-live="polite" aria-relevant="additions">
            <div className="ds-chat__day">
              <span>Today</span>
            </div>

            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="ds-msg ds-msg--user">
                  <div className="ds-msg__body">
                    <div className="ds-msg__bubble">{m.text}</div>
                    <div className="ds-msg__meta">
                      {m.time} <Icon name="check-check" size={13} aria-label="Sent" />
                    </div>
                  </div>
                  <span className="ds-msg__av ds-msg__av--user" aria-hidden>
                    {userInitials}
                  </span>
                </div>
              ) : (
                <div key={m.id} className={`ds-msg ds-msg--ai${m.error ? " ds-msg--error" : ""}${m.urgent ? " ds-msg--urgent" : ""}`}>
                  <span className="ds-msg__av" aria-hidden>
                    <Icon name={m.error || m.urgent ? "triangle-alert" : "leaf"} size={15} />
                  </span>
                  <div className="ds-msg__body">
                    <div className="ds-msg__bubble" role={m.urgent ? "alert" : undefined}>
                      {m.urgent ? <div className="ds-msg__err-title">This may be an emergency</div> : null}
                      {m.error ? (
                        <>
                          <div className="ds-msg__err-title">
                            {m.error === "network" ? "The assistant is unreachable" : "The assistant couldn’t answer"}
                          </div>
                          <FormattedText text={m.text} />
                        </>
                      ) : (
                        <FormattedText text={m.text} />
                      )}
                    </div>
                    {m.sources && m.sources.length ? (
                      <div className="ds-msg__sources" aria-label="Sources used">
                        <span className="ds-msg__sources-k">Sources</span>
                        {orderedSources(m.sources, m.ragSource).map((s, i) => (
                          <span
                            key={s.id}
                            className={`ds-src ds-src--${s.kind}`}
                            title={s.description}
                            style={{ ["--ds-i" as string]: i }}
                          >
                            <Icon name={s.icon} size={12} /> {s.label}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <div className="ds-msg__meta">
                      {m.time}
                      {m.stored ? (
                        <Link href="/history" className="ds-msg__saved">
                          <Icon name="bookmark" size={12} /> Saved to History
                        </Link>
                      ) : null}
                      {m.id !== 0 && !m.error ? <CopyButton text={m.text} label="Copy" className="ds-msg__act" /> : null}
                      {m.error && m.retryOf ? (
                        <button type="button" className="ds-msg__act ds-msg__act--retry" onClick={() => retry(m)} disabled={loading}>
                          <Icon name="refresh-cw" size={13} /> Try again
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              )
            )}

            {loading ? (
              <div className="ds-msg ds-msg--ai ds-msg--thinking">
                <span className="ds-msg__av" aria-hidden>
                  <Icon name="leaf" size={15} />
                </span>
                <div className="ds-msg__body">
                  <div className="ds-msg__bubble">
                    <span className="ds-thinking" aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="ds-thinking__text">
                      {thinkingMs > 8000 ? "Still working — answers that consult live sources take a little longer…" : "Thinking…"}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}

            {showQuickReplies && quickReplies.length > 0 ? (
              <div className="ds-chat__quick ds-stagger" role="group" aria-label="Suggested replies">
                {quickReplies.map((q, i) => (
                  <button key={q} type="button" className="ds-chip ds-chat__chip" onClick={() => void sendText(q)} style={{ ["--ds-i" as string]: i }}>
                    {q}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <form className="ds-chat__composer" onSubmit={onSubmit}>
            <label className="ds-visually-hidden" htmlFor="ds-chat-input">
              Type your message
            </label>
            <textarea
              id="ds-chat-input"
              ref={inputRef}
              rows={1}
              value={input}
              maxLength={MAX_TURN_CHARS}
              placeholder="Ask about symptoms, lab values, medications…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void sendText(input);
                }
              }}
            />
            <Button
              type="submit"
              variant="primary"
              iconOnly="send-horizontal"
              aria-label="Send message"
              loading={loading}
              disabled={!input.trim()}
              className="ds-chat__send"
            />
          </form>
          <p className="ds-chat__privacy">
            <Icon name="lock" size={12} /> Educational support, not a substitute for professional medical advice.
            <span className="ds-chat__kbd">
              <kbd className="ds-kbd">Enter</kbd> send · <kbd className="ds-kbd">Shift</kbd>+<kbd className="ds-kbd">Enter</kbd> new line
            </span>
          </p>
        </section>

        <aside className="ds-chat__side" aria-label="Tips, health card and sources">
          {renderSide("ds-chat-side")}
        </aside>
      </div>

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Tips & health card" icon={<Icon name="sparkles" size={18} />} width={420}>
        <div className="ds-chat__side ds-chat__side--drawer">{renderSide("ds-chat-drawer")}</div>
      </Drawer>
    </div>
  );
}
