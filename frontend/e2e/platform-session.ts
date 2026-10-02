import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/**
 * One signed-in test patient, shared by every spec in a run.
 *
 * The backend allows only a handful of sign-up or sign-in attempts per address
 * in a 15 minute window, so the account is created once (see global-setup.ts)
 * and its session token is handed to the workers through a small temp file.
 */
export const API = process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333";

export const TEST_PATIENT_NAME = "PW Patient";

const SESSION_FILE = join(tmpdir(), "soft-wellness-e2e-session.json");

/** Tests create accounts and rows, so they only ever talk to an API on this machine. */
export function assertLocalApi(): void {
  const host = new URL(API).hostname;
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (!local && process.env.E2E_ALLOW_REMOTE_API !== "1") {
    throw new Error(`MCP_API_BASE_URL points at ${host}; the e2e suite only runs against a local API (set E2E_ALLOW_REMOTE_API=1 to override).`);
  }
}

/**
 * Register a fresh patient and return its session token.
 * Returns null only when the API cannot be reached at all. A reachable API
 * that refuses (rate limit, validation, server error) throws, so the run fails
 * instead of quietly skipping every signed-in test.
 */
export async function registerPatient(name = TEST_PATIENT_NAME): Promise<string | null> {
  assertLocalApi();
  const email = `pw_${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`;
  let res: Response;
  try {
    res = await fetch(`${API}/api/platform/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "StrongPass!123", name, role: "PATIENT" }),
    });
  } catch {
    return null;
  }
  const body = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!res.ok || !body.token) {
    throw new Error(`Registering the test patient failed: ${res.status} ${body.error ?? "(no token in response)"}`);
  }
  return body.token;
}

export function saveSharedToken(token: string | null): void {
  writeFileSync(SESSION_FILE, JSON.stringify({ token }), "utf8");
}

/** The token created by global setup, or null when the backend was not available. */
export function sharedPatientToken(): string | null {
  if (!existsSync(SESSION_FILE)) return null;
  try {
    return (JSON.parse(readFileSync(SESSION_FILE, "utf8")) as { token?: string | null }).token || null;
  } catch {
    return null;
  }
}

/** Put the session token where the app reads it, before any page script runs. */
export async function signIn(page: Page, token: string): Promise<void> {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("platform_token", t as string);
      sessionStorage.setItem("aa-welcome-seen", "1");
    } catch {
      /* ignore */
    }
  }, token);
}
