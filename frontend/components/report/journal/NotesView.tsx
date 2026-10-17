"use client";

/** Notes: a real notes list (add, delete, an optional link to a test). */
import { useEffect, useId, useState } from "react";
import {
  addNote,
  deleteNote,
  listNotes,
  isJournalSynced,
  type JournalNote
} from "../../../lib/journal-store";
import { JournalButton, JournalCard, JournalEmptyState, formatJournalDate } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

export function NotesView({ markers }: { markers: Array<{ key: string; name: string }> }) {
  const [notes, setNotes] = useState<JournalNote[] | null>(null);
  const [draft, setDraft] = useState("");
  const [markerKey, setMarkerKey] = useState("");
  const [saving, setSaving] = useState(false);
  const ids = useId();

  useEffect(() => {
    let cancelled = false;
    void listNotes().then((rows) => {
      if (!cancelled) setNotes(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function submit() {
    if (!draft.trim() || saving) return;
    setSaving(true);
    const note = await addNote(draft, markerKey || undefined);
    if (note) {
      setNotes((n) => [note, ...(n ?? [])]);
      setDraft("");
      setMarkerKey("");
    }
    setSaving(false);
  }

  const markerName = (key?: string | null) => markers.find((m) => m.key === key)?.name;

  return (
    <section className="hj-view hj-note-view">
      <JournalCard className="hj-note-form">
        <label className="hj-note-label" htmlFor={`${ids}-text`}>
          New note
        </label>
        <textarea
          id={`${ids}-text`}
          rows={3}
          placeholder="For example: Ask my doctor about LDL at the next visit"
          aria-describedby={`${ids}-hint`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <p className="hj-note-hint" id={`${ids}-hint`}>
          Enter saves the note; Shift and Enter start a new line.{" "}
          {isJournalSynced() ? "Notes are saved to your account." : "Notes are saved in this browser only."}
        </p>
        <div className="hj-note-form-row">
          <div className="hj-note-field">
            <label className="hj-note-label" htmlFor={`${ids}-test`}>
              Link to a test (optional)
            </label>
            <select id={`${ids}-test`} value={markerKey} onChange={(e) => setMarkerKey(e.target.value)}>
              <option value="">No test</option>
              {markers.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <JournalButton icon="ti-plus" disabled={saving || !draft.trim()} onClick={() => void submit()}>
            {saving ? "Saving…" : "Add note"}
          </JournalButton>
        </div>
      </JournalCard>

      {notes === null ? (
        <HjModuleLoader label="Opening notes" />
      ) : notes.length === 0 ? (
        <JournalEmptyState title="No notes yet" icon="ti-notes">
          Notes you add appear here, newest first.
        </JournalEmptyState>
      ) : (
        <ul className="hj-note-list" aria-label="Your notes">
          {notes.map((n) => {
            const tag = markerName(n.markerKey);
            return (
              <JournalCard as="li" padding="compact" className="hj-note-item" key={n.id}>
                <p>{n.text}</p>
                <footer>
                  {tag ? (
                    <span className="hj-note-tag">
                      <i className="ti ti-flask" aria-hidden />
                      {tag}
                    </span>
                  ) : null}
                  <time dateTime={n.createdAt}>{formatJournalDate(n.createdAt, { time: true })}</time>
                  <button
                    type="button"
                    className="hj-note-del"
                    aria-label="Delete note"
                    title="Delete note"
                    onClick={() => {
                      void deleteNote(n.id);
                      setNotes((rows) => (rows ?? []).filter((x) => x.id !== n.id));
                    }}
                  >
                    <i className="ti ti-trash" aria-hidden />
                  </button>
                </footer>
              </JournalCard>
            );
          })}
        </ul>
      )}
    </section>
  );
}
