import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { createMcpServer } from "./server.js";
import { handleApiRequest } from "../api/httpApi.js";
import { attachConsultSocket } from "../realtime/consultSocket.js";
import { applyCors, applySecurityHeaders, clientIp, isCrossSiteWrite, PayloadTooLargeError, readBodyLimited, UPLOAD_BODY_LIMIT } from "../lib/httpSecurity.js";
import { createRateLimiter, envInt } from "../lib/rateLimit.js";

export type HttpTransportOptions = {
  port?: number;
  path?: string;
  /** When false, only `/mcp` and `/health` are served (no REST `/api/*`). */
  includeRestApi?: boolean;
};

export type RunningHttpTransport = {
  server: http.Server;
  port: number;
  close(): Promise<void>;
};

// ---------------------------------------------------------------------------
// /mcp access control
// ---------------------------------------------------------------------------

/**
 * Keys that may open an MCP session, from MCP_API_KEYS (comma separated).
 * MCP_ADMIN_KEYS lists the subset that may also call the corpus ingest and
 * training tools. No configured key means /mcp is closed: there is no
 * anonymous MCP access over HTTP. The stdio transport (a local process) is
 * not affected.
 */
function keysFrom(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k.length >= 16);
}

function presentedKey(req: IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim() || null;
  const header = req.headers["x-mcp-api-key"];
  const value = Array.isArray(header) ? header[0] : header;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Constant-time membership test: both sides are hashed so lengths never leak. */
function keyMatches(presented: string, allowed: string[]): boolean {
  const a = createHash("sha256").update(presented).digest();
  let found = false;
  for (const key of allowed) {
    const b = createHash("sha256").update(key).digest();
    if (timingSafeEqual(a, b)) found = true;
  }
  return found;
}

type McpAuth = { ok: true; admin: boolean; keyHash: string } | { ok: false; status: 401 | 503; message: string };

function authenticateMcp(req: IncomingMessage): McpAuth {
  const keys = keysFrom("MCP_API_KEYS");
  if (keys.length === 0) {
    return { ok: false, status: 503, message: "MCP over HTTP is disabled: set MCP_API_KEYS on the server." };
  }
  const key = presentedKey(req);
  if (!key || !keyMatches(key, keys)) {
    return { ok: false, status: 401, message: "Unauthorized: send a valid MCP API key as a Bearer token." };
  }
  const admin = keyMatches(key, keysFrom("MCP_ADMIN_KEYS"));
  return { ok: true, admin, keyHash: createHash("sha256").update(key).digest("hex").slice(0, 16) };
}

function isInitializeRequest(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  if (Array.isArray(body)) return body.some(isInitializeRequest);
  return (body as { method?: unknown }).method === "initialize";
}

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders?: Record<string, string>): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [k, v] of Object.entries(extraHeaders ?? {})) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

function sendJsonRpcError(res: ServerResponse, status: number, code: number, message: string, extraHeaders?: Record<string, string>): void {
  sendJson(res, status, { jsonrpc: "2.0", error: { code, message }, id: null }, extraHeaders);
}

type Session = { transport: StreamableHTTPServerTransport; lastSeen: number; admin: boolean; keyHash: string };

/**
 * Streamable HTTP MCP server with per-session transports.
 *
 * The MCP Streamable HTTP spec requires one transport per client session, keyed by
 * the `Mcp-Session-Id` header. Sessions are capped (MCP_MAX_SESSIONS) and expire
 * when idle (MCP_SESSION_IDLE_MS), so a client that never sends DELETE cannot
 * grow the process without bound.
 */
