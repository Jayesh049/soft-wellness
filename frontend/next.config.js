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

/** Same rule as isMarketplaceEnabled() in src/lib/featureFlags.ts. */
const isOn = (value) => ["1", "true"].includes(String(value ?? "").trim().toLowerCase());

const marketplaceEnabled =
  isOn(process.env.NEXT_PUBLIC_MARKETPLACE_ENABLED) || isOn(readBackendEnv("FEATURE_MARKETPLACE"));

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
