"use client";

/** Notes — a real notes list (add / delete, optional marker tag). */
import { useEffect, useState } from "react";
import {
  addNote,
  deleteNote,
  listNotes,
  isJournalSynced,
  type JournalNote
} from "../../../lib/journal-store";
import { formatCardDate } from "./shared";
import { HjModuleLoader } from "./HjModuleLoader";

export function NotesView({ markers }: { markers: Array<{ key: string; name: string }> }) {
  const [notes, setNotes] = useState<JournalNote[] | null>(null);
  const [draft, setDraft] = useState("");
  const [markerKey, setMarkerKey] = useState("");
  const [saving, setSaving] = useState(false);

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
    <section className="hj-view">
      <p className="hj-view-lead">
        Questions for your doctor, symptoms, anything worth remembering
        {isJournalSynced() ? " — synced to your account." : " — saved in this browser."}
      </p>

      <div className="hj-note-form">
        <textarea
          rows={2}
          placeholder="Write a note… (e.g. 'Ask doctor about LDL at next visit')"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <div className="hj-note-form-row">
          <select value={markerKey} onChange={(e) => setMarkerKey(e.target.value)} aria-label="Tag a marker">
            <option value="">No marker tag</option>
            {markers.map((m) => (
              <option key={m.key} value={m.key}>
                {m.name}
              </option>
            ))}
          </select>
          <button type="button" className="hj-btn" disabled={saving || !draft.trim()} onClick={() => void submit()}>
            {saving ? "Saving…" : "Add note"}
          </button>
        </div>
      </div>

      {notes === null ? (
        <HjModuleLoader label="Opening notes…" />
      ) : notes.length === 0 ? (
        <p className="hj-empty">No notes yet — your first thought goes here.</p>
      ) : (
        <div className="hj-note-list">
          {notes.map((n) => (
            <article className="hj-note-item" key={n.id}>
              <p>{n.text}</p>
              <footer>
                {markerName(n.markerKey) ? <span className="hj-note-tag">{markerName(n.markerKey)}</span> : null}
                <time>{formatCardDate(n.createdAt)}</time>
                <button
                  type="button"
                  aria-label="Delete note"
                  onClick={() => {
                    void deleteNote(n.id);
                    setNotes((rows) => (rows ?? []).filter((x) => x.id !== n.id));
                  }}
                >
                  ✕
                </button>
              </footer>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
