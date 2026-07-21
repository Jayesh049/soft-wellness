/**
 * Minimal Stripe Checkout integration (REST — no SDK required).
 *
 * Gated on STRIPE_SECRET_KEY. When absent, callers use a simulated paid path
 * so local Soft Wellness billing works without keys.
 * NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY is reserved for future Elements use.
 */
import crypto from "node:crypto";

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function stripePublishableKey(): string {
  return process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
}

export type StripeCheckoutSession = {
  id: string;
  url: string | null;
  payment_intent?: string | { id: string } | null;
};

function stripeAuthHeader(): string {
  return `Bearer ${process.env.STRIPE_SECRET_KEY}`;
}

/** Create a Checkout Session for one Soft Wellness invoice (amount in INR rupees). */
export async function createStripeCheckoutSession(opts: {
  amountInr: number;
  currency?: string;
  invoiceId: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string;
}): Promise<StripeCheckoutSession | null> {
  if (!stripeConfigured()) return null;
  const currency = (opts.currency || "inr").toLowerCase();
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set("success_url", opts.successUrl);
  params.set("cancel_url", opts.cancelUrl);
  params.set("client_reference_id", opts.invoiceId);
  params.set("metadata[invoiceId]", opts.invoiceId);
  params.set("line_items[0][price_data][currency]", currency);
  params.set("line_items[0][price_data][unit_amount]", String(Math.round(opts.amountInr * 100)));
  params.set("line_items[0][price_data][product_data][name]", opts.description.slice(0, 120) || "Soft Wellness invoice");
  params.set("line_items[0][quantity]", "1");
  if (opts.customerEmail) params.set("customer_email", opts.customerEmail);

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: stripeAuthHeader(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  if (!res.ok) {
    throw new Error(`Stripe checkout failed: ${res.status} ${await res.text().catch(() => "")}`);
  }
  return (await res.json()) as StripeCheckoutSession;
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
