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

type MarkerSnapshot = {
  elementKey: string;
  elementName: string;
  value?: number | null;
  unit?: string | null;
  status: string;
};

function setCors(res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  setCors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readBody<T = unknown>(req: IncomingMessage): Promise<T | null> {
  return await new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 1_000_000) resolve(null);
    });
    req.on("end", () => {
      try {
        resolve(data ? (JSON.parse(data) as T) : null);
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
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
    setCors(res);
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
      let entry;
      try {
        entry = await prisma.journalEntry.upsert({
          where: { userId_analyzedAt: { userId: auth.userId, analyzedAt } },
          create: { userId: auth.userId, analyzedAt, filename, needsCare, markers },
          update: { filename, needsCare, markers },
        });
      } catch {
        // Pre-migration fallback (no unique on userId+analyzedAt yet).
        const existing = await prisma.journalEntry.findFirst({
          where: { userId: auth.userId, analyzedAt },
        });
        entry = existing
          ? await prisma.journalEntry.update({
              where: { id: existing.id },
              data: { filename, needsCare, markers },
            })
          : await prisma.journalEntry.create({
              data: { userId: auth.userId, analyzedAt, filename, needsCare, markers },
            });
      }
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
    console.error("[journalApi]", e);
    sendJson(res, 500, { ok: false, error: "Journal request failed" });
    return true;
  }
}
