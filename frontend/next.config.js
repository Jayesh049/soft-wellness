const path = require("path");
// Load repo root .env then frontend/.env.local (NEXT_PUBLIC_* must be visible to Next).
const { loadEnvConfig } = require("@next/env");
loadEnvConfig(path.join(__dirname, ".."));
loadEnvConfig(path.join(__dirname));

const apiBase = (
  process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333"
).replace(/\/$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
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
