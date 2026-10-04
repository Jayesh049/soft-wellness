/**
 * Doctor & Patient Platform API — `/api/platform/*`
 * Auth, disease board, consultations, tips (educational demo only).
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { PlatformTip, Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ensurePrismaReady, prisma, recoverPrismaConnection } from "../lib/prisma.js";
import { isDatabaseUnreachableError, userFacingDbError } from "../lib/prismaErrors.js";
import { allowedOrigins, clientIp, JSON_BODY_LIMIT, PayloadTooLargeError, readBodyLimited } from "../lib/httpSecurity.js";
import { createRateLimiter, envInt, type RateLimitDecision, type RateLimiter } from "../lib/rateLimit.js";
import { emitConsultMessage, createNotification } from "../realtime/consultSocket.js";
import { checkConsultMessage, retryAfterSeconds } from "../realtime/consultLimits.js";
import { DIGILOCKER_CALLBACK_PATH } from "../config/env.js";
import { createRazorpayOrder, fetchRazorpayPayment, razorpayKeyId, verifyRazorpaySignature, verifyRazorpayWebhook } from "./razorpay.js";
import {
  MAX_FEE_INR,
  MAX_TIP_INR,
  PAYMENTS_UNAVAILABLE,
  SANDBOX_PAYMENT_PREFIX,
  SANDBOX_SESSION_PREFIX,
  activePaymentProvider,
  invoiceRefundDue,
  isTestInvoice,
  isTestTip,
  paymentsAvailable,
  paymentsStatus,
  sandboxPayments,
} from "../payments/mode.js";
import {
  createBillingPortalSession,
  createStripeCheckoutSession,
  createStripeCustomer,
  expireCheckoutSession,
  isMissingStripeObject,
  paymentIntentId,
  retrieveCheckoutSession,
  retrievePaymentIntent,
  stripeConfigured,
  stripePublishableKey,
  verifyStripeWebhook,
  type StripeCheckoutSession,
} from "./stripe.js";
import {
  appendSetCookie,
  consumePending2faToken,
  holdPending2faToken,
  readCookies,
  releasePending2faToken,
  signPending2faToken,
  signSocketTicket,
  sessionCookiesSecure,
  verifyPending2faToken,
  verifyTokenFromRequest,
  wantsBearerTokens,
} from "./platformAuth.js";
import { endSession, presentedRefreshToken, refreshSession, revokeAllSessions, startSession } from "./platformSessions.js";
import { generateTotpSecret, totpQrDataUrl, totpOtpauthUrl, verifyTotpStep } from "./platform2fa.js";
import { openSecret, sealSecret, sealedWithCurrentKey } from "../lib/secretBox.js";
import { verifyGoogleIdToken } from "./platformGoogleAuth.js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  createDigilockerStartUrl,
  exchangeDigilockerCode,
  fetchDigilockerDegreeCandidate,
  hashDigilockerDocumentId,
  digilockerConfigured
} from "./digilocker.js";
import { runRatingValidation } from "../rating/validation.js";
import {
  ensureBillingScene,
  mimeForSceneFile,
  resolveBillingSceneFile,
} from "../billing/billingScene.js";
import {
  ensureDailyDeskScene,
  listDeskPropPlans,
  mimeForDeskPropFile,
  resolveDeskPropFile,
} from "../desk-props/deskProps.js";
import { dayKeyLocal } from "../care/careTipsDaily.js";
import { isMarketplaceEnabled, isMarketplacePath } from "../lib/featureFlags.js";
import fs from "node:fs";

const SALT_ROUNDS = 10;

/** Doctor accounts only exist for the marketplace, so sign-up as a doctor is refused while it is parked. */
const DOCTOR_SIGNUP_CLOSED = "Doctor accounts are not open for sign-up right now.";

/** Notification types that only marketplace code creates; their links point at parked panels. */
const MARKETPLACE_NOTIFICATION_TYPES = ["tip", "consult", "message", "consult-closed"];

/**
 * DigiLocker sign-ins are bound to the browser that started them (BE-42). The
 * start answer sets a random value in an httpOnly cookie that the browser sends
 * only to the callback path; the pending state keeps its SHA-256. A start link
 * opened anywhere else reaches the callback without that cookie and is refused.
 */
const DIGILOCKER_BIND_COOKIE = "sw_dl_bind";
const DIGILOCKER_STATE_SECONDS = 10 * 60;
const digilockerStateToUser = new Map<string, { userId: string; bindHash: string; expiresAt: number }>();

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Constant-time check of the presented bind cookie against the stored hash. */
function digilockerBindMatches(presented: string, storedHash: string): boolean {
  if (!presented) return false;
  const a = Buffer.from(sha256Hex(presented), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Set (or, with an empty value and 0 seconds, clear) the DigiLocker bind cookie. */
function setDigilockerBindCookie(res: ServerResponse, value: string, maxAgeSeconds: number): void {
  // Secure exactly when the session cookies are (sessionCookiesSecure in platformAuth.ts).
  appendSetCookie(res, `${DIGILOCKER_BIND_COOKIE}=${value}; Path=${DIGILOCKER_CALLBACK_PATH}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${sessionCookiesSecure() ? "; Secure" : ""}`);
}

// Sign-in limits.
//   Requests per client address: 50 per 15 minutes on sign-in and sign-up.
//   Failed secrets (password, TOTP code, current-password confirmation) are
//   counted, never successes, so nobody can lock a user out by sending
//   requests with their email:
//     per (account, address): 10 failures per 15 minutes, cleared on success;
//     per account, any address: 100 failures per 15 minutes (distributed guessing).
const WINDOW_15_MIN = 15 * 60 * 1000;
const authAddressLimiter = createRateLimiter({ name: "auth-address", limit: 50, windowMs: WINDOW_15_MIN });
// Each payment call reaches a provider and writes rows; ten a minute per user is plenty for a person.
const paymentLimiter = createRateLimiter({ name: "payments", limit: 10, windowMs: 60_000 });

function paymentRateLimited(res: ServerResponse, userId: string): boolean {
  return rateLimited(res, paymentLimiter.check(userId), "Too many payment requests. Please wait a minute.");
}

// Marketplace limits, per signed-in user per minute (the public image files: per
// user, else per client address). Each has a RATE_*_PER_MINUTE override. The
// defaults leave room for the pages' own traffic and stop scripted floods:
//   care search 60     the condition search asks once per pause in typing
//   care match 180     one per organ, coverage or state change, plus one each time the
//                      person moves 200 m in the "near you" list (CareTeamView); older
//                      clients re-matched on every location fix, about one a second
//   care photo 240     one per listed hospital, up to 120 in an all-India list
//   desk props 120     the day's scene, plans and their image files
//   board leaves 30    the day's board leaf
//   billing scene 120  the billing scene and its image files
//   board writes 10    posts, comments and doctor replies, together
//   board likes 60     like and unlike on board posts
//   booking 10         appointment requests
//   ratings 20         ratings and moderation decisions, together
// Chat messages have their own shared limit (src/realtime/consultLimits.ts).
const perMinute = (name: string, envName: string, fallback: number) =>
  createRateLimiter({ name, limit: () => envInt(envName, fallback), windowMs: 60_000 });
const careSearchLimiter = perMinute("care-search", "RATE_CARE_SEARCH_PER_MINUTE", 60);
const careMatchLimiter = perMinute("care-match", "RATE_CARE_MATCH_PER_MINUTE", 180);
const carePhotoLimiter = perMinute("care-photo", "RATE_CARE_PHOTO_PER_MINUTE", 240);
const deskPropsLimiter = perMinute("desk-props", "RATE_DESK_PROPS_PER_MINUTE", 120);
const boardLeafLimiter = perMinute("board-leaves", "RATE_BOARD_LEAVES_PER_MINUTE", 30);
const billingSceneLimiter = perMinute("billing-scene", "RATE_BILLING_SCENE_PER_MINUTE", 120);
const boardWriteLimiter = perMinute("board-writes", "RATE_BOARD_WRITES_PER_MINUTE", 10);
const boardLikeLimiter = perMinute("board-likes", "RATE_BOARD_LIKES_PER_MINUTE", 60);
const bookingLimiter = perMinute("consult-booking", "RATE_CONSULT_BOOK_PER_MINUTE", 10);
const ratingLimiter = perMinute("ratings", "RATE_RATINGS_PER_MINUTE", 20);

/** True (and 429 with Retry-After already sent) when the decision is over the limit. */
function rateLimited(res: ServerResponse, decision: RateLimitDecision, message?: string): boolean {
  if (decision.allowed) return false;
  const seconds = retryAfterSeconds(decision);
  res.setHeader("Retry-After", String(seconds));
  sendJson(res, 429, { ok: false, code: "rate_limited", error: message ?? `Too many requests; try again in ${seconds} seconds.` });
  return true;
}

/** Count one request by this signed-in user; true (and 429 already sent) when over the limit. */
function overUserLimit(res: ServerResponse, limiter: RateLimiter, userId: string): boolean {
  return rateLimited(res, limiter.check(`user:${userId}`));
}

/** Rate-limit key for routes open without a session: the signed-in user when there is one, else the client address. */
function callerKey(req: IncomingMessage): string {
  const verified = verifyTokenFromRequest(req);
  return verified.ok ? `user:${verified.payload.userId}` : `ip:${clientIp(req)}`;
}
const authFailurePairLimiter = createRateLimiter({ name: "auth-fail-pair", limit: 10, windowMs: WINDOW_15_MIN });
const authFailureAccountLimiter = createRateLimiter({ name: "auth-fail-account", limit: 100, windowMs: WINDOW_15_MIN });

function isRateLimited(req: IncomingMessage): boolean {
  return !authAddressLimiter.check(clientIp(req)).allowed;
}

/** Account key for the failure counters: a user id, or a normalised email before the user is known. */
function accountKey(idOrEmail: string): string {
  return idOrEmail.trim().toLowerCase();
}

/** True when this account has had too many failed secrets, from this address or overall. */
function tooManyFailures(req: IncomingMessage, account: string): boolean {
  const a = accountKey(account);
  return authFailurePairLimiter.isBlocked(`${a}|${clientIp(req)}`) || authFailureAccountLimiter.isBlocked(a);
}

function recordFailure(req: IncomingMessage, account: string): void {
  const a = accountKey(account);
  authFailurePairLimiter.check(`${a}|${clientIp(req)}`);
  authFailureAccountLimiter.check(a);
}

function clearFailures(req: IncomingMessage, account: string): void {
  authFailurePairLimiter.reset(`${accountKey(account)}|${clientIp(req)}`);
}

const TOO_MANY_ATTEMPTS = { ok: false, code: "too_many_attempts", error: "Too many attempts. Please try again later." };

/**
 * A day key from the client, accepted only as YYYY-MM-DD within a day of today.
 * Day keys name database rows and directories of generated images (paid image
 * generation), so free-form values would be path traversal and unbounded spend.
 */
function safeDayKey(raw: unknown, today: string): string {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return today;
  const t = Date.parse(`${today}T00:00:00Z`);
  const d = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(d) && Math.abs(d - t) <= 36 * 60 * 60 * 1000 ? raw : today;
}

/** Tags shown in the “Post your question” modal — stored on DiseasePost.tags (PostgreSQL text[]). */
const ALLOWED_POST_TAGS = [
  "Liver",
  "Diabetes",
  "Heart",
  "Kidney",
  "Fatigue",
  "Pain",
  "Blood work",
  "Urgent",
] as const;

function normalizePostTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<string>(ALLOWED_POST_TAGS);
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const t = item.trim();
    if (!t || !allowed.has(t) || out.includes(t)) continue;
    out.push(t);
  }
  return out;
}

type PatientProfileFields = {
  age: number | null;
  bloodGroup: string | null;
  city: string | null;
  languages: string | null;
  medications: string | null;
  conditions: string[];
  allergies: string[];
  gender: string | null;
  dob: string | null;
  phone: string | null;
  maritalStatus: string | null;
  occupation: string | null;
  heightCm: number | null;
  weightKg: number | null;
  sleepHours: string | null;
  energyLevel: string | null;
  diet: string | null;
  exercise: string | null;
  waterIntake: string | null;
  smoking: string | null;
  alcohol: string | null;
  goals: string | null;
  notes: string | null;
  about: string | null;
};

/** Save patient row — full Soft Wellness field set; raw SQL if Prisma client is stale. */
async function persistPatientProfile(userId: string, fields: PatientProfileFields): Promise<void> {
  try {
    await prisma.platformPatient.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: { ...fields },
    });
    return;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.includes("Unknown argument") && !msg.includes("Unknown field") && !msg.includes("column")) {
      throw e;
    }
  }

  // Single upsert covering every Soft Wellness profile column (legacy + lifestyle/goals/notes).
  await prisma.$executeRawUnsafe(
    `INSERT INTO "PlatformPatient" (
       id, "userId", age, "bloodGroup", city, languages, medications, conditions, allergies,
       gender, dob, phone, "maritalStatus", occupation, "heightCm", "weightKg",
       "sleepHours", "energyLevel", diet, exercise, "waterIntake", smoking, alcohol,
       goals, notes, about
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8::text[], $9::text[],
       $10, $11, $12, $13, $14, $15, $16,
       $17, $18, $19, $20, $21, $22, $23,
       $24, $25, $26
     )
     ON CONFLICT ("userId") DO UPDATE SET
       age = EXCLUDED.age,
       "bloodGroup" = EXCLUDED."bloodGroup",
       city = EXCLUDED.city,
       languages = EXCLUDED.languages,
       medications = EXCLUDED.medications,
       conditions = EXCLUDED.conditions,
       allergies = EXCLUDED.allergies,
       gender = EXCLUDED.gender,
       dob = EXCLUDED.dob,
       phone = EXCLUDED.phone,
       "maritalStatus" = EXCLUDED."maritalStatus",
       occupation = EXCLUDED.occupation,
       "heightCm" = EXCLUDED."heightCm",
       "weightKg" = EXCLUDED."weightKg",
       "sleepHours" = EXCLUDED."sleepHours",
       "energyLevel" = EXCLUDED."energyLevel",
       diet = EXCLUDED.diet,
       exercise = EXCLUDED.exercise,
       "waterIntake" = EXCLUDED."waterIntake",
       smoking = EXCLUDED.smoking,
       alcohol = EXCLUDED.alcohol,
       goals = EXCLUDED.goals,
       notes = EXCLUDED.notes,
       about = EXCLUDED.about`,
    `pp_${userId.slice(0, 20)}_${Date.now().toString(36)}`,
    userId,
    fields.age,
    fields.bloodGroup,
    fields.city,
    fields.languages,
    fields.medications,
    fields.conditions,
    fields.allergies,
    fields.gender,
    fields.dob,
    fields.phone,
    fields.maritalStatus,
    fields.occupation,
    fields.heightCm,
    fields.weightKg,
    fields.sleepHours,
    fields.energyLevel,
    fields.diet,
    fields.exercise,
    fields.waterIntake,
    fields.smoking,
    fields.alcohol,
    fields.goals,
    fields.notes,
    fields.about
  );
}

function patientProfilePayload(
  name: string,
  patient: {
    age: number | null;
    bloodGroup: string | null;
    city: string | null;
    languages: string | null;
    medications: string | null;
    conditions: string[];
    allergies: string[];
    gender?: string | null;
    dob?: string | null;
    phone?: string | null;
    maritalStatus?: string | null;
    occupation?: string | null;
    heightCm?: number | null;
    weightKg?: number | null;
    sleepHours?: string | null;
    energyLevel?: string | null;
    diet?: string | null;
    exercise?: string | null;
    waterIntake?: string | null;
    smoking?: string | null;
    alcohol?: string | null;
    goals?: string | null;
    notes?: string | null;
    about?: string | null;
  } | null
) {
  return {
    name,
    age: patient?.age ?? null,
    bloodGroup: patient?.bloodGroup ?? null,
    city: patient?.city ?? null,
    languages: patient?.languages ?? null,
    medications: patient?.medications ?? null,
    conditions: patient?.conditions ?? [],
    allergies: patient?.allergies ?? [],
    gender: patient?.gender ?? null,
    dob: patient?.dob ?? null,
    phone: patient?.phone ?? null,
    maritalStatus: patient?.maritalStatus ?? null,
    occupation: patient?.occupation ?? null,
    heightCm: patient?.heightCm ?? null,
    weightKg: patient?.weightKg ?? null,
    sleepHours: patient?.sleepHours ?? null,
    energyLevel: patient?.energyLevel ?? null,
    diet: patient?.diet ?? null,
    exercise: patient?.exercise ?? null,
    waterIntake: patient?.waterIntake ?? null,
    smoking: patient?.smoking ?? null,
    alcohol: patient?.alcohol ?? null,
    goals: patient?.goals ?? null,
    notes: patient?.notes ?? null,
    about: patient?.about ?? null,
  };
}

// CORS and security headers come from the shared allowlist at the HTTP entry
// (src/mcp/httpServer.ts); this file only writes response bodies.
function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

// Every request body is read once, capped at 1 MB, before routing (see
// handleDoctorPlatformRequest). Routes then parse the buffered copy, so an
// oversized body is always a 413 and never a route's own 500.
const bufferedBodies = new WeakMap<IncomingMessage, Buffer>();

async function bufferBody(req: IncomingMessage): Promise<void> {
  if (bufferedBodies.has(req)) return;
  bufferedBodies.set(req, await readBodyLimited(req, JSON_BODY_LIMIT));
}

