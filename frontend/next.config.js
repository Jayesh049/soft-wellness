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

/** Same rule as isMarketplaceEnabled() in src/lib/featureFlags.ts: on unless switched off. */
const isOff = (value) => ["0", "false", "no", "off"].includes(String(value ?? "").trim().toLowerCase());

const marketplaceEnabled = !isOff(process.env.NEXT_PUBLIC_MARKETPLACE_ENABLED ?? readBackendEnv("FEATURE_MARKETPLACE"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // One switch for both sides: the backend reads FEATURE_MARKETPLACE, the browser
  // bundle gets the same answer under a public name (see lib/features.ts).
  env: {
    NEXT_PUBLIC_MARKETPLACE_ENABLED: marketplaceEnabled ? "1" : ""
  },
  // Match tracing root so Turbopack and standalone output agree.
  turbopack: { root: path.join(__dirname, "..") },
  // Playwright hits 127.0.0.1; allow HMR / dev assets from that origin.
  allowedDevOrigins: ["127.0.0.1"],
  // Needed by Dockerfile.frontend to ship a self-contained server bundle.
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  outputFileTracingRoot: path.join(__dirname, ".."),
  // The /api rewrite proxy cuts requests off at 30 s by default, shorter than a
  // chat that falls through several providers (15 s each) or an OCR upload.
  experimental: { proxyTimeout: 120_000 },
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      // SAMEORIGIN, not DENY: the Body Health Lab frames /organs-3d/* from this site.
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      // Report-only first (Next injects inline scripts and styles in dev);
      // Phase 6 turns this into an enforced policy once the report is clean.
      {
        key: "Content-Security-Policy-Report-Only",
        value:
          "default-src 'self'; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; " +
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
          "connect-src 'self' http://127.0.0.1:3333 http://localhost:3333 ws: wss: https:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'"
      }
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
