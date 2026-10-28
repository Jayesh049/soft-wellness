import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/**
 * One signed-in test patient and one signed-in test doctor, shared by every
 * spec in a run.
 *
 * The backend allows only a handful of sign-up or sign-in attempts per address
 * in a 15 minute window, so the accounts are created once (see global-setup.ts)
 * and their sessions are handed to the workers through small temp files. The
 * doctor exists only when the API has the marketplace on: doctor accounts
 * belong to it, and the API refuses doctor sign-ups while it is parked.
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
export const TEST_DOCTOR_NAME = "PW Doctor";

type Who = "patient" | "doctor";

const SESSION_FILES: Record<Who, string> = {
  patient: join(tmpdir(), "soft-wellness-e2e-session.json"),
  doctor: join(tmpdir(), "soft-wellness-e2e-doctor-session.json"),
};
/** Access tokens live 15 minutes; refresh well before that. */
const REFRESH_AFTER_MS = 5 * 60 * 1000;

export type TestSession = { token: string; refreshToken: string; userId: string };
/** A test account a spec can also sign in to through the form. */
export type TestAccount = TestSession & { email: string; password: string };

/** Every test account uses this password (fake, local test data only). */
const TEST_PASSWORD = "StrongPass!123";

function newTestEmail(who: Who): string {
  return `pw_${who === "doctor" ? "dr_" : ""}${Date.now()}_${Math.floor(Math.random() * 1e6)}@example.com`;
}
type StoredSession = { token: string | null; refreshToken?: string | null; userId?: string | null; issuedAt?: number };

/**
 * Tests create accounts and rows, through the API and through the app's own forms,
 * so they only ever talk to an API and an app on this machine.
 */
export function assertLocalApi(): void {
  for (const [name, url] of [
    ["MCP_API_BASE_URL", API],
    ["PLAYWRIGHT_BASE_URL", APP],
  ] as const) {
    const host = new URL(url).hostname;
    const local = host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
    if (!local && process.env.E2E_ALLOW_REMOTE_API !== "1") {
      throw new Error(`${name} points at ${host}; the e2e suite only runs against a local API and app (set E2E_ALLOW_REMOTE_API=1 to override).`);
    }
  }
}

/**
 * Register a fresh account and return its access and refresh tokens and its id.
 * Returns null only when the API cannot be reached at all. A reachable API
 * that refuses (rate limit, validation, server error) throws, so the run fails
 * instead of quietly skipping every signed-in test.
 */
