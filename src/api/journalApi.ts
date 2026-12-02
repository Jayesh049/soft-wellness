/**
 * My Health Journal API — persists report snapshots, notes and reminders for
 * the /report/results page. All routes require a platform Bearer token; the
 * frontend falls back to localStorage when the visitor is not signed in.
 *
 * Routes (mounted under /api/journal by httpApi.ts):
 *   GET    /api/journal/entries
 *   POST   /api/journal/entries        { analyzedAt, filename?, needsCare, markers }
 *   GET    /api/journal/notes
 *   POST   /api/journal/notes          { text, markerKey? }
 *   DELETE /api/journal/notes/:id
 *   GET    /api/journal/reminders
 *   POST   /api/journal/reminders      { title, timeOfDay? }
 *   PATCH  /api/journal/reminders/:id  { done?, title?, timeOfDay? }
 *   DELETE /api/journal/reminders/:id
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { prisma } from "../lib/prisma.js";
import { verifyTokenFromRequest } from "./platformAuth.js";
import { JSON_BODY_LIMIT, PayloadTooLargeError, readJsonLimited } from "../lib/httpSecurity.js";

type MarkerSnapshot = {
  elementKey: string;
  elementName: string;
  value?: number | null;
  unit?: string | null;
  status: string;
};

// CORS and security headers come from the shared allowlist at the HTTP entry.
function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

/** JSON body capped at 1 MB; over the cap throws PayloadTooLargeError (answered 413 below). */
async function readBody<T = unknown>(req: IncomingMessage): Promise<T | null> {
  return readJsonLimited<T>(req, JSON_BODY_LIMIT);
}

function requireAuth(req: IncomingMessage, res: ServerResponse): { userId: string } | null {
  const result = verifyTokenFromRequest(req);
  if (result.ok) return { userId: result.payload.userId };
  sendJson(res, 401, { ok: false, error: result.error, code: result.code });
  return null;
}

function sanitizeMarkers(raw: unknown): MarkerSnapshot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
    .slice(0, 120)
    .map((m) => ({
      elementKey: String(m.elementKey ?? "").slice(0, 64),
      elementName: String(m.elementName ?? "").slice(0, 128),
      value: typeof m.value === "number" && Number.isFinite(m.value) ? m.value : null,
      unit: m.unit != null ? String(m.unit).slice(0, 32) : null,
      status: String(m.status ?? "").slice(0, 16),
    }))
    .filter((m) => m.elementKey);
}

