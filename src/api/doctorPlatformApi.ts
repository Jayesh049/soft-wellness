/**
 * Doctor & Patient Platform API — `/api/platform/*`
 * Auth, disease board, consultations, tips (educational demo only).
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ensurePrismaReady, prisma } from "../lib/prisma.js";
import { userFacingDbError } from "../lib/prismaErrors.js";
import { emitConsultMessage, createNotification } from "../realtime/consultSocket.js";
import { createRazorpayOrder, razorpayConfigured, razorpayKeyId, verifyRazorpaySignature } from "./razorpay.js";
import {
  createStripeCheckoutSession,
  stripeConfigured,
  stripePublishableKey,
  verifyStripeWebhook,
} from "./stripe.js";
import {
  isJwtSecretConfigured,
  signPending2faToken,
  signPlatformToken,
  verifyPending2faToken,
  verifyPlatformToken,
  verifyTokenFromRequest,
} from "./platformAuth.js";
import { generateTotpSecret, totpQrDataUrl, totpOtpauthUrl, verifyTotpCode } from "./platform2fa.js";
import { verifyGoogleIdToken } from "./platformGoogleAuth.js";
import { randomBytes } from "node:crypto";
import {
  createDigilockerStartUrl,
  exchangeDigilockerCode,
  fetchDigilockerDegreeCandidate,
  hashDigilockerDocumentId,
  digilockerConfigured
} from "./digilocker.js";
import { runRatingValidation } from "../rating/validation.js";
import { sendSignupConfirmationEmail } from "../lib/platformEmail.js";

const SALT_ROUNDS = 10;
const digilockerStateToUser = new Map<string, string>();

// Simple in-memory rate limiter: max 10 attempts per IP per 15-minute window
const authAttempts = new Map<string, { count: number; windowStart: number }>();
const AUTH_RATE_LIMIT = 10;
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;

function isRateLimited(req: IncomingMessage): boolean {
  const ip =
    (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || now - entry.windowStart > AUTH_RATE_WINDOW_MS) {
    authAttempts.set(ip, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > AUTH_RATE_LIMIT;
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

/** Save patient row — raw SQL fallback if Prisma client was not regenerated after migration. */
async function persistPatientProfile(userId: string, fields: PatientProfileFields): Promise<void> {
  try {
    await prisma.platformPatient.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: { ...fields },
    });
  } catch (e) {
    // Fallback for older Prisma clients missing newer columns
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.includes("Unknown argument")) {
      throw e;
    }
    await prisma.$executeRawUnsafe(
      `INSERT INTO "PlatformPatient" ("userId", age, "bloodGroup", city, languages, medications, conditions, allergies)
       VALUES ($8, $1, $2, $3, $4, $5, $6::text[], $7::text[])
       ON CONFLICT ("userId") DO UPDATE
       SET age = $1,
           "bloodGroup" = $2,
           city = $3,
           languages = $4,
           medications = $5,
           conditions = $6::text[],
           allergies = $7::text[]`,
      fields.age,
      fields.bloodGroup,
      fields.city,
      fields.languages,
      fields.medications,
      fields.conditions,
      fields.allergies,
      userId
    );
    // Best-effort: persist the Soft Wellness columns when the DB is migrated
    // even though the Prisma client is stale.
    try {
      await prisma.$executeRawUnsafe(
        `UPDATE "PlatformPatient" SET
           gender = $1, dob = $2, phone = $3, "maritalStatus" = $4, occupation = $5,
           "heightCm" = $6, "weightKg" = $7, "sleepHours" = $8, "energyLevel" = $9,
           diet = $10, exercise = $11, "waterIntake" = $12, smoking = $13, alcohol = $14,
           goals = $15, notes = $16, about = $17
         WHERE "userId" = $18`,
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
        fields.about,
        userId
      );
    } catch {
      // DB not migrated yet — legacy fields were saved, new ones are skipped.
    }
  }
}

const PLATFORM_CORS_ORIGIN = process.env.CORS_ORIGIN || process.env.FRONTEND_URL || "*";

function setCors(res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", PLATFORM_CORS_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
  if (PLATFORM_CORS_ORIGIN !== "*") {
    res.setHeader("Vary", "Origin");
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  setCors(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readBody<T = unknown>(req: IncomingMessage): Promise<T | null> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.from(c));
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function readRawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks).toString("utf8");
}

