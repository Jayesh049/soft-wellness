"use client";

/** Reminders: your own reminders plus one-tap adds from this report's actions. */
import { useEffect, useId, useState } from "react";
import {
  addReminder,
  deleteReminder,
  listReminders,
  setReminderDone,
  isJournalSynced,
  type JournalReminder
} from "../../../lib/journal-store";
import { JournalButton, JournalCard, JournalEmptyState } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

const TIMES = ["Morning", "Afternoon", "Evening", "Night"];

export function RemindersView({ suggestions }: { suggestions: string[] }) {
  const [reminders, setReminders] = useState<JournalReminder[] | null>(null);
  const [draft, setDraft] = useState("");
  const [time, setTime] = useState("Morning");
  const ids = useId();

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
    <section className="hj-view hj-rem-view">
      <JournalCard className="hj-note-form hj-rem-form">
        <div className="hj-note-form-row">
          <div className="hj-note-field hj-rem-field-text">
            <label className="hj-note-label" htmlFor={`${ids}-title`}>
              New reminder
            </label>
            <input
              id={`${ids}-title`}
              type="text"
              placeholder="For example: Drink 2 liters of water"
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
          </div>
          <div className="hj-note-field">
            <label className="hj-note-label" htmlFor={`${ids}-time`}>
              Time of day
            </label>
            <select id={`${ids}-time`} value={time} onChange={(e) => setTime(e.target.value)}>
              {TIMES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <JournalButton
            icon="ti-plus"
            disabled={!draft.trim()}
            onClick={() => {
              void add(draft.trim(), time);
              setDraft("");
            }}
          >
            Add reminder
          </JournalButton>
        </div>
        <p className="hj-note-hint">
          {isJournalSynced() ? "Reminders are saved to your account." : "Reminders are saved in this browser only."}
        </p>
      </JournalCard>

      {quickAdds.length ? (
        <div className="hj-quick-adds" role="group" aria-labelledby={`${ids}-quick`}>
          <p className="hj-quick-adds-title" id={`${ids}-quick`}>
            Suggested from this report
          </p>
          <ul>
            {quickAdds.map((s) => (
              <li key={s}>
                <button type="button" onClick={() => void add(s, "Morning")}>
                  <i className="ti ti-plus" aria-hidden />
                  <span>{s}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {reminders === null ? (
        <HjModuleLoader label="Opening reminders" />
      ) : reminders.length === 0 ? (
        <JournalEmptyState title="No reminders yet" icon="ti-bell">
          Add one above, or pick a suggestion from this report.
        </JournalEmptyState>
      ) : (
        <ul className="hj-rem-list" aria-label="Your reminders">
          {reminders.map((r) => (
            <JournalCard as="li" padding="compact" className={`hj-rem${r.done ? " done" : ""}`} key={r.id}>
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
                  {r.done ? <i className="ti ti-check" /> : null}
                </span>
                <span className="hj-rem-title">{r.title}</span>
              </button>
              {r.timeOfDay ? (
                <span className="hj-rem-time">
                  <i className="ti ti-clock" aria-hidden />
                  {r.timeOfDay}
                </span>
              ) : null}
              <button
                type="button"
                className="hj-rem-del"
                aria-label="Delete reminder"
                title="Delete reminder"
                onClick={() => {
                  void deleteReminder(r.id);
                  setReminders((rows) => (rows ?? []).filter((x) => x.id !== r.id));
                }}
              >
                <i className="ti ti-trash" aria-hidden />
              </button>
            </JournalCard>
          ))}
        </ul>
      )}
    </section>
  );
}
