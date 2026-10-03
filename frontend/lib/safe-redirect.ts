/**
 * Where to send someone after signing in.
 *
 * A `next` value is honoured only when it resolves to a page on this site.
 * Absolute URLs, "//evil.com", and paths with a backslash or a control
 * character (which browsers turn into "//evil.com") fall back to the default.
 */
export function safeNextPath(raw: string | null | undefined, fallback = "/platform"): string {
  if (!raw || typeof raw !== "string") return fallback;
  // Backslashes and control characters have no business in an app path, and
  // browsers normalise them into "//host" forms.
  if (/[\\\u0000-\u001f\u007f]/.test(raw) || !raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (typeof window === "undefined") return raw;
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return fallback;
    const out = `${url.pathname}${url.search}${url.hash}`;
    // Dot segments normalise "/.//evil.com" to "//evil.com", which a router
    // would treat as another host: check the result, not only the input.
    if (out.startsWith("//") || out.startsWith("/\\")) return fallback;
    return out;
  } catch {
    return fallback;
  }
}
