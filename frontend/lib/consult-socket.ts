/**
 * Browser Socket.io client for real-time consultation chat + notifications.
 *
 * Connects to the backend origin (NEXT_PUBLIC_MCP_API_BASE_URL in production,
 * else same-origin) at path /socket.io, authenticating with the platform JWT.
 * PlatformApp also polls GET /consultations/:id as a fallback, so chat still
 * works if the socket can't connect.
 */
import { io, type Socket } from "socket.io-client";

import { getBrowserApiBase } from "./api-base";
import { refreshSession, sessionFetch } from "./session-fetch";

export type LiveMessage = {
  id: string;
  consultationId: string;
  senderId: string;
  body: string;
  sentAt: string;
  clientId?: string;
};

let socket: Socket | null = null;

export function getConsultSocket(): Socket {
  if (socket) return socket;
  const base = getBrowserApiBase() || (typeof window !== "undefined" ? window.location.origin : "");
  socket = io(base || undefined, {
    path: "/socket.io",
    // The session cookie is httpOnly; each (re)connect fetches a 60-second
    // handshake ticket through the same-origin API instead.
    auth: (cb: (data: { token: string }) => void) => {
      // sessionFetch renews an expired access cookie before asking for the ticket.
      sessionFetch("/api/platform/auth/socket-ticket", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { ticket?: string } | null) => cb({ token: d?.ticket ?? "" }))
        .catch(() => cb({ token: "" }));
    },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 800
  });
  // A refused handshake (expired session) stops socket.io from reconnecting on
  // its own. Renew the session and try again, backing off up to a minute.
  let retryMs = 2_000;
  socket.on("connect", () => {
    retryMs = 2_000;
  });
  socket.on("connect_error", () => {
    const s = socket;
    if (!s || s.active) return;
    setTimeout(() => {
      if (socket !== s || s.connected) return;
      void refreshSession().then((ok) => {
        if (ok && socket === s) s.connect();
      });
    }, retryMs);
    retryMs = Math.min(retryMs * 2, 60_000);
  });
  return socket;
}

export function isSocketConnected(): boolean {
  return Boolean(socket?.connected);
}

export function joinConsult(consultationId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const s = getConsultSocket();
    s.timeout(5000).emit("consult:join", consultationId, (err: unknown, ok: boolean) =>
      resolve(!err && !!ok)
    );
  });
}

export function leaveConsult(consultationId: string): void {
  socket?.emit("consult:leave", consultationId);
}

export function sendConsultMessage(
  consultationId: string,
  body: string,
  clientId: string
): Promise<{ ok: boolean; message?: LiveMessage; error?: string }> {
  return new Promise((resolve) => {
    const s = getConsultSocket();
    if (!s.connected) return resolve({ ok: false, error: "offline" });
    s.timeout(6000).emit(
      "consult:message",
      { consultationId, body, clientId },
      (err: unknown, res: { ok: boolean; message?: LiveMessage; error?: string }) =>
        resolve(err ? { ok: false, error: "timeout" } : res ?? { ok: false })
    );
  });
}

export function emitTyping(consultationId: string, typing: boolean): void {
  socket?.emit("consult:typing", { consultationId, typing });
}

/** Subscribe helpers — each returns an unsubscribe fn. */
export function onMessage(cb: (m: LiveMessage) => void): () => void {
  getConsultSocket().on("consult:message", cb);
  return () => socket?.off("consult:message", cb);
}
export function onTyping(cb: (p: { userId: string; typing: boolean }) => void): () => void {
  getConsultSocket().on("consult:typing", cb);
  return () => socket?.off("consult:typing", cb);
}
export function onPresence(cb: (p: { userId: string; online: boolean }) => void): () => void {
  getConsultSocket().on("consult:presence", cb);
  return () => socket?.off("consult:presence", cb);
}
export function onNotification(cb: (n: Record<string, unknown>) => void): () => void {
  getConsultSocket().on("notification:new", cb);
  return () => socket?.off("notification:new", cb);
}

export function disconnectConsultSocket(): void {
  socket?.disconnect();
  socket = null;
}
