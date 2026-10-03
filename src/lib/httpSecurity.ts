/**
 * Request-level safety shared by every HTTP surface (REST API, journal API,
 * platform API, MCP transport): one CORS allowlist, one set of security
 * headers, and body reading with a hard size cap.
 *
 * The browser normally reaches the API through the Next.js rewrite (same
 * origin), so cross-origin requests come only from a configured frontend
 * origin or from tools. Requests without an Origin header (curl, server to
 * server, Playwright's request context) are not CORS requests and pass.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { trustedProxyHops } from "../config/env.js";

/** 1 MB: enough for any JSON form, chat turn or RAG question. */
export const JSON_BODY_LIMIT = 1 * 1024 * 1024;
/** 10 MB: a base64 image or PDF inside a JSON envelope. */
export const UPLOAD_BODY_LIMIT = 10 * 1024 * 1024;

export class PayloadTooLargeError extends Error {
  readonly status = 413;
  readonly code = "payload_too_large";
  constructor(limit: number) {
    super(`Request body exceeds ${Math.round(limit / 1024 / 1024)} MB.`);
    this.name = "PayloadTooLargeError";
  }
}

/**
 * Read the whole body, refusing anything over `maxBytes`. The Content-Length
 * header is checked first so an oversized upload is refused before a byte is
 * buffered; a chunked body is cut off as soon as it crosses the limit.
 */
export async function readBodyLimited(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) {
    req.resume();
    throw new PayloadTooLargeError(maxBytes);
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > maxBytes) {
      req.destroy();
      throw new PayloadTooLargeError(maxBytes);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

/** JSON body under the limit, or null when empty or not valid JSON. Throws PayloadTooLargeError. */
export async function readJsonLimited<T = unknown>(req: IncomingMessage, maxBytes: number = JSON_BODY_LIMIT): Promise<T | null> {
  const raw = (await readBodyLimited(req, maxBytes)).toString("utf8");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// CORS allowlist
// ---------------------------------------------------------------------------

const DEV_ORIGINS = ["http://localhost:3001", "http://127.0.0.1:3001", "http://localhost:3000", "http://127.0.0.1:3000"];

/**
 * Origins allowed to call the API from a browser. CORS_ORIGINS is a comma
 * separated list; FRONTEND_URL is accepted as a single entry for older
 * deployments. Outside production the local dev frontends are always allowed.
 * "*" must be written out explicitly to allow every origin.
 */
export function allowedOrigins(): string[] {
  const raw = [process.env.CORS_ORIGINS, process.env.CORS_ORIGIN, process.env.FRONTEND_URL]
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .flatMap((v) => v.split(","))
    .map((v) => v.trim().replace(/\/$/, ""))
    .filter(Boolean);
  const set = new Set(raw);
  if (process.env.NODE_ENV !== "production") for (const o of DEV_ORIGINS) set.add(o);
  return [...set];
}

/** The Origin header when it is on the allowlist, otherwise null. No Origin header means "not a CORS request". */
export function corsOriginFor(req: IncomingMessage): { origin: string | null; allowed: boolean } {
  const header = req.headers.origin;
  const origin = typeof header === "string" ? header.trim().replace(/\/$/, "") : "";
  if (!origin) return { origin: null, allowed: true };
  const list = allowedOrigins();
  if (list.includes("*") || list.includes(origin)) return { origin, allowed: true };
  return { origin, allowed: false };
}

/** True only for an origin named in the allowlist; the "*" wildcard never counts. */
function isListedOrigin(origin: string): boolean {
  return allowedOrigins().includes(origin);
}

const ALLOW_HEADERS = "Content-Type,Authorization,X-Auth-Mode,Mcp-Session-Id,Last-Event-ID,X-FHIR-Server-URL,X-FHIR-Access-Token,X-Patient-ID";

/**
 * Set the CORS response headers for an allowed origin. Returns false when the
 * request carries an Origin that is not on the allowlist; the caller answers 403
 * to a preflight and otherwise lets the browser block the response.
 */
export function applyCors(req: IncomingMessage, res: ServerResponse): boolean {
  const { origin, allowed } = corsOriginFor(req);
  if (!origin) return true;
  res.setHeader("Vary", "Origin");
  if (!allowed) return false;
  if (isListedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  } else {
    // Allowed only through the "*" wildcard: readable, but never with the user's cookies.
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", ALLOW_HEADERS);
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
  res.setHeader("Access-Control-Max-Age", "600");
  return true;
}

// ---------------------------------------------------------------------------
// Security headers
// ---------------------------------------------------------------------------

/**
 * Cross-site request forgery guard.
 *
 * A state-changing request (POST, PUT, PATCH, DELETE) from a browser must come
 * from a page we trust: its Origin is named on the allowlist (the "*" wildcard
 * never counts) or is this site itself (the Next.js proxy forwards the
 * browser's Origin and sets X-Forwarded-Host). Browsers always send Origin on
 * such requests; when it is missing, Sec-Fetch-Site decides, and a request
 * with neither is not from a browser (scripts, tests) and so cannot be forged.
 * It applies whether or not the request carries a session cookie: a forged
 * sign-in form would otherwise plant the attacker's session in the victim's
 * browser (login CSRF). SameSite=Lax cookies already stop most cross-site
 * posts that carry a session; this closes the rest (same-site subdomains,
 * older browsers, top-level form posts).
 */
export function isCrossSiteWrite(req: IncomingMessage): boolean {
  const method = (req.method ?? "GET").toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;

  const origin = typeof req.headers.origin === "string" ? req.headers.origin.trim().replace(/\/$/, "") : "";
  if (origin) {
    if (isListedOrigin(origin)) return false;
    const forwarded = req.headers["x-forwarded-host"];
    const hosts = [typeof forwarded === "string" ? forwarded : undefined, req.headers.host].filter(Boolean) as string[];
    try {
      const o = new URL(origin);
      return !hosts.some((h) => h.split(",")[0]!.trim().toLowerCase() === o.host.toLowerCase());
    } catch {
      return true;
    }
  }
  const site = req.headers["sec-fetch-site"];
  return site === "cross-site";
}

/** Headers every response carries. The API serves JSON, so framing and inline scripts are refused outright. */
export function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
}

/**
 * Client address for rate limiting.
 *
 * X-Forwarded-For is a list each proxy appends to, so only its rightmost
 * entries were written by infrastructure; everything to their left came from
 * the client and can be forged. TRUST_PROXY says how many trusted proxies
 * append (1 for a single load balancer). With N, the client is the Nth entry
 * from the right. Without it the socket address is used.
 *
 * The Next.js rewrite does not append (it only fills the header when it is
 * missing), so it never counts as a hop.
 */
export function clientIp(req: IncomingMessage): string {
  const hops = trustedProxyHops(process.env.TRUST_PROXY);
  if (hops > 0) {
    const header = req.headers["x-forwarded-for"];
    const list = (Array.isArray(header) ? header.join(",") : header ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const candidate = list.length >= hops ? list[list.length - hops] : undefined;
    if (candidate) return candidate;
  }
  return req.socket.remoteAddress ?? "unknown";
}
