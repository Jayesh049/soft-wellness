/**
 * Stripe Checkout + Customer Portal (REST — no SDK required).
 *
 * Gated on STRIPE_SECRET_KEY. When absent, callers use a simulated paid path
 * so local Soft Wellness billing works without keys.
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
  payment_status?: string;
  payment_intent?: string | { id: string } | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string>;
};

export type StripeCustomer = { id: string };

function stripeAuthHeader(): string {
  return `Bearer ${process.env.STRIPE_SECRET_KEY}`;
}

async function stripeRequest<T>(
  method: "GET" | "POST",
  path: string,
  body?: URLSearchParams
): Promise<T> {
  const res = await fetchWithTimeout(`https://api.stripe.com/v1${path}`, {
    method,
    headers: {
      Authorization: stripeAuthHeader(),
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    ...(body ? { body: body.toString() } : {}),
  });
  if (!res.ok) {
    throw new Error(`Stripe ${path} failed: ${res.status} ${await res.text().catch(() => "")}`);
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

  return stripeRequest<StripeCheckoutSession>("POST", "/checkout/sessions", params);
}

export async function retrieveCheckoutSession(sessionId: string): Promise<StripeCheckoutSession> {
  return stripeRequest<StripeCheckoutSession>("GET", `/checkout/sessions/${encodeURIComponent(sessionId)}`);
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

/**
 * Verify Stripe-Signature header (t=…,v1=…).
 * Uses STRIPE_WEBHOOK_SECRET. Returns false when misconfigured.
 */
export function verifyStripeWebhook(rawBody: string, signatureHeader: string): boolean {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signatureHeader) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((p) => {
      const [k, ...rest] = p.trim().split("=");
      return [k, rest.join("=")];
    })
  );
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return safeEqual(expected, v1);
}

export function paymentIntentId(session: StripeCheckoutSession): string | null {
  const pi = session.payment_intent;
  if (typeof pi === "string") return pi;
  if (pi && typeof pi === "object" && typeof pi.id === "string") return pi.id;
  return null;
}