export async function handleJournalRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (!req.url) return false;
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  if (!url.pathname.startsWith("/api/journal")) return false;

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return true;
  }

  const path = url.pathname.slice("/api/journal".length) || "/";

  try {
    const auth = requireAuth(req, res);
    if (!auth) return true;

    // ── Entries ─────────────────────────────────────────────────────────
    if (req.method === "GET" && path === "/entries") {
      const entries = await prisma.journalEntry.findMany({
        where: { userId: auth.userId },
        orderBy: { analyzedAt: "desc" },
        take: 50,
      });
      sendJson(res, 200, { ok: true, entries });
      return true;
    }

    if (req.method === "POST" && path === "/entries") {
      const body = await readBody<{
        analyzedAt?: string | number;
        filename?: string;
        needsCare?: number;
        markers?: unknown;
      }>(req);
      const analyzedAt = body?.analyzedAt ? new Date(body.analyzedAt) : new Date();
      if (Number.isNaN(analyzedAt.getTime())) {
        sendJson(res, 400, { ok: false, error: "Invalid analyzedAt" });
        return true;
      }
      const markers = sanitizeMarkers(body?.markers);
      const needsCare = Number(body?.needsCare) || 0;
      const filename = body?.filename ? String(body.filename).slice(0, 200) : null;

      // One entry per analysed report — re-posting the same session updates it.
      // Prefer findFirst+update over compound upsert so a stale Prisma client
      // (missing userId_analyzedAt) still works against Neon.
      const where = { userId: auth.userId, analyzedAt };
      let existing = await prisma.journalEntry.findFirst({ where });
      if (!existing) {
        // One atomic insert. Two saves of the same report can arrive together (the journal
        // saves when a report opens, and React runs that effect twice in development): both
        // find nothing, and a plain create in the second failed on @@unique([userId,
        // analyzedAt]) with a 500. Now that save inserts nothing and updates the row below.
        const inserted = await prisma.journalEntry.createMany({
          data: [{ ...where, filename, needsCare, markers }],
          skipDuplicates: true,
        });
        existing = await prisma.journalEntry.findFirst({ where });
        if (inserted.count === 1 && existing) {
          sendJson(res, 200, { ok: true, entry: existing });
          return true;
        }
        if (!existing) throw new Error("Journal entry was not saved");
      }
      const entry = await prisma.journalEntry.update({
        where: { id: existing.id },
        data: { filename, needsCare, markers },
      });
      sendJson(res, 200, { ok: true, entry });
      return true;
    }

    // ── Notes ───────────────────────────────────────────────────────────
    if (req.method === "GET" && path === "/notes") {
      const notes = await prisma.journalNote.findMany({
        where: { userId: auth.userId },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      sendJson(res, 200, { ok: true, notes });
      return true;
    }

    if (req.method === "POST" && path === "/notes") {
      const body = await readBody<{ text?: string; markerKey?: string }>(req);
      const text = body?.text?.trim();
      if (!text) {
        sendJson(res, 400, { ok: false, error: "Note text is required" });
        return true;
      }
      const note = await prisma.journalNote.create({
        data: {
          userId: auth.userId,
          text: text.slice(0, 4000),
          markerKey: body?.markerKey ? String(body.markerKey).slice(0, 64) : null,
        },
      });
      sendJson(res, 201, { ok: true, note });
      return true;
    }

    const noteDel = path.match(/^\/notes\/([\w-]+)$/);
    if (req.method === "DELETE" && noteDel) {
      const { count } = await prisma.journalNote.deleteMany({
        where: { id: noteDel[1], userId: auth.userId },
      });
      sendJson(res, count ? 200 : 404, { ok: count > 0 });
      return true;
    }

    // ── Reminders ───────────────────────────────────────────────────────
    if (req.method === "GET" && path === "/reminders") {
      const reminders = await prisma.journalReminder.findMany({
        where: { userId: auth.userId },
        orderBy: { createdAt: "desc" },
        take: 100,
      });
      sendJson(res, 200, { ok: true, reminders });
      return true;
    }

    if (req.method === "POST" && path === "/reminders") {
      const body = await readBody<{ title?: string; timeOfDay?: string }>(req);
      const title = body?.title?.trim();
      if (!title) {
        sendJson(res, 400, { ok: false, error: "Reminder title is required" });
        return true;
      }
      const reminder = await prisma.journalReminder.create({
        data: {
          userId: auth.userId,
          title: title.slice(0, 300),
          timeOfDay: body?.timeOfDay ? String(body.timeOfDay).slice(0, 40) : null,
        },
      });
      sendJson(res, 201, { ok: true, reminder });
      return true;
    }

    const remMatch = path.match(/^\/reminders\/([\w-]+)$/);
    if (req.method === "PATCH" && remMatch) {
      const body = await readBody<{ done?: boolean; title?: string; timeOfDay?: string }>(req);
      const { count } = await prisma.journalReminder.updateMany({
        where: { id: remMatch[1], userId: auth.userId },
        data: {
          ...(typeof body?.done === "boolean" ? { done: body.done } : {}),
          ...(body?.title?.trim() ? { title: body.title.trim().slice(0, 300) } : {}),
          ...(body?.timeOfDay !== undefined
            ? { timeOfDay: body.timeOfDay ? String(body.timeOfDay).slice(0, 40) : null }
            : {}),
        },
      });
      sendJson(res, count ? 200 : 404, { ok: count > 0 });
      return true;
    }

    if (req.method === "DELETE" && remMatch) {
      const { count } = await prisma.journalReminder.deleteMany({
        where: { id: remMatch[1], userId: auth.userId },
      });
      sendJson(res, count ? 200 : 404, { ok: count > 0 });
      return true;
    }

    sendJson(res, 404, { ok: false, error: `Unknown journal route: ${path}` });
    return true;
  } catch (e) {
    if (e instanceof PayloadTooLargeError) {
      sendJson(res, e.status, { ok: false, code: e.code, error: e.message });
      return true;
    }
    console.error("[journalApi]", e);
    sendJson(res, 500, { ok: false, error: "Journal request failed" });
    return true;
  }
}
