import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/**
 * One signed-in test patient, shared by every spec in a run.
 *
 * The backend allows only a handful of sign-up or sign-in attempts per address
 * in a 15 minute window, so the account is created once (see global-setup.ts)
 * and its session is handed to the workers through a small temp file.
 *
 * Browsers get the session as httpOnly cookies; these helpers ask for the
 * tokens in the response body instead (X-Auth-Mode: bearer), keep the refresh
 * token here, and give each page only a fresh 15-minute access cookie. The
 * page never holds the refresh token, so it can never rotate it out from under
 * the next spec.
 */
export const API = process.env.MCP_API_BASE_URL ?? "http://127.0.0.1:3333";
const APP = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? 3001}`;

export const TEST_PATIENT_NAME = "PW Patient";

const SESSION_FILE = join(tmpdir(), "soft-wellness-e2e-session.json");
/** Access tokens live 15 minutes; refresh well before that. */
const REFRESH_AFTER_MS = 5 * 60 * 1000;

type StoredSession = { token: string | null; refreshToken?: string | null; issuedAt?: number };

/** Tests create accounts and rows, so they only ever talk to an API on this machine. */
export function assertLocalApi(): void {
  const host = new URL(API).hostname;
  const local = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  if (!local && process.env.E2E_ALLOW_REMOTE_API !== "1") {
    throw new Error(`MCP_API_BASE_URL points at ${host}; the e2e suite only runs against a local API (set E2E_ALLOW_REMOTE_API=1 to override).`);
  }
}

/**
 * Register a fresh patient and return its access and refresh tokens.
 * Returns null only when the API cannot be reached at all. A reachable API
 * that refuses (rate limit, validation, server error) throws, so the run fails
 * instead of quietly skipping every signed-in test.
 */
export async function registerPatientSession(name = TEST_PATIENT_NAME): Promise<{ token: string; refreshToken: string } | null> {
  assertLocalApi();
  const email = `pw_${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`;
  let res: Response;
  try {
    res = await fetch(`${API}/api/platform/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Mode": "bearer" },
      body: JSON.stringify({ email, password: "StrongPass!123", name, role: "PATIENT" }),
    });
  } catch {
    return null;
  }
  const body = (await res.json().catch(() => ({}))) as { token?: string; refreshToken?: string; error?: string };
  if (!res.ok || !body.token || !body.refreshToken) {
    throw new Error(`Registering the test patient failed: ${res.status} ${body.error ?? "(no tokens in response)"}`);
  }
  return { token: body.token, refreshToken: body.refreshToken };
}

/** Register a patient and return only its access token (for Bearer API calls). */
export async function registerPatient(name = TEST_PATIENT_NAME): Promise<string | null> {
  return (await registerPatientSession(name))?.token ?? null;
}

export function saveSharedSession(session: { token: string; refreshToken: string } | null): void {
  const stored: StoredSession = session ? { ...session, issuedAt: Date.now() } : { token: null };
  writeFileSync(SESSION_FILE, JSON.stringify(stored), "utf8");
}

function readStored(): StoredSession | null {
  if (!existsSync(SESSION_FILE)) return null;
  try {
    return JSON.parse(readFileSync(SESSION_FILE, "utf8")) as StoredSession;
  } catch {
    return null;
  }
}

/**
 * The marketplace mode this run is meant to test. Same rule as the API and the
 * Next build: on unless FEATURE_MARKETPLACE is 0, false, no or off. CI runs the
 * suite twice, once on and once parked (FEATURE_MARKETPLACE=0, --grep @parked).
 */
export function marketplaceExpected(): boolean {
  return !["0", "false", "no", "off"].includes((process.env.FEATURE_MARKETPLACE ?? "").trim().toLowerCase());
}

/** Whether the API reports the marketplace on; the expected mode when the API cannot be reached. */
export async function marketplaceOn(): Promise<boolean> {
  try {
    const res = await fetch(`${API}/api/health`);
    const body = (await res.json()) as { features?: { marketplace?: boolean } };
    if (typeof body.features?.marketplace === "boolean") return body.features.marketplace;
  } catch {
    /* API down: fall back to the expected mode */
  }
  return marketplaceExpected();
}

/** The access token created by global setup (possibly near expiry), or null when the backend was not available. */
export function sharedPatientToken(): string | null {
  return readStored()?.token || null;
}

/** The shared access token, refreshed through the API when it is more than a few minutes old. */
export async function freshSharedToken(): Promise<string | null> {
  const stored = readStored();
  if (!stored?.token) return null;
  if (!stored.refreshToken || Date.now() - (stored.issuedAt ?? 0) < REFRESH_AFTER_MS) return stored.token;
  const res = await fetch(`${API}/api/platform/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Auth-Mode": "bearer" },
    body: JSON.stringify({ refreshToken: stored.refreshToken }),
  });
  const body = (await res.json().catch(() => ({}))) as { token?: string; refreshToken?: string };
  if (!res.ok || !body.token || !body.refreshToken) {
    throw new Error(`Refreshing the shared test session failed: ${res.status}`);
  }
  saveSharedSession({ token: body.token, refreshToken: body.refreshToken });
  return body.token;
}

/**
 * Sign the page in as the shared patient: a fresh access cookie on the app's
 * origin (what the API would have set through the /api proxy) plus the
 * non-secret "signed in" hint the shell reads before /auth/me answers.
 */
export async function signIn(page: Page, _token?: string): Promise<void> {
  const token = await freshSharedToken();
  if (!token) throw new Error("No shared test session (global setup could not register the patient).");
  await page.context().addCookies([{ name: "sw_session", value: token, url: APP, httpOnly: true, sameSite: "Lax" }]);
  await page.addInitScript(() => {
    try {
      localStorage.setItem("platform_signed_in", "1");
      sessionStorage.setItem("aa-welcome-seen", "1");
    } catch {
      /* ignore */
    }
  });
}
