const path = require("path");
// Load repo root .env then frontend/.env.local (NEXT_PUBLIC_* must be visible to Next).
const { loadEnvConfig } = require("@next/env");
loadEnvConfig(path.join(__dirname, ".."));
loadEnvConfig(path.join(__dirname));

const apiBase = (
  process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333"
).replace(/\/$/, "");

/**
 * Read one variable the way the backend resolves it: the shell first, then the
 * repo-root .env.local, then the repo-root .env. Read straight from the files
 * because Next has already loaded (and cached) only this folder's env files by
 * the time this config runs, so the loadEnvConfig call above adds nothing new.
 */
function readBackendEnv(name) {
  if (process.env[name] !== undefined) return process.env[name];
  const fs = require("fs");
  const { parseEnv } = require("node:util");
  for (const file of [".env.local", ".env"]) {
    try {
      const parsed = parseEnv(fs.readFileSync(path.join(__dirname, "..", file), "utf8"));
      if (parsed[name] !== undefined) return parsed[name];
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return undefined;
}

// Same rule as isMarketplaceEnabled() in src/lib/featureFlags.ts: on unless switched off.
const { marketplaceFlag } = require("./lib/marketplace-flag");

/** "1" or "0", never empty, so the browser bundle always gets a definite answer. */
const marketplaceValue = marketplaceFlag(
  process.env.NEXT_PUBLIC_MARKETPLACE_ENABLED ?? readBackendEnv("FEATURE_MARKETPLACE")
);

/*
 * Third-party origins the app really loads, named per directive:
 * - Razorpay Checkout (components/platform/PlatformApp.tsx): checkout.js from
 *   checkout.razorpay.com, which injects a risk check script from cdn.razorpay.com,
 *   opens its frame on api.razorpay.com and sends telemetry to the lumberjack hosts.
 * - Leaflet for the Care team map (components/platform/views/CareTeamView.tsx):
 *   script and stylesheet from unpkg, pinned to leaflet@1.9.4, tiles from
 *   {a,b,c}.tile.openstreetmap.org.
 * - Google Identity Services for the Google sign-in button (@react-oauth/google):
 *   the paths Google documents under accounts.google.com/gsi/.
 * - Tabler icon font (app/layout.tsx): stylesheet and font files from jsdelivr,
 *   pinned to @tabler/icons-webfont@3.19.0.
 * Shared CDNs can serve any file, so unpkg, jsdelivr and cdn.razorpay.com are
 * allowed by path only, and checkout.razorpay.com only for checkout.js.
 * img-src and connect-src still end in https: (any https host), and the app still
 * needs that catch-all: doctor avatars are free-form URLs on any host, the consult
 * socket falls back to https polling against the API origin
 * (NEXT_PUBLIC_MCP_API_BASE_URL) in production, and Razorpay shows its icons from
 * cdn.razorpay.com. The hosts named in those two directives are a start, not the
 * full list, so dropping https: needs those cases handled first.
 */
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "img-src 'self' data: blob: https: https://*.tile.openstreetmap.org",
  "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.19.0/",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com/leaflet@1.9.4/ " +
    "https://accounts.google.com/gsi/style https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3.19.0/",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com/v1/checkout.js " +
    "https://cdn.razorpay.com/static/cx/razorpay-risk-detection/ " +
    "https://unpkg.com/leaflet@1.9.4/ https://accounts.google.com/gsi/client",
  "frame-src 'self' https://api.razorpay.com https://accounts.google.com/gsi/",
  "connect-src 'self' http://127.0.0.1:3333 http://localhost:3333 ws: wss: https: " +
    "https://lumberjack.razorpay.com https://lumberjack-cx.razorpay.com https://lumberjack-metrics.razorpay.com " +
    "https://accounts.google.com/gsi/",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'"
].join("; ");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // One switch for both sides: the backend reads FEATURE_MARKETPLACE, the browser
  // bundle gets the same answer under a public name (see lib/features.ts).
  env: {
    NEXT_PUBLIC_MARKETPLACE_ENABLED: marketplaceValue
  },
  // Match tracing root so Turbopack and standalone output agree.
  turbopack: { root: path.join(__dirname, "..") },
  // Playwright hits 127.0.0.1; allow HMR / dev assets from that origin.
  allowedDevOrigins: ["127.0.0.1"],
  // Needed by Dockerfile.frontend to ship a self-contained server bundle.
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  outputFileTracingRoot: path.join(__dirname, ".."),
  experimental: {
    // The /api rewrite proxy cuts requests off at 30 s by default, shorter than a
    // chat that falls through several providers (15 s each). It is an idle
    // timeout: long report analyses run as background jobs and are polled.
    proxyTimeout: 120_000,
    // No body cap through the proxy, so a report PDF of any size reaches
    // POST /api/report/jobs (the owner's choice). Next 16 has no per-route
    // setting: this applies to every proxied /api route, and Next keeps a copy
    // of each proxied body in memory while it forwards it, for any number of
    // requests at once and before the backend's rate limits or body caps see
    // them. That is an accepted trade-off, recorded in
    // docs/hardening/FINDINGS.md. Past the default 10 MB Next would silently
    // cut the body short. The backend still refuses an oversized body on every
    // other route (src/lib/httpSecurity.ts), after the proxy has read it.
    proxyClientMaxBodySize: Number.MAX_SAFE_INTEGER
  },
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      // SAMEORIGIN, not DENY: the Body Health Lab frames /organs-3d/* from this site.
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      // Geolocation for this site only (the Care team "Nearby hospitals" finder).
      // Payment for this site and the Razorpay Checkout frame (api.razorpay.com),
      // which asks for it with allow="payment". Camera and microphone stay off.
      {
        key: "Permissions-Policy",
        value: 'camera=(), microphone=(), geolocation=(self), payment=(self "https://api.razorpay.com")'
      },
      // Report-only first (Next injects inline scripts and styles in dev);
      // Phase 6 turns this into an enforced policy once the report is clean.
      { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY }
    ];
    if (process.env.NODE_ENV === "production") {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }
    return [{ source: "/:path*", headers }];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiBase}/api/:path*`
      },
      // Platform is a client shell keyed by pathname. If nested /platform/*
      // page files are not picked up by the dev router, still serve the shell.
      {
        source: "/platform/:path+",
        destination: "/platform"
      }
    ];
  }
};

module.exports = nextConfig;