/** JSON body (already capped), or null when empty or not valid JSON. */
async function readBody<T = unknown>(req: IncomingMessage): Promise<T | null> {
  await bufferBody(req);
  const raw = bufferedBodies.get(req)?.toString("utf8") ?? "";
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Raw bytes for webhook signature checks (Stripe, Razorpay), same cap. Signed over bytes, not re-encoded text. */
async function readRawBody(req: IncomingMessage): Promise<Buffer> {
  await bufferBody(req);
  return bufferedBodies.get(req) ?? Buffer.alloc(0);
}

/**
 * The frontend origin used to build links that leave the API (Stripe return
 * URLs). The request's Origin header counts only when it is on the CORS
 * allowlist; otherwise the configured public URL is used, so a caller can
 * never make Stripe send a user to a site of their choosing.
 */
function platformOrigin(req: IncomingMessage): string {
  const configured = (process.env.PLATFORM_PUBLIC_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "");
  const origin = typeof req.headers.origin === "string" ? req.headers.origin.replace(/\/$/, "") : "";
  const list = allowedOrigins();
  return origin && !list.includes("*") && list.includes(origin) ? origin : configured;
}

/** A client-supplied return URL, kept only when it points at the platform origin itself. */
function sameOriginUrl(req: IncomingMessage, raw: unknown, fallback: string): string {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  const origin = platformOrigin(req);
  try {
    const u = new URL(raw, origin);
    return u.origin === origin ? u.toString() : fallback;
  } catch {
    return fallback;
  }
}

async function getOrCreateStripeCustomer(userId: string): Promise<string | null> {
  if (!stripeConfigured()) return null;
  const user = await prisma.platformUser.findUnique({
    where: { id: userId },
    include: { patient: true },
  });
  if (!user?.patient) return null;
  if (user.patient.stripeCustomerId) return user.patient.stripeCustomerId;
  const customer = await createStripeCustomer({
    email: user.email,
    name: user.name,
    metadata: { platformUserId: userId },
  });
  await prisma.platformPatient.update({
    where: { userId },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
}

/** The main client, or the transaction a webhook records and handles its event in. */
type Db = Prisma.TransactionClient;

/** A declined consultation's invoice: kept for the record, never owed and never payable. */
const INVOICE_VOID = "VOID";

/** Only an invoice that is still owed can become paid (never a cancelled one); true when this call did it. */
async function markInvoicePaidFromStripe(
  invoiceId: string,
  sessionId: string | null,
  pi: string | null,
  db: Db = prisma
): Promise<boolean> {
  const done = await db.platformInvoice.updateMany({
    where: { id: invoiceId, status: { in: ["DUE", "OVERDUE"] } },
    data: {
      status: "PAID",
      stripeSessionId: sessionId ?? undefined,
      stripePaymentIntentId: pi ?? undefined,
    },
  });
  return done.count === 1;
}

/**
 * A provider payment reached a cancelled (VOID) invoice anyway. The invoice stays
 * VOID and never counts as paid, but the payment is kept on it (refundDue on the
 * billing rows), so the refund owed is in the data and not only in a log line.
 */
async function recordPaymentOnVoidInvoice(invoiceId: string, sessionId: string | null, pi: string | null, db: Db = prisma): Promise<void> {
  await db.platformInvoice.updateMany({
    where: { id: invoiceId, status: INVOICE_VOID },
    // Without a PaymentIntent id the session id stands in for it, so the refund still shows.
    data: { stripeSessionId: sessionId ?? undefined, stripePaymentIntentId: pi ?? sessionId ?? undefined },
  });
  console.error(`[payments] Stripe payment ${pi ?? sessionId ?? "unknown"} reached cancelled invoice ${invoiceId}: it stays VOID, refund the payment in Stripe`);
}

/** A second payment for something already paid: one payment id fits on the row, so the log keeps the other. */
function reportPaidTwice(what: "invoice" | "tip", id: string, kept: string | null, extra: string | null): void {
  console.error(`[payments] ${what} ${id} was already paid (${kept ?? "no payment id"}); payment ${extra ?? "unknown"} came on top of it: refund it with the provider`);
}

/** CREATED to PAID exactly once; returns the tip when this call did it (the caller then notifies the receiver). */
async function settleTip(tipId: string, gatewayPaymentId: string | null, db: Db = prisma): Promise<PlatformTip | null> {
  const done = await db.platformTip.updateMany({
    where: { id: tipId, status: "CREATED" },
    data: { status: "PAID", gatewayPaymentId: gatewayPaymentId ?? undefined },
  });
  if (done.count !== 1) return null;
  return db.platformTip.findUnique({ where: { id: tipId } });
}

function notifyTipPaid(tip: PlatformTip): void {
  const note = tip.note ?? "Thank-you tip";
  void createNotification(
    tip.receiverId,
    isTestTip(tip)
      ? {
          type: "tip",
          title: `Test tip of ₹${tip.amount}`,
          body: `Test payment: no money moved. ${note}`,
          link: "earnings",
        }
      : {
          type: "tip",
          title: `You received ₹${tip.amount}`,
          body: note,
          link: "earnings",
        }
  );
}

/** CREATED to PAID exactly once (the receiver is notified once); true when this call did it. */
async function markTipPaid(tipId: string, gatewayPaymentId: string | null): Promise<boolean> {
  const tip = await settleTip(tipId, gatewayPaymentId);
  if (tip) notifyTipPaid(tip);
  return tip !== null;
}

/** Paid tips a provider confirmed: sandbox tests and pre-Phase 3c rows with no payment id are left out. */
const REAL_PAID_TIP = {
  status: "PAID",
  gatewayPaymentId: { not: null },
  NOT: { gatewayPaymentId: { startsWith: SANDBOX_PAYMENT_PREFIX } },
} satisfies Prisma.PlatformTipWhereInput;

/** The other paid tips (isTestTip): sandbox tests and pre-Phase 3c rows with no payment id. */
const TEST_PAID_TIP = {
  status: "PAID",
  OR: [{ gatewayPaymentId: null }, { gatewayPaymentId: { startsWith: SANDBOX_PAYMENT_PREFIX } }],
} satisfies Prisma.PlatformTipWhereInput;

/** A Stripe session pays for exactly what was billed: amount in paise and currency both match. */
function stripeSessionMatches(session: Pick<StripeCheckoutSession, "amount_total" | "currency">, amountInr: number, currency: string): boolean {
  return session.amount_total === Math.round(amountInr * 100) && (session.currency ?? "").toLowerCase() === currency.toLowerCase();
}

/** The session is paid, and paid for this invoice at the billed amount. */
function sessionPaysInvoice(session: StripeCheckoutSession, inv: { id: string; amount: number; currency: string }): boolean {
  return (
    session.status === "complete" &&
    session.payment_status === "paid" &&
    session.metadata?.invoiceId === inv.id &&
    stripeSessionMatches(session, inv.amount, inv.currency)
  );
}

/** An open Stripe session that expires sooner than this is replaced (after expiring it), not reused. */
const CHECKOUT_REUSE_MIN_MS = 10 * 60_000;

/**
 * Before an unpaid invoice is voided, the Stripe Checkout page it was sent to is
 * closed, so nobody can pay for a cancelled invoice. A session that turns out to
 * be paid settles the invoice instead, since money moved for it. True when the
 * invoice was paid this way (it must not be voided then).
 */
async function settleOrCloseStoredSession(inv: { id: string; amount: number; currency: string; stripeSessionId: string | null }): Promise<boolean> {
  const sessionId = inv.stripeSessionId;
  if (!sessionId?.startsWith("cs_")) return false;
  const leftOpen = `[payments] Stripe session ${sessionId} of invoice ${inv.id} could not be closed before the invoice was voided; a payment through it is kept as a refund due`;
  if (!stripeConfigured()) {
    console.error(`${leftOpen} (no Stripe key)`);
    return false;
  }
  try {
    let session = await retrieveCheckoutSession(sessionId);
    if (session.status === "open") {
      try {
        await expireCheckoutSession(session.id);
        return false;
      } catch (e) {
        // Only an open session can be expired: it may have been paid in the meantime, so look again.
        session = await retrieveCheckoutSession(sessionId);
        if (session.status === "open") throw e;
      }
    }
    if (sessionPaysInvoice(session, inv)) return markInvoicePaidFromStripe(inv.id, session.id, paymentIntentId(session));
  } catch (e) {
    // A session Stripe does not know under the current keys cannot take a payment.
    if (!isMissingStripeObject(e)) console.error(leftOpen, e);
  }
  return false;
}

/**
 * First sight of a provider event: true. A replay (same provider and id): false.
 * Webhooks call it inside the transaction that handles the event, so a failure
 * or a crash part-way rolls the record back too and the provider's retry is
 * processed instead of being taken for a replay.
 */
async function firstSightOfEvent(db: Db, provider: "stripe" | "razorpay", eventId: string, type: string): Promise<boolean> {
  // One atomic insert; a replay inserts nothing (the unique key is provider + event id). A
  // concurrent delivery of the same event waits for this transaction and then sees the row.
  const inserted = await db.paymentEvent.createMany({ data: [{ provider, eventId, type }], skipDuplicates: true });
  return inserted.count === 1;
}

// Two billing reads can arrive together (the page loads invoices and summary at
// once); invoice creation for one patient runs one at a time in this process.
const invoiceSync = new Map<string, Promise<void>>();

/**
 * Ensure Soft Wellness invoices exist for this patient: one per paid tip, and
 * one per request the patient made once the doctor accepted it. A consultation
 * row is reused when the patient books again, so each request (from
 * Consultation.requestedAt on) has its own invoice.
 * Every invoice is created here, under this per-patient lock.
 * afterChange: the caller just changed what is owed, so a sync that started
 * before that change is waited out and a new one (which sees it) runs.
 */
async function ensurePatientInvoices(patientId: string, afterChange = false): Promise<void> {
  const running = invoiceSync.get(patientId);
  if (running && afterChange) {
    await running.catch(() => undefined);
    return ensurePatientInvoices(patientId);
  }
  if (running) return running;
  const job = createMissingInvoices(patientId).finally(() => invoiceSync.delete(patientId));
  invoiceSync.set(patientId, job);
  return job;
}

async function createMissingInvoices(patientId: string): Promise<void> {
  const tips = await prisma.platformTip.findMany({
    where: { giverId: patientId, status: "PAID" },
    include: { receiver: { select: { name: true } } },
    take: 40,
    orderBy: { createdAt: "desc" },
  });
  for (const tip of tips) {
    const exists = await prisma.platformInvoice.findFirst({
      where: { patientId, tipId: tip.id },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.platformInvoice.create({
      data: {
        patientId,
        type: "TIP",
        description: `Tip to ${tip.receiver.name}`,
        amount: tip.amount,
        currency: tip.currency || "INR",
        status: "PAID",
        tipId: tip.id,
        createdAt: tip.createdAt,
      },
    });
  }

  // Only a consultation the patient asked for and the doctor accepted is owed:
  // a request still waiting, a declined one or one a doctor opened is not.
  const consults = await prisma.consultation.findMany({
    where: {
      OR: [{ user1Id: patientId }, { user2Id: patientId }],
      requestedById: patientId,
      status: { in: ["CLOSED", "ACTIVE"] },
    },
    include: {
      user1: { select: { id: true, name: true, role: true, doctor: true } },
      user2: { select: { id: true, name: true, role: true, doctor: true } },
    },
    take: 40,
    orderBy: { updatedAt: "desc" },
  });
  for (const c of consults) {
    const other = c.user1Id === patientId ? c.user2 : c.user1;
    if (other.role !== "DOCTOR") continue;
    // Only this request's invoice counts: an older one (paid, owed or VOID) belongs to an
    // earlier visit on the same row, and a VOID one of this request was declined before.
    const exists = await prisma.platformInvoice.findFirst({
      where: { patientId, consultationId: c.id, status: { not: INVOICE_VOID }, createdAt: { gte: c.requestedAt } },
      select: { id: true },
    });
    if (exists) continue;
    // The fee agreed at booking; rows from before it was stored use the doctor's current fee.
    const fee = c.feeInr ?? other.doctor?.fee ?? 500;
    // A free consultation has nothing to pay, so it gets no invoice.
    if (fee <= 0) continue;
    // Dated when it is made (normally the moment the doctor accepts), so it sorts and totals with
    // this visit, not with the day the row was first opened. It stays owed until a payment says otherwise.
    await prisma.platformInvoice.create({
      data: {
        patientId,
        type: "CONSULTATION",
        description: `Consultation with ${other.name}`,
        amount: fee,
        currency: "INR",
        status: "DUE",
        consultationId: c.id,
      },
    });
  }
}

async function ensurePatientReminders(userId: string): Promise<void> {
  await syncPatientReminders(userId);
}

/** Default bookable starts (minutes from midnight) persisted on first slot fetch. */
const DEFAULT_SLOT_STARTS = [540, 570, 600, 630, 660, 690, 720, 810, 840, 900, 930, 960, 990, 1020, 1050];

function formatSlotLabel(startMin: number): string {
  const h = Math.floor(startMin / 60);
  const m = startMin % 60;
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${ap}`;
}

function parseIsoDateLocal(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

async function ensureDoctorAvailability(doctorUserId: string): Promise<string | null> {
  const doc = await prisma.platformDoctor.findUnique({ where: { userId: doctorUserId }, select: { id: true } });
  if (!doc) return null;
  // Ensure each Mon–Sat (JS getDay 1–6) has at least one slot — covers empty and partial seeds.
  for (let weekday = 1; weekday <= 6; weekday++) {
    const n = await prisma.doctorAvailability.count({ where: { doctorId: doc.id, weekday } });
    if (n > 0) continue;
    const rows = DEFAULT_SLOT_STARTS.map((startMin) => ({
      doctorId: doc.id,
      weekday,
      startMin,
      endMin: startMin + 30,
    }));
    await prisma.doctorAvailability.createMany({ data: rows, skipDuplicates: true });
  }
  return doc.id;
}

/** Hidden prefix in body — links auto reminders to appointments / invoices. */
const REM_AUTO = "sw-auto:";

function reminderAutoKey(body: string): string | null {
  const m = body.match(/^sw-auto:([^\n]+)/);
  return m ? m[1]! : null;
}

function reminderAutoBody(key: string, text: string): string {
  return `${REM_AUTO}${key}\n\n${text}`;
}

/** Sync reminders from real platform data (visits, payments). */
async function syncPatientReminders(userId: string): Promise<void> {
  const activeKeys = new Set<string>();
  const now = Date.now();

  const consults = await prisma.consultation.findMany({
    where: {
      OR: [{ user1Id: userId }, { user2Id: userId }],
      status: { in: ["REQUESTED", "ACTIVE"] },
    },
    include: {
      user1: { select: { id: true, name: true, role: true } },
      user2: { select: { id: true, name: true, role: true } },
    },
    orderBy: { scheduledAt: "asc" },
    take: 20,
  });

  for (const c of consults) {
    const other = c.user1Id === userId ? c.user2 : c.user1;
    const careName = other?.name || "your care team";
    const when = c.scheduledAt ?? c.startedAt;
    const key = `appt:${c.id}`;
    activeKeys.add(key);

    const whenLabel = when
      ? when.toLocaleString([], {
          weekday: "long",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "soon";
    const dueAt = when
      ? new Date(Math.max(now, when.getTime() - 24 * 60 * 60 * 1000))
      : new Date(now + 24 * 60 * 60 * 1000);

    const title = `Visit with ${careName}`;
    const body = reminderAutoBody(
      key,
      `Your Soft Wellness appointment with ${careName} is scheduled for ${whenLabel}. Prepare any questions or symptoms you'd like to discuss.`
    );

    const existing = await prisma.platformReminder.findFirst({
      where: { userId, body: { startsWith: `${REM_AUTO}${key}` } },
    });
    if (existing) {
      // Preserve dismissed — Mark as Done / Remove must not be undone by sync.
      await prisma.platformReminder.update({
        where: { id: existing.id },
        data: { title, body, dueAt },
      });
    } else {
      await prisma.platformReminder.create({
        data: { userId, title, body, dueAt, read: false },
      });
    }
  }

  const invoices = await prisma.platformInvoice.findMany({
    where: { patientId: userId, status: "DUE" },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  for (const inv of invoices) {
    const key = `pay:${inv.id}`;
    activeKeys.add(key);
    const amount = Number(inv.amount) || 0;
    const title = `Payment due · ${inv.description || "Invoice"}`;
    const body = reminderAutoBody(
      key,
      `You have an outstanding balance of ₹${amount.toLocaleString("en-IN")} for ${inv.description || "care services"}. Open Billing to see this invoice.`
    );
    const dueAt = new Date(now + 3 * 24 * 60 * 60 * 1000);

    const existing = await prisma.platformReminder.findFirst({
      where: { userId, body: { startsWith: `${REM_AUTO}${key}` } },
    });
    if (existing) {
      await prisma.platformReminder.update({
        where: { id: existing.id },
        data: { title, body, dueAt },
      });
    } else {
      await prisma.platformReminder.create({
        data: { userId, title, body, dueAt, read: false },
      });
    }
  }

  const stale = await prisma.platformReminder.findMany({
    where: { userId, body: { startsWith: REM_AUTO }, dismissed: false },
  });
  for (const r of stale) {
    const key = reminderAutoKey(r.body);
    if (key && !activeKeys.has(key)) {
      await prisma.platformReminder.update({
        where: { id: r.id },
        data: { dismissed: true },
      });
    }
  }
}

/** Like requireAuth, but also returns when the person last authenticated (for sensitive changes). */
function requireSession(
  req: IncomingMessage,
  res: ServerResponse
): { userId: string; role: "DOCTOR" | "PATIENT"; authTime: number } | null {
  const result = verifyTokenFromRequest(req);
  if (result.ok) return { userId: result.payload.userId, role: result.payload.role, authTime: result.payload.authTime };
  sendJson(res, 401, { ok: false, error: result.error, code: result.code });
  return null;
}

/** Protected routes: the session cookie, or a Bearer token for non-browser clients. */
function requireAuth(
  req: IncomingMessage,
  res: ServerResponse
): { userId: string; role: "DOCTOR" | "PATIENT" } | null {
  const result = verifyTokenFromRequest(req);
  if (result.ok) {
    return { userId: result.payload.userId, role: result.payload.role };
  }
  sendJson(res, 401, { ok: false, error: result.error, code: result.code });
  return null;
}

/**
 * Rating moderation is a cross-tenant action, so it needs more than the DOCTOR
 * role. Reviewers are named in PLATFORM_ADMIN_EMAILS (comma separated).
 */
async function isRatingReviewer(userId: string): Promise<boolean> {
  const allow = (process.env.PLATFORM_ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allow.length === 0) return false;
  const user = await prisma.platformUser.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  return !!user && allow.includes(user.email.toLowerCase());
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function safeUser(user: {
  id: string;
  email: string;
  name: string;
  role: string;
  passwordHash?: string;
  passwordSet?: boolean;
  googleId?: string | null;
  twoFactorEnabled?: boolean;
  doctor?: unknown;
  patient?: unknown;
  createdAt?: Date;
}) {
  const { passwordHash: _p, totpSecret: _t, totpPendingSecret: _tp, totpLastStep: _ts, tokenVersion: _tv, googleId, ...rest } = user as typeof user & {
    totpSecret?: string;
    totpPendingSecret?: string | null;
    totpLastStep?: number | null;
    tokenVersion?: number;
  };
  return {
    ...rest,
    initials: initials(user.name),
    twoFactorEnabled: user.twoFactorEnabled ?? false,
    passwordSet: user.passwordSet === true,
    hasGoogle: Boolean(googleId ?? user.googleId),
  };
}

type PlatformUserRow = {
  id: string;
  email: string;
  name: string;
  role: "DOCTOR" | "PATIENT";
  passwordHash: string;
  passwordSet?: boolean;
  googleId?: string | null;
  twoFactorEnabled: boolean;
  totpSecret: string | null;
  tokenVersion: number;
  doctor?: unknown;
  patient?: unknown;
};

/**
 * Start a session for a person who just proved who they are, and answer.
 * Browsers get the access and refresh tokens only as httpOnly cookies; a
 * client that sends X-Auth-Mode: bearer also gets them in the body.
 */
async function completeSignIn(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  user: PlatformUserRow,
  authTime: Date = new Date()
): Promise<void> {
  const session = await startSession(req, res, user, authTime);
  // Session cookies must never be cached by a CDN or the browser.
  res.setHeader("Cache-Control", "no-store, private, max-age=0");
  sendJson(res, status, {
    ok: true,
    step: "complete",
    expiresIn: session.expiresIn,
    user: safeUser(user),
    userId: user.id,
    ...(wantsBearerTokens(req)
      ? { token: session.accessToken, tokenType: "Bearer", refreshToken: session.refreshToken }
      : {}),
  });
}

async function issueAuthResponse(req: IncomingMessage, res: ServerResponse, status: number, user: PlatformUserRow): Promise<void> {
  if (user.twoFactorEnabled && user.totpSecret) {
    // Nothing from the profile or health record before the second factor: only enough to greet the person.
    sendJson(res, status, {
      ok: true,
      step: "2fa_required",
      pendingToken: signPending2faToken(user.id),
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
    return;
  }
  await completeSignIn(req, res, status, user);
}

/** After signup: same as login, so the person enters the app immediately. */
async function issueRegisterResponse(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  user: PlatformUserRow
): Promise<void> {
  await issueAuthResponse(req, res, status, user);
}

// Second factor: 5 wrong codes per account per 15 minutes, then 429 (roadmap test 14).
const totpLimiter = createRateLimiter({ name: "totp", limit: 5, windowMs: 15 * 60 * 1000 });

/** The plain TOTP seed of a stored (sealed or legacy) value, or null when it cannot be opened. */
function openTotp(stored: string | null): string | null {
  if (!stored) return null;
  try {
    return openSecret(stored);
  } catch (e) {
    // A key problem, not a wrong code: say so in the log instead of failing silently.
    console.error("[2fa] cannot decrypt a stored TOTP seed (TOTP_ENCRYPTION_KEY or JWT_SECRET changed?)", (e as Error).message);
    return null;
  }
}

/**
 * Check a code for this user against a stored secret, with lockout and replay
 * protection. Returns the matched step, or an error already sent to the client.
 */
async function checkTotp(
  res: ServerResponse,
  userId: string,
  storedSecret: string | null,
  lastStep: number | null,
  code: unknown,
  opts: { claim?: boolean } = { claim: true }
): Promise<number | null> {
  if (totpLimiter.isBlocked(userId)) {
    sendJson(res, 429, TOO_MANY_ATTEMPTS);
    return null;
  }
  const secret = openTotp(storedSecret);
  const step = secret ? verifyTotpStep(secret, String(code ?? "")) : null;
  // A code from a step already used is a replay, even when it is correct.
  let ok = step !== null && (lastStep === null || step > lastStep);
  if (ok && opts.claim !== false) {
    // Claim the step in the database in one conditional write, so two
    // simultaneous requests with the same code cannot both pass.
    const won = await prisma.platformUser.updateMany({
      where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step! } }] },
      data: { totpLastStep: step! },
    });
    ok = won.count === 1;
  }
  if (!ok) {
    totpLimiter.check(userId);
    sendJson(res, 401, { ok: false, code: "invalid_code", error: "Invalid verification code" });
    return null;
  }
  totpLimiter.reset(userId);
  return step;
}

/** Recent enough to change sign-in settings without the current password (Google-only accounts). */
const FRESH_AUTH_SECONDS = 10 * 60;

/**
 * The second proof a sensitive change needs: the current password for an
 * account that has one, otherwise a sign-in within the last 10 minutes.
 * Sends the refusal itself and returns false when the proof is missing.
 */
async function confirmIdentity(
  req: IncomingMessage,
  res: ServerResponse,
  user: { id: string; passwordHash: string; passwordSet: boolean; googleId?: string | null },
  authTime: number,
  password: unknown
): Promise<boolean> {
  const supplied = typeof password === "string" && password !== "";
  // A Google-linked account may prove itself with a recent sign-in instead:
  // accounts linked before passwordSet existed carry a random password nobody knows.
  if (user.passwordSet && (supplied || !user.googleId)) {
    if (!supplied) {
      sendJson(res, 400, { ok: false, code: "password_required", error: "Current password required" });
      return false;
    }
    if (tooManyFailures(req, `confirm:${user.id}`)) {
      sendJson(res, 429, TOO_MANY_ATTEMPTS);
      return false;
    }
    if (!(await bcrypt.compare(password as string, user.passwordHash))) {
      recordFailure(req, `confirm:${user.id}`);
      sendJson(res, 403, { ok: false, code: "wrong_password", error: "Current password is incorrect" });
      return false;
    }
    return true;
  }
  if (Date.now() / 1000 - authTime > FRESH_AUTH_SECONDS) {
    sendJson(res, 403, { ok: false, code: "reauth_required", error: "Please sign in again before changing this." });
    return false;
  }
  return true;
}

function formatPost(
  post: {
  id: string;
  title: string;
  body: string;
  tags: string[];
  views: number;
  createdAt: Date;
  author: { name: string };
  replies: Array<{
    id: string;
    body: string;
    createdAt: Date;
    doctor: { id: string; name: string; doctor?: { specialty: string | null } | null };
  }>;
  comments?: Array<{
    id: string;
    body: string;
    createdAt: Date;
    author: { id: string; name: string; role: "DOCTOR" | "PATIENT" };
  }>;
  likes?: Array<{ userId: string }>;
  },
  viewerUserId?: string
) {
  return {
    id: post.id,
    title: post.title,
    body: post.body,
    tags: post.tags,
    views: post.views,
    time: post.createdAt.toISOString(),
    author: post.author.name,
    replies: post.replies.length,
    likes: post.likes?.length ?? 0,
    likedByMe: viewerUserId ? (post.likes?.some((l) => l.userId === viewerUserId) ?? false) : false,
    comments: post.comments?.map((c) => ({
      id: c.id,
      authorId: c.author.id,
      author: c.author.name,
      role: c.author.role.toLowerCase(),
      initials: initials(c.author.name),
      text: c.body,
      time: c.createdAt.toLocaleString()
    })) ?? [],
    doctorReplies: post.replies.map((r) => ({
      id: r.id,
      doctorId: r.doctor.id,
      doctor: r.doctor.name,
      specialty: r.doctor.doctor?.specialty ?? "Physician",
      initials: initials(r.doctor.name),
      text: r.body,
      time: r.createdAt.toLocaleString(),
    })),
  };
}

export async function handleDoctorPlatformRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (!req.url) return false;
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  if (!url.pathname.startsWith("/api/platform")) return false;

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return true;
  }

  const path = url.pathname.replace("/api/platform", "");

  // Parked routes look exactly like unknown ones. This runs before auth on purpose:
  // a 401 here would log the user out, a 404 does not.
  if (!isMarketplaceEnabled() && isMarketplacePath(path)) {
    sendJson(res, 404, { ok: false, error: `Unknown platform route: ${path}` });
    return true;
  }

  if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH" || req.method === "DELETE") {
    try {
      await bufferBody(req);
    } catch (e) {
      if (e instanceof PayloadTooLargeError) {
        sendJson(res, e.status, { ok: false, code: e.code, error: e.message });
        return true;
      }
      throw e;
    }
  }

  try {
    // Always have a live query engine before any route hits Prisma.
    // Prevents "Engine is not yet connected" after DB restarts / recover races.
    await ensurePrismaReady();

    // ── POST /auth/register ─────────────────────────────────────────────
    if (req.method === "POST" && path === "/auth/register") {
      if (isRateLimited(req)) {
        sendJson(res, 429, { ok: false, error: "Too many attempts. Please try again later." });
        return true;
      }
      const body = await readBody<{
        email: string;
        password: string;
        name: string;
        role: "DOCTOR" | "PATIENT";
        specialty?: string;
        regNo?: string;
        hospital?: string;
        experience?: number;
      }>(req);

      if (!body?.email || !body.password || !body.name || !body.role) {
        sendJson(res, 400, { ok: false, error: "email, password, name, role required" });
        return true;
      }
      if (body.role === "DOCTOR" && !isMarketplaceEnabled()) {
        sendJson(res, 403, { ok: false, code: "MARKETPLACE_DISABLED", error: DOCTOR_SIGNUP_CLOSED });
        return true;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
        sendJson(res, 400, { ok: false, error: "Invalid email address" });
        return true;
      }
      if (body.password.length < 8) {
        sendJson(res, 400, { ok: false, error: "Password must be at least 8 characters" });
        return true;
      }

      const existing = await prisma.platformUser.findUnique({ where: { email: body.email } });
      if (existing) {
        if (existing.googleId && !(existing as { passwordSet?: boolean }).passwordSet) {
          sendJson(res, 409, {
            ok: false,
            code: "GOOGLE_PASSWORD_REQUIRED",
            error:
              "This email already uses Google Sign-In. Sign in with Google, then set a password in Settings — or use Google on the Sign in tab.",
          });
          return true;
        }
        // Same 201 shape as a new signup so email existence is not revealed to callers.
        sendJson(res, 201, {
          ok: true,
          step: "registered",
          message: "If this email is new, your account has been created. You can sign in.",
          email: body.email,
          name: body.name,
          role: body.role,
        });
        return true;
      }

      const passwordHash = await bcrypt.hash(body.password, SALT_ROUNDS);
      const user = await prisma.platformUser.create({
        data: {
          email: body.email,
          passwordHash,
          passwordSet: true,
          name: body.name,
          role: body.role,
          ...(body.role === "DOCTOR"
            ? {
                doctor: {
                  create: {
                    specialty: body.specialty ?? "General Physician",
                    regNo: body.regNo ?? "",
                    hospital: body.hospital,
                    experience: body.experience ?? 0,
                    verified: false,
                  },
                },
              }
            : { patient: { create: {} } }),
        },
        include: { doctor: true, patient: true },
      });

      await issueRegisterResponse(req, res, 201, user);
      return true;
    }

    // ── POST /auth/login ────────────────────────────────────────────────
    if (req.method === "POST" && path === "/auth/login") {
      if (isRateLimited(req)) {
        sendJson(res, 429, { ok: false, error: "Too many attempts. Please try again later." });
        return true;
      }
      const body = await readBody<{ email: string; password: string }>(req);
      if (!body?.email || !body.password) {
        sendJson(res, 400, { ok: false, error: "email and password required" });
        return true;
      }
      if (tooManyFailures(req, body.email)) {
        sendJson(res, 429, TOO_MANY_ATTEMPTS);
        return true;
      }

      const user = await prisma.platformUser.findUnique({
        where: { email: body.email },
        include: { doctor: true, patient: true },
      });

      if (!user) {
        recordFailure(req, body.email);
        sendJson(res, 401, { ok: false, error: "Invalid credentials" });
        return true;
      }

      const passwordOk = await bcrypt.compare(body.password, user.passwordHash);
      if (!passwordOk) {
        recordFailure(req, body.email);
        if (user.googleId && user.passwordSet === false) {
          sendJson(res, 401, {
            ok: false,
            code: "GOOGLE_PASSWORD_REQUIRED",
            error:
              "This account was created with Google. Sign in with Google, then you can set a password in Settings for email login.",
          });
          return true;
        }
        sendJson(res, 401, { ok: false, error: "Invalid credentials" });
        return true;
      }

      clearFailures(req, body.email);
      await issueAuthResponse(req, res, 200, user);
      return true;
    }

    // ── POST /auth/google — Google Sign-In (ID token from client) ─────
    if (req.method === "POST" && path === "/auth/google") {
      const body = await readBody<{
        idToken: string;
        role?: "DOCTOR" | "PATIENT";
        specialty?: string;
        regNo?: string;
      }>(req);
      if (!body?.idToken) {
        sendJson(res, 400, { ok: false, error: "idToken required" });
        return true;
      }
      if (isRateLimited(req)) {
        sendJson(res, 429, TOO_MANY_ATTEMPTS);
        return true;
      }

      const profile = await verifyGoogleIdToken(body.idToken).catch(() => null);
      if (!profile) {
        sendJson(res, 401, { ok: false, error: "Invalid Google token" });
        return true;
      }
      // An unverified Google email proves nothing about who owns the address.
      if (!profile.emailVerified) {
        sendJson(res, 403, { ok: false, code: "EMAIL_NOT_VERIFIED", error: "Your Google email address is not verified." });
        return true;
      }

      let user = await prisma.platformUser.findFirst({
        where: { OR: [{ googleId: profile.googleId }, { email: profile.email }] },
        include: { doctor: true, patient: true },
      });

      if (!user) {
        const role = body.role ?? "PATIENT";
        if (!body.role) {
          sendJson(res, 200, {
            ok: true,
            step: "needs_role",
            email: profile.email,
            name: profile.name,
            googleId: profile.googleId,
          });
          return true;
        }
        if (role === "DOCTOR" && !isMarketplaceEnabled()) {
          sendJson(res, 403, { ok: false, code: "MARKETPLACE_DISABLED", error: DOCTOR_SIGNUP_CLOSED });
          return true;
        }
        const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), SALT_ROUNDS);
        user = await prisma.platformUser.create({
          data: {
            email: profile.email,
            name: profile.name,
            passwordHash,
            passwordSet: false,
            role,
            googleId: profile.googleId,
            ...(role === "DOCTOR"
              ? {
                  doctor: {
                    create: {
                      specialty: body.specialty ?? "General Physician",
                      regNo: body.regNo ?? "GOOGLE",
                      experience: 0,
                    },
                  },
                }
              : { patient: { create: {} } }),
          },
          include: { doctor: true, patient: true },
        });
        await issueRegisterResponse(req, res, 201, user);
        return true;
      } else if (user.googleId && user.googleId !== profile.googleId) {
        // Email is not a stable Google identifier (recycled Workspace addresses); the subject is.
        sendJson(res, 409, {
          ok: false,
          code: "GOOGLE_ACCOUNT_MISMATCH",
          error: "This account is linked to a different Google account.",
        });
        return true;
      } else if (!user.googleId) {
        // Linking Google to an account that already has a password needs that
        // password first: whoever controls a Google account with this email
        // must not walk into an existing account on the strength of it alone.
        if (user.passwordSet) {
          sendJson(res, 409, {
            ok: false,
            code: "LINK_REQUIRES_PASSWORD",
            error: "An account with this email already exists. Sign in with your password.",
          });
          return true;
        }
        user = await prisma.platformUser.update({
          where: { id: user.id },
          data: { googleId: profile.googleId },
          include: { doctor: true, patient: true },
        });
      }

      await issueAuthResponse(req, res, 200, user);
      return true;
    }

    // ── POST /auth/2fa/verify — complete login after TOTP ─────────────
    if (req.method === "POST" && path === "/auth/2fa/verify") {
      if (isRateLimited(req)) {
        sendJson(res, 429, TOO_MANY_ATTEMPTS);
        return true;
      }
      const body = await readBody<{ pendingToken: string; code: string }>(req);
      if (!body?.pendingToken || !body.code) {
        sendJson(res, 400, { ok: false, error: "pendingToken and code required" });
        return true;
      }
      const pending = verifyPending2faToken(body.pendingToken);
      if (!pending || !holdPending2faToken(pending.jti)) {
        sendJson(res, 401, { ok: false, code: "pending_expired", error: "2FA session expired — log in again" });
        return true;
      }
      try {
        const user = await prisma.platformUser.findUnique({
          where: { id: pending.userId },
          include: { doctor: true, patient: true },
        });
        if (!user?.twoFactorEnabled || !user.totpSecret) {
          sendJson(res, 401, { ok: false, code: "pending_expired", error: "2FA session expired — log in again" });
          return true;
        }
        const step = await checkTotp(res, user.id, user.totpSecret, user.totpLastStep, body.code);
        if (step === null) return true;
        consumePending2faToken(pending);
        // Re-seal a seed stored before encryption existed, or with a key that has since been replaced.
        if (!sealedWithCurrentKey(user.totpSecret)) {
          const plain = openTotp(user.totpSecret);
          if (plain) await prisma.platformUser.update({ where: { id: user.id }, data: { totpSecret: sealSecret(plain) } });
        }
        await completeSignIn(req, res, 200, user);
        return true;
      } finally {
        releasePending2faToken(pending.jti);
      }
    }

    // ── POST /auth/2fa/setup — start 2FA enrollment (authenticated) ───
    if (req.method === "POST" && path === "/auth/2fa/setup") {
      const session = requireSession(req, res);
      if (!session) return true;
      const body = (await readBody<{ password?: string; code?: string }>(req)) ?? {};
      const current = await prisma.platformUser.findUnique({ where: { id: session.userId } });
      if (!current) {
        sendJson(res, 401, { ok: false, error: "User not found" });
        return true;
      }
      // Re-enrolling when 2FA is already on needs the password and a current
      // code; until the new code is confirmed the old one keeps working.
      if (current.twoFactorEnabled) {
        if (!(await confirmIdentity(req, res, current, session.authTime, body.password))) return true;
        const step = await checkTotp(res, current.id, current.totpSecret, current.totpLastStep, body.code);
        if (step === null) return true;
      }
      const secret = generateTotpSecret();
      await prisma.platformUser.update({
        where: { id: session.userId },
        data: { totpPendingSecret: sealSecret(secret) },
      });
      const user = current;
      const otpauthUrl = totpOtpauthUrl(user.email, secret);
      const qrDataUrl = await totpQrDataUrl(otpauthUrl);
      // Never return the raw TOTP secret in JSON — the QR is the only carrier.
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.setHeader("Pragma", "no-cache");
      sendJson(res, 200, {
        ok: true,
        qrDataUrl,
        message: "Scan QR in Google Authenticator, then POST /auth/2fa/enable with a code",
      });
      return true;
    }

    // ── POST /auth/2fa/enable — confirm 2FA with valid code ───────────
    if (req.method === "POST" && path === "/auth/2fa/enable") {
      const session = requireSession(req, res);
      if (!session) return true;
      const body = (await readBody<{ code?: string; password?: string }>(req)) ?? {};
      if (!body.code) {
        sendJson(res, 400, { ok: false, error: "code required" });
        return true;
      }
      const user = await prisma.platformUser.findUnique({ where: { id: session.userId }, include: { doctor: true, patient: true } });
      if (!user) {
        sendJson(res, 401, { ok: false, error: "User not found" });
        return true;
      }
      if (!user.totpPendingSecret) {
        sendJson(res, 400, { ok: false, code: "no_pending_enrolment", error: "Start with /auth/2fa/setup and scan the new QR code first." });
        return true;
      }
      // Prevents a stolen session from switching on 2FA and locking the owner out.
      if (!(await confirmIdentity(req, res, user, session.authTime, body.password))) return true;
      const step = await checkTotp(res, user.id, user.totpPendingSecret, null, body.code, { claim: false });
      if (step === null) return true;
      await prisma.platformUser.update({
        where: { id: user.id },
        data: { twoFactorEnabled: true, totpSecret: user.totpPendingSecret, totpPendingSecret: null, totpLastStep: step },
      });
      // Every other session was opened without the second factor: end them, keep this device signed in.
      const tokenVersion = await revokeAllSessions(user.id);
      await completeSignIn(
        req,
        res,
        200,
        { ...user, twoFactorEnabled: true, totpSecret: user.totpPendingSecret, tokenVersion },
        new Date()
      );
      return true;
    }

    // ── POST /auth/2fa/disable — needs the password (or a fresh sign-in) and a current code ─
    if (req.method === "POST" && path === "/auth/2fa/disable") {
      const session = requireSession(req, res);
      if (!session) return true;
      const body = (await readBody<{ code?: string; password?: string }>(req)) ?? {};
      const user = await prisma.platformUser.findUnique({ where: { id: session.userId }, include: { doctor: true, patient: true } });
      if (!user) {
        sendJson(res, 401, { ok: false, error: "User not found" });
        return true;
      }
      if (!user.twoFactorEnabled) {
        sendJson(res, 400, { ok: false, error: "Two-factor authentication is not on." });
        return true;
      }
      if (!(await confirmIdentity(req, res, user, session.authTime, body.password))) return true;
      const step = await checkTotp(res, user.id, user.totpSecret, user.totpLastStep, body.code);
      if (step === null) return true;
      await prisma.platformUser.update({
        where: { id: user.id },
        data: { twoFactorEnabled: false, totpSecret: null, totpPendingSecret: null, totpLastStep: null },
      });
      const tokenVersion = await revokeAllSessions(user.id);
      await completeSignIn(req, res, 200, { ...user, twoFactorEnabled: false, totpSecret: null, tokenVersion }, new Date());
      return true;
    }

    // ── POST /auth/password — set (Google) or change local password ───
    if (req.method === "POST" && path === "/auth/password") {
      const session = requireSession(req, res);
      if (!session) return true;
      const auth = session;
      try {
        const body = await readBody<{ newPassword?: string; currentPassword?: string }>(req);
        const nextPw = body?.newPassword?.trim() ?? "";
        if (nextPw.length < 8) {
          sendJson(res, 400, { ok: false, error: "New password must be at least 8 characters" });
          return true;
        }
        const user = await prisma.platformUser.findUnique({ where: { id: auth.userId } });
        if (!user) {
          sendJson(res, 401, { ok: false, error: "User not found" });
          return true;
        }

        const hasLocalPassword = user.passwordSet === true;
        // An account with a password must give it; a Google-only account must
        // have signed in within the last 10 minutes (roadmap test 12).
        if (!(await confirmIdentity(req, res, user, session.authTime, body?.currentPassword))) return true;

        const passwordHash = await bcrypt.hash(nextPw, SALT_ROUNDS);
        await prisma.platformUser.update({
          where: { id: user.id },
          data: { passwordHash, passwordSet: true },
        });
        // A new password signs every other device out; this one gets a fresh session.
        const tokenVersion = await revokeAllSessions(user.id);
        const full = await prisma.platformUser.findUniqueOrThrow({ where: { id: user.id }, include: { doctor: true, patient: true } });
        const renewed = await startSession(req, res, { ...full, tokenVersion }, new Date());
        sendJson(res, 200, {
          ok: true,
          passwordSet: true,
          message: hasLocalPassword ? "Password updated" : "Password set — you can sign in with email now",
          ...(wantsBearerTokens(req)
            ? { token: renewed.accessToken, tokenType: "Bearer", refreshToken: renewed.refreshToken, expiresIn: renewed.expiresIn }
            : {}),
        });
        return true;
      } catch (e) {
        console.error("[doctorPlatformApi] /auth/password", e);
        sendJson(res, 500, {
          ok: false,
          error: userFacingDbError(e) || "Could not save password. Try again.",
        });
        return true;
      }
    }

    // ── GET /auth/me — verify JWT + return current user from DB ───────
    if (req.method === "GET" && path === "/auth/me") {
      const verified = verifyTokenFromRequest(req);
      if (!verified.ok) {
        sendJson(res, 401, { ok: false, error: verified.error, code: verified.code });
        return true;
      }
      const user = await prisma.platformUser.findUnique({
        where: { id: verified.payload.userId },
        include: { doctor: true, patient: true },
      });
      if (!user) {
        sendJson(res, 401, { ok: false, error: "User no longer exists" });
        return true;
      }
      // The database is the authority on revocation, whatever this process remembers.
      if (verified.payload.tv < user.tokenVersion) {
        sendJson(res, 401, { ok: false, code: "revoked", error: "This session was signed out" });
        return true;
      }
      sendJson(res, 200, {
        ok: true,
        valid: true,
        user: safeUser(user),
        session: { authTime: verified.payload.authTime, via: verified.via },
      });
      return true;
    }

    // ── POST /auth/refresh — rotate the refresh token, new access token ─
    if (req.method === "POST" && path === "/auth/refresh") {
      const body = (await readBody<{ refreshToken?: string }>(req)) ?? {};
      const out = await refreshSession(req, res, presentedRefreshToken(req, wantsBearerTokens(req) ? body.refreshToken : undefined));
      if (!out.ok) {
        // A parallel refresh already rotated this token and the browser holds the new pair.
        if (out.reason === "rotated") {
          sendJson(res, 409, { ok: false, code: "rotated", error: "Session was just refreshed by another request" });
          return true;
        }
        await endSession(req, res);
        sendJson(res, 401, { ok: false, code: out.reason, error: "Session expired — please sign in again" });
        return true;
      }
      sendJson(res, 200, {
        ok: true,
        expiresIn: out.session.expiresIn,
        ...(wantsBearerTokens(req) ? { token: out.session.accessToken, refreshToken: out.session.refreshToken } : {}),
      });
      return true;
    }

    // ── POST /auth/logout — end this device's session ──────────────────
    if (req.method === "POST" && path === "/auth/logout") {
      const body = (await readBody<{ refreshToken?: string }>(req)) ?? {};
      await endSession(req, res, wantsBearerTokens(req) ? body.refreshToken : undefined);
      sendJson(res, 200, { ok: true });
      return true;
    }

    // ── POST /auth/logout-all — end every session of this account ─────
    if (req.method === "POST" && path === "/auth/logout-all") {
      const session = requireSession(req, res);
      if (!session) return true;
      await revokeAllSessions(session.userId);
      await endSession(req, res);
      sendJson(res, 200, { ok: true });
      return true;
    }

    // ── GET /auth/socket-ticket — 60-second ticket for the Socket.IO handshake ─
    if (req.method === "GET" && path === "/auth/socket-ticket") {
      const verified = verifyTokenFromRequest(req);
      if (!verified.ok) {
        sendJson(res, 401, { ok: false, error: verified.error, code: verified.code });
        return true;
      }
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, 200, { ok: true, ticket: signSocketTicket(verified.payload) });
      return true;
    }

    // ── GET /doctors ──────────────────────────────────────────────────
    if (req.method === "GET" && path === "/doctors") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const doctors = await prisma.platformUser.findMany({
        where: { role: "DOCTOR" },
        include: { doctor: true },
        take: 30,
        orderBy: { createdAt: "desc" },
      });
      // One grouped query for every listed doctor, not one aggregate per doctor at once.
      const ratings = await prisma.doctorRating.groupBy({
        by: ["doctorId"],
        where: { doctorId: { in: doctors.map((u) => u.id) }, status: "APPROVED" },
        _avg: { score: true },
        _count: { score: true },
      });
      const ratingFor = new Map(ratings.map((r) => [r.doctorId, r]));
      sendJson(res, 200, {
        ok: true,
        doctors: doctors.map((u) => {
          const agg = ratingFor.get(u.id) ?? { _avg: { score: null }, _count: { score: 0 } };
          return {
            id: u.id,
            name: u.name,
            initials: initials(u.name),
            specialty: u.doctor?.specialty ?? "Physician",
            hospital: u.doctor?.hospital ?? "—",
            exp: `${u.doctor?.experience ?? 0} yrs`,
            rating: ((agg._avg.score ?? u.doctor?.rating ?? 0) / 1).toFixed(1),
            ratingOutOf: 10,
            ratingCount: agg._count.score ?? 0,
            consults: u.doctor?.totalConsults ?? 0,
            status: (u.doctor?.status ?? "ONLINE").toLowerCase(),
            verified: u.doctor?.verified ?? false,
            avatarUrl: u.doctor?.avatarUrl ?? null,
          };
        }),
      });
      return true;
    }

    // ── GET /care-team/organs ────────────────────────────────────────
    if (req.method === "GET" && path === "/care-team/organs") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const { ORGAN_CHIP_CATALOG, LABEL_FOR_ORGAN, SPECIALTIES_FOR_ORGAN } = await import("../care/organSpecialties.js");
      sendJson(res, 200, {
        ok: true,
        organs: ORGAN_CHIP_CATALOG.map((c) => ({
          ...c,
          specialty: LABEL_FOR_ORGAN[c.key] || c.name,
          specialties: SPECIALTIES_FOR_ORGAN[c.key] || [],
        })),
      });
      return true;
    }

    // ── GET /care-team/search-intent ─────────────────────────────────
    if (req.method === "GET" && path === "/care-team/search-intent") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, careSearchLimiter, auth.userId)) return true;
      const q = (url.searchParams.get("q") || "").trim();
      const { resolveSearchIntent, listSearchIntentSuggestions } = await import("../care/searchIntent.js");
      const suggestions = listSearchIntentSuggestions(q, 8);
      const intent = q.length >= 2 ? await resolveSearchIntent(q) : null;
      sendJson(res, 200, {
        ok: true,
        query: q,
        intent,
        suggestions,
        emptyReason:
          q.length >= 2 && !intent
            ? "Could not tell which body part that search refers to. Try naming a region or symptom (stomach, kidney, testis)."
            : undefined,
      });
      return true;
    }

    // ── GET /care-team/match ──────────────────────────────────────────
    if (req.method === "GET" && path === "/care-team/match") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, careMatchLimiter, auth.userId)) return true;
      const { buildCareTeamMatch } = await import("../care/careTeamMatch.js");
      const result = await buildCareTeamMatch({
        userId: auth.userId,
        diseaseSlug: url.searchParams.get("diseaseSlug") || undefined,
        diseaseName: url.searchParams.get("diseaseName") || undefined,
        labSummary: url.searchParams.get("labs") || undefined,
        organ: url.searchParams.get("organ") || undefined,
        specialties: url.searchParams.get("specialties")
          ? url.searchParams.get("specialties")!.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined,
        lat: url.searchParams.get("lat") ? Number(url.searchParams.get("lat")) : undefined,
        lng: url.searchParams.get("lng") ? Number(url.searchParams.get("lng")) : undefined,
        radiusKm: url.searchParams.get("radiusKm") ? Number(url.searchParams.get("radiusKm")) : undefined,
        state: url.searchParams.get("state") || undefined,
        coverage:
          url.searchParams.get("coverage") === "india"
            ? "india"
            : url.searchParams.get("coverage") === "nearby"
              ? "nearby"
              : undefined,
      });
      sendJson(res, 200, { ok: true, ...result });
      return true;
    }

    // ── GET /care-team/google-photo ──────────────────────────────────
    if (req.method === "GET" && path === "/care-team/google-photo") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, carePhotoLimiter, auth.userId)) return true;
      const { fetchGooglePlacePhoto } = await import("../care/googlePlaceMedia.js");
      const latRaw = url.searchParams.get("lat");
      const lngRaw = url.searchParams.get("lng");
      const photo = await fetchGooglePlacePhoto({
        name: url.searchParams.get("name") || "",
        city: url.searchParams.get("city") || "",
        state: url.searchParams.get("state") || undefined,
        lat: latRaw ? Number(latRaw) : undefined,
        lng: lngRaw ? Number(lngRaw) : undefined,
      });
      if (!photo) {
        // No photo (or no Google key): an empty answer, and the card keeps its initials.
        res.statusCode = 204;
        res.setHeader("Cache-Control", "private, max-age=3600");
        res.end();
        return true;
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", photo.contentType);
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.end(photo.body);
      return true;
    }

    // ── GET /board-leaves/daily ──────────────────────────────────────
    if (req.method === "GET" && path === "/board-leaves/daily") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, boardLeafLimiter, auth.userId)) return true;
      const { ensureDailyBoardLeaf } = await import("../care/dailyBoardLeaf.js");
      const { dayKeyLocal } = await import("../care/careTipsDaily.js");
      const dayKey = safeDayKey(url.searchParams.get("dayKey"), dayKeyLocal());
      const leaf = await ensureDailyBoardLeaf(dayKey);
      sendJson(res, 200, { ok: true, leaf });
      return true;
    }

    // ── GET /care-tips/daily ─────────────────────────────────────────
    if (req.method === "GET" && path === "/care-tips/daily") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const { getDailyCareTips, dayKeyLocal } = await import("../care/careTipsDaily.js");
      const limit = url.searchParams.get("limit") ? Number(url.searchParams.get("limit")) : 4;
      const dayKey = safeDayKey(url.searchParams.get("dayKey"), dayKeyLocal());
      let conditions: string[] = [];
      try {
        const patient = await prisma.platformPatient.findUnique({ where: { userId: auth.userId } });
        if (patient?.conditions?.length) conditions = patient.conditions;
      } catch {
        /* ignore */
      }
      const tips = await getDailyCareTips({
        userId: auth.userId,
        dayKey,
        limit: Number.isFinite(limit) ? Math.min(8, Math.max(1, limit)) : 4,
        conditions,
      });
      sendJson(res, 200, { ok: true, dayKey, tips });
      return true;
    }

    // ── POST /care-tips/use ──────────────────────────────────────────
    if (req.method === "POST" && path === "/care-tips/use") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const body = (await readBody<{ tipId?: string; visibleIds?: string[]; dayKey?: string }>(req)) || {};
      if (!body.tipId) {
        sendJson(res, 400, { ok: false, error: "tipId required" });
        return true;
      }
      const { markCareTipUsed, dayKeyLocal } = await import("../care/careTipsDaily.js");
      const result = await markCareTipUsed({
        userId: auth.userId,
        tipId: body.tipId,
        dayKey: safeDayKey(body.dayKey, dayKeyLocal()),
        visibleIds: Array.isArray(body.visibleIds) ? body.visibleIds : [],
      });
      sendJson(res, 200, { ok: true, ...result });
      return true;
    }

    // ── GET /patients ─────────────────────────────────────────────────
    if (req.method === "GET" && path === "/patients") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Only doctors can list patients." });
        return true;
      }
      // A doctor sees patients they have a care relationship with: an existing
      // consultation, or a board question they are already entitled to read.
      const patients = await prisma.platformUser.findMany({
        where: {
          role: "PATIENT",
          OR: [
            { consultsAs1: { some: { user2Id: auth.userId } } },
            { consultsAs2: { some: { user1Id: auth.userId } } },
            { posts: { some: { replies: { some: { doctorId: auth.userId } } } } },
          ],
        },
        include: { patient: true },
        take: 30,
        orderBy: { createdAt: "desc" },
      });
      sendJson(res, 200, {
        ok: true,
        patients: await Promise.all(
          patients.map(async (u) => {
            const agg = await prisma.patientRating.aggregate({
              where: { patientId: u.id, status: "APPROVED" },
              _avg: { score: true },
              _count: { score: true }
            });
            return {
              id: u.id,
              name: u.name,
              initials: initials(u.name),
              condition: u.patient?.conditions?.join(" · ") || "General consultation",
              age: u.patient?.age ? `${u.patient.age}` : "—",
              city: u.patient?.city ?? "—",
              status: "Active",
              rating: (agg._avg.score ?? 0).toFixed(1),
              ratingOutOf: 10,
              ratingCount: agg._count.score ?? 0
            };
          })
        ),
      });
      return true;
    }

    // ── GET /posts ────────────────────────────────────────────────────
    if (req.method === "GET" && path === "/posts") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const posts = await prisma.diseasePost.findMany({
        // Doctors can review every patient post; a patient only sees their own threads.
        where:
          auth.role === "DOCTOR"
            ? {}
            : { authorId: auth.userId },
        include: {
          author: { select: { name: true } },
          replies: {
            include: { doctor: { select: { id: true, name: true, doctor: { select: { specialty: true } } } } },
            orderBy: { createdAt: "asc" },
          },
          comments: {
            include: { author: { select: { id: true, name: true, role: true } } },
            orderBy: { createdAt: "asc" }
          },
          likes: { select: { userId: true } }
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      });
      sendJson(res, 200, { ok: true, posts: posts.map((p) => formatPost(p, auth.userId)) });
      return true;
    }

    // ── POST /posts ───────────────────────────────────────────────────
    if (req.method === "POST" && path === "/posts") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, boardWriteLimiter, auth.userId)) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Only patients can create board posts" });
        return true;
      }

      const body = await readBody<{ title: string; body: string; tags?: string[] }>(req);
      if (!body?.title?.trim() || !body.body?.trim()) {
        sendJson(res, 400, { ok: false, error: "title and body required" });
        return true;
      }
      if (body.title.trim().length > 200) {
        sendJson(res, 400, { ok: false, error: "title must be 200 characters or fewer" });
        return true;
      }
      if (body.body.trim().length > 5000) {
        sendJson(res, 400, { ok: false, error: "body must be 5000 characters or fewer" });
        return true;
      }
      const tags = normalizePostTags(body.tags);
      if (tags.length === 0) {
        sendJson(res, 400, { ok: false, error: "Select at least one tag" });
        return true;
      }

      const post = await prisma.diseasePost.create({
        data: {
          title: body.title.trim(),
          body: body.body.trim(),
          tags,
          visibility: "DOCTORS_ONLY",
          authorId: auth.userId,
        },
        include: {
          author: { select: { name: true } },
          replies: {
            include: { doctor: { select: { id: true, name: true, doctor: { select: { specialty: true } } } } },
          },
          comments: {
            include: { author: { select: { id: true, name: true, role: true } } },
            orderBy: { createdAt: "asc" }
          },
          likes: { select: { userId: true } }
        },
      });

      sendJson(res, 201, { ok: true, post: formatPost(post) });
      return true;
    }

    // ── POST /posts/:id/comment ───────────────────────────────────────
    const commentMatch = path.match(/^\/posts\/([^/]+)\/comment$/);
    if (req.method === "POST" && commentMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, boardWriteLimiter, auth.userId)) return true;
      const postId = commentMatch[1]!;
      const body = await readBody<{ body: string }>(req);
      if (!body?.body?.trim()) {
        sendJson(res, 400, { ok: false, error: "comment body required" });
        return true;
      }
      if (body.body.trim().length > 2000) {
        sendJson(res, 400, { ok: false, error: "comment must be 2000 characters or fewer" });
        return true;
      }
      // Mirror the GET /posts visibility rule: doctors see every thread, a
      // patient only their own. Without this a patient could comment on a
      // stranger's post by guessing its id.
      const commentablePost = await prisma.diseasePost.findFirst({
        where: auth.role === "DOCTOR" ? { id: postId } : { id: postId, authorId: auth.userId },
        select: { id: true },
      });
      if (!commentablePost) {
        sendJson(res, 404, { ok: false, error: "Post not found" });
        return true;
      }
      const comment = await prisma.postComment.create({
        data: { postId, authorId: auth.userId, body: body.body.trim() },
        include: { author: { select: { id: true, name: true, role: true } } }
      });
      sendJson(res, 201, {
        ok: true,
        comment: {
          id: comment.id,
          authorId: comment.author.id,
          author: comment.author.name,
          role: comment.author.role.toLowerCase(),
          initials: initials(comment.author.name),
          text: comment.body,
          time: comment.createdAt.toLocaleString()
        }
      });
      return true;
    }

    // ── POST /posts/:id/like ──────────────────────────────────────────
    const likeMatch = path.match(/^\/posts\/([^/]+)\/like$/);
    if (req.method === "POST" && likeMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, boardLikeLimiter, auth.userId)) return true;
      const postId = likeMatch[1]!;
      if (!(await prisma.diseasePost.findUnique({ where: { id: postId }, select: { id: true } }))) {
        sendJson(res, 404, { ok: false, error: "Post not found" });
        return true;
      }
      const existing = await prisma.postLike.findUnique({
        where: { postId_userId: { postId, userId: auth.userId } }
      });
      if (existing) {
        await prisma.postLike.delete({ where: { id: existing.id } });
      } else {
        await prisma.postLike.create({ data: { postId, userId: auth.userId } });
      }
      const likes = await prisma.postLike.count({ where: { postId } });
      sendJson(res, 200, { ok: true, liked: !existing, likes });
      return true;
    }

    // ── POST /posts/:id/reply ─────────────────────────────────────────
    const replyMatch = path.match(/^\/posts\/([^/]+)\/reply$/);
    if (req.method === "POST" && replyMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, boardWriteLimiter, auth.userId)) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Only doctors can reply" });
        return true;
      }

      const postId = replyMatch[1]!;
      const body = await readBody<{ body: string }>(req);
      if (!body?.body?.trim()) {
        sendJson(res, 400, { ok: false, error: "body required" });
        return true;
      }
      if (body.body.trim().length > 2000) {
        sendJson(res, 400, { ok: false, error: "reply must be 2000 characters or fewer" });
        return true;
      }

      const replyPost = await prisma.diseasePost.findUnique({
        where: { id: postId },
        select: { id: true },
      });
      if (!replyPost) {
        sendJson(res, 404, { ok: false, error: "Post not found" });
        return true;
      }

      const reply = await prisma.doctorReply.create({
        data: { postId, doctorId: auth.userId, body: body.body.trim() },
        include: { doctor: { select: { name: true, doctor: { select: { specialty: true } } } } },
      });

      await prisma.platformDoctor.updateMany({
        where: { userId: auth.userId },
        data: { totalConsults: { increment: 1 } },
      });

      sendJson(res, 201, {
        ok: true,
        reply: {
          id: reply.id,
          doctorId: reply.doctorId,
          doctor: reply.doctor.name,
          specialty: reply.doctor.doctor?.specialty ?? "Physician",
          initials: initials(reply.doctor.name),
          text: reply.body,
          time: reply.createdAt.toLocaleString(),
        },
      });
      return true;
    }

    // ── POST /tips (retired unpaid shortcut) ──────────────────────────
    if (req.method === "POST" && path === "/tips") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      sendJson(res, 410, {
        ok: false,
        error: "Unpaid tips are retired. Use POST /tips/order to start a paid tip.",
      });
      return true;
    }

    // ── POST /tips/order: start a tip payment (Stripe, Razorpay, or a labelled sandbox test) ──
    if (req.method === "POST" && path === "/tips/order") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const provider = activePaymentProvider();
      if (!provider) {
        sendJson(res, 503, PAYMENTS_UNAVAILABLE);
        return true;
      }
      if (paymentRateLimited(res, auth.userId)) return true;
      const body = await readBody<{ receiverId?: unknown; amount?: unknown; replyId?: unknown; note?: unknown }>(req);
      const amount = body?.amount;
      if (typeof body?.receiverId !== "string" || typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > MAX_TIP_INR) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: `receiverId and a whole-rupee amount from 1 to ${MAX_TIP_INR} are required` });
        return true;
      }
      if (body.receiverId === auth.userId) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "You cannot tip yourself." });
        return true;
      }
      const receiver = await prisma.platformUser.findUnique({ where: { id: body.receiverId }, select: { role: true } });
      if (receiver?.role !== "DOCTOR") {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "Tips go to doctors only." });
        return true;
      }
      const replyId = typeof body.replyId === "string" && body.replyId ? body.replyId : undefined;
      if (replyId && !(await prisma.doctorReply.findUnique({ where: { id: replyId }, select: { id: true } }))) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "Unknown reply." });
        return true;
      }
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 280) || undefined : undefined;
      const origin = platformOrigin(req);

      if (provider === "sandbox") {
        // Test payment: the tip waits for the person to confirm a "Test payment"
        // dialog (POST /tips/sandbox/complete). No provider, no money.
        const tip = await prisma.platformTip.create({
          data: {
            giverId: auth.userId,
            receiverId: body.receiverId,
            amount,
            replyId,
            note,
            currency: "INR",
            status: "CREATED",
            gatewayOrderId: `${SANDBOX_SESSION_PREFIX}${randomBytes(12).toString("hex")}`,
          },
        });
        sendJson(res, 200, { ok: true, sandbox: true, tipId: tip.id, orderId: tip.gatewayOrderId, amount, currency: "INR" });
        return true;
      }

      if (provider === "stripe") {
        const tip = await prisma.platformTip.create({
          data: {
            giverId: auth.userId,
            receiverId: body.receiverId,
            amount,
            replyId,
            note,
            currency: "INR",
            status: "CREATED",
          },
        });
        try {
          const user = await prisma.platformUser.findUnique({
            where: { id: auth.userId },
            select: { email: true },
          });
          const customerId = await getOrCreateStripeCustomer(auth.userId);
          const session = await createStripeCheckoutSession({
            amountInr: amount,
            tipId: tip.id,
            description: note?.slice(0, 80) || "Thank-you tip to a Soft Wellness doctor",
            successUrl: `${origin}/platform?panel=billing&billing=success&session_id={CHECKOUT_SESSION_ID}`,
            cancelUrl: `${origin}/platform?panel=billing&billing=cancel`,
            customerEmail: user?.email,
            customerId: customerId ?? undefined,
          });
          if (!session?.id) {
            sendJson(res, 502, { ok: false, error: "Stripe session not created" });
            return true;
          }
          sendJson(res, 200, {
            ok: true,
            stripe: true,
            tipId: tip.id,
            url: session.url,
            sessionId: session.id,
            publishableKey: stripePublishableKey(),
            amount,
            currency: "INR",
          });
        } catch (e) {
          console.error("[tips/order] stripe", e);
          await prisma.platformTip.delete({ where: { id: tip.id } }).catch(() => {});
          sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be started. Please try again." });
        }
        return true;
      }

      // Razorpay: the tip exists first, so its order carries the tip id and is
      // bound to it; verification later accepts only this order.
      const tip = await prisma.platformTip.create({
        data: { giverId: auth.userId, receiverId: body.receiverId, amount, replyId, note, currency: "INR", status: "CREATED" },
      });
      try {
        const order = await createRazorpayOrder(amount, `tip_${tip.id}`, { tipId: tip.id });
        if (!order?.id) throw new Error("no order id");
        await prisma.platformTip.update({ where: { id: tip.id }, data: { gatewayOrderId: order.id } });
        sendJson(res, 200, { ok: true, tipId: tip.id, orderId: order.id, keyId: razorpayKeyId(), amount, currency: "INR" });
      } catch (e) {
        console.error("[tips/order] razorpay", e);
        await prisma.platformTip.delete({ where: { id: tip.id } }).catch(() => {});
        sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be started. Please try again." });
      }
      return true;
    }

    // ── POST /tips/sandbox/complete: finish a test tip (sandbox mode only) ──
    // Marks the record as a test payment (gatewayPaymentId "sandbox_…"); every
    // screen labels it, and production never runs in sandbox mode.
    if (req.method === "POST" && path === "/tips/sandbox/complete") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (!sandboxPayments()) {
        sendJson(res, 503, PAYMENTS_UNAVAILABLE);
        return true;
      }
      if (paymentRateLimited(res, auth.userId)) return true;
      const body = await readBody<{ tipId?: unknown; orderId?: unknown }>(req);
      if (typeof body?.tipId !== "string" || typeof body.orderId !== "string") {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "tipId and orderId are required" });
        return true;
      }
      const tip = await prisma.platformTip.findFirst({ where: { id: body.tipId, giverId: auth.userId } });
      if (!tip) {
        sendJson(res, 404, { ok: false, error: "Tip not found" });
        return true;
      }
      if (tip.status !== "CREATED") {
        sendJson(res, 409, { ok: false, code: "already_settled", error: "This tip is not awaiting payment." });
        return true;
      }
      if (!tip.gatewayOrderId?.startsWith(SANDBOX_SESSION_PREFIX) || tip.gatewayOrderId !== body.orderId) {
        sendJson(res, 400, { ok: false, code: "order_mismatch", error: "This payment belongs to a different order." });
        return true;
      }
      if (!(await markTipPaid(tip.id, `${SANDBOX_PAYMENT_PREFIX}${randomBytes(12).toString("hex")}`))) {
        sendJson(res, 409, { ok: false, code: "already_settled", error: "This tip is not awaiting payment." });
        return true;
      }
      sendJson(res, 200, { ok: true, tipId: tip.id, status: "PAID", testPayment: true });
      return true;
    }

    // ── POST /tips/verify: confirm a Razorpay payment for this tip ──
    // The checkout signature proves Razorpay issued the payment for *an* order;
    // the tip's own order id, its unpaid state and Razorpay's record of the
    // amount prove it paid for *this* tip (roadmap test 15).
    if (req.method === "POST" && path === "/tips/verify") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (!paymentsAvailable("razorpay")) {
        sendJson(res, 503, PAYMENTS_UNAVAILABLE);
        return true;
      }
      if (paymentRateLimited(res, auth.userId)) return true;
      const body = await readBody<{
        tipId?: string;
        razorpay_order_id?: string;
        razorpay_payment_id?: string;
        razorpay_signature?: string;
      }>(req);
      if (!body?.tipId || !body.razorpay_order_id || !body.razorpay_payment_id || !body.razorpay_signature) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "tipId and the Razorpay order, payment and signature are required" });
        return true;
      }
      const existing = await prisma.platformTip.findFirst({ where: { id: body.tipId, giverId: auth.userId } });
      if (!existing) {
        sendJson(res, 404, { ok: false, error: "Tip not found" });
        return true;
      }
      if (existing.status !== "CREATED") {
        sendJson(res, 409, { ok: false, code: "already_settled", error: "This tip is not awaiting payment." });
        return true;
      }
      if (!existing.gatewayOrderId || existing.gatewayOrderId !== body.razorpay_order_id) {
        sendJson(res, 400, { ok: false, code: "order_mismatch", error: "This payment belongs to a different order." });
        return true;
      }
      if (!verifyRazorpaySignature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature)) {
        sendJson(res, 400, { ok: false, code: "bad_signature", error: "Signature verification failed" });
        return true;
      }
      try {
        const payment = await fetchRazorpayPayment(body.razorpay_payment_id);
        const matches = payment.order_id === existing.gatewayOrderId && payment.amount === existing.amount * 100 && payment.currency === existing.currency;
        if (matches && payment.status === "authorized") {
          // Authorized is not paid yet: the money moves at capture, and the
          // payment.captured webhook settles the tip then.
          sendJson(res, 202, { ok: true, pending: true, tipId: existing.id, status: "CREATED" });
          return true;
        }
        if (!matches) {
          sendJson(res, 400, { ok: false, code: "amount_mismatch", error: "The payment does not match this tip." });
          return true;
        }
        // Only a captured payment is money received (failed, refunded and the rest are not).
        if (payment.status !== "captured") {
          sendJson(res, 400, { ok: false, code: "payment_not_completed", error: "The payment was not completed." });
          return true;
        }
      } catch (e) {
        console.error("[tips/verify] razorpay lookup", e);
        sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be confirmed. Please try again." });
        return true;
      }
      if (!(await markTipPaid(existing.id, body.razorpay_payment_id))) {
        // Settled meanwhile (the webhook won the race); a different payment id is a second payment.
        const now = await prisma.platformTip.findUnique({ where: { id: existing.id }, select: { status: true, gatewayPaymentId: true } });
        if (now?.status === "PAID" && now.gatewayPaymentId !== body.razorpay_payment_id) {
          reportPaidTwice("tip", existing.id, now.gatewayPaymentId, body.razorpay_payment_id);
        }
        sendJson(res, 409, { ok: false, code: "already_settled", error: "This tip is not awaiting payment." });
        return true;
      }
      sendJson(res, 200, { ok: true, tipId: existing.id, status: "PAID" });
      return true;
    }

    // ── GET /tips/received ────────────────────────────────────────────
    if (req.method === "GET" && path === "/tips/received") {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      // Started-but-unpaid tips are not money received.
      const tips = await prisma.platformTip.findMany({
        where: { receiverId: auth.userId, status: "PAID" },
        include: { giver: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      });

      // Test tips (sandbox, or pre-Phase 3c rows no provider confirmed) are listed and labelled, never totalled as money.
      const total = tips.filter((t) => !isTestTip(t)).reduce((s, t) => s + t.amount, 0);
      const testTotal = tips.filter((t) => isTestTip(t)).reduce((s, t) => s + t.amount, 0);
      sendJson(res, 200, {
        ok: true,
        tips: tips.map((t) => ({
          id: t.id,
          patient: t.giver.name,
          initials: initials(t.giver.name),
          amount: `₹${t.amount}`,
          testPayment: isTestTip(t),
          type: t.note ?? "Tip",
          time: t.createdAt.toLocaleString(),
        })),
        total,
        testTotal,
      });
      return true;
    }

    // ── GET /desk-props/daily — clinic-desk pen/plant/leaf for today ─
    if (req.method === "GET" && path === "/desk-props/daily") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, deskPropsLimiter, auth.userId)) return true;
      const dayKey = safeDayKey(url.searchParams.get("dayKey"), dayKeyLocal());
      const scene = await ensureDailyDeskScene(dayKey);
      sendJson(res, 200, { ok: true, scene });
      return true;
    }

    // ── GET /desk-props/plans — stored recipes + assets ─
    if (req.method === "GET" && path === "/desk-props/plans") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, deskPropsLimiter, auth.userId)) return true;
      try {
        const plans = await listDeskPropPlans();
        sendJson(res, 200, { ok: true, plans });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: (e as Error).message || "Could not list desk prop plans" });
      }
      return true;
    }

    // ── GET /desk-props/file/:date/:name — generated daily cutouts ─
    {
      const m = path.match(/^\/desk-props\/file\/([^/]+)\/([^/]+)$/);
      if (req.method === "GET" && m) {
        if (rateLimited(res, deskPropsLimiter.check(callerKey(req)))) return true;
        const filePath = resolveDeskPropFile(m[1]!, m[2]!);
        if (!filePath) {
          sendJson(res, 404, { ok: false, error: "Desk prop file not found" });
          return true;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", mimeForDeskPropFile(m[2]!));
        res.setHeader("Cache-Control", "public, max-age=86400");
        fs.createReadStream(filePath).pipe(res);
        return true;
      }
    }

    // ── GET /billing/scene — day-stable lifestyle props (leaf/plate/linen) ─
    if (req.method === "GET" && path === "/billing/scene") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, billingSceneLimiter, auth.userId)) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patient billing only" });
        return true;
      }
      const scene = await ensureBillingScene();
      sendJson(res, 200, { ok: true, ...scene });
      return true;
    }

    // ── GET /billing/scene/file/:date/:name — public scene asset serve ─
    {
      const m = path.match(/^\/billing\/scene\/file\/([^/]+)\/([^/]+)$/);
      if (req.method === "GET" && m) {
        if (rateLimited(res, billingSceneLimiter.check(callerKey(req)))) return true;
        const filePath = resolveBillingSceneFile(m[1]!, m[2]!);
        if (!filePath) {
          sendJson(res, 404, { ok: false, error: "Scene file not found" });
          return true;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", mimeForSceneFile(m[2]!));
        res.setHeader("Cache-Control", "public, max-age=86400");
        fs.createReadStream(filePath).pipe(res);
        return true;
      }
    }

    // ── GET /billing/config ───────────────────────────────────────────
    if (req.method === "GET" && path === "/billing/config") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      sendJson(res, 200, {
        ok: true,
        stripeConfigured: paymentsAvailable("stripe"),
        paymentsAvailable: paymentsAvailable(),
        payments: paymentsStatus(),
        publishableKey: stripePublishableKey(),
      });
      return true;
    }

    // ── GET /billing/invoices ─────────────────────────────────────────
    if (req.method === "GET" && path === "/billing/invoices") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patient billing only" });
        return true;
      }
      await ensurePatientInvoices(auth.userId);
      const invoices = await prisma.platformInvoice.findMany({
        where: { patientId: auth.userId },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: {
          consultation: {
            include: {
              user1: { select: { id: true, name: true, role: true, doctor: { select: { specialty: true } } } },
              user2: { select: { id: true, name: true, role: true, doctor: { select: { specialty: true } } } },
            },
          },
          tip: { include: { receiver: { select: { name: true } } } },
        },
      });
      sendJson(res, 200, {
        ok: true,
        invoices: invoices.map((inv) => {
          let doctorName: string | null = null;
          let doctorSpecialty: string | null = null;
          if (inv.consultation) {
            const other =
              inv.consultation.user1Id === auth.userId
                ? inv.consultation.user2
                : inv.consultation.user1;
            if (other.role === "DOCTOR") {
              doctorName = other.name;
              doctorSpecialty = other.doctor?.specialty ?? null;
            }
          } else if (inv.tip?.receiver?.name) {
            doctorName = inv.tip.receiver.name;
          }
          return {
            id: inv.id,
            shortId: `INV-${inv.createdAt.getFullYear()}-${inv.id.slice(-4).toUpperCase()}`,
            type: inv.type,
            description: inv.description,
            amount: inv.amount,
            currency: inv.currency,
            status: inv.status,
            testPayment: isTestInvoice(inv, inv.tip),
            // VOID, but a payment reached it after it was cancelled: that money is owed back.
            refundDue: invoiceRefundDue(inv),
            date: inv.createdAt.toISOString(),
            consultationId: inv.consultationId,
            tipId: inv.tipId,
            doctorName,
            doctorSpecialty,
          };
        }),
      });
      return true;
    }

    // ── GET /billing/summary ──────────────────────────────────────────
    if (req.method === "GET" && path === "/billing/summary") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patient billing only" });
        return true;
      }
      await ensurePatientInvoices(auth.userId);
      const start = new Date();
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      const monthInvoices = await prisma.platformInvoice.findMany({
        where: { patientId: auth.userId, createdAt: { gte: start }, status: "PAID" },
        include: { tip: { select: { status: true, gatewayPaymentId: true } } },
      });
      // Money a provider confirmed only: test payments are counted apart, VOID is neither paid nor due.
      const breakdown = { CONSULTATION: 0, LAB: 0, TIP: 0 };
      let testTotal = 0;
      for (const inv of monthInvoices) {
        if (isTestInvoice(inv, inv.tip)) {
          testTotal += inv.amount;
        } else if (inv.type in breakdown) {
          breakdown[inv.type as keyof typeof breakdown] += inv.amount;
        }
      }
      const total = breakdown.CONSULTATION + breakdown.LAB + breakdown.TIP;
      const dueRows = await prisma.platformInvoice.findMany({
        where: { patientId: auth.userId, status: { in: ["DUE", "OVERDUE"] } },
      });
      const amountDue = dueRows.reduce((s, r) => s + r.amount, 0);
      sendJson(res, 200, {
        ok: true,
        summary: {
          total,
          testTotal,
          amountDue,
          breakdown,
          monthLabel: start.toLocaleString("en-IN", { month: "long", year: "numeric" }),
          allUpToDate: amountDue === 0,
        },
        publishableKey: stripePublishableKey(),
        stripeConfigured: paymentsAvailable("stripe"),
        paymentsAvailable: paymentsAvailable(),
        payments: paymentsStatus(),
      });
      return true;
    }

    // ── GET /billing/tips — tips given by patient ─────────────────────
    if (req.method === "GET" && path === "/billing/tips") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      // Tips that were started but never paid are not part of anyone's billing.
      const tips = await prisma.platformTip.findMany({
        where: { giverId: auth.userId, status: "PAID" },
        include: { receiver: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 30,
      });
      sendJson(res, 200, {
        ok: true,
        tips: tips.map((t) => ({
          id: t.id,
          provider: t.receiver.name,
          amount: t.amount,
          note: t.note ?? "",
          status: t.status,
          testPayment: isTestTip(t),
          date: t.createdAt.toISOString(),
        })),
      });
      return true;
    }

    // ── POST /billing/checkout: Stripe Checkout, or a labelled sandbox test payment ──
    if (req.method === "POST" && path === "/billing/checkout") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patient billing only" });
        return true;
      }
      // Without a payment provider nothing is charged and nothing becomes paid (roadmap test 16).
      if (!paymentsAvailable("stripe") && !sandboxPayments()) {
        sendJson(res, 503, PAYMENTS_UNAVAILABLE);
        return true;
      }
      if (paymentRateLimited(res, auth.userId)) return true;
      const body = await readBody<{ invoiceId: string; successUrl?: string; cancelUrl?: string }>(req);
      if (!body?.invoiceId) {
        sendJson(res, 400, { ok: false, error: "invoiceId required" });
        return true;
      }
      const invoice = await prisma.platformInvoice.findFirst({
        where: { id: body.invoiceId, patientId: auth.userId },
      });
      if (!invoice) {
        sendJson(res, 404, { ok: false, error: "Invoice not found" });
        return true;
      }
      if (invoice.status === INVOICE_VOID) {
        sendJson(res, 400, { ok: false, code: "invoice_void", error: "This invoice was cancelled and cannot be paid." });
        return true;
      }
      if (invoice.status !== "DUE" && invoice.status !== "OVERDUE") {
        sendJson(res, 400, { ok: false, error: "Invoice is not payable" });
        return true;
      }
      if (!Number.isInteger(invoice.amount) || invoice.amount < 1) {
        sendJson(res, 400, { ok: false, error: "Invoice is not payable" });
        return true;
      }
      const user = await prisma.platformUser.findUnique({
        where: { id: auth.userId },
        select: { email: true },
      });
      if (sandboxPayments()) {
        // Test payment: a sandbox session the person confirms in a "Test payment"
        // dialog (POST /billing/sandbox/complete). No provider, no money.
        const sessionId = `${SANDBOX_SESSION_PREFIX}${randomBytes(12).toString("hex")}`;
        await prisma.platformInvoice.update({ where: { id: invoice.id }, data: { stripeSessionId: sessionId } });
        sendJson(res, 200, { ok: true, sandbox: true, sessionId, invoiceId: invoice.id, amount: invoice.amount, currency: invoice.currency });
        return true;
      }
      const origin = platformOrigin(req);
      const successUrl = sameOriginUrl(
        req,
        body.successUrl,
        `${origin}/platform?panel=billing&billing=success&session_id={CHECKOUT_SESSION_ID}&invoice=${invoice.id}`
      );
      const cancelUrl = sameOriginUrl(req, body.cancelUrl, `${origin}/platform?panel=billing&billing=cancel`);

      // The Stripe session this invoice was last sent to (a sandbox "sbx_" id is not one).
      const storedSessionId = invoice.stripeSessionId?.startsWith("cs_") ? invoice.stripeSessionId : null;
      let stored: StripeCheckoutSession | null = null;
      if (storedSessionId) {
        try {
          stored = await retrieveCheckoutSession(storedSessionId);
        } catch (e) {
          if (!isMissingStripeObject(e)) {
            // Unknown state (timeout, network, Stripe 5xx): the person may already have paid
            // through it, so no second session is opened.
            console.error("[billing/checkout] stored session lookup", e);
            sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be started. Please try again." });
            return true;
          }
          // Stripe has no such session under the current keys (one made with test keys before a
          // switch to live, or another account): nothing can be paid through it, so a new one is opened.
          console.warn(`[billing/checkout] stored session ${storedSessionId} of invoice ${invoice.id} is unknown to Stripe; opening a new one`);
        }
      }
      if (stored) {
        const sameInvoice = stored.metadata?.invoiceId === invoice.id && stripeSessionMatches(stored, invoice.amount, invoice.currency);
        if (sessionPaysInvoice(stored, invoice)) {
          // Paid already (the webhook or the redirect has not landed yet): record it, take no second payment.
          await markInvoicePaidFromStripe(invoice.id, stored.id, paymentIntentId(stored));
          sendJson(res, 200, { ok: true, alreadyPaid: true, invoiceId: invoice.id, status: "PAID" });
          return true;
        }
        if (stored.status === "complete" && stored.payment_status === "unpaid" && sameInvoice) {
          // A delayed method (a bank debit and the like) completes the session before the money
          // arrives. While it may still settle, a second session could take the money twice.
          const pi = paymentIntentId(stored);
          let piStatus: string | undefined;
          try {
            piStatus = pi ? (await retrievePaymentIntent(pi)).status : undefined;
          } catch (e) {
            console.error("[billing/checkout] stored payment lookup", e);
            sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be started. Please try again." });
            return true;
          }
          // Failed or cancelled: the person may pay again. Anything else may still settle.
          if (piStatus !== "requires_payment_method" && piStatus !== "canceled") {
            sendJson(res, 409, {
              ok: false,
              code: "payment_pending",
              error: "A payment for this invoice is still being processed. The invoice is marked paid once it clears.",
            });
            return true;
          }
        }
        if (stored.status === "open") {
          // An open session is reused, so two clicks or two tabs cannot pay twice,
          // unless it is for another amount or about to expire.
          const fresh = !stored.expires_at || stored.expires_at * 1000 - Date.now() > CHECKOUT_REUSE_MIN_MS;
          if (sameInvoice && stored.url && fresh) {
            sendJson(res, 200, { ok: true, url: stored.url, sessionId: stored.id, publishableKey: stripePublishableKey() });
            return true;
          }
          // Close it first, so it can never be paid next to the new one.
          try {
            await expireCheckoutSession(stored.id);
          } catch (e) {
            console.error("[billing/checkout] expire stored session", e);
            sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be started. Please try again." });
            return true;
          }
        }
      }

      try {
        const customerId = await getOrCreateStripeCustomer(auth.userId);
        const session = await createStripeCheckoutSession({
          amountInr: invoice.amount,
          currency: invoice.currency,
          invoiceId: invoice.id,
          description: invoice.description,
          successUrl,
          cancelUrl,
          customerEmail: user?.email,
          customerId: customerId ?? undefined,
          idempotencyKey: `checkout_${invoice.id}_${invoice.amount}_${invoice.stripeSessionId ?? "first"}`,
        });
        if (!session?.id || !session.url) {
          sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be started. Please try again." });
          return true;
        }
        await prisma.platformInvoice.update({
          where: { id: invoice.id },
          data: { stripeSessionId: session.id },
        });
        sendJson(res, 200, {
          ok: true,
          url: session.url,
          sessionId: session.id,
          publishableKey: stripePublishableKey(),
        });
      } catch (e) {
        console.error("[billing/checkout]", e);
        sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be started. Please try again." });
      }
      return true;
    }

    // ── POST /billing/sandbox/complete: finish a test payment (sandbox mode only) ──
    if (req.method === "POST" && path === "/billing/sandbox/complete") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patient billing only" });
        return true;
      }
      if (!sandboxPayments()) {
        sendJson(res, 503, PAYMENTS_UNAVAILABLE);
        return true;
      }
      if (paymentRateLimited(res, auth.userId)) return true;
      const body = await readBody<{ sessionId?: unknown }>(req);
      if (typeof body?.sessionId !== "string" || !body.sessionId.startsWith(SANDBOX_SESSION_PREFIX)) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: "sessionId required" });
        return true;
      }
      const invoice = await prisma.platformInvoice.findFirst({ where: { stripeSessionId: body.sessionId, patientId: auth.userId } });
      if (!invoice) {
        sendJson(res, 404, { ok: false, error: "Invoice not found" });
        return true;
      }
      if (!(await markInvoicePaidFromStripe(invoice.id, body.sessionId, `${SANDBOX_PAYMENT_PREFIX}${randomBytes(12).toString("hex")}`))) {
        sendJson(res, 409, { ok: false, code: "already_settled", error: "This invoice is not awaiting payment." });
        return true;
      }
      sendJson(res, 200, { ok: true, invoiceId: invoice.id, status: "PAID", testPayment: true });
      return true;
    }

    // ── POST /billing/verify — confirm Checkout Session after redirect ─
    if (req.method === "POST" && path === "/billing/verify") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (!paymentsAvailable("stripe")) {
        sendJson(res, 503, PAYMENTS_UNAVAILABLE);
        return true;
      }
      if (paymentRateLimited(res, auth.userId)) return true;
      const body = await readBody<{ sessionId: string }>(req);
      if (typeof body?.sessionId !== "string" || !/^cs_[A-Za-z0-9_]{6,200}$/.test(body.sessionId)) {
        sendJson(res, 400, { ok: false, error: "sessionId required" });
        return true;
      }
      try {
        const session = await retrieveCheckoutSession(body.sessionId);
        if (session.payment_status !== "paid") {
          sendJson(res, 400, { ok: false, error: "Payment not completed" });
          return true;
        }
        const pi = paymentIntentId(session);
        const meta = session.metadata || {};
        const invoiceId =
          meta.invoiceId ||
          (typeof session.client_reference_id === "string" && !meta.tipId ? session.client_reference_id : null);
        const tipId = meta.tipId || null;

        if (invoiceId) {
          const inv = await prisma.platformInvoice.findFirst({
            where: { id: invoiceId, patientId: auth.userId },
          });
          if (!inv) {
            sendJson(res, 404, { ok: false, error: "Invoice not found" });
            return true;
          }
          if (inv.status === INVOICE_VOID) {
            // Money moved for a cancelled invoice: it stays VOID and the payment is kept on it as a refund due.
            await recordPaymentOnVoidInvoice(inv.id, session.id, pi);
            sendJson(res, 409, {
              ok: false,
              code: "invoice_void",
              refundDue: true,
              error: "This invoice was cancelled, so the payment was not applied to it. It is marked for a refund.",
            });
            return true;
          }
          if (!stripeSessionMatches(session, inv.amount, inv.currency)) {
            sendJson(res, 400, { ok: false, code: "amount_mismatch", error: "The payment does not match this invoice." });
            return true;
          }
          if (!(await markInvoicePaidFromStripe(invoiceId, session.id, pi)) && inv.status === "PAID" && inv.stripeSessionId !== session.id) {
            reportPaidTwice("invoice", inv.id, inv.stripePaymentIntentId ?? inv.stripeSessionId, pi ?? session.id);
          }
          const now = await prisma.platformInvoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
          sendJson(res, 200, { ok: true, kind: "invoice", invoiceId, status: now?.status ?? "PAID" });
          return true;
        }
        if (tipId) {
          const tip = await prisma.platformTip.findFirst({
            where: { id: tipId, giverId: auth.userId },
          });
          if (!tip) {
            sendJson(res, 404, { ok: false, error: "Tip not found" });
            return true;
          }
          if (!stripeSessionMatches(session, tip.amount, tip.currency)) {
            sendJson(res, 400, { ok: false, code: "amount_mismatch", error: "The payment does not match this tip." });
            return true;
          }
          // A confirmed tip always carries a provider id (a tip without one reads as an unconfirmed legacy row).
          if (!(await markTipPaid(tipId, pi ?? session.id)) && tip.status === "PAID" && tip.gatewayPaymentId !== (pi ?? session.id)) {
            reportPaidTwice("tip", tip.id, tip.gatewayPaymentId, pi ?? session.id);
          }
          sendJson(res, 200, { ok: true, kind: "tip", tipId, status: "PAID" });
          return true;
        }
        sendJson(res, 400, { ok: false, error: "Unknown payment session" });
      } catch (e) {
        console.error("[billing/verify]", e);
        sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The payment could not be confirmed. Please try again." });
      }
      return true;
    }

    // ── POST /billing/portal — Stripe Customer Portal ─────────────────
    if (req.method === "POST" && path === "/billing/portal") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patient billing only" });
        return true;
      }
      if (!paymentsAvailable("stripe")) {
        sendJson(res, 503, PAYMENTS_UNAVAILABLE);
        return true;
      }
      if (paymentRateLimited(res, auth.userId)) return true;
      const body = await readBody<{ returnUrl?: string }>(req);
      const origin = platformOrigin(req);
      const returnUrl = sameOriginUrl(req, body?.returnUrl, `${origin}/platform?panel=billing`);
      try {
        const customerId = await getOrCreateStripeCustomer(auth.userId);
        if (!customerId) {
          sendJson(res, 400, { ok: false, error: "Could not create Stripe customer" });
          return true;
        }
        const portal = await createBillingPortalSession(customerId, returnUrl);
        sendJson(res, 200, { ok: true, url: portal.url });
      } catch (e) {
        console.error("[billing/portal]", e);
        sendJson(res, 502, { ok: false, code: "payment_provider_error", error: "The billing portal could not be opened. Please try again." });
      }
      return true;
    }

    // ── POST /billing/webhook — Stripe events ─────────────────────────
    // Signed (every environment), fresh (5 minutes) and handled once per event
    // id; a session marks something paid only when Stripe says it is paid and
    // the amount and currency are what was billed (roadmap test 17).
    if (req.method === "POST" && path === "/billing/webhook") {
      const raw = await readRawBody(req);
      const check = verifyStripeWebhook(raw, String(req.headers["stripe-signature"] || ""));
      if (!check.ok) {
        if (check.reason === "missing_secret") {
          sendJson(res, 503, { ok: false, code: "webhook_unconfigured", error: "Webhook signing is not configured." });
        } else {
          sendJson(res, 400, { ok: false, code: `webhook_${check.reason}`, error: "Invalid Stripe signature" });
        }
        return true;
      }
      let event: { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
      try {
        event = JSON.parse(raw.toString("utf8")) as typeof event;
      } catch {
        sendJson(res, 400, { ok: false, error: "Invalid JSON" });
        return true;
      }
      if (typeof event.id !== "string" || typeof event.type !== "string") {
        sendJson(res, 400, { ok: false, error: "Invalid event" });
        return true;
      }
      const eventId = event.id;
      const eventType = event.type;
      const obj = event.data?.object || {};
      let outcome: { duplicate: boolean; paidTip: PlatformTip | null };
      try {
        // The event is recorded and handled in one transaction: a failure (or a crash) part-way
        // rolls both back, so Stripe's retry is processed instead of being taken for a replay.
        outcome = await prisma.$transaction(async (tx) => {
          if (!(await firstSightOfEvent(tx, "stripe", eventId, eventType))) return { duplicate: true, paidTip: null };
          let paidTip: PlatformTip | null = null;
          if (eventType === "checkout.session.completed" || eventType === "checkout.session.async_payment_succeeded") {
            const session = obj as unknown as StripeCheckoutSession;
            const meta = (obj.metadata as Record<string, string> | undefined) || {};
            const invoiceId = meta.invoiceId || null;
            const tipId = meta.tipId || null;
            const sessionId = typeof obj.id === "string" ? obj.id : null;
            const pi =
              typeof obj.payment_intent === "string"
                ? obj.payment_intent
                : obj.payment_intent && typeof (obj.payment_intent as { id?: string }).id === "string"
                  ? (obj.payment_intent as { id: string }).id
                  : null;
            if (obj.payment_status !== "paid") {
              // Delayed methods complete the session before the money arrives; async_payment_succeeded follows.
            } else if (invoiceId) {
              const inv = await tx.platformInvoice.findUnique({ where: { id: invoiceId } });
              if (inv?.status === INVOICE_VOID) {
                await recordPaymentOnVoidInvoice(invoiceId, sessionId, pi, tx);
              } else if (inv && stripeSessionMatches(session, inv.amount, inv.currency)) {
                if (!(await markInvoicePaidFromStripe(invoiceId, sessionId, pi, tx)) && inv.status === "PAID" && inv.stripeSessionId !== sessionId) {
                  reportPaidTwice("invoice", invoiceId, inv.stripePaymentIntentId ?? inv.stripeSessionId, pi ?? sessionId);
                }
              } else {
                console.warn(`[billing/webhook] ${eventId}: invoice ${invoiceId} missing or amount mismatch; not marked paid`);
              }
            } else if (tipId) {
              const tip = await tx.platformTip.findUnique({ where: { id: tipId } });
              if (tip && stripeSessionMatches(session, tip.amount, tip.currency)) {
                paidTip = await settleTip(tipId, pi ?? sessionId, tx);
                if (!paidTip && tip.status === "PAID" && tip.gatewayPaymentId !== (pi ?? sessionId)) {
                  reportPaidTwice("tip", tipId, tip.gatewayPaymentId, pi ?? sessionId);
                }
              } else {
                console.warn(`[billing/webhook] ${eventId}: tip ${tipId} missing or amount mismatch; not marked paid`);
              }
            }
          }
          return { duplicate: false, paidTip };
        });
      } catch (e) {
        // Nothing was recorded: answer 500, so Stripe retries the event.
        console.error(`[billing/webhook] ${eventId}: processing failed`, e);
        sendJson(res, 500, { ok: false, code: "webhook_processing_failed", error: "The event could not be processed." });
        return true;
      }
      if (outcome.duplicate) {
        sendJson(res, 200, { ok: true, received: true, duplicate: true });
        return true;
      }
      // Notifications go out only after the transaction committed.
      if (outcome.paidTip) notifyTipPaid(outcome.paidTip);
      sendJson(res, 200, { ok: true, received: true });
      return true;
    }

    // ── POST /billing/razorpay-webhook: Razorpay events ───────────────
    // Signed with RAZORPAY_WEBHOOK_SECRET and handled once per event id; a
    // captured payment settles the tip whose order it belongs to, at the billed amount.
    if (req.method === "POST" && path === "/billing/razorpay-webhook") {
      const raw = await readRawBody(req);
      if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
        sendJson(res, 503, { ok: false, code: "webhook_unconfigured", error: "Webhook signing is not configured." });
        return true;
      }
      if (!verifyRazorpayWebhook(raw, String(req.headers["x-razorpay-signature"] || ""))) {
        sendJson(res, 400, { ok: false, code: "webhook_bad_signature", error: "Invalid Razorpay signature" });
        return true;
      }
      const eventId = String(req.headers["x-razorpay-event-id"] || "");
      let event: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; amount?: number; currency?: string; status?: string } } } };
      try {
        event = JSON.parse(raw.toString("utf8")) as typeof event;
      } catch {
        sendJson(res, 400, { ok: false, error: "Invalid JSON" });
        return true;
      }
      if (!eventId || typeof event.event !== "string") {
        sendJson(res, 400, { ok: false, error: "Invalid event" });
        return true;
      }
      const eventType = event.event;
      const payment = event.payload?.payment?.entity;
      let outcome: { duplicate: boolean; paidTip: PlatformTip | null };
      try {
        // Recorded and handled in one transaction, so a failure part-way leaves the event unrecorded for Razorpay's retry.
        outcome = await prisma.$transaction(async (tx) => {
          if (!(await firstSightOfEvent(tx, "razorpay", eventId, eventType))) return { duplicate: true, paidTip: null };
          let paidTip: PlatformTip | null = null;
          if ((eventType === "payment.captured" || eventType === "order.paid") && payment?.order_id && payment.id) {
            const tip = await tx.platformTip.findFirst({ where: { gatewayOrderId: payment.order_id } });
            if (tip && payment.amount === tip.amount * 100 && payment.currency === tip.currency) {
              paidTip = await settleTip(tip.id, payment.id, tx);
              if (!paidTip && tip.status === "PAID" && tip.gatewayPaymentId !== payment.id) {
                reportPaidTwice("tip", tip.id, tip.gatewayPaymentId, payment.id);
              }
            } else {
              console.warn(`[billing/razorpay-webhook] ${eventId}: no tip for this order or amount mismatch; not marked paid`);
            }
          }
          return { duplicate: false, paidTip };
        });
      } catch (e) {
        // Nothing was recorded: answer 500, so Razorpay retries the event.
        console.error(`[billing/razorpay-webhook] ${eventId}: processing failed`, e);
        sendJson(res, 500, { ok: false, code: "webhook_processing_failed", error: "The event could not be processed." });
        return true;
      }
      if (outcome.duplicate) {
        sendJson(res, 200, { ok: true, received: true, duplicate: true });
        return true;
      }
      if (outcome.paidTip) notifyTipPaid(outcome.paidTip);
      sendJson(res, 200, { ok: true, received: true });
      return true;
    }

    // ── GET /reminders ────────────────────────────────────────────────
    if (req.method === "GET" && path === "/reminders") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      // Visit and payment reminders are generated from marketplace data, so they
      // are neither created nor shown while the marketplace is parked.
      const marketplace = isMarketplaceEnabled();
      if (marketplace) {
        try {
          await ensurePatientReminders(auth.userId);
        } catch (err) {
          console.warn("[platform] reminder sync failed", err);
        }
      }
      const reminders = await prisma.platformReminder.findMany({
        where: {
          userId: auth.userId,
          dismissed: false,
          ...(marketplace ? {} : { NOT: { body: { startsWith: REM_AUTO } } }),
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        take: 50,
      });
      sendJson(res, 200, {
        ok: true,
        reminders: reminders.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          dueAt: r.dueAt?.toISOString() ?? null,
          read: r.read,
          createdAt: r.createdAt.toISOString(),
        })),
      });
      return true;
    }

    // ── POST /reminders ───────────────────────────────────────────────
    if (req.method === "POST" && path === "/reminders") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const body = await readBody<{ title: string; body?: string; dueAt?: string }>(req);
      if (!body?.title?.trim()) {
        sendJson(res, 400, { ok: false, error: "title required" });
        return true;
      }
      const reminder = await prisma.platformReminder.create({
        data: {
          userId: auth.userId,
          title: body.title.trim(),
          body: (body.body || "").trim() || "Gentle Soft Wellness reminder",
          dueAt: body.dueAt ? new Date(body.dueAt) : null,
        },
      });
      sendJson(res, 201, {
        ok: true,
        reminder: {
          id: reminder.id,
          title: reminder.title,
          body: reminder.body,
          dueAt: reminder.dueAt?.toISOString() ?? null,
          read: reminder.read,
          createdAt: reminder.createdAt.toISOString(),
        },
      });
      return true;
    }

    // ── PATCH /reminders/:id ──────────────────────────────────────────
    const remMatch = path.match(/^\/reminders\/([^/]+)$/);
    if (req.method === "PATCH" && remMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const id = remMatch[1]!;
      const body = await readBody<{ read?: boolean; dismissed?: boolean; dueAt?: string | null }>(req);
      const existing = await prisma.platformReminder.findFirst({
        where: { id, userId: auth.userId },
      });
      if (!existing) {
        sendJson(res, 404, { ok: false, error: "Reminder not found" });
        return true;
      }
      const reminder = await prisma.platformReminder.update({
        where: { id },
        data: {
          ...(typeof body?.read === "boolean" ? { read: body.read } : {}),
          ...(typeof body?.dismissed === "boolean" ? { dismissed: body.dismissed } : {}),
          ...(body?.dueAt === null
            ? { dueAt: null }
            : body?.dueAt
              ? { dueAt: new Date(body.dueAt) }
              : {}),
        },
      });
      sendJson(res, 200, {
        ok: true,
        reminder: {
          id: reminder.id,
          title: reminder.title,
          body: reminder.body,
          dueAt: reminder.dueAt?.toISOString() ?? null,
          read: reminder.read,
          createdAt: reminder.createdAt.toISOString(),
        },
      });
      return true;
    }

    // ── DELETE /reminders/:id ─────────────────────────────────────────
    if (req.method === "DELETE" && remMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const id = remMatch[1]!;
      const existing = await prisma.platformReminder.findFirst({
        where: { id, userId: auth.userId },
      });
      if (!existing) {
        sendJson(res, 404, { ok: false, error: "Reminder not found" });
        return true;
      }
      await prisma.platformReminder.update({
        where: { id },
        data: { dismissed: true, read: true },
      });
      sendJson(res, 200, { ok: true });
      return true;
    }

    // ── POST /consultations/book — Soft Wellness appointment book ─────
    if (req.method === "POST" && path === "/consultations/book") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, bookingLimiter, auth.userId)) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patients book appointments" });
        return true;
      }
      const body = await readBody<{ doctorId: string; scheduledAt?: string; durationMin?: number }>(req);
      if (!body?.doctorId) {
        sendJson(res, 400, { ok: false, error: "doctorId required" });
        return true;
      }
      const doctor = await prisma.platformUser.findUnique({
        where: { id: body.doctorId },
        select: { id: true, role: true, name: true, doctor: true },
      });
      if (!doctor || doctor.role !== "DOCTOR") {
        sendJson(res, 400, { ok: false, error: "Valid doctor required" });
        return true;
      }
      const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
      // The fee agreed now is what the visit costs, even if the doctor changes it later.
      const feeInr = doctor.doctor?.fee ?? 500;
      let consult = await prisma.consultation.findFirst({
        where: {
          OR: [
            { user1Id: auth.userId, user2Id: body.doctorId },
            { user1Id: body.doctorId, user2Id: auth.userId },
          ],
        },
        include: {
          messages: { orderBy: { sentAt: "asc" }, take: 80 },
          user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
        },
      });
      if (!consult) {
        consult = await prisma.consultation.create({
          data: {
            user1Id: auth.userId,
            user2Id: body.doctorId,
            status: "REQUESTED",
            requestedById: auth.userId,
            scheduledAt: scheduledAt ?? undefined,
            durationMin: body.durationMin && body.durationMin > 0 ? Math.min(180, body.durationMin) : 30,
            feeInr,
          },
          include: {
            messages: true,
            user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
            user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          },
        });
      } else if (scheduledAt) {
        const reopened = consult.status === "CLOSED" || consult.status === "REJECTED";
        consult = await prisma.consultation.update({
          where: { id: consult.id },
          data: {
            scheduledAt,
            status: reopened ? "REQUESTED" : consult.status,
            // Booking again after a closed or declined visit is a new request by this patient, at
            // today's fee; from requestedAt on, invoices belong to it and not to the earlier visit.
            ...(reopened ? { requestedById: auth.userId, feeInr, requestedAt: new Date() } : consult.feeInr == null ? { feeInr } : {}),
          },
          include: {
            messages: { orderBy: { sentAt: "asc" }, take: 80 },
            user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
            user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          },
        });
      }
      void createNotification(body.doctorId, {
        type: "consult",
        title: "New appointment request",
        body: scheduledAt
          ? `Scheduled for ${scheduledAt.toLocaleString()}`
          : "A patient booked a Soft Wellness visit",
        link: "consult",
      });
      sendJson(res, 200, {
        ok: true,
        consultation: consult,
        // A request is not owed: the invoice is created when the doctor accepts it.
        invoice: null,
      });
      return true;
    }
    if (req.method === "POST" && path === "/consultations/start") {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      const body = await readBody<{ otherUserId: string; postId?: string; replyId?: string }>(req);
      if (!body?.otherUserId) {
        sendJson(res, 400, { ok: false, error: "otherUserId required" });
        return true;
      }

      if (auth.role === "PATIENT") {
        const other = await prisma.platformUser.findUnique({
          where: { id: body.otherUserId },
          select: { role: true }
        });
        if (other?.role !== "DOCTOR") {
          sendJson(res, 403, { ok: false, error: "Patient can start consultation only with a doctor." });
          return true;
        }
        const allowedReply = await prisma.doctorReply.findFirst({
          where: {
            doctorId: body.otherUserId,
            ...(body.postId ? { postId: body.postId } : {}),
            post: { authorId: auth.userId }
          },
          select: { id: true, postId: true }
        });
        if (!allowedReply) {
          sendJson(res, 403, {
            ok: false,
            error: "Consultation can start after the doctor replies to your post."
          });
          return true;
        }
      } else {
        // Symmetric gate for doctors: a care relationship must already exist,
        // otherwise any doctor could open a thread with any patient.
        const other = await prisma.platformUser.findUnique({
          where: { id: body.otherUserId },
          select: { role: true }
        });
        if (other?.role !== "PATIENT") {
          sendJson(res, 403, { ok: false, error: "Doctor can start consultation only with a patient." });
          return true;
        }
        const [priorReply, priorConsult] = await Promise.all([
          prisma.doctorReply.findFirst({
            where: { doctorId: auth.userId, post: { authorId: body.otherUserId } },
            select: { id: true }
          }),
          prisma.consultation.findFirst({
            where: {
              OR: [
                { user1Id: auth.userId, user2Id: body.otherUserId },
                { user1Id: body.otherUserId, user2Id: auth.userId }
              ]
            },
            select: { id: true }
          })
        ]);
        if (!priorReply && !priorConsult) {
          sendJson(res, 403, {
            ok: false,
            error: "Reply to this patient's question before starting a consultation."
          });
          return true;
        }
      }

      let consult = await prisma.consultation.findFirst({
        where: {
          OR: [
            { user1Id: auth.userId, user2Id: body.otherUserId },
            { user1Id: body.otherUserId, user2Id: auth.userId },
          ],
        },
        include: {
          messages: { orderBy: { sentAt: "asc" }, take: 80 },
          user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
        },
      });

      if (!consult) {
        try {
          consult = await prisma.consultation.create({
            data: {
              user1Id: auth.userId,
              user2Id: body.otherUserId,
              status: "REQUESTED",
              requestedById: auth.userId,
              requestPostId: body.postId,
              requestReplyId: body.replyId
            },
            include: {
              messages: true,
              user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
              user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
            },
          });
        } catch {
          // Concurrent request already created the consultation — re-fetch it
          consult = await prisma.consultation.findFirst({
            where: {
              OR: [
                { user1Id: auth.userId, user2Id: body.otherUserId },
                { user1Id: body.otherUserId, user2Id: auth.userId },
              ],
            },
            include: {
              messages: { orderBy: { sentAt: "asc" }, take: 80 },
              user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
              user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
            },
          });
          if (!consult) throw new Error("Failed to create or find consultation");
        }
      }

      sendJson(res, 200, { ok: true, consultation: consult });
      return true;
    }

    // ── POST /consultations/:id/message ───────────────────────────────
    const msgMatch = path.match(/^\/consultations\/([^/]+)\/message$/);
    if (req.method === "POST" && msgMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      const consultationId = msgMatch[1]!;
      const body = await readBody<{ body: string }>(req);
      if (!body?.body?.trim()) {
        sendJson(res, 400, { ok: false, error: "message body required" });
        return true;
      }
      // One budget with the socket's consult:message (src/realtime/consultLimits.ts).
      if (rateLimited(res, checkConsultMessage(auth.userId))) return true;

      const consult = await prisma.consultation.findFirst({
        where: { id: consultationId, OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation not found" });
        return true;
      }
      if (consult.status === "REJECTED" || consult.status === "CLOSED") {
        sendJson(res, 403, { ok: false, error: `Consultation is ${consult.status.toLowerCase()}.` });
        return true;
      }
      if (consult.status === "REQUESTED" && auth.userId !== consult.requestedById) {
        sendJson(res, 403, {
          ok: false,
          error: "Doctor must approve this consultation before replying."
        });
        return true;
      }

      const message = await prisma.consultMessage.create({
        data: {
          consultationId,
          senderId: auth.userId,
          body: body.body.trim(),
        },
      });

      // Broadcast live to anyone in the consultation room + notify the other party.
      emitConsultMessage(consultationId, message);
      const otherId = consult.user1Id === auth.userId ? consult.user2Id : consult.user1Id;
      void createNotification(otherId, {
        type: "message",
        title: "New message",
        body: body.body.trim().slice(0, 90),
        link: `consult:${consultationId}`
      });

      sendJson(res, 201, { ok: true, message });
      return true;
    }

    // ── POST /consultations/:id/respond — doctor approves/rejects request ──
    const respondMatch = path.match(/^\/consultations\/([^/]+)\/respond$/);
    if (req.method === "POST" && respondMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Only the doctor can approve/decline a consultation." });
        return true;
      }
      const consultationId = respondMatch[1]!;
      const body = await readBody<{ decision: "ACCEPT" | "REJECT" }>(req);
      const decision = body?.decision;
      if (decision !== "ACCEPT" && decision !== "REJECT") {
        sendJson(res, 400, { ok: false, error: 'decision must be "ACCEPT" or "REJECT".' });
        return true;
      }
      const consult = await prisma.consultation.findFirst({
        where: { id: consultationId, OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation not found" });
        return true;
      }
      if (consult.requestedById === auth.userId) {
        sendJson(res, 403, { ok: false, error: "Requester cannot approve their own consultation." });
        return true;
      }
      if (consult.status !== "REQUESTED") {
        sendJson(res, 409, { ok: false, error: `Consultation already ${consult.status.toLowerCase()}.` });
        return true;
      }
      // One decision per request: a second answer sent at the same time finds it decided.
      const decided = await prisma.consultation.updateMany({
        where: { id: consultationId, status: "REQUESTED" },
        data: { status: decision === "ACCEPT" ? "ACTIVE" : "REJECTED" }
      });
      if (decided.count !== 1) {
        sendJson(res, 409, { ok: false, error: "Consultation already answered." });
        return true;
      }
      const patientId = consult.user1Id === auth.userId ? consult.user2Id : consult.user1Id;
      if (decision === "ACCEPT") {
        // The accepted visit is owed now: its invoice appears straight away.
        try {
          await ensurePatientInvoices(patientId, true);
        } catch (err) {
          // The next billing read creates it; the decision itself stands.
          console.warn("[platform] invoice sync after accept failed", err);
        }
      } else {
        // A declined request is not owed. Only an unpaid invoice made for this request (from
        // requestedAt on) is voided; an earlier visit on the same consultation keeps its own.
        const unpaid = await prisma.platformInvoice.findMany({
          where: { consultationId, status: { in: ["DUE", "OVERDUE"] }, createdAt: { gte: consult.requestedAt } },
        });
        for (const inv of unpaid) {
          // Its Stripe page is closed first; if it turns out paid, the invoice is settled instead.
          if (await settleOrCloseStoredSession(inv)) continue;
          await prisma.platformInvoice.updateMany({
            where: { id: inv.id, status: { in: ["DUE", "OVERDUE"] } },
            data: { status: INVOICE_VOID },
          });
        }
      }
      const updated = await prisma.consultation.findUnique({ where: { id: consultationId } });
      sendJson(res, 200, { ok: true, consultation: updated });
      return true;
    }

    // ── GET /consultations ────────────────────────────────────────────────
    if (req.method === "GET" && path === "/consultations") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const rows = await prisma.consultation.findMany({
        where: { OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] },
        include: {
          user1: { select: { id: true, name: true, role: true, doctor: true } },
          user2: { select: { id: true, name: true, role: true, doctor: true } },
          _count: { select: { messages: true, doctorRatings: true, patientRatings: true } }
        },
        orderBy: { updatedAt: "desc" },
        take: 100
      });
      sendJson(res, 200, {
        ok: true,
        consultations: rows.map((r) => ({
          id: r.id,
          status: r.status,
          requestedById: r.requestedById,
          startedAt: r.startedAt,
          updatedAt: r.updatedAt,
          scheduledAt: r.scheduledAt,
          durationMin: r.durationMin,
          patientConsentedRecording: r.patientConsentedRecording,
          doctorConsentedRecording: r.doctorConsentedRecording,
          participants: [r.user1, r.user2],
          messageCount: r._count.messages,
          doctorRatingCount: r._count.doctorRatings,
          patientRatingCount: r._count.patientRatings
        }))
      });
      return true;
    }

    // ── GET /consultations/:id ────────────────────────────────────────────
    const consultGetMatch = path.match(/^\/consultations\/([^/]+)$/);
    if (req.method === "GET" && consultGetMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const consultationId = consultGetMatch[1]!;
      const consult = await prisma.consultation.findFirst({
        where: {
          id: consultationId,
          OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }]
        },
        include: {
          user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          messages: { orderBy: { sentAt: "asc" }, take: 500 },
          callRecordings: { orderBy: { createdAt: "desc" }, take: 50 },
          doctorRatings: { orderBy: { createdAt: "desc" } },
          patientRatings: { orderBy: { createdAt: "desc" } }
        }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation not found" });
        return true;
      }
      sendJson(res, 200, { ok: true, consultation: consult });
      return true;
    }

    // ── POST /consultations/:id/close — participant closes the consult ──
    const closeMatch = path.match(/^\/consultations\/([^/]+)\/close$/);
    if (req.method === "POST" && closeMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const id = closeMatch[1]!;
      const consult = await prisma.consultation.findFirst({
        where: { id, OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation not found" });
        return true;
      }
      // Only a visit the doctor accepted (ACTIVE) can be closed: billing reads CLOSED as
      // "accepted, then finished", so a waiting or declined request must never become CLOSED.
      const closed = await prisma.consultation.updateMany({
        where: { id, status: "ACTIVE" },
        data: { status: "CLOSED", closedAt: new Date() }
      });
      if (closed.count !== 1) {
        sendJson(res, 409, {
          ok: false,
          code: "not_active",
          error: `Only an active consultation can be closed (this one is ${consult.status.toLowerCase()}).`
        });
        return true;
      }
      const updated = await prisma.consultation.findUnique({ where: { id } });
      const otherId = consult.user1Id === auth.userId ? consult.user2Id : consult.user1Id;
      void createNotification(otherId, {
        type: "consult-closed",
        title: "Consultation closed",
        body: "You can now leave a rating.",
        link: `consult:${id}`
      });
      sendJson(res, 200, { ok: true, consultation: updated });
      return true;
    }

    // ── PUT /consultations/:id/notes — doctor saves session notes ──
    const notesMatch = path.match(/^\/consultations\/([^/]+)\/notes$/);
    if (req.method === "PUT" && notesMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Only the doctor can save notes." });
        return true;
      }
      const id = notesMatch[1]!;
      const b = await readBody<{ notes?: string }>(req);
      const consult = await prisma.consultation.findFirst({
        where: { id, OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation not found" });
        return true;
      }
      const updated = await prisma.consultation.update({
        where: { id },
        data: { notes: (b?.notes ?? "").slice(0, 5000) }
      });
      sendJson(res, 200, { ok: true, notes: updated.notes });
      return true;
    }

    // ── GET /dashboard — real aggregate stats for the current user ──
    if (req.method === "GET" && path === "/dashboard") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      // Every stat here is a marketplace aggregate. While it is parked, answer with
      // the same shape zeroed instead of running seven queries nobody will read.
      if (!isMarketplaceEnabled()) {
        sendJson(res, 200, {
          ok: true,
          stats: {
            consultations: 0,
            activeConsultations: 0,
            posts: 0,
            replies: 0,
            tipsReceivedTotal: 0,
            tipsReceivedCount: 0,
            tipsGivenTotal: 0,
            tipsGivenCount: 0,
            rating: null,
            ratingCount: 0
          }
        });
        return true;
      }
      const uid = auth.userId;
      const [consultations, active, posts, replies, tipsRecv, tipsGiven, rating] = await Promise.all([
        prisma.consultation.count({ where: { OR: [{ user1Id: uid }, { user2Id: uid }] } }),
        prisma.consultation.count({ where: { status: "ACTIVE", OR: [{ user1Id: uid }, { user2Id: uid }] } }),
        prisma.diseasePost.count({ where: { authorId: uid } }),
        prisma.doctorReply.count({ where: { doctorId: uid } }),
        // Tip totals are money a provider confirmed: test tips are left out.
        prisma.platformTip.aggregate({ where: { receiverId: uid, ...REAL_PAID_TIP }, _sum: { amount: true }, _count: true }),
        prisma.platformTip.aggregate({ where: { giverId: uid, ...REAL_PAID_TIP }, _sum: { amount: true }, _count: true }),
        prisma.doctorRating.aggregate({ where: { doctorId: uid }, _avg: { score: true }, _count: true })
      ]);
      sendJson(res, 200, {
        ok: true,
        stats: {
          consultations,
          activeConsultations: active,
          posts,
          replies,
          tipsReceivedTotal: tipsRecv._sum.amount ?? 0,
          tipsReceivedCount: tipsRecv._count,
          tipsGivenTotal: tipsGiven._sum.amount ?? 0,
          tipsGivenCount: tipsGiven._count,
          rating: rating._avg.score != null ? Number(rating._avg.score.toFixed(1)) : null,
          ratingCount: rating._count
        }
      });
      return true;
    }

    // ── GET /earnings — tip earnings breakdown (doctor) ──
    if (req.method === "GET" && path === "/earnings") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const tips = await prisma.platformTip.findMany({
        where: { receiverId: auth.userId, status: "PAID" },
        orderBy: { createdAt: "desc" },
        take: 200,
        include: { giver: { select: { name: true } } }
      });
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      // Earnings are money a provider confirmed; test tips (sandbox, or pre-Phase 3c rows) are counted apart.
      const real = tips.filter((t) => !isTestTip(t));
      const tests = tips.filter((t) => isTestTip(t));
      const total = real.reduce((a, t) => a + t.amount, 0);
      const thisMonth = real.filter((t) => t.createdAt >= monthStart).reduce((a, t) => a + t.amount, 0);
      const count = real.length;
      sendJson(res, 200, {
        ok: true,
        total,
        thisMonth,
        count,
        avg: count ? Math.round(total / count) : 0,
        testCount: tests.length,
        testTotal: tests.reduce((a, t) => a + t.amount, 0),
        tips: tips.map((t) => ({
          patient: t.giver?.name ?? "Anonymous",
          amount: t.amount,
          note: t.note,
          testPayment: isTestTip(t),
          createdAt: t.createdAt
        }))
      });
      return true;
    }

    // ── GET/PUT /settings — availability + notification prefs ──
    if (path === "/settings" && (req.method === "GET" || req.method === "PUT")) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      try {
        if (req.method === "PUT") {
          const b = await readBody<{ availability?: string; notifPrefs?: Record<string, boolean> }>(req);
          await prisma.platformUser.update({
            where: { id: auth.userId },
            data: {
              ...(b?.availability && ["ONLINE", "AWAY", "OFFLINE"].includes(b.availability)
                ? { availability: b.availability }
                : {}),
              ...(b?.notifPrefs && typeof b.notifPrefs === "object" ? { notifPrefs: b.notifPrefs } : {}),
            },
          });
        }
        const u = await prisma.platformUser.findUnique({
          where: { id: auth.userId },
          select: {
            availability: true,
            notifPrefs: true,
            name: true,
            email: true,
            passwordSet: true,
            googleId: true,
            createdAt: true,
            patient: { select: { phone: true } },
          },
        });
        if (!u) {
          sendJson(res, 404, { ok: false, error: "User not found" });
          return true;
        }
        sendJson(res, 200, {
          ok: true,
          settings: {
            availability: u.availability ?? "ONLINE",
            notifPrefs: u.notifPrefs ?? null,
            name: u.name,
            email: u.email,
            phone: u.patient?.phone ?? null,
            createdAt: u.createdAt?.toISOString() ?? null,
            passwordSet: u.passwordSet === true,
            hasGoogle: Boolean(u.googleId),
          },
        });
        return true;
      } catch (e) {
        console.error("[doctorPlatformApi] /settings", e);
        sendJson(res, 500, {
          ok: false,
          error: userFacingDbError(e) || "Could not load settings",
        });
        return true;
      }
    }

    // ── GET /notifications — list + unread count ──
    if (req.method === "GET" && path === "/notifications") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const visible = {
        userId: auth.userId,
        ...(isMarketplaceEnabled() ? {} : { type: { notIn: MARKETPLACE_NOTIFICATION_TYPES } }),
      };
      const [rows, unread] = await Promise.all([
        prisma.notification.findMany({ where: visible, orderBy: { createdAt: "desc" }, take: 50 }),
        prisma.notification.count({ where: { ...visible, read: false } })
      ]);
      sendJson(res, 200, { ok: true, notifications: rows, unread });
      return true;
    }

    // ── POST /notifications/read — mark one or all read ──
    if (req.method === "POST" && path === "/notifications/read") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const b = await readBody<{ id?: string; all?: boolean }>(req);
      if (b?.all) {
        await prisma.notification.updateMany({
          where: {
            userId: auth.userId,
            read: false,
            ...(isMarketplaceEnabled() ? {} : { type: { notIn: MARKETPLACE_NOTIFICATION_TYPES } }),
          },
          data: { read: true },
        });
      } else if (b?.id) {
        await prisma.notification.updateMany({ where: { id: b.id, userId: auth.userId }, data: { read: true } });
      }
      const unread = await prisma.notification.count({
        where: {
          userId: auth.userId,
          read: false,
          ...(isMarketplaceEnabled() ? {} : { type: { notIn: MARKETPLACE_NOTIFICATION_TYPES } }),
        },
      });
      sendJson(res, 200, { ok: true, unread });
      return true;
    }

    // ── POST /consultations/:id/consent-recording ────────────────────────
    const consentMatch = path.match(/^\/consultations\/([^/]+)\/consent-recording$/);
    if (req.method === "POST" && consentMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const consultationId = consentMatch[1]!;
      const consult = await prisma.consultation.findFirst({
        where: { id: consultationId, OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation not found" });
        return true;
      }
      const data =
        auth.role === "PATIENT"
          ? { patientConsentedRecording: true }
          : { doctorConsentedRecording: true };
      const updated = await prisma.consultation.update({ where: { id: consultationId }, data });
      sendJson(res, 200, { ok: true, consultation: updated });
      return true;
    }

    // ── POST /consultations/:id/recording ────────────────────────────────
    const recMatch = path.match(/^\/consultations\/([^/]+)\/recording$/);
    if (req.method === "POST" && recMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const consultationId = recMatch[1]!;
      const consult = await prisma.consultation.findFirst({
        where: { id: consultationId, OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation not found" });
        return true;
      }
      if (!consult.patientConsentedRecording || !consult.doctorConsentedRecording) {
        sendJson(res, 400, { ok: false, error: "Both parties must consent before recording ingestion." });
        return true;
      }
      const body = await readBody<{
        provider: string;
        recordingUrl?: string;
        storageKey?: string;
        durationSeconds?: number;
        transcript?: string;
        callStartedAt?: string;
        callEndedAt?: string;
        meta?: Record<string, unknown>;
      }>(req);
      if (!body?.provider) {
        sendJson(res, 400, { ok: false, error: "provider required" });
        return true;
      }
      const recording = await prisma.consultationCallRecording.create({
        data: {
          consultationId,
          provider: body.provider,
          recordingUrl: body.recordingUrl,
          storageKey: body.storageKey,
          durationSeconds: body.durationSeconds ? Math.max(0, Math.floor(body.durationSeconds)) : undefined,
          transcript: body.transcript,
          callStartedAt: body.callStartedAt ? new Date(body.callStartedAt) : undefined,
          callEndedAt: body.callEndedAt ? new Date(body.callEndedAt) : undefined,
          patientConsented: consult.patientConsentedRecording,
          doctorConsented: consult.doctorConsentedRecording,
          meta: body.meta as Prisma.InputJsonValue | undefined
        }
      });
      sendJson(res, 201, { ok: true, recording });
      return true;
    }

    // ── POST /ratings/doctor ───────────────────────────────────────────────
    if (req.method === "POST" && path === "/ratings/doctor") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, ratingLimiter, auth.userId)) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Only patients can rate doctors." });
        return true;
      }
      const body = await readBody<{
        consultationId: string;
        doctorId: string;
        score: number;
        formAnswers: Record<string, unknown>;
        signature?: string;
      }>(req);
      if (!body?.consultationId || !body?.doctorId || !Number.isFinite(body.score)) {
        sendJson(res, 400, { ok: false, error: "consultationId, doctorId, score required." });
        return true;
      }
      const score = Math.max(0, Math.min(10, Math.round(body.score)));
      if (!body.formAnswers || Object.keys(body.formAnswers).length < 10) {
        sendJson(res, 400, { ok: false, error: "10-form answers are required." });
        return true;
      }
      const consult = await prisma.consultation.findFirst({
        where: {
          id: body.consultationId,
          AND: [
            { OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] },
            { OR: [{ user1Id: body.doctorId }, { user2Id: body.doctorId }] }
          ]
        }
      });
      if (!consult) {
        sendJson(res, 404, { ok: false, error: "Consultation/doctor relation not found." });
        return true;
      }
      const rating = await prisma.doctorRating.upsert({
        where: {
          consultationId_patientId_doctorId: {
            consultationId: body.consultationId,
            patientId: auth.userId,
            doctorId: body.doctorId
          }
        },
        update: {
          score,
          formAnswers: body.formAnswers as Prisma.InputJsonValue,
          signature: body.signature,
          status: "PENDING_VALIDATION"
        },
        create: {
          consultationId: body.consultationId,
          doctorId: body.doctorId,
          patientId: auth.userId,
          score,
          formAnswers: body.formAnswers as Prisma.InputJsonValue,
          signature: body.signature,
          status: "PENDING_VALIDATION"
        }
      });
      const validation = await runRatingValidation({
        consultationId: body.consultationId,
        doctorRatingId: rating.id,
        score,
        formAnswers: body.formAnswers
      });
      await prisma.doctorRating.update({
        where: { id: rating.id },
        data: { status: validation.autoDecision === "APPROVED" ? "APPROVED" : "FLAGGED" }
      });
      const agg = await prisma.doctorRating.aggregate({
        where: { doctorId: body.doctorId, status: "APPROVED" },
        _avg: { score: true },
        _count: { score: true }
      });
      await prisma.platformDoctor.updateMany({
        where: { userId: body.doctorId },
        data: { rating: agg._avg.score ?? 0 }
      });
      sendJson(res, 201, { ok: true, ratingId: rating.id, validation });
      return true;
    }

    // ── POST /ratings/patient ──────────────────────────────────────────────
    if (req.method === "POST" && path === "/ratings/patient") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, ratingLimiter, auth.userId)) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Only doctors can rate patients." });
        return true;
      }
      const body = await readBody<{
        consultationId: string;
        patientId: string;
        score: number;
        formAnswers: Record<string, unknown>;
        signature?: string;
      }>(req);
      if (!body?.consultationId || !body?.patientId || !Number.isFinite(body.score)) {
        sendJson(res, 400, { ok: false, error: "consultationId, patientId, score required." });
        return true;
      }
      const score = Math.max(0, Math.min(10, Math.round(body.score)));
      if (!body.formAnswers || Object.keys(body.formAnswers).length < 10) {
        sendJson(res, 400, { ok: false, error: "10-form answers are required." });
        return true;
      }
      const patientConsult = await prisma.consultation.findFirst({
        where: {
          id: body.consultationId,
          AND: [
            { OR: [{ user1Id: auth.userId }, { user2Id: auth.userId }] },
            { OR: [{ user1Id: body.patientId }, { user2Id: body.patientId }] }
          ]
        }
      });
      if (!patientConsult) {
        sendJson(res, 404, { ok: false, error: "Consultation/patient relation not found." });
        return true;
      }
      const rating = await prisma.patientRating.upsert({
        where: {
          consultationId_doctorId_patientId: {
            consultationId: body.consultationId,
            doctorId: auth.userId,
            patientId: body.patientId
          }
        },
        update: {
          score,
          formAnswers: body.formAnswers as Prisma.InputJsonValue,
          signature: body.signature,
          status: "PENDING_VALIDATION"
        },
        create: {
          consultationId: body.consultationId,
          doctorId: auth.userId,
          patientId: body.patientId,
          score,
          formAnswers: body.formAnswers as Prisma.InputJsonValue,
          signature: body.signature,
          status: "PENDING_VALIDATION"
        }
      });
      const validation = await runRatingValidation({
        consultationId: body.consultationId,
        patientRatingId: rating.id,
        score,
        formAnswers: body.formAnswers
      });
      await prisma.patientRating.update({
        where: { id: rating.id },
        data: { status: validation.autoDecision === "APPROVED" ? "APPROVED" : "FLAGGED" }
      });
      sendJson(res, 201, { ok: true, ratingId: rating.id, validation });
      return true;
    }

    // ── GET /ratings/review-queue ──────────────────────────────────────────
    if (req.method === "GET" && path === "/ratings/review-queue") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (!(await isRatingReviewer(auth.userId))) {
        sendJson(res, 403, { ok: false, error: "Rating moderation is restricted to reviewers." });
        return true;
      }
      const runs = await prisma.ratingValidationRun.findMany({
        where: { autoDecision: { in: ["FLAGGED", "PENDING_VALIDATION"] }, reviewerDecision: null },
        orderBy: { createdAt: "desc" },
        take: 100
      });
      sendJson(res, 200, { ok: true, runs });
      return true;
    }

    // ── POST /ratings/review/:id ───────────────────────────────────────────
    const reviewMatch = path.match(/^\/ratings\/review\/([^/]+)$/);
    if (req.method === "POST" && reviewMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (overUserLimit(res, ratingLimiter, auth.userId)) return true;
      if (!(await isRatingReviewer(auth.userId))) {
        sendJson(res, 403, { ok: false, error: "Rating moderation is restricted to reviewers." });
        return true;
      }
      const id = reviewMatch[1]!;
      const body = await readBody<{ decision: "APPROVED" | "REJECTED" | "FLAGGED"; note?: string }>(req);
      if (!body?.decision) {
        sendJson(res, 400, { ok: false, error: "decision required." });
        return true;
      }
      const updated = await prisma.ratingValidationRun.update({
        where: { id },
        data: {
          reviewedById: auth.userId,
          reviewerDecision: body.decision,
          reviewerNote: body.note,
          reviewedAt: new Date()
        }
      });
      if (updated.doctorRatingId) {
        await prisma.doctorRating.update({ where: { id: updated.doctorRatingId }, data: { status: body.decision } });
      }
      if (updated.patientRatingId) {
        await prisma.patientRating.update({ where: { id: updated.patientRatingId }, data: { status: body.decision } });
      }
      sendJson(res, 200, { ok: true, run: updated });
      return true;
    }

    // ── POST /doctors/upload-degree ─────────────────────────────────
    if (req.method === "POST" && path === "/doctors/upload-degree") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Doctors only" });
        return true;
      }

      const body = await readBody<{ fileName: string }>(req);
      if (!body?.fileName) {
        sendJson(res, 400, { ok: false, error: "fileName required" });
        return true;
      }

      const existing = await prisma.platformDoctor.findUnique({ where: { userId: auth.userId } });
      if (!existing) {
        sendJson(res, 404, { ok: false, error: "Doctor profile not found" });
        return true;
      }

      const doctor = await prisma.platformDoctor.update({
        where: { userId: auth.userId },
        data: {
          degreeFiles: [...existing.degreeFiles, body.fileName],
          verified: false,
        },
      });

      sendJson(res, 200, {
        ok: true,
        message: "Degree uploaded. Pending admin verification.",
        doctor,
      });
      return true;
    }

    // ── GET /doctors/digilocker/start ─────────────────────────────────
    if (req.method === "GET" && path === "/doctors/digilocker/start") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Doctors only" });
        return true;
      }
      if (!digilockerConfigured()) {
        sendJson(res, 503, { ok: false, code: "digilocker_unavailable", error: "DigiLocker is not configured on this server." });
        return true;
      }
      // The state is always generated here: a client-chosen state could be
      // planted in someone else's DigiLocker callback. One pending state per
      // doctor, ten minutes each, so nobody can flush anyone else's. The bind
      // cookie ties the state to this browser; only its hash is kept.
      const start = createDigilockerStartUrl(undefined);
      const bind = randomBytes(32).toString("base64url");
      const now = Date.now();
      for (const [state, entry] of digilockerStateToUser) {
        if (entry.userId === auth.userId || entry.expiresAt <= now) digilockerStateToUser.delete(state);
      }
      digilockerStateToUser.set(start.state, {
        userId: auth.userId,
        bindHash: sha256Hex(bind),
        expiresAt: now + DIGILOCKER_STATE_SECONDS * 1000,
      });
      setDigilockerBindCookie(res, bind, DIGILOCKER_STATE_SECONDS);
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, 200, { ok: true, authUrl: start.url, state: start.state });
      return true;
    }

    // ── GET /doctors/digilocker/callback ──────────────────────────────
    if (req.method === "GET" && path === "/doctors/digilocker/callback") {
      const code = url.searchParams.get("code") || "";
      const state = url.searchParams.get("state") || "";
      const bind = readCookies(req)[DIGILOCKER_BIND_COOKIE] ?? "";
      // The bind cookie is single use, whatever the outcome.
      setDigilockerBindCookie(res, "", 0);
      if (!code || !state) {
        sendJson(res, 400, { ok: false, error: "code and state required" });
        return true;
      }
      const entry = digilockerStateToUser.get(state);
      digilockerStateToUser.delete(state);
      // Refused without the cookie from the browser that started this state (a
      // start link opened elsewhere), with a wrong one, or once it has expired.
      if (!entry || entry.expiresAt <= Date.now() || !digilockerBindMatches(bind, entry.bindHash)) {
        sendJson(res, 400, { ok: false, error: "Invalid or expired DigiLocker state" });
        return true;
      }
      const userId = entry.userId;
      const doctor = await prisma.platformDoctor.findUnique({ where: { userId } });
      if (!doctor) {
        sendJson(res, 404, { ok: false, error: "Doctor profile not found" });
        return true;
      }
      const accessToken = await exchangeDigilockerCode(code);
      const profile = await fetchDigilockerDegreeCandidate(accessToken);
      const hash = hashDigilockerDocumentId(profile.documentUri);
      const verification = await prisma.doctorVerification.create({
        data: {
          doctorId: doctor.id,
          provider: "digilocker",
          digilockerUserId: profile.digilockerUserId,
          documentUri: profile.documentUri,
          documentHash: hash,
          status: profile.documentUri ? "VERIFIED" : "PENDING",
          rawMeta: (profile.rawMeta ?? undefined) as Prisma.InputJsonValue | undefined
        }
      });
      const verified = verification.status === "VERIFIED";
      await prisma.platformDoctor.update({
        where: { id: doctor.id },
        data: { verified, degreeFiles: profile.documentUri ? [...doctor.degreeFiles, profile.documentUri] : doctor.degreeFiles }
      });
      sendJson(res, 200, {
        ok: true,
        verified,
        verificationId: verification.id,
        documentUri: profile.documentUri
      });
      return true;
    }

    // ── GET /doctors/verification-status ───────────────────────────────
    if (req.method === "GET" && path === "/doctors/verification-status") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Doctors only" });
        return true;
      }
      const doctor = await prisma.platformDoctor.findUnique({
        where: { userId: auth.userId },
        include: { verifications: { orderBy: { createdAt: "desc" }, take: 10 } }
      });
      if (!doctor) {
        sendJson(res, 404, { ok: false, error: "Doctor profile not found" });
        return true;
      }
      sendJson(res, 200, {
        ok: true,
        verified: doctor.verified,
        configured: digilockerConfigured(),
        degreeFiles: doctor.degreeFiles,
        verifications: doctor.verifications
      });
      return true;
    }

    // ── GET /profile ──────────────────────────────────────────────────
    if (req.method === "GET" && path === "/profile") {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      let user = await prisma.platformUser.findUnique({
        where: { id: auth.userId },
        include: {
          doctor: true,
          patient: true,
          posts: { orderBy: { createdAt: "desc" }, take: 10 },
          replies: { orderBy: { createdAt: "desc" }, take: 10 },
          // Received tips are money only once paid; each row is labelled when it was a test.
          tipsReceived: { where: { status: "PAID" }, orderBy: { createdAt: "desc" }, take: 20, include: { giver: { select: { name: true } } } },
          // The same count as /dashboard: tips a provider confirmed (test tips are counted apart below).
          _count: { select: { posts: true, consultsAs1: true, consultsAs2: true, tipsGiven: { where: REAL_PAID_TIP } } },
        },
      });

      if (!user) {
        sendJson(res, 404, { ok: false, error: "User not found" });
        return true;
      }

      // Ensure every PATIENT has a PlatformPatient row so Soft Wellness fields can load/save.
      if (user.role === "PATIENT" && !user.patient) {
        try {
          await prisma.platformPatient.create({ data: { userId: user.id } });
        } catch {
          await persistPatientProfile(user.id, {
            age: null,
            bloodGroup: null,
            city: null,
            languages: null,
            medications: null,
            conditions: [],
            allergies: [],
            gender: null,
            dob: null,
            phone: null,
            maritalStatus: null,
            occupation: null,
            heightCm: null,
            weightKg: null,
            sleepHours: null,
            energyLevel: null,
            diet: null,
            exercise: null,
            waterIntake: null,
            smoking: null,
            alcohol: null,
            goals: null,
            notes: null,
            about: null,
          });
        }
        user = await prisma.platformUser.findUnique({
          where: { id: auth.userId },
          include: {
            doctor: true,
            patient: true,
            posts: { orderBy: { createdAt: "desc" }, take: 10 },
            replies: { orderBy: { createdAt: "desc" }, take: 10 },
            tipsReceived: { where: { status: "PAID" }, orderBy: { createdAt: "desc" }, take: 20, include: { giver: { select: { name: true } } } },
            _count: { select: { posts: true, consultsAs1: true, consultsAs2: true, tipsGiven: { where: REAL_PAID_TIP } } },
          },
        });
        if (!user) {
          sendJson(res, 404, { ok: false, error: "User not found" });
          return true;
        }
      }

      const consultCount =
        (user._count?.consultsAs1 ?? 0) + (user._count?.consultsAs2 ?? 0);
      const tipsGivenTestCount = await prisma.platformTip.count({ where: { giverId: user.id, ...TEST_PAID_TIP } });
      const labelled = { ...user, tipsReceived: user.tipsReceived.map((t) => ({ ...t, testPayment: isTestTip(t) })) };

      sendJson(res, 200, {
        ok: true,
        user: safeUser(labelled),
        stats: {
          posts: user._count?.posts ?? 0,
          consultations: consultCount,
          tipsGivenCount: user._count?.tipsGiven ?? 0,
          tipsGivenTestCount,
        },
        profile:
          user.role === "PATIENT"
            ? patientProfilePayload(user.name, user.patient)
            : user.role === "DOCTOR" && user.doctor
              ? {
                  name: user.name,
                  specialty: user.doctor.specialty,
                  regNo: user.doctor.regNo,
                  hospital: user.doctor.hospital,
                  experience: user.doctor.experience,
                  bio: user.doctor.bio,
                  fee: user.doctor.fee,
                  avatarUrl: user.doctor.avatarUrl,
                }
              : null,
      });
      return true;
    }

    // ── PUT /profile — save personal / professional details to Postgres ─
    if (req.method === "PUT" && path === "/profile") {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      const body = await readBody<{
        name?: string;
        age?: number | null;
        bloodGroup?: string;
        city?: string;
        languages?: string;
        medications?: string;
        conditions?: string[] | string;
        allergies?: string[] | string;
        gender?: string;
        dob?: string;
        phone?: string;
        maritalStatus?: string;
        occupation?: string;
        heightCm?: number | null;
        weightKg?: number | null;
        sleepHours?: string;
        energyLevel?: string;
        diet?: string;
        exercise?: string;
        waterIntake?: string;
        smoking?: string;
        alcohol?: string;
        goals?: string;
        notes?: string;
        about?: string;
        specialty?: string;
        regNo?: string;
        hospital?: string;
        experience?: number;
        bio?: string;
        fee?: number;
        avatarUrl?: string;
      }>(req);

      // A fee becomes an invoice amount: whole rupees within bounds, never negative or fractional.
      if (body?.fee !== undefined && (typeof body.fee !== "number" || !Number.isInteger(body.fee) || body.fee < 0 || body.fee > MAX_FEE_INR)) {
        sendJson(res, 400, { ok: false, code: "invalid_input", error: `fee must be a whole number of rupees from 0 to ${MAX_FEE_INR}` });
        return true;
      }

      const user = await prisma.platformUser.findUnique({
        where: { id: auth.userId },
        include: { doctor: true, patient: true },
      });
      if (!user) {
        sendJson(res, 404, { ok: false, error: "User not found" });
        return true;
      }

      const name = body?.name?.trim();
      if (name) {
        await prisma.platformUser.update({
          where: { id: auth.userId },
          data: { name },
        });
      }

      const toList = (v: string[] | string | undefined): string[] | undefined => {
        if (v === undefined) return undefined;
        if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
        return String(v)
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean);
      };

      if (user.role === "PATIENT") {
        const p = user.patient;
        const conditions =
          body?.conditions !== undefined ? (toList(body.conditions) ?? []) : (p?.conditions ?? []);
        const allergies =
          body?.allergies !== undefined ? (toList(body.allergies) ?? []) : (p?.allergies ?? []);
        const str = (v: string | undefined, prev: string | null | undefined): string | null =>
          v !== undefined ? v.trim() || null : (prev ?? null);
        const num = (v: number | null | undefined, prev: number | null | undefined): number | null => {
          if (v === undefined) return prev ?? null;
          if (v === null) return null;
          const n = Number(v);
          return Number.isFinite(n) ? n : null;
        };
        await persistPatientProfile(auth.userId, {
          age: num(body?.age, p?.age),
          bloodGroup: str(body?.bloodGroup, p?.bloodGroup),
          city: str(body?.city, p?.city),
          languages: str(body?.languages, p?.languages),
          medications: str(body?.medications, p?.medications),
          conditions,
          allergies,
          gender: str(body?.gender, p?.gender),
          dob: str(body?.dob, p?.dob),
          phone: str(body?.phone, p?.phone),
          maritalStatus: str(body?.maritalStatus, p?.maritalStatus),
          occupation: str(body?.occupation, p?.occupation),
          heightCm: num(body?.heightCm, p?.heightCm),
          weightKg: num(body?.weightKg, p?.weightKg),
          sleepHours: str(body?.sleepHours, p?.sleepHours),
          energyLevel: str(body?.energyLevel, p?.energyLevel),
          diet: str(body?.diet, p?.diet),
          exercise: str(body?.exercise, p?.exercise),
          waterIntake: str(body?.waterIntake, p?.waterIntake),
          smoking: str(body?.smoking, p?.smoking),
          alcohol: str(body?.alcohol, p?.alcohol),
          goals: str(body?.goals, p?.goals),
          notes: str(body?.notes, p?.notes),
          about: str(body?.about, p?.about),
        });
      } else if (user.role === "DOCTOR" && user.doctor) {
        await prisma.platformDoctor.update({
          where: { userId: auth.userId },
          data: {
            ...(body?.specialty !== undefined ? { specialty: body.specialty.trim() } : {}),
            ...(body?.regNo !== undefined ? { regNo: body.regNo.trim() } : {}),
            ...(body?.hospital !== undefined ? { hospital: body.hospital.trim() || null } : {}),
            ...(body?.experience !== undefined ? { experience: Number(body.experience) || 0 } : {}),
            ...(body?.bio !== undefined ? { bio: body.bio.trim() || null } : {}),
            ...(body?.fee !== undefined ? { fee: Number(body.fee) } : {}),
            ...(body?.avatarUrl !== undefined ? { avatarUrl: String(body.avatarUrl).trim() || null } : {}),
          },
        });
      } else {
        sendJson(res, 403, { ok: false, error: "Profile type not supported" });
        return true;
      }

      const updated = await prisma.platformUser.findUnique({
        where: { id: auth.userId },
        include: { doctor: true, patient: true },
      });

      sendJson(res, 200, {
        ok: true,
        storedInDatabase: true,
        user: updated ? safeUser(updated) : null,
        profile:
          updated?.role === "PATIENT"
            ? patientProfilePayload(updated.name, updated.patient)
            : updated?.role === "DOCTOR" && updated.doctor
              ? {
                  name: updated.name,
                  specialty: updated.doctor.specialty,
                  regNo: updated.doctor.regNo,
                  hospital: updated.doctor.hospital,
                  experience: updated.doctor.experience,
                  bio: updated.doctor.bio,
                  fee: updated.doctor.fee,
                  avatarUrl: updated.doctor.avatarUrl,
                }
              : null,
        message: "Profile updated",
      });
      return true;
    }

    // ── GET /doctors/:id/slots?date=YYYY-MM-DD ───────────────────────
    const slotsMatch = path.match(/^\/doctors\/([^/]+)\/slots$/);
    if (req.method === "GET" && slotsMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const doctorUserId = slotsMatch[1]!;
      const dateIso = (url.searchParams.get("date") || "").trim();
      const day = parseIsoDateLocal(dateIso);
      if (!day) {
        sendJson(res, 400, { ok: false, error: "date=YYYY-MM-DD required" });
        return true;
      }
      const doctorRowId = await ensureDoctorAvailability(doctorUserId);
      if (!doctorRowId) {
        sendJson(res, 404, { ok: false, error: "Doctor not found" });
        return true;
      }
      const weekday = day.getDay();
      const slots = await prisma.doctorAvailability.findMany({
        where: { doctorId: doctorRowId, weekday },
        orderBy: { startMin: "asc" },
      });
      const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
      const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
      const booked = await prisma.consultation.findMany({
        where: {
          OR: [{ user1Id: doctorUserId }, { user2Id: doctorUserId }],
          status: { in: ["REQUESTED", "ACTIVE"] },
          scheduledAt: { gte: dayStart, lt: dayEnd },
        },
        select: { scheduledAt: true },
      });
      const taken = new Set(
        booked
          .filter((b) => b.scheduledAt)
          .map((b) => b.scheduledAt!.getHours() * 60 + b.scheduledAt!.getMinutes())
      );
      sendJson(res, 200, {
        ok: true,
        date: dateIso,
        slots: slots.map((s) => ({
          label: formatSlotLabel(s.startMin),
          startMin: s.startMin,
          endMin: s.endMin,
          available: !taken.has(s.startMin),
        })),
      });
      return true;
    }

    // ── GET /health-records ──────────────────────────────────────────
    if (req.method === "GET" && path === "/health-records") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const records = await prisma.healthRecord.findMany({
        where: { userId: auth.userId },
        orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
        take: 200,
      });
      sendJson(res, 200, {
        ok: true,
        records: records.map((r) => ({
          id: r.id,
          name: r.name,
          category: r.category,
          type: r.type,
          size: r.sizeBytes > 0 ? `${Math.max(1, Math.round(r.sizeBytes / 1024))} KB` : "—",
          date: (r.recordedAt ?? r.createdAt).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          storagePath: r.storagePath,
        })),
      });
      return true;
    }

    // ── POST /health-records ─────────────────────────────────────────
    if (req.method === "POST" && path === "/health-records") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const body = await readBody<{
        name?: string;
        category?: string;
        type?: string;
        storagePath?: string;
        recordedAt?: string;
        sizeBytes?: number;
      }>(req);
      if (!body?.name?.trim() || !body?.category?.trim()) {
        sendJson(res, 400, { ok: false, error: "name and category required" });
        return true;
      }
      const rec = await prisma.healthRecord.create({
        data: {
          userId: auth.userId,
          name: body.name.trim(),
          category: body.category.trim(),
          type: (body.type || "PDF").trim(),
          storagePath: body.storagePath?.trim() || null,
          sizeBytes: Number(body.sizeBytes) || 0,
          recordedAt: body.recordedAt ? new Date(body.recordedAt) : null,
        },
      });
      sendJson(res, 201, { ok: true, record: rec });
      return true;
    }

    // ── GET /health-records/:id ──────────────────────────────────────
    const healthRecordMatch = path.match(/^\/health-records\/([^/]+)$/);
    if (req.method === "GET" && healthRecordMatch) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const rec = await prisma.healthRecord.findFirst({
        where: { id: healthRecordMatch[1]!, userId: auth.userId },
      });
      if (!rec) {
        sendJson(res, 404, { ok: false, error: "Record not found" });
        return true;
      }
      sendJson(res, 200, { ok: true, record: rec });
      return true;
    }

    sendJson(res, 404, { ok: false, error: `Unknown platform route: ${path}` });
    return true;
  } catch (e) {
    if (e instanceof PayloadTooLargeError) {
      sendJson(res, e.status, { ok: false, code: e.code, error: e.message });
      return true;
    }
    // Avoid flooding the terminal (and wedging the event loop) when the local
    // Prisma DB is down — log once per 15s and attempt a reconnect.
    if (isDatabaseUnreachableError(e)) {
      const now = Date.now();
      const g = globalThis as unknown as { __platformDbErrLogAt?: number; __platformDbRecoverAt?: number };
      if (!g.__platformDbErrLogAt || now - g.__platformDbErrLogAt > 15_000) {
        g.__platformDbErrLogAt = now;
        console.error("[doctorPlatformApi] database unreachable —", userFacingDbError(e));
      }
      // Serialize recovery attempts (avoid disconnect storms).
      if (!g.__platformDbRecoverAt || now - g.__platformDbRecoverAt > 5_000) {
        g.__platformDbRecoverAt = now;
        void recoverPrismaConnection();
      }
      sendJson(res, 503, { ok: false, error: userFacingDbError(e) });
      return true;
    }
    console.error("[doctorPlatformApi]", e);
    sendJson(res, 500, {
      ok: false,
      error: userFacingDbError(e),
    });
    return true;
  }
}
