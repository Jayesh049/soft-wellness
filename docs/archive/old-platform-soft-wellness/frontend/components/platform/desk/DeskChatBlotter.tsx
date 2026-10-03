"use client";

import type { ReactNode, RefObject } from "react";

type ChatMsg = { id?: string; text: string; time: string; mine?: boolean };

export function DeskChatBlotter({
  dateLabel,
  messages,
  chatRef,
  empty,
  otherTyping,
  input,
  placeholder,
  locked,
  onInput,
  onSend,
  onShareReport,
  onClose,
  canShare,
  showClose,
  botanicalSrc,
  banners,
}: {
  dateLabel: string;
  messages: ChatMsg[];
  chatRef: RefObject<HTMLDivElement | null>;
  empty: boolean;
  otherTyping: boolean;
  input: string;
  placeholder: string;
  locked: boolean;
  onInput: (v: string) => void;
  onSend: () => void;
  onShareReport: () => void;
  onClose: () => void;
  canShare: boolean;
  showClose: boolean;
  botanicalSrc: string;
  banners?: ReactNode;
}) {
  return (
    <div className="chat-area sw-desk-blotter">
      <div className="sw-desk-date-stamp">{dateLabel}</div>
      <div className="sw-desk-blotter-actions">
        <button
          type="button"
          className="chat-action-btn"
          data-tour="consult-share"
          title="Share latest analyzed report"
          onClick={onShareReport}
          disabled={!canShare}
        >
          📎
        </button>
        {showClose && (
          <button type="button" className="chat-action-btn" title="Close consultation" onClick={onClose}>
            ✕
          </button>
        )}
      </div>
      <div className="chat-messages" ref={chatRef} data-tour="consult-thread">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={botanicalSrc} alt="" className="sw-desk-botanical-img sw-desk-prop-photo" aria-hidden />
        {empty && <div className="sw-desk-empty">No messages yet — say hello</div>}
        {messages.map((m, i) => (
          <div className={`msg-row${m.mine ? " sent" : ""}`} key={m.id || `${m.time}-${i}`}>
            <div>
              <div className={`msg-bubble ${m.mine ? "sent" : "received"}`}>{m.text}</div>
              <div
                className="msg-time"
                style={{ textAlign: m.mine ? "right" : "left", color: "var(--ink3)" }}
              >
                {m.time}
                {m.mine ? <span className="sw-desk-ticks"> ✓✓</span> : null}
              </div>
            </div>
          </div>
        ))}
        {otherTyping && (
          <div className="msg-row">
            <div className="msg-bubble received" style={{ opacity: 0.6 }}>
              …
            </div>
          </div>
        )}
      </div>
      {banners}
      <div
        className="chat-input-area sw-desk-compose"
        style={{ position: "relative", opacity: locked ? 0.55 : 1 }}
      >
        <button
          type="button"
          className="chat-action-btn sw-desk-attach"
          data-tour="consult-share"
          title="Share latest analyzed report"
          onClick={onShareReport}
          disabled={!canShare}
        >
          📎
        </button>
        <span className="sw-desk-compose-sep" aria-hidden />
        <textarea
          className="chat-textarea"
          data-tour="consult-input"
          rows={1}
          placeholder={placeholder}
          value={input}
          disabled={locked}
          onChange={(e) => onInput(e.target.value)}
          onKeyDown={(e) => {
            if (locked) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSend();
            }
          }}
        />
        <button className="chat-send sw-desk-send" onClick={onSend} disabled={locked} aria-label="Send">
          ✈
        </button>
      </div>
      <div className="sw-desk-stitch" aria-hidden />
    </div>
  );
}
