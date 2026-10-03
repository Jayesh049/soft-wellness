/**
 * Minimal Razorpay integration (no SDK — REST + node crypto).
 *
 * Gated on RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET (and PAYMENTS_MODE, see
 * src/payments/mode.ts). Without them nothing is charged and nothing is marked
 * paid. NEXT_PUBLIC_RAZORPAY_KEY_ID is the public key for Checkout.
 */
import crypto from "node:crypto";
import { fetchWithTimeout } from "../lib/fetchWithTimeout.js";

export function razorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function razorpayKeyId(): string {
  return process.env.RAZORPAY_KEY_ID ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? "";
}

export type RazorpayOrder = { id: string; amount: number; currency: string };
export type RazorpayPayment = { id: string; order_id: string | null; amount: number; currency: string; status: string };

function basicAuth(): string {
  return `Basic ${Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64")}`;
}

/** Create an order via the Razorpay REST API. Returns null when not configured. */
export async function createRazorpayOrder(
  amountInr: number,
  receipt: string,
  notes: Record<string, string> = {}
): Promise<RazorpayOrder | null> {
  if (!razorpayConfigured()) return null;
  const res = await fetchWithTimeout("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: basicAuth() },
    body: JSON.stringify({ amount: Math.round(amountInr * 100), currency: "INR", receipt, notes, payment_capture: 1 })
  });
  if (!res.ok) {
    console.error(`[razorpay] order failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 400)}`);
    throw new Error(`Razorpay order failed: ${res.status}`);
  }
  return (await res.json()) as RazorpayOrder;
}

/** The payment as Razorpay recorded it: the browser's word for amount and order is never enough. */
export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  const res = await fetchWithTimeout(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: basicAuth() }
  });
  if (!res.ok) {
    console.error(`[razorpay] payment lookup failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 400)}`);
    throw new Error(`Razorpay payment lookup failed: ${res.status}`);
  }
  return (await res.json()) as RazorpayPayment;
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

/** Verify the checkout signature: HMAC_SHA256(order_id|payment_id, key_secret). */
export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqual(expected, signature);
}

/** Verify a webhook payload: HMAC_SHA256(raw request bytes, webhook_secret). */
export function verifyRazorpayWebhook(rawBody: Buffer | string, signature: string): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}
