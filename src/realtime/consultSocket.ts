/**
 * Real-time consultation chat + notifications over Socket.io.
 *
 * Auth: the browser fetches a 60-second ticket from GET /api/platform/auth/socket-ticket
 * (its session cookie is httpOnly, so script cannot read it) and sends the ticket
 * as `handshake.auth.token`. Non-browser clients may send an access token
 * there instead, and a same-origin handshake may carry the session cookie.
 *
 * Rooms:
 *   user:<userId>        — personal room for notifications + presence
 *   consult:<id>         — one room per consultation (participant-gated)
 *
 * Events (client → server): consult:join, consult:leave, consult:typing,
 *   consult:message (persists + broadcasts).
 * Events (server → client): consult:message, consult:typing, consult:presence,
 *   notification:new.
 *
 * Optional horizontal scale: set REDIS_URL to attach the Socket.io Redis adapter
 * (peer deps @socket.io/redis-adapter + redis, loaded lazily — in-memory otherwise).
 */
import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer, type Socket } from "socket.io";
import { ACCESS_COOKIE, readCookies, verifyPlatformToken, verifySocketTicket } from "../api/platformAuth.js";
import { prisma } from "../lib/prisma.js";
import { isMarketplaceEnabled } from "../lib/featureFlags.js";
import { allowedOrigins, corsOriginFor } from "../lib/httpSecurity.js";
import { checkConsultMessage, retryAfterSeconds } from "./consultLimits.js";

/** Longest chat message persisted and broadcast. */
const MAX_MESSAGE_CHARS = 4000;

function isRoomId(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= 64;
}

type SocketData = { userId: string; role: string; name: string };
type AuthedSocket = Socket & { data: SocketData };

let io: SocketIOServer | null = null;

async function isParticipant(consultationId: string, userId: string): Promise<boolean> {
  const c = await prisma.consultation.findFirst({
    where: { id: consultationId, OR: [{ user1Id: userId }, { user2Id: userId }] },
    select: { id: true }
  });
  return Boolean(c);
}