export async function startHttpTransport(_unusedServer: Server, opts?: HttpTransportOptions): Promise<RunningHttpTransport> {
  const port = opts?.port ?? Number(process.env.PORT ?? process.env.MCP_HTTP_PORT ?? 3333);
  const mcpPath = opts?.path ?? "/mcp";
  const includeRestApi = opts?.includeRestApi !== false;

  const sessions = new Map<string, Session>();
  const maxSessions = envInt("MCP_MAX_SESSIONS", 32);
  // One key may not hold every slot (and lock other keys, admins included, out).
  const maxSessionsPerKey = () => envInt("MCP_MAX_SESSIONS_PER_KEY", 4);
  const idleMs = envInt("MCP_SESSION_IDLE_MS", 10 * 60 * 1000);
  // Session creation is the expensive step (a Server instance each); cap it per client address.
  const initLimiter = createRateLimiter({ name: "mcp-initialize", limit: () => envInt("MCP_INIT_PER_MINUTE", 30), windowMs: 60_000 });

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [id, s] of sessions) {
      if (now - s.lastSeen > idleMs) {
        sessions.delete(id);
        void s.transport.close().catch(() => undefined);
      }
    }
  }, 60_000);
  sweep.unref();

  const httpServer = http.createServer(async (req, res) => {
    try {
      applySecurityHeaders(res);
      const corsOk = applyCors(req, res);

      if (!req.url) {
        sendJson(res, 400, { ok: false, error: "Missing URL." });
        return;
      }
      const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);

      // One preflight answer for every path. A disallowed origin gets no CORS headers and a 403.
      if (req.method === "OPTIONS") {
        res.statusCode = corsOk ? 204 : 403;
        res.end();
        return;
      }

      if (!includeRestApi && req.method === "GET" && url.pathname === "/health") {
        sendJson(res, 200, { ok: true, role: "mcp-only", time: new Date().toISOString() });
        return;
      }

      // A state-changing request from another site (forged form or fetch) is refused before any route runs.
      if (url.pathname.startsWith("/api/") && isCrossSiteWrite(req)) {
        sendJson(res, 403, { ok: false, code: "csrf", error: "Cross-site request refused." });
        return;
      }

      if (includeRestApi && (await handleApiRequest(req, res))) return;

      if (url.pathname !== mcpPath) {
        sendJson(res, 404, { ok: false, error: "Not Found" });
        return;
      }

      // --- /mcp ---------------------------------------------------------
      // A browser page from an origin that is not ours may not drive the MCP
      // endpoint (DNS rebinding protection). Non-browser clients send no Origin.
      if (!corsOk) {
        sendJsonRpcError(res, 403, -32000, "Forbidden: Origin not allowed.");
        return;
      }
      const auth = authenticateMcp(req);
      if (!auth.ok) {
        sendJsonRpcError(res, auth.status, -32000, auth.message, auth.status === 401 ? { "WWW-Authenticate": 'Bearer realm="mcp"' } : undefined);
        return;
      }

      const sessionHeader = req.headers["mcp-session-id"];
      const sessionId = typeof sessionHeader === "string" ? sessionHeader : Array.isArray(sessionHeader) ? sessionHeader[0] : undefined;

      let body: unknown = undefined;
      if (req.method === "POST") {
        let raw: string;
        try {
          raw = (await readBodyLimited(req, UPLOAD_BODY_LIMIT)).toString("utf8");
        } catch (e) {
          if (e instanceof PayloadTooLargeError) {
            sendJsonRpcError(res, 413, -32000, e.message);
            return;
          }
          throw e;
        }
        if (raw.length) {
          try {
            body = JSON.parse(raw);
          } catch {
            sendJsonRpcError(res, 400, -32700, "Parse error: request body is not valid JSON");
            return;
          }
        }
      }

      let transport: StreamableHTTPServerTransport | undefined;
      const existing = sessionId ? sessions.get(sessionId) : undefined;

      if (existing && existing.keyHash !== auth.keyHash) {
        // A session belongs to the key that opened it; another key cannot use or close it.
        sendJsonRpcError(res, 404, -32001, "Session not found.");
        return;
      } else if (existing) {
        existing.lastSeen = Date.now();
        transport = existing.transport;
      } else if (req.method === "POST" && isInitializeRequest(body)) {
        const limit = initLimiter.check(clientIp(req));
        if (!limit.allowed) {
          sendJsonRpcError(res, 429, -32000, "Too many new sessions from this address; retry later.", {
            "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000))
          });
          return;
        }
        const perKey = maxSessionsPerKey();
        let ownSessions = 0;
        for (const s of sessions.values()) if (s.keyHash === auth.keyHash) ownSessions++;
        if (ownSessions >= perKey) {
          sendJsonRpcError(res, 429, -32000, `This key already has ${ownSessions} open MCP sessions (limit ${perKey}); close one first.`);
          return;
        }
        if (sessions.size >= maxSessions) {
          sendJsonRpcError(res, 429, -32000, `Too many open MCP sessions (limit ${maxSessions}); close one or retry later.`);
          return;
        }
        const admin = auth.admin;
        const keyHash = auth.keyHash;
        const created = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newId: string) => {
            sessions.set(newId, { transport: created, lastSeen: Date.now(), admin, keyHash });
          }
        });
        created.onclose = () => {
          const id = created.sessionId;
          if (id) sessions.delete(id);
        };
        const server = createMcpServer({ admin, callerKey: `mcp:${auth.keyHash}` });
        await server.connect(created);
        transport = created;
      } else {
        sendJsonRpcError(res, 400, -32000, "Bad Request: No valid session id (send initialize first).");
        return;
      }

      await transport!.handleRequest(req as any, res as any, body);
    } catch (e) {
      // Internal detail stays in the log; the client gets a stable shape.
      console.error("[http]", req.method, req.url, e);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, code: "internal_error", error: "Internal server error." });
      } else {
        res.end();
      }
    }
  });

  // Slow-loris and stuck-upload protection. Headers must arrive within 15 s.
  // The whole request (body included) may take up to 30 minutes, so a report
  // PDF of any size can finish uploading on a slow link (HTTP_REQUEST_TIMEOUT_MS
  // overrides it); every other route is still bounded by its small body cap.
  httpServer.headersTimeout = 15_000;
  httpServer.requestTimeout = envInt("HTTP_REQUEST_TIMEOUT_MS", 30 * 60_000);
  // Idle keep-alive sockets must outlive the proxy's (the Next rewrite proxy, Vercel,
  // Render's load balancer). At 5 s, the same as Node's client agents, the server
  // closed sockets the proxy was reusing at that moment: ECONNRESET, a 500 to the browser.
  httpServer.keepAliveTimeout = 65_000;
  httpServer.maxHeadersCount = 100;

  // Real-time consultation chat + notifications (Socket.io) on the same server.
  if (includeRestApi) {
    attachConsultSocket(httpServer);
  }

  const host = process.env.HOST ?? "0.0.0.0";
  await new Promise<void>((resolve) => httpServer.listen(port, host, resolve));
  const address = httpServer.address();
  const boundPort = typeof address === "object" && address ? address.port : port;
  const mode = includeRestApi ? "MCP Streamable HTTP + REST API" : "MCP Streamable HTTP only";
  const paths = includeRestApi ? `(mcp at ${mcpPath}, api at /api/*)` : `(mcp at ${mcpPath}, GET /health for probes)`;
  process.stderr.write(`${mode} listening on http://${host}:${boundPort} ${paths}\n`);
  if (keysFrom("MCP_API_KEYS").length === 0) {
    process.stderr.write(`[mcp] ${mcpPath} is closed: set MCP_API_KEYS to allow MCP clients over HTTP\n`);
  }
  if (includeRestApi) {
    void import("../api/nutrition.js")
      .then((m) => m.warmAyuEvidenceIndex())
      .catch(() => undefined);
  }

  return {
    server: httpServer,
    port: boundPort,
    close: async () => {
      clearInterval(sweep);
      for (const s of sessions.values()) await s.transport.close().catch(() => undefined);
      sessions.clear();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  };
}