/** Ensure Soft Wellness invoices exist for a patient (tips, consult fees, demo labs). */
async function ensurePatientInvoices(patientId: string): Promise<void> {
  const existing = await prisma.platformInvoice.count({ where: { patientId } });
  if (existing > 0) return;

  const tips = await prisma.platformTip.findMany({
    where: { giverId: patientId, status: "PAID" },
    include: { receiver: { select: { name: true } } },
    take: 20,
    orderBy: { createdAt: "desc" },
  });
  for (const tip of tips) {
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

  const consults = await prisma.consultation.findMany({
    where: {
      OR: [{ user1Id: patientId }, { user2Id: patientId }],
      status: { in: ["CLOSED", "ACTIVE", "REQUESTED"] },
    },
    include: {
      user1: { select: { id: true, name: true, role: true, doctor: true } },
      user2: { select: { id: true, name: true, role: true, doctor: true } },
    },
    take: 15,
    orderBy: { updatedAt: "desc" },
  });
  for (const c of consults) {
    const other = c.user1Id === patientId ? c.user2 : c.user1;
    if (other.role !== "DOCTOR") continue;
    const fee = other.doctor?.fee ?? 500;
    const due = c.status === "CLOSED" ? "PAID" : "DUE";
    await prisma.platformInvoice.create({
      data: {
        patientId,
        type: "CONSULTATION",
        description: `Consultation with ${other.name}`,
        amount: fee,
        currency: "INR",
        status: due,
        consultationId: c.id,
        createdAt: c.startedAt,
      },
    });
  }

  const labCount = await prisma.platformInvoice.count({ where: { patientId, type: "LAB" } });
  if (labCount === 0) {
    await prisma.platformInvoice.createMany({
      data: [
        {
          patientId,
          type: "LAB",
          description: "Complete blood count (CBC)",
          amount: 450,
          currency: "INR",
          status: "DUE",
        },
        {
          patientId,
          type: "LAB",
          description: "Lipid profile panel",
          amount: 800,
          currency: "INR",
          status: "PAID",
        },
      ],
    });
  }
}

async function ensurePatientReminders(userId: string): Promise<void> {
  const count = await prisma.platformReminder.count({ where: { userId } });
  if (count > 0) return;
  const now = Date.now();
  await prisma.platformReminder.createMany({
    data: [
      {
        userId,
        title: "A gentle reminder: you are enough",
        body: "Take a slow breath. Hydrate, stretch for a minute, and check in with how you feel today.",
        dueAt: new Date(now + 2 * 60 * 60 * 1000),
        read: false,
      },
      {
        userId,
        title: "Upcoming consultation",
        body: "Your Soft Wellness visit is coming up. Prepare any questions for your care team.",
        dueAt: new Date(now + 24 * 60 * 60 * 1000),
        read: false,
      },
      {
        userId,
        title: "Medication check-in",
        body: "If you take daily medication, confirm today’s dose and note any side effects for your doctor.",
        dueAt: new Date(now - 3 * 60 * 60 * 1000),
        read: true,
      },
    ],
  });
}

/** Protected routes: verify JWT from Authorization header. */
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
  twoFactorEnabled?: boolean;
  doctor?: unknown;
  patient?: unknown;
  createdAt?: Date;
}) {
  const { passwordHash: _p, totpSecret: _t, ...rest } = user as typeof user & { totpSecret?: string };
  return {
    ...rest,
    initials: initials(user.name),
    twoFactorEnabled: user.twoFactorEnabled ?? false,
  };
}

type PlatformUserRow = {
  id: string;
  email: string;
  name: string;
  role: "DOCTOR" | "PATIENT";
  passwordHash: string;
  twoFactorEnabled: boolean;
  totpSecret: string | null;
  doctor?: unknown;
  patient?: unknown;
};

function issueAuthResponse(res: ServerResponse, status: number, user: PlatformUserRow) {
  const safe = safeUser(user);
  if (user.twoFactorEnabled && user.totpSecret) {
    sendJson(res, status, {
      ok: true,
      step: "2fa_required",
      pendingToken: signPending2faToken(user.id),
      user: safe,
    });
    return;
  }
  const { token, expiresIn } = signPlatformToken(user);
  sendJson(res, status, {
    ok: true,
    step: "complete",
    token,
    tokenType: "Bearer",
    expiresIn,
    user: safe,
    userId: user.id,
    storedInDatabase: true,
    ...(isJwtSecretConfigured() ? {} : { warning: "Set JWT_SECRET on the server in production" }),
  });
}

