"use client";

/** Reminders — custom reminders plus one-tap adds from this report's actions. */
import { useEffect, useState } from "react";
import {
  addReminder,
  deleteReminder,
  listReminders,
  setReminderDone,
  isJournalSynced,
  type JournalReminder
} from "../../../lib/journal-store";
import { HjModuleLoader } from "./HjModuleLoader";

const TIMES = ["Morning", "Afternoon", "Evening", "Night"];

export function RemindersView({ suggestions }: { suggestions: string[] }) {
  const [reminders, setReminders] = useState<JournalReminder[] | null>(null);
  const [draft, setDraft] = useState("");
  const [time, setTime] = useState("Morning");

  useEffect(() => {
    let cancelled = false;
    void listReminders().then((rows) => {
      if (!cancelled) setReminders(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function add(title: string, timeOfDay?: string) {
    const r = await addReminder(title, timeOfDay);
    if (r) setReminders((rows) => [r, ...(rows ?? [])]);
  }

  const existing = new Set((reminders ?? []).map((r) => r.title.toLowerCase()));
  const quickAdds = suggestions
    .filter((s) => !existing.has(s.toLowerCase()))
    .slice(0, 4);

  return (
    <section className="hj-view">
      <p className="hj-view-lead">
        Gentle nudges for your day{isJournalSynced() ? " — synced to your account." : " — saved in this browser."}
      </p>

      <div className="hj-note-form">
        <div className="hj-note-form-row">
          <input
            type="text"
            placeholder="e.g. Drink 2L water"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && draft.trim()) {
                e.preventDefault();
                void add(draft.trim(), time);
                setDraft("");
              }
            }}
          />
          <select value={time} onChange={(e) => setTime(e.target.value)} aria-label="Time of day">
            {TIMES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <button
            type="button"
            className="hj-btn"
            disabled={!draft.trim()}
            onClick={() => {
              void add(draft.trim(), time);
              setDraft("");
            }}
          >
            Add
          </button>
        </div>
      </div>

      {quickAdds.length ? (
        <div className="hj-quick-adds">
          <span>From this report:</span>
          {quickAdds.map((s) => (
            <button key={s} type="button" onClick={() => void add(s, "Morning")}>
              ＋ {s.length > 44 ? `${s.slice(0, 44)}…` : s}
            </button>
          ))}
        </div>
      ) : null}

      {reminders === null ? (
        <HjModuleLoader label="Opening reminders…" />
      ) : reminders.length === 0 ? (
        <p className="hj-empty">No reminders yet — add one above, or tap a suggestion.</p>
      ) : (
        <div className="hj-rem-list">
          {reminders.map((r) => (
            <article className={`hj-rem${r.done ? " done" : ""}`} key={r.id}>
              <button
                type="button"
                className={`hj-check${r.done ? " on" : ""}`}
                aria-pressed={r.done}
                onClick={() => {
                  void setReminderDone(r.id, !r.done);
                  setReminders((rows) => (rows ?? []).map((x) => (x.id === r.id ? { ...x, done: !r.done } : x)));
                }}
              >
                <span className="hj-box" aria-hidden>
                  {r.done ? "✓" : ""}
                </span>
                <span>{r.title}</span>
              </button>
              {r.timeOfDay ? <span className="hj-rem-time">{r.timeOfDay}</span> : null}
              <button
                type="button"
                className="hj-rem-del"
                aria-label="Delete reminder"
                onClick={() => {
                  void deleteReminder(r.id);
                  setReminders((rows) => (rows ?? []).filter((x) => x.id !== r.id));
                }}
              >
                ✕
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
