/**
 * Real-time consultation chat + notifications over Socket.io.
 *
 * Auth: the client sends its platform JWT in `handshake.auth.token`; we verify
 * it with the same `verifyPlatformToken` used by the REST API.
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
import { verifyPlatformToken } from "../api/platformAuth.js";
import { prisma } from "../lib/prisma.js";
import { isMarketplaceEnabled } from "../lib/featureFlags.js";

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
  io = new SocketIOServer(httpServer, {
    path: "/socket.io",
    cors: { origin: true, credentials: true }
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
    const result = verifyPlatformToken(token);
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

    socket.on("consult:join", async (consultationId: string, ack?: (ok: boolean) => void) => {
      if (!consultationId || !(await isParticipant(consultationId, s.data.userId))) {
        ack?.(false);
        return;
      }
      socket.join(`consult:${consultationId}`);
      socket.to(`consult:${consultationId}`).emit("consult:presence", { userId: s.data.userId, online: true });
      ack?.(true);
    });

    socket.on("consult:leave", (consultationId: string) => {
      socket.leave(`consult:${consultationId}`);
      socket.to(`consult:${consultationId}`).emit("consult:presence", { userId: s.data.userId, online: false });
    });

    socket.on("consult:typing", (p: { consultationId: string; typing: boolean }) => {
      if (!p?.consultationId) return;
      socket.to(`consult:${p.consultationId}`).emit("consult:typing", { userId: s.data.userId, typing: !!p.typing });
    });

    socket.on(
      "consult:message",
      async (
        p: { consultationId: string; body: string; clientId?: string },
        ack?: (r: { ok: boolean; message?: unknown; error?: string }) => void
      ) => {
        const body = String(p?.body ?? "").trim();
        if (!body || !p?.consultationId) return ack?.({ ok: false, error: "empty" });

        const consult = await prisma.consultation.findFirst({
          where: { id: p.consultationId, OR: [{ user1Id: s.data.userId }, { user2Id: s.data.userId }] }
        });
        if (!consult) return ack?.({ ok: false, error: "not found" });
        if (consult.status === "REJECTED" || consult.status === "CLOSED")
          return ack?.({ ok: false, error: `consultation is ${consult.status.toLowerCase()}` });
        if (consult.status === "REQUESTED" && s.data.userId !== consult.requestedById)
          return ack?.({ ok: false, error: "doctor must approve first" });

        const msg = await prisma.consultMessage.create({
          data: { consultationId: p.consultationId, senderId: s.data.userId, body }
        });
        const payload = { ...msg, clientId: p.clientId };
        io!.to(`consult:${p.consultationId}`).emit("consult:message", payload);
        ack?.({ ok: true, message: payload });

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
