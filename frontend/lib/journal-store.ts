/**
 * My Health Journal store — one API for entries / notes / reminders with two
 * backends: the Postgres journal API when the visitor has a Platform token,
 * localStorage otherwise. Callers never branch on auth; they just await.
 */
import { apiUrl } from "./api-base";
import { isSignedInHint } from "./platform-client";
import { sessionFetch } from "./session-fetch";

export type JournalMarker = {
  elementKey: string;
  elementName: string;
  value?: number | null;
  unit?: string | null;
  status: string;
};

export type JournalEntry = {
  id: string;
  analyzedAt: string;
  filename?: string | null;
  needsCare: number;
  markers: JournalMarker[];
};

export type JournalNote = {
  id: string;
  text: string;
  markerKey?: string | null;
  createdAt: string;
};

export type JournalReminder = {
  id: string;
  title: string;
  timeOfDay?: string | null;
  done: boolean;
  createdAt: string;
};

const K_ENTRIES = "hj_entries_v1";
const K_NOTES = "hj_notes_v1";
const K_REMINDERS = "hj_reminders_v1";

/** Short-lived list cache so Journal section mounts without a second round-trip. */
let entriesListCache: { token: string; at: number; rows: JournalEntry[] } | null = null;
const ENTRIES_CACHE_TTL_MS = 45_000;

function invalidateEntriesCache() {
  entriesListCache = null;
}

/** Prefetch entries (e.g. when Health Journal boots) — same API as listEntries. */
export function warmJournalEntries(): void {
  void listEntries();
}

/** True when journal data syncs to the server (Platform sign-in present). */
export function isJournalSynced(): boolean {
  return isSignedInHint();
}

/* ── low-level helpers ────────────────────────────────────────────────── */

async function api<T>(path: string, init?: RequestInit): Promise<T | null> {
  if (!isSignedInHint()) return null;
  try {
    const res = await sessionFetch(apiUrl(`/api/journal${path}`), {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function readLocal<T>(key: string): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as T[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal<T>(key: string, rows: T[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    // storage full/blocked — journal quietly degrades to session-only
  }
}

function localId(): string {
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ── entries ──────────────────────────────────────────────────────────── */

export async function listEntries(): Promise<JournalEntry[]> {
  // The cache is per sign-in state; the session itself is an httpOnly cookie.
  const token = isSignedInHint() ? "session" : "";
  if (
    entriesListCache &&
    entriesListCache.token === token &&
    Date.now() - entriesListCache.at < ENTRIES_CACHE_TTL_MS
  ) {
    return entriesListCache.rows;
  }
  const remote = await api<{ ok: boolean; entries: JournalEntry[] }>("/entries");
  const rows = remote?.ok
    ? remote.entries
    : readLocal<JournalEntry>(K_ENTRIES).sort((a, b) => +new Date(b.analyzedAt) - +new Date(a.analyzedAt));
  entriesListCache = { token, at: Date.now(), rows };
  return rows;
}

export async function saveEntry(input: {
  analyzedAt: number | string;
  filename?: string | null;
  needsCare: number;
  markers: JournalMarker[];
}): Promise<void> {
  const analyzedAtIso = new Date(input.analyzedAt).toISOString();
  const remote = await api<{ ok: boolean }>("/entries", {
    method: "POST",
    body: JSON.stringify({ ...input, analyzedAt: analyzedAtIso }),
  });
  if (remote?.ok) {
    invalidateEntriesCache();
    return;
  }
  // Local fallback — one entry per analysedAt, newest first, capped at 50.
  const rows = readLocal<JournalEntry>(K_ENTRIES).filter((e) => e.analyzedAt !== analyzedAtIso);
  rows.unshift({
    id: localId(),
    analyzedAt: analyzedAtIso,
    filename: input.filename ?? null,
    needsCare: input.needsCare,
    markers: input.markers.slice(0, 120),
  });
  writeLocal(K_ENTRIES, rows.slice(0, 50));
  invalidateEntriesCache();
}

/* ── notes ────────────────────────────────────────────────────────────── */

export async function listNotes(): Promise<JournalNote[]> {
  const remote = await api<{ ok: boolean; notes: JournalNote[] }>("/notes");
  if (remote?.ok) return remote.notes;
  return readLocal<JournalNote>(K_NOTES);
}

export async function addNote(text: string, markerKey?: string): Promise<JournalNote | null> {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const remote = await api<{ ok: boolean; note: JournalNote }>("/notes", {
    method: "POST",
    body: JSON.stringify({ text: trimmed, markerKey }),
  });
  if (remote?.ok) return remote.note;
  const note: JournalNote = {
    id: localId(),
    text: trimmed,
    markerKey: markerKey ?? null,
    createdAt: new Date().toISOString(),
  };
  writeLocal(K_NOTES, [note, ...readLocal<JournalNote>(K_NOTES)].slice(0, 200));
  return note;
}

export async function deleteNote(id: string): Promise<void> {
  if (!id.startsWith("local-")) {
    const remote = await api<{ ok: boolean }>(`/notes/${id}`, { method: "DELETE" });
    if (remote) return;
  }
  writeLocal(K_NOTES, readLocal<JournalNote>(K_NOTES).filter((n) => n.id !== id));
}

/* ── reminders ────────────────────────────────────────────────────────── */

export async function listReminders(): Promise<JournalReminder[]> {
  const remote = await api<{ ok: boolean; reminders: JournalReminder[] }>("/reminders");
  if (remote?.ok) return remote.reminders;
  return readLocal<JournalReminder>(K_REMINDERS);
}

export async function addReminder(title: string, timeOfDay?: string): Promise<JournalReminder | null> {
  const trimmed = title.trim();
  if (!trimmed) return null;
  const remote = await api<{ ok: boolean; reminder: JournalReminder }>("/reminders", {
    method: "POST",
    body: JSON.stringify({ title: trimmed, timeOfDay }),
  });
  if (remote?.ok) return remote.reminder;
  const reminder: JournalReminder = {
    id: localId(),
    title: trimmed,
    timeOfDay: timeOfDay ?? null,
    done: false,
    createdAt: new Date().toISOString(),
  };
  writeLocal(K_REMINDERS, [reminder, ...readLocal<JournalReminder>(K_REMINDERS)].slice(0, 100));
  return reminder;
}

export async function setReminderDone(id: string, done: boolean): Promise<void> {
  if (!id.startsWith("local-")) {
    const remote = await api<{ ok: boolean }>(`/reminders/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ done }),
    });
    if (remote) return;
  }
  writeLocal(
    K_REMINDERS,
    readLocal<JournalReminder>(K_REMINDERS).map((r) => (r.id === id ? { ...r, done } : r))
  );
}

export async function deleteReminder(id: string): Promise<void> {
  if (!id.startsWith("local-")) {
    const remote = await api<{ ok: boolean }>(`/reminders/${id}`, { method: "DELETE" });
    if (remote) return;
  }
  writeLocal(K_REMINDERS, readLocal<JournalReminder>(K_REMINDERS).filter((r) => r.id !== id));
}
