/**
 * Stripe Checkout + Customer Portal (REST — no SDK required).
 *
 * Gated on STRIPE_SECRET_KEY and PAYMENTS_MODE (src/payments/mode.ts). Without
 * them nothing is charged and nothing is marked paid; local testing uses the
 * sandbox mode, whose records are labelled as test payments.
 */
import crypto from "node:crypto";
import { fetchWithTimeout } from "../lib/fetchWithTimeout.js";

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function stripePublishableKey(): string {
  return process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
}

export type StripeCheckoutSession = {
  id: string;
  url: string | null;
  /** open | complete | expired */
  status?: string;
  /** Unix seconds after which an open session can no longer be paid. */
  expires_at?: number | null;
  payment_status?: string;
  amount_total?: number | null;
  currency?: string | null;
  payment_intent?: string | { id: string } | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string>;
};

export type StripeCustomer = { id: string };

/** A PaymentIntent's state: "processing" while a delayed method settles, "requires_payment_method" after it failed. */
export type StripePaymentIntent = { id: string; status?: string };

/** Stripe answered with an error status; status and Stripe's error code say what kind. */
export class StripeApiError extends Error {
  constructor(
    path: string,
    readonly status: number,
    readonly code: string | null
  ) {
    super(`Stripe ${path} failed: ${status}${code ? ` (${code})` : ""}`);
    this.name = "StripeApiError";
  }
}

/**
 * Stripe has no such object under the current keys: a definite answer, unlike a
 * timeout or a 5xx. A test-mode id read with a live key (or the reverse) is one.
 */
export function isMissingStripeObject(e: unknown): boolean {
  return e instanceof StripeApiError && (e.status === 404 || e.code === "resource_missing");
}

function stripeAuthHeader(): string {
  return `Bearer ${process.env.STRIPE_SECRET_KEY}`;
}

async function stripeRequest<T>(
  method: "GET" | "POST",
  path: string,
  body?: URLSearchParams,
  idempotencyKey?: string
): Promise<T> {
  const res = await fetchWithTimeout(`https://api.stripe.com/v1${path}`, {
    method,
    headers: {
      Authorization: stripeAuthHeader(),
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    ...(body ? { body: body.toString() } : {}),
  });
  if (!res.ok) {
    // Stripe's error body stays in the log; callers answer with their own wording.
    const text = (await res.text().catch(() => "")).slice(0, 400);
    console.error(`[stripe] ${method} ${path} failed: ${res.status} ${text}`);
    let code: string | null = null;
    try {
      const parsed = JSON.parse(text) as { error?: { code?: unknown } };
      if (typeof parsed.error?.code === "string") code = parsed.error.code;
    } catch {
      /* not JSON (cut off, or a proxy's page) */
    }
    throw new StripeApiError(path, res.status, code);
  }
  return (await res.json()) as T;
}

/** Create a Checkout Session for one Soft Wellness invoice (amount in INR rupees). */
export async function createStripeCheckoutSession(opts: {
  amountInr: number;
  currency?: string;
  invoiceId?: string;
  tipId?: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string;
  customerId?: string;
  /** Same key, same session: a double click cannot open two charges for one invoice. */
  idempotencyKey?: string;
}): Promise<StripeCheckoutSession | null> {
  if (!stripeConfigured()) return null;
  const currency = (opts.currency || "inr").toLowerCase();
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("success_url", opts.successUrl);
  params.set("cancel_url", opts.cancelUrl);
  params.set("line_items[0][price_data][currency]", currency);
  params.set("line_items[0][price_data][unit_amount]", String(Math.round(opts.amountInr * 100)));
  params.set("line_items[0][price_data][product_data][name]", opts.description.slice(0, 120) || "Soft Wellness payment");
  params.set("line_items[0][quantity]", "1");

  if (opts.invoiceId) {
    params.set("client_reference_id", opts.invoiceId);
    params.set("metadata[invoiceId]", opts.invoiceId);
  }
  if (opts.tipId) {
    params.set("client_reference_id", opts.tipId);
    params.set("metadata[tipId]", opts.tipId);
  }
  if (opts.customerId) params.set("customer", opts.customerId);
  else if (opts.customerEmail) params.set("customer_email", opts.customerEmail);

  return stripeRequest<StripeCheckoutSession>("POST", "/checkout/sessions", params, opts.idempotencyKey);
}

export async function retrieveCheckoutSession(sessionId: string): Promise<StripeCheckoutSession> {
  return stripeRequest<StripeCheckoutSession>("GET", `/checkout/sessions/${encodeURIComponent(sessionId)}`);
}

/** Close an open Checkout Session so nobody can pay through it any more. */
export async function expireCheckoutSession(sessionId: string): Promise<StripeCheckoutSession> {
  return stripeRequest<StripeCheckoutSession>("POST", `/checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
}

export async function retrievePaymentIntent(paymentIntentId: string): Promise<StripePaymentIntent> {
  return stripeRequest<StripePaymentIntent>("GET", `/payment_intents/${encodeURIComponent(paymentIntentId)}`);
}

export async function createStripeCustomer(opts: {
  email: string;
  name: string;
  metadata?: Record<string, string>;
}): Promise<StripeCustomer> {
  const params = new URLSearchParams();
  params.set("email", opts.email);
  params.set("name", opts.name.slice(0, 120));
  if (opts.metadata) {
    for (const [k, v] of Object.entries(opts.metadata)) {
      params.set(`metadata[${k}]`, v);
    }
  }
  return stripeRequest<StripeCustomer>("POST", "/customers", params);
}

export async function createBillingPortalSession(
  customerId: string,
  returnUrl: string
): Promise<{ url: string }> {
  const params = new URLSearchParams();
  params.set("customer", customerId);
  params.set("return_url", returnUrl);
  return stripeRequest<{ url: string }>("POST", "/billing_portal/sessions", params);
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  try {
    return crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

/** Stripe's own default: a signed event older than five minutes is a replay. */
export const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300;

export type StripeWebhookCheck =
  | { ok: true; timestamp: number }
  | { ok: false; reason: "missing_secret" | "bad_header" | "stale" | "bad_signature" };

/**
 * Verify a Stripe-Signature header (t=…,v1=…[,v1=…]) over the raw request
 * bytes. Every v1 is tried (there are two while a secret is being rotated),
 * and the timestamp must be within the tolerance of now.
 */
export function verifyStripeWebhook(
  rawBody: Buffer | string,
  signatureHeader: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = STRIPE_WEBHOOK_TOLERANCE_SECONDS
): StripeWebhookCheck {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return { ok: false, reason: "missing_secret" };
  let t = "";
  const v1: string[] = [];
  for (const part of signatureHeader.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1") v1.push(v);
  }
  const timestamp = Number(t);
  if (!t || !Number.isInteger(timestamp) || v1.length === 0) return { ok: false, reason: "bad_header" };
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return { ok: false, reason: "stale" };
  const payload = Buffer.concat([Buffer.from(`${t}.`, "utf8"), Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, "utf8")]);
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");
  return v1.some((sig) => safeEqual(expected, sig)) ? { ok: true, timestamp } : { ok: false, reason: "bad_signature" };
}

export function paymentIntentId(session: StripeCheckoutSession): string | null {
  const pi = session.payment_intent;
  if (typeof pi === "string") return pi;
  if (pi && typeof pi === "object" && typeof pi.id === "string") return pi.id;
  return null;
}