async function registerSession(
  who: Who,
  fields: Record<string, unknown> & { name: string; role: "PATIENT" | "DOCTOR" },
  email = newTestEmail(who)
): Promise<TestSession | null> {
  assertLocalApi();
  let res: Response;
  try {
    res = await fetch(`${API}/api/platform/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Auth-Mode": "bearer" },
      body: JSON.stringify({ email, password: TEST_PASSWORD, ...fields }),
    });
  } catch {
    return null;
  }
  const body = (await res.json().catch(() => ({}))) as { token?: string; refreshToken?: string; userId?: string; error?: string };
  if (!res.ok || !body.token || !body.refreshToken || !body.userId) {
    throw new Error(`Registering the test ${who} failed: ${res.status} ${body.error ?? "(no tokens in response)"}`);
  }
  return { token: body.token, refreshToken: body.refreshToken, userId: body.userId };
}

/** Register a fresh patient (see registerSession). */
export async function registerPatientSession(name = TEST_PATIENT_NAME): Promise<TestSession | null> {
  return registerSession("patient", { name, role: "PATIENT" });
}

/**
 * Register a fresh doctor with the fields the sign-up form sends for one
 * (components/auth/AuthForm.tsx). Only while the marketplace is on: the API
 * answers 403 to a doctor sign-up while it is parked.
 */
export async function registerDoctorSession(name = TEST_DOCTOR_NAME): Promise<TestSession | null> {
  return registerSession("doctor", { name, role: "DOCTOR", specialty: "General Physician", regNo: "PW-E2E", experience: 0, hospital: "" });
}

/**
 * Register a fresh patient and also return its email and password, for specs
 * that sign in through the form. Costs one sign-up request from this address
 * (see the budget in global-setup.ts); the form sign-ins cost one each.
 */
export async function registerPatientAccount(name = TEST_PATIENT_NAME): Promise<TestAccount | null> {
  const email = newTestEmail("patient");
  const session = await registerSession("patient", { name, role: "PATIENT" }, email);
  return session ? { ...session, email, password: TEST_PASSWORD } : null;
}

/** Register a patient and return only its access token (for Bearer API calls). */
export async function registerPatient(name = TEST_PATIENT_NAME): Promise<string | null> {
  return (await registerPatientSession(name))?.token ?? null;
}

function saveStored(who: Who, session: TestSession | null): void {
  const stored: StoredSession = session ? { ...session, issuedAt: Date.now() } : { token: null };
  writeFileSync(SESSION_FILES[who], JSON.stringify(stored), "utf8");
}

export function saveSharedSession(session: TestSession | null): void {
  saveStored("patient", session);
}

export function saveSharedDoctorSession(session: TestSession | null): void {
  saveStored("doctor", session);
}

function readStored(who: Who): StoredSession | null {
  if (!existsSync(SESSION_FILES[who])) return null;
  try {
    return JSON.parse(readFileSync(SESSION_FILES[who], "utf8")) as StoredSession;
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
  return readStored("patient")?.token || null;
}

/** The shared doctor's access token (possibly near expiry), or null when global setup made no doctor. */
export function sharedDoctorToken(): string | null {
  return readStored("doctor")?.token || null;
}

/** The shared doctor's user id, for booking a visit with them; null when global setup made no doctor. */
export function sharedDoctorId(): string | null {
  return readStored("doctor")?.userId || null;
}

/** A shared access token, refreshed through the API when it is more than a few minutes old. */
async function freshToken(who: Who): Promise<string | null> {
  const stored = readStored(who);
  if (!stored?.token) return null;
  if (!stored.refreshToken || Date.now() - (stored.issuedAt ?? 0) < REFRESH_AFTER_MS) return stored.token;
  const res = await fetch(`${API}/api/platform/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Auth-Mode": "bearer" },
    body: JSON.stringify({ refreshToken: stored.refreshToken }),
  });
  const body = (await res.json().catch(() => ({}))) as { token?: string; refreshToken?: string };
  if (!res.ok || !body.token || !body.refreshToken) {
    throw new Error(`Refreshing the shared test ${who} session failed: ${res.status}`);
  }
  saveStored(who, { token: body.token, refreshToken: body.refreshToken, userId: stored.userId ?? "" });
  return body.token;
}

/** The shared patient's access token, refreshed when it is more than a few minutes old. */
export async function freshSharedToken(): Promise<string | null> {
  return freshToken("patient");
}

/** The shared doctor's access token, refreshed when it is more than a few minutes old. */
export async function freshSharedDoctorToken(): Promise<string | null> {
  return freshToken("doctor");
}

/**
 * Sign the page in as a shared account: a fresh access cookie on the app's
 * origin (what the API would have set through the /api proxy) plus the
 * non-secret "signed in" hint the shell reads before /auth/me answers.
 */
async function signInWith(page: Page, who: Who): Promise<void> {
  const token = await freshToken(who);
  if (!token) throw new Error(`No shared test session (global setup could not register the ${who}).`);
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

/** Sign the page in as the shared patient. */
export async function signIn(page: Page, _token?: string): Promise<void> {
  await signInWith(page, "patient");
}

/** Sign the page in as the shared doctor (marketplace on only; see global-setup.ts). */
export async function signInAsDoctor(page: Page): Promise<void> {
  await signInWith(page, "doctor");
}