export function attachConsultSocket(httpServer: HttpServer): SocketIOServer {
  if (io) return io;
  // Same origin allowlist as the REST API (CORS_ORIGINS); "*" must be explicit.
  const origins = allowedOrigins();
  io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    cors: { origin: origins.includes("*") ? true : origins, credentials: true },
    maxHttpBufferSize: 64 * 1024,
    // CORS headers do not stop a WebSocket handshake (browsers do not apply
    // CORS to it), so the same rule is enforced here for polling and upgrades.
    allowRequest: (req, callback) => callback(null, corsOriginFor(req).allowed)
  });

  // Optional Redis adapter for multi-instance deploys (lazy, best-effort).
  if (process.env.REDIS_URL) {
    void (async () => {
      try {
        const { createAdapter } = (await import("@socket.io/redis-adapter" as string)) as any;
        const { createClient } = (await import("redis" as string)) as any;
        const pub = createClient({ url: process.env.REDIS_URL });
        const sub = pub.duplicate();
        await Promise.all([pub.connect(), sub.connect()]);
        io!.adapter(createAdapter(pub, sub));
        process.stderr.write("[socket] Redis adapter attached\n");
      } catch (e) {
        process.stderr.write(`[socket] Redis adapter unavailable (in-memory): ${(e as Error).message}\n`);
      }
    })();
  }

  io.use((socket, next) => {
    const token = String(socket.handshake.auth?.token ?? "");
    const ticket = token ? verifySocketTicket(token) : null;
    if (ticket) {
      (socket as AuthedSocket).data = ticket;
      return next();
    }
    // An access token in auth.token (non-browser clients), else the session cookie.
    const cookie = readCookies(socket.request)[ACCESS_COOKIE];
    const result = verifyPlatformToken(token || cookie || "");
    if (!result.ok) return next(new Error("unauthorized"));
    (socket as AuthedSocket).data = {
      userId: result.payload.userId,
      role: result.payload.role,
      name: result.payload.name
    };
    next();
  });

  io.on("connection", (socket) => {
    const s = socket as AuthedSocket;
    socket.join(`user:${s.data.userId}`);

    // Marketplace parked: the socket only carries notification pushes.
    if (!isMarketplaceEnabled()) return;

    socket.on("consult:join", async (consultationId: unknown, ack?: unknown) => {
      const reply = typeof ack === "function" ? (ack as (ok: boolean) => void) : () => undefined;
      if (!isRoomId(consultationId) || !(await isParticipant(consultationId, s.data.userId))) {
        reply(false);
        return;
      }
      socket.join(`consult:${consultationId}`);
      socket.to(`consult:${consultationId}`).emit("consult:presence", { userId: s.data.userId, online: true });
      reply(true);
    });

    // Leaving and typing only make sense for a room this socket joined (and
    // was therefore checked as a participant of).
    socket.on("consult:leave", (consultationId: unknown) => {
      if (!isRoomId(consultationId) || !socket.rooms.has(`consult:${consultationId}`)) return;
      socket.leave(`consult:${consultationId}`);
      socket.to(`consult:${consultationId}`).emit("consult:presence", { userId: s.data.userId, online: false });
    });

    socket.on("consult:typing", (p: { consultationId?: unknown; typing?: unknown }) => {
      const id = p?.consultationId;
      if (!isRoomId(id) || !socket.rooms.has(`consult:${id}`)) return;
      socket.to(`consult:${id}`).emit("consult:typing", { userId: s.data.userId, typing: !!p.typing });
    });

    socket.on(
      "consult:message",
      async (
        p: { consultationId?: unknown; body?: unknown; clientId?: unknown },
        rawAck?: unknown
      ) => {
        const ack = typeof rawAck === "function" ? (rawAck as (r: { ok: boolean; message?: unknown; error?: string }) => void) : () => undefined;
        const body = typeof p?.body === "string" ? p.body.trim() : "";
        if (!body || !isRoomId(p?.consultationId)) return ack({ ok: false, error: "empty" });
        if (body.length > MAX_MESSAGE_CHARS) return ack({ ok: false, error: `message longer than ${MAX_MESSAGE_CHARS} characters` });
        if (p.clientId !== undefined && !isRoomId(p.clientId)) return ack({ ok: false, error: "bad clientId" });
        // One budget with POST /consultations/:id/message (src/realtime/consultLimits.ts).
        const limit = checkConsultMessage(s.data.userId);
        if (!limit.allowed) return ack({ ok: false, error: `too many messages; try again in ${retryAfterSeconds(limit)} seconds` });

        const consult = await prisma.consultation.findFirst({
          where: { id: p.consultationId, OR: [{ user1Id: s.data.userId }, { user2Id: s.data.userId }] }
        });
        if (!consult) return ack({ ok: false, error: "not found" });
        if (consult.status === "REJECTED" || consult.status === "CLOSED")
          return ack({ ok: false, error: `consultation is ${consult.status.toLowerCase()}` });
        if (consult.status === "REQUESTED" && s.data.userId !== consult.requestedById)
          return ack({ ok: false, error: "doctor must approve first" });

        const msg = await prisma.consultMessage.create({
          data: { consultationId: p.consultationId, senderId: s.data.userId, body }
        });
        const payload = { ...msg, clientId: p.clientId };
        io!.to(`consult:${p.consultationId}`).emit("consult:message", payload);
        ack({ ok: true, message: payload });

        const otherId = consult.user1Id === s.data.userId ? consult.user2Id : consult.user1Id;
        void createNotification(otherId, {
          type: "message",
          title: `${s.data.name} sent a message`,
          body: body.slice(0, 90),
          link: `consult:${p.consultationId}`
        });
      }
    );

    socket.on("disconnecting", () => {
      for (const room of socket.rooms) {
        if (room.startsWith("consult:")) {
          socket.to(room).emit("consult:presence", { userId: s.data.userId, online: false });
        }
      }
    });
  });

  process.stderr.write("[socket] consultation socket attached at /socket.io\n");
  return io;
}

export function getConsultIo(): SocketIOServer | null {
  return io;
}

/** Broadcast a message into a consultation room (used by the REST fallback). */
export function emitConsultMessage(consultationId: string, message: unknown): void {
  io?.to(`consult:${consultationId}`).emit("consult:message", message);
}

/** Persist a notification and push it live to the user (if connected). */
export async function createNotification(
  userId: string,
  n: { type: string; title: string; body?: string; link?: string }
): Promise<void> {
  try {
    const row = await prisma.notification.create({
      data: { userId, type: n.type, title: n.title, body: n.body, link: n.link }
    });
    io?.to(`user:${userId}`).emit("notification:new", row);
  } catch {
    /* notifications are best-effort */
  }
}