async function issueRegisterResponse(
  res: ServerResponse,
  status: number,
  user: PlatformUserRow
): Promise<void> {
  const confirmationEmailSent = await sendSignupConfirmationEmail({
    name: user.name,
    email: user.email,
    role: user.role,
  });
  sendJson(res, status, {
    ok: true,
    step: "registered",
    message: "Your account has been set up successfully",
    email: user.email,
    name: user.name,
    role: user.role,
    userId: user.id,
    storedInDatabase: true,
    confirmationEmailSent,
  });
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
    setCors(res);
    res.statusCode = 204;
    res.end();
    return true;
  }

  const path = url.pathname.replace("/api/platform", "");

  try {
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
        // Return 201 shape (not an error) so the email existence is not revealed to callers.
        // A real signup confirmation email is the correct signal to the legitimate owner.
        sendJson(res, 201, {
          ok: true,
          step: "registered",
          message: "If this email is new, your account has been created. Check your inbox.",
          email: body.email,
        });
        return true;
      }

      const passwordHash = await bcrypt.hash(body.password, SALT_ROUNDS);
      const user = await prisma.platformUser.create({
        data: {
          email: body.email,
          passwordHash,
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

      await issueRegisterResponse(res, 201, user);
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

      const user = await prisma.platformUser.findUnique({
        where: { email: body.email },
        include: { doctor: true, patient: true },
      });

      if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
        sendJson(res, 401, { ok: false, error: "Invalid credentials" });
        return true;
      }

      issueAuthResponse(res, 200, user);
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

      const profile = await verifyGoogleIdToken(body.idToken);
      if (!profile) {
        sendJson(res, 401, { ok: false, error: "Invalid Google token" });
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
        const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), SALT_ROUNDS);
        user = await prisma.platformUser.create({
          data: {
            email: profile.email,
            name: profile.name,
            passwordHash,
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
        await issueRegisterResponse(res, 201, user);
        return true;
      } else if (!user.googleId) {
        user = await prisma.platformUser.update({
          where: { id: user.id },
          data: { googleId: profile.googleId },
          include: { doctor: true, patient: true },
        });
      }

      issueAuthResponse(res, 200, user);
      return true;
    }

    // ── POST /auth/2fa/verify — complete login after TOTP ─────────────
    if (req.method === "POST" && path === "/auth/2fa/verify") {
      const body = await readBody<{ pendingToken: string; code: string }>(req);
      if (!body?.pendingToken || !body.code) {
        sendJson(res, 400, { ok: false, error: "pendingToken and code required" });
        return true;
      }
      const pending = verifyPending2faToken(body.pendingToken);
      if (!pending) {
        sendJson(res, 401, { ok: false, error: "2FA session expired — log in again" });
        return true;
      }
      const user = await prisma.platformUser.findUnique({
        where: { id: pending.userId },
        include: { doctor: true, patient: true },
      });
      if (!user?.totpSecret || !verifyTotpCode(user.totpSecret, body.code)) {
        sendJson(res, 401, { ok: false, error: "Invalid verification code" });
        return true;
      }
      const { token, expiresIn } = signPlatformToken(user);
      sendJson(res, 200, {
        ok: true,
        step: "complete",
        token,
        tokenType: "Bearer",
        expiresIn,
        user: safeUser(user),
        userId: user.id,
        storedInDatabase: true,
      });
      return true;
    }

    // ── POST /auth/2fa/setup — start 2FA enrollment (authenticated) ───
    if (req.method === "POST" && path === "/auth/2fa/setup") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const secret = generateTotpSecret();
      await prisma.platformUser.update({
        where: { id: auth.userId },
        data: { totpSecret: secret, twoFactorEnabled: false },
      });
      const user = await prisma.platformUser.findUnique({ where: { id: auth.userId } });
      const otpauthUrl = totpOtpauthUrl(user!.email, secret);
      const qrDataUrl = await totpQrDataUrl(otpauthUrl);
      sendJson(res, 200, {
        ok: true,
        secret,
        otpauthUrl,
        qrDataUrl,
        message: "Scan QR in Google Authenticator, then POST /auth/2fa/enable with a code",
      });
      return true;
    }

    // ── POST /auth/2fa/enable — confirm 2FA with valid code ───────────
    if (req.method === "POST" && path === "/auth/2fa/enable") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const body = await readBody<{ code: string; password: string }>(req);
      if (!body?.code || !body.password) {
        sendJson(res, 400, { ok: false, error: "code and current password required" });
        return true;
      }
      const user = await prisma.platformUser.findUnique({ where: { id: auth.userId } });
      if (!user) {
        sendJson(res, 401, { ok: false, error: "User not found" });
        return true;
      }
      // Require password confirmation to prevent session-hijack → lockout
      if (user.passwordHash && !(await bcrypt.compare(body.password, user.passwordHash))) {
        sendJson(res, 403, { ok: false, error: "Incorrect password" });
        return true;
      }
      if (!user.totpSecret || !verifyTotpCode(user.totpSecret, body.code)) {
        sendJson(res, 400, { ok: false, error: "Invalid code — try again" });
        return true;
      }
      await prisma.platformUser.update({
        where: { id: auth.userId },
        data: { twoFactorEnabled: true },
      });
      sendJson(res, 200, { ok: true, twoFactorEnabled: true });
      return true;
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
      sendJson(res, 200, {
        ok: true,
        valid: true,
        user: safeUser(user),
        claims: verified.payload,
      });
      return true;
    }

    // ── POST /auth/verify — verify token (body or header) ─────────────
    if (req.method === "POST" && path === "/auth/verify") {
      const body = await readBody<{ token?: string }>(req);
      const headerResult = verifyTokenFromRequest(req);
      const token =
        body?.token?.trim() ||
        (headerResult.ok ? req.headers.authorization?.slice(7) : undefined);
      if (!token) {
        sendJson(res, 400, { ok: false, error: "token required in body or Authorization header" });
        return true;
      }
      const verified = verifyPlatformToken(token);
      if (!verified.ok) {
        sendJson(res, 401, { ok: false, valid: false, error: verified.error, code: verified.code });
        return true;
      }
      sendJson(res, 200, { ok: true, valid: true, claims: verified.payload });
      return true;
    }

    // ── GET /doctors ──────────────────────────────────────────────────
    if (req.method === "GET" && path === "/doctors") {
      const doctors = await prisma.platformUser.findMany({
        where: { role: "DOCTOR" },
        include: { doctor: true },
        take: 30,
        orderBy: { createdAt: "desc" },
      });
      sendJson(res, 200, {
        ok: true,
        doctors: await Promise.all(
          doctors.map(async (u) => {
            const agg = await prisma.doctorRating.aggregate({
              where: { doctorId: u.id, status: "APPROVED" },
              _avg: { score: true },
              _count: { score: true }
            });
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
            };
          })
        ),
      });
      return true;
    }

    // ── GET /patients ─────────────────────────────────────────────────
    if (req.method === "GET" && path === "/patients") {
      const patients = await prisma.platformUser.findMany({
        where: { role: "PATIENT" },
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
      const postId = likeMatch[1]!;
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

    // ── POST /tips ────────────────────────────────────────────────────
    if (req.method === "POST" && path === "/tips") {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      const body = await readBody<{
        receiverId: string;
        amount: number;
        replyId?: string;
        note?: string;
      }>(req);
      if (!body?.receiverId || !body.amount || body.amount < 1) {
        sendJson(res, 400, { ok: false, error: "receiverId and amount (>=1) required" });
        return true;
      }

      const tip = await prisma.platformTip.create({
        data: {
          giverId: auth.userId,
          receiverId: body.receiverId,
          amount: Math.floor(body.amount),
          replyId: body.replyId,
          note: body.note,
        },
      });

      sendJson(res, 201, { ok: true, tip });
      return true;
    }

    // ── POST /tips/order — start a tip payment (Razorpay, or simulated) ──
    if (req.method === "POST" && path === "/tips/order") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const body = await readBody<{ receiverId: string; amount: number; replyId?: string; note?: string }>(req);
      if (!body?.receiverId || !body.amount || body.amount < 1) {
        sendJson(res, 400, { ok: false, error: "receiverId and amount (>=1) required" });
        return true;
      }
      const amount = Math.floor(body.amount);
      const simulated = !razorpayConfigured();
      let gatewayOrderId: string | null = null;
      if (!simulated) {
        try {
          const order = await createRazorpayOrder(amount, `tip_${Date.now()}`);
          gatewayOrderId = order?.id ?? null;
        } catch (e) {
          sendJson(res, 502, { ok: false, error: (e as Error).message });
          return true;
        }
      }
      const tip = await prisma.platformTip.create({
        data: {
          giverId: auth.userId,
          receiverId: body.receiverId,
          amount,
          replyId: body.replyId,
          note: body.note,
          currency: "INR",
          status: simulated ? "PAID" : "CREATED",
          gatewayOrderId
        }
      });
      if (simulated) {
        void createNotification(body.receiverId, {
          type: "tip",
          title: `You received ₹${amount}`,
          body: body.note ?? "Thank-you tip (simulated)",
          link: "earnings"
        });
      }
      sendJson(res, 200, {
        ok: true,
        simulated,
        tipId: tip.id,
        orderId: gatewayOrderId,
        keyId: razorpayKeyId(),
        amount,
        currency: "INR"
      });
      return true;
    }

    // ── POST /tips/verify — confirm a Razorpay payment (HMAC) ──
    if (req.method === "POST" && path === "/tips/verify") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const body = await readBody<{
        tipId: string;
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }>(req);
      if (!body?.tipId) {
        sendJson(res, 400, { ok: false, error: "tipId required" });
        return true;
      }
      if (!verifyRazorpaySignature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature)) {
        sendJson(res, 400, { ok: false, error: "Signature verification failed" });
        return true;
      }
      const existing = await prisma.platformTip.findFirst({ where: { id: body.tipId, giverId: auth.userId } });
      if (!existing) {
        sendJson(res, 404, { ok: false, error: "Tip not found" });
        return true;
      }
      const tip = await prisma.platformTip.update({
        where: { id: body.tipId },
        data: { status: "PAID", gatewayPaymentId: body.razorpay_payment_id }
      });
      void createNotification(tip.receiverId, {
        type: "tip",
        title: `You received ₹${tip.amount}`,
        body: tip.note ?? "Thank-you tip",
        link: "earnings"
      });
      sendJson(res, 200, { ok: true, tip });
      return true;
    }

    // ── GET /tips/received ────────────────────────────────────────────
    if (req.method === "GET" && path === "/tips/received") {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      const tips = await prisma.platformTip.findMany({
        where: { receiverId: auth.userId },
        include: { giver: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      });

      const total = tips.reduce((s, t) => s + t.amount, 0);
      sendJson(res, 200, {
        ok: true,
        tips: tips.map((t) => ({
          id: t.id,
          patient: t.giver.name,
          initials: initials(t.giver.name),
          amount: `₹${t.amount}`,
          type: t.note ?? "Tip",
          time: t.createdAt.toLocaleString(),
        })),
        total,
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
      });
      sendJson(res, 200, {
        ok: true,
        invoices: invoices.map((inv) => ({
          id: inv.id,
          shortId: `INV-${inv.createdAt.getFullYear()}-${inv.id.slice(-4).toUpperCase()}`,
          type: inv.type,
          description: inv.description,
          amount: inv.amount,
          currency: inv.currency,
          status: inv.status,
          date: inv.createdAt.toISOString(),
          consultationId: inv.consultationId,
          tipId: inv.tipId,
        })),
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
      });
      const breakdown = { CONSULTATION: 0, LAB: 0, TIP: 0 };
      for (const inv of monthInvoices) {
        if (inv.type in breakdown) {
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
          amountDue,
          breakdown,
          monthLabel: start.toLocaleString("en-IN", { month: "long", year: "numeric" }),
          allUpToDate: amountDue === 0,
        },
        publishableKey: stripePublishableKey(),
        stripeConfigured: stripeConfigured(),
      });
      return true;
    }

    // ── GET /billing/tips — tips given by patient ─────────────────────
    if (req.method === "GET" && path === "/billing/tips") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const tips = await prisma.platformTip.findMany({
        where: { giverId: auth.userId },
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
          date: t.createdAt.toISOString(),
        })),
      });
      return true;
    }

    // ── POST /billing/checkout — Stripe Checkout (or simulated) ───────
    if (req.method === "POST" && path === "/billing/checkout") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patient billing only" });
        return true;
      }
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
      if (invoice.status === "PAID" || invoice.status === "CANCELLED") {
        sendJson(res, 400, { ok: false, error: "Invoice is not payable" });
        return true;
      }
      const user = await prisma.platformUser.findUnique({
        where: { id: auth.userId },
        select: { email: true },
      });
      const origin =
        (typeof req.headers.origin === "string" && req.headers.origin) ||
        process.env.PLATFORM_PUBLIC_URL ||
        "http://localhost:3001";
      const successUrl = body.successUrl || `${origin}/platform?billing=success&invoice=${invoice.id}`;
      const cancelUrl = body.cancelUrl || `${origin}/platform?billing=cancel`;

      if (!stripeConfigured()) {
        const paid = await prisma.platformInvoice.update({
          where: { id: invoice.id },
          data: { status: "PAID", stripePaymentIntentId: `sim_${Date.now()}` },
        });
        sendJson(res, 200, {
          ok: true,
          simulated: true,
          invoice: { id: paid.id, status: paid.status },
        });
        return true;
      }
      try {
        const session = await createStripeCheckoutSession({
          amountInr: invoice.amount,
          currency: invoice.currency,
          invoiceId: invoice.id,
          description: invoice.description,
          successUrl,
          cancelUrl,
          customerEmail: user?.email,
        });
        if (!session?.id) {
          sendJson(res, 502, { ok: false, error: "Stripe session not created" });
          return true;
        }
        await prisma.platformInvoice.update({
          where: { id: invoice.id },
          data: { stripeSessionId: session.id },
        });
        sendJson(res, 200, {
          ok: true,
          simulated: false,
          url: session.url,
          sessionId: session.id,
          publishableKey: stripePublishableKey(),
        });
      } catch (e) {
        sendJson(res, 502, { ok: false, error: (e as Error).message });
      }
      return true;
    }

    // ── POST /billing/webhook — Stripe events ─────────────────────────
    if (req.method === "POST" && path === "/billing/webhook") {
      const raw = await readRawBody(req);
      const sig = String(req.headers["stripe-signature"] || "");
      if (stripeConfigured() && process.env.STRIPE_WEBHOOK_SECRET) {
        if (!verifyStripeWebhook(raw, sig)) {
          sendJson(res, 400, { ok: false, error: "Invalid Stripe signature" });
          return true;
        }
      }
      let event: { type?: string; data?: { object?: Record<string, unknown> } };
      try {
        event = JSON.parse(raw) as typeof event;
      } catch {
        sendJson(res, 400, { ok: false, error: "Invalid JSON" });
        return true;
      }
      if (event.type === "checkout.session.completed") {
        const obj = event.data?.object || {};
        const invoiceId =
          (typeof obj.client_reference_id === "string" && obj.client_reference_id) ||
          (obj.metadata && typeof (obj.metadata as { invoiceId?: string }).invoiceId === "string"
            ? (obj.metadata as { invoiceId: string }).invoiceId
            : null);
        const sessionId = typeof obj.id === "string" ? obj.id : null;
        const pi =
          typeof obj.payment_intent === "string"
            ? obj.payment_intent
            : obj.payment_intent && typeof (obj.payment_intent as { id?: string }).id === "string"
              ? (obj.payment_intent as { id: string }).id
              : null;
        if (invoiceId) {
          await prisma.platformInvoice.updateMany({
            where: { id: invoiceId },
            data: {
              status: "PAID",
              stripeSessionId: sessionId ?? undefined,
              stripePaymentIntentId: pi ?? undefined,
            },
          });
        } else if (sessionId) {
          await prisma.platformInvoice.updateMany({
            where: { stripeSessionId: sessionId },
            data: { status: "PAID", stripePaymentIntentId: pi ?? undefined },
          });
        }
      }
      sendJson(res, 200, { ok: true, received: true });
      return true;
    }

    // ── GET /reminders ────────────────────────────────────────────────
    if (req.method === "GET" && path === "/reminders") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      await ensurePatientReminders(auth.userId);
      const reminders = await prisma.platformReminder.findMany({
        where: { userId: auth.userId, dismissed: false },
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
      const body = await readBody<{ read?: boolean; dismissed?: boolean }>(req);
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

    // ── POST /consultations/book — Soft Wellness appointment book ─────
    if (req.method === "POST" && path === "/consultations/book") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "PATIENT") {
        sendJson(res, 403, { ok: false, error: "Patients book appointments" });
        return true;
      }
      const body = await readBody<{ doctorId: string; scheduledAt?: string }>(req);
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
          },
          include: {
            messages: true,
            user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
            user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          },
        });
      } else if (scheduledAt) {
        consult = await prisma.consultation.update({
          where: { id: consult.id },
          data: {
            scheduledAt,
            status: consult.status === "CLOSED" || consult.status === "REJECTED" ? "REQUESTED" : consult.status,
          },
          include: {
            messages: { orderBy: { sentAt: "asc" }, take: 80 },
            user1: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
            user2: { select: { id: true, name: true, role: true, doctor: true, patient: true } },
          },
        });
      }
      const fee = doctor.doctor?.fee ?? 500;
      const hasInv = await prisma.platformInvoice.findFirst({
        where: { patientId: auth.userId, consultationId: consult.id },
      });
      if (!hasInv) {
        await prisma.platformInvoice.create({
          data: {
            patientId: auth.userId,
            type: "CONSULTATION",
            description: `Consultation with ${doctor.name}`,
            amount: fee,
            currency: "INR",
            status: "DUE",
            consultationId: consult.id,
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
      sendJson(res, 200, { ok: true, consultation: consult });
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
      const updated = await prisma.consultation.update({
        where: { id: consultationId },
        data: { status: decision === "ACCEPT" ? "ACTIVE" : "REJECTED" }
      });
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
      const updated = await prisma.consultation.update({
        where: { id },
        data: { status: "CLOSED", closedAt: new Date() }
      });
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
      const uid = auth.userId;
      const [consultations, active, posts, replies, tipsRecv, tipsGiven, rating] = await Promise.all([
        prisma.consultation.count({ where: { OR: [{ user1Id: uid }, { user2Id: uid }] } }),
        prisma.consultation.count({ where: { status: "ACTIVE", OR: [{ user1Id: uid }, { user2Id: uid }] } }),
        prisma.diseasePost.count({ where: { authorId: uid } }),
        prisma.doctorReply.count({ where: { doctorId: uid } }),
        prisma.platformTip.aggregate({ where: { receiverId: uid, status: "PAID" }, _sum: { amount: true }, _count: true }),
        prisma.platformTip.aggregate({ where: { giverId: uid, status: "PAID" }, _sum: { amount: true }, _count: true }),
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
      const total = tips.reduce((a, t) => a + t.amount, 0);
      const thisMonth = tips.filter((t) => t.createdAt >= monthStart).reduce((a, t) => a + t.amount, 0);
      const count = tips.length;
      sendJson(res, 200, {
        ok: true,
        total,
        thisMonth,
        count,
        avg: count ? Math.round(total / count) : 0,
        tips: tips.map((t) => ({
          patient: t.giver?.name ?? "Anonymous",
          amount: t.amount,
          note: t.note,
          createdAt: t.createdAt
        }))
      });
      return true;
    }

    // ── GET/PUT /settings — availability + notification prefs ──
    if (path === "/settings" && (req.method === "GET" || req.method === "PUT")) {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (req.method === "PUT") {
        const b = await readBody<{ availability?: string; notifPrefs?: Record<string, boolean> }>(req);
        await prisma.platformUser.update({
          where: { id: auth.userId },
          data: {
            ...(b?.availability && ["ONLINE", "AWAY", "OFFLINE"].includes(b.availability)
              ? { availability: b.availability }
              : {}),
            ...(b?.notifPrefs && typeof b.notifPrefs === "object" ? { notifPrefs: b.notifPrefs } : {})
          }
        });
      }
      const u = await prisma.platformUser.findUnique({
        where: { id: auth.userId },
        select: { availability: true, notifPrefs: true, name: true, email: true }
      });
      sendJson(res, 200, {
        ok: true,
        settings: {
          availability: u?.availability ?? "ONLINE",
          notifPrefs: u?.notifPrefs ?? null,
          name: u?.name,
          email: u?.email
        }
      });
      return true;
    }

    // ── GET /notifications — list + unread count ──
    if (req.method === "GET" && path === "/notifications") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      const [rows, unread] = await Promise.all([
        prisma.notification.findMany({ where: { userId: auth.userId }, orderBy: { createdAt: "desc" }, take: 50 }),
        prisma.notification.count({ where: { userId: auth.userId, read: false } })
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
        await prisma.notification.updateMany({ where: { userId: auth.userId, read: false }, data: { read: true } });
      } else if (b?.id) {
        await prisma.notification.updateMany({ where: { id: b.id, userId: auth.userId }, data: { read: true } });
      }
      const unread = await prisma.notification.count({ where: { userId: auth.userId, read: false } });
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
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Doctors only review queue (admin-lite)." });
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
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Doctors only review endpoint." });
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
      const requestedState = url.searchParams.get("state") || undefined;
      const start = createDigilockerStartUrl(requestedState);
      digilockerStateToUser.set(start.state, auth.userId);
      sendJson(res, 200, { ok: true, authUrl: start.url, state: start.state });
      return true;
    }

    // ── GET /doctors/digilocker/callback ──────────────────────────────
    if (req.method === "GET" && path === "/doctors/digilocker/callback") {
      const code = url.searchParams.get("code") || "";
      const state = url.searchParams.get("state") || "";
      if (!code || !state) {
        sendJson(res, 400, { ok: false, error: "code and state required" });
        return true;
      }
      const userId = digilockerStateToUser.get(state);
      if (!userId) {
        sendJson(res, 400, { ok: false, error: "Invalid or expired DigiLocker state" });
        return true;
      }
      digilockerStateToUser.delete(state);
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

    // ── POST /doctors/verification/simulate — demo verify (no DigiLocker keys) ──
    if (req.method === "POST" && path === "/doctors/verification/simulate") {
      const auth = requireAuth(req, res);
      if (!auth) return true;
      if (auth.role !== "DOCTOR") {
        sendJson(res, 403, { ok: false, error: "Doctors only" });
        return true;
      }
      const doctor = await prisma.platformDoctor.findUnique({ where: { userId: auth.userId } });
      if (!doctor) {
        sendJson(res, 404, { ok: false, error: "Doctor profile not found" });
        return true;
      }
      const verification = await prisma.doctorVerification.create({
        data: {
          doctorId: doctor.id,
          provider: "simulated",
          status: "VERIFIED",
          rawMeta: { simulated: true, note: "Demo verification — not a real DigiLocker check." } as Prisma.InputJsonValue
        }
      });
      await prisma.platformDoctor.update({ where: { id: doctor.id }, data: { verified: true } });
      sendJson(res, 201, { ok: true, simulated: true, verificationId: verification.id, verified: true });
      return true;
    }

    // ── GET /profile ──────────────────────────────────────────────────
    if (req.method === "GET" && path === "/profile") {
      const auth = requireAuth(req, res);
      if (!auth) return true;

      const user = await prisma.platformUser.findUnique({
        where: { id: auth.userId },
        include: {
          doctor: true,
          patient: true,
          posts: { orderBy: { createdAt: "desc" }, take: 10 },
          replies: { orderBy: { createdAt: "desc" }, take: 10 },
          tipsReceived: { orderBy: { createdAt: "desc" }, take: 20, include: { giver: { select: { name: true } } } },
          _count: { select: { posts: true, consultsAs1: true, consultsAs2: true, tipsGiven: true } },
        },
      });

      if (!user) {
        sendJson(res, 404, { ok: false, error: "User not found" });
        return true;
      }

      const consultCount =
        (user._count?.consultsAs1 ?? 0) + (user._count?.consultsAs2 ?? 0);

      sendJson(res, 200, {
        ok: true,
        user: safeUser(user),
        stats: {
          posts: user._count?.posts ?? 0,
          consultations: consultCount,
          tipsGivenCount: user._count?.tipsGiven ?? 0,
        },
        profile:
          user.role === "PATIENT" && user.patient
            ? {
                name: user.name,
                age: user.patient.age,
                bloodGroup: user.patient.bloodGroup,
                city: user.patient.city,
                languages: user.patient.languages,
                medications: user.patient.medications,
                conditions: user.patient.conditions,
                allergies: user.patient.allergies,
                gender: user.patient.gender ?? null,
                dob: user.patient.dob ?? null,
                phone: user.patient.phone ?? null,
                maritalStatus: user.patient.maritalStatus ?? null,
                occupation: user.patient.occupation ?? null,
                heightCm: user.patient.heightCm ?? null,
                weightKg: user.patient.weightKg ?? null,
                sleepHours: user.patient.sleepHours ?? null,
                energyLevel: user.patient.energyLevel ?? null,
                diet: user.patient.diet ?? null,
                exercise: user.patient.exercise ?? null,
                waterIntake: user.patient.waterIntake ?? null,
                smoking: user.patient.smoking ?? null,
                alcohol: user.patient.alcohol ?? null,
                goals: user.patient.goals ?? null,
                notes: user.patient.notes ?? null,
                about: user.patient.about ?? null,
              }
            : user.role === "DOCTOR" && user.doctor
              ? {
                  name: user.name,
                  specialty: user.doctor.specialty,
                  regNo: user.doctor.regNo,
                  hospital: user.doctor.hospital,
                  experience: user.doctor.experience,
                  bio: user.doctor.bio,
                  fee: user.doctor.fee,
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
        age?: number;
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
        heightCm?: number;
        weightKg?: number;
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
      }>(req);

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
        const num = (v: number | undefined, prev: number | null | undefined): number | null =>
          v !== undefined ? Number(v) || null : (prev ?? null);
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
            ...(body?.fee !== undefined ? { fee: Number(body.fee) || 500 } : {}),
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
        message: "Profile updated",
      });
      return true;
    }

    sendJson(res, 404, { ok: false, error: `Unknown platform route: ${path}` });
    return true;
  } catch (e) {
    console.error("[doctorPlatformApi]", e);
    sendJson(res, 500, {
      ok: false,
      error: userFacingDbError(e),
    });
    return true;
  }
}
