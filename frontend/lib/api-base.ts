/** Trim trailing slash from API base URL. */
function trimBase(url: string): string {
  return url.replace(/\/$/, "");
}

/** Server / build (RSC, rewrites). Set MCP_API_BASE_URL on Vercel. */
export function getServerApiBase(): string {
  return trimBase(process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333");
}

/**
 * The API's own origin, for the Socket.IO connection only (the /api proxy
 * cannot carry WebSockets). Set NEXT_PUBLIC_MCP_API_BASE_URL in production.
 */
export function getBrowserApiBase(): string {
  const pub = process.env.NEXT_PUBLIC_MCP_API_BASE_URL?.trim();
  return pub ? trimBase(pub) : "";
}

/**
 * Client fetch path. In the browser always the relative /api path, proxied
 * same-origin by next.config rewrites: the session is an httpOnly cookie on
 * this origin, and a direct call to the API host would arrive without it.
 */
export function apiUrl(path: string): string {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (typeof window !== "undefined") return p;
  return `${getServerApiBase()}${p}`;
}
