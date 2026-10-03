/**
 * Whether this server may take money, and how (roadmap BE-H5).
 *
 * PAYMENTS_MODE:
 *   disabled  nothing is charged and nothing becomes paid (the production default)
 *   sandbox   test payments with no provider and no money: the person confirms
 *             a "Test payment" dialog and the record is marked as a test (the
 *             default outside production, so every flow can be tried locally)
 *   test      real Stripe or Razorpay checkout with the provider's test keys
 *   live      real money
 * sandbox and test never run in production, nor in a development process
 * pointed at a production database (USE_PRODUCTION_DB=1 or 2, or a DATABASE_URL
 * that is not a development database), so test money never touches real
 * patient data: the boot check refuses them and paymentsMode() treats them as
 * disabled there. A provider counts only when its keys are present as well.
 */
import { razorpayConfigured } from "../api/razorpay.js";
import { stripeConfigured } from "../api/stripe.js";

export type PaymentsMode = "disabled" | "sandbox" | "test" | "live";
export type PaymentProvider = "stripe" | "razorpay" | "sandbox";

const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Host and database of a URL, ignoring Neon's "-pooler" host variant and the query string. */
function databaseKey(raw: string | undefined): { host: string; key: string } | null {
  if (!raw?.trim()) return null;
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase();
    return { host, key: `${host.replace("-pooler", "")}${u.pathname}` };
  } catch {
    return null;
  }
}

/**
 * Whether DATABASE_URL may hold real patient data. The env loader can keep a
 * URL given in the shell (FORCE_DATABASE_URL=1) or use DATABASE_URL as it is,
 * so the URL itself is checked, not only the USE_PRODUCTION_DB switch. A
 * database on this machine, or the one named in DATABASE_URL_DEV, is
 * development data; the production and Ayurveda databases, and any other
 * remote database, count as real.
 */
export function onRealPatientDatabase(env: Record<string, string | undefined> = process.env): boolean {
  const db = databaseKey(env.DATABASE_URL);
  if (!db) return false;
  const same = (other: string | undefined) => databaseKey(other)?.key === db.key;
  if (same(env.DATABASE_URL_PRODUCTION) || same(env.DATABASE_URL_AYURVEDA)) return true;
  if (LOCAL_DB_HOSTS.has(db.host) || same(env.DATABASE_URL_DEV)) return false;
  return true;
}

/** A production server, or any process working on a production database. */
function realPatientData(): boolean {
  if (process.env.NODE_ENV === "production") return true;
  const db = (process.env.USE_PRODUCTION_DB ?? "").trim();
  return db === "1" || db === "2" || onRealPatientDatabase();
}

export function paymentsMode(): PaymentsMode {
  const v = (process.env.PAYMENTS_MODE ?? "").trim().toLowerCase();
  if (v === "live") return "live";
  // Test money and pretend money never reach real patient data.
  if (v === "test" || v === "sandbox") return realPatientData() ? "disabled" : v;
  if (v === "disabled") return "disabled";
  return realPatientData() ? "disabled" : "sandbox";
}

/** The provider that takes payments right now, or null when payments are off. */
export function activePaymentProvider(): PaymentProvider | null {
  const mode = paymentsMode();
  if (mode === "disabled") return null;
  if (mode === "sandbox") return "sandbox";
  if (stripeConfigured()) return "stripe";
  if (razorpayConfigured()) return "razorpay";
  return null;
}

/** Whether invoices (Stripe or sandbox) or any payment at all can be taken. */
export function paymentsAvailable(provider?: PaymentProvider): boolean {
  const active = activePaymentProvider();
  if (!active) return false;
  if (!provider) return true;
  if (provider === "sandbox") return active === "sandbox";
  if (active === "sandbox") return false;
  return provider === "stripe" ? stripeConfigured() : razorpayConfigured();
}

export function sandboxPayments(): boolean {
  return activePaymentProvider() === "sandbox";
}

/** What the billing screens need to know to show honest buttons. */
export type PaymentsStatus = {
  available: boolean;
  provider: PaymentProvider | null;
  /** Invoices can be paid (Stripe Checkout or a sandbox test payment). */
  invoices: boolean;
  /** Tips can be sent (Stripe, Razorpay or a sandbox test payment). */
  tips: boolean;
  /** No real money moves (provider test keys or sandbox). */
  testMode: boolean;
};

export function paymentsStatus(): PaymentsStatus {
  const provider = activePaymentProvider();
  const mode = paymentsMode();
  return {
    available: provider !== null,
    provider,
    invoices: provider === "sandbox" || provider === "stripe",
    tips: provider !== null,
    testMode: provider !== null && (mode === "sandbox" || mode === "test"),
  };
}

/** Ids of sandbox records, so every screen can label them "Test payment". */
export const SANDBOX_SESSION_PREFIX = "sbx_";
export const SANDBOX_PAYMENT_PREFIX = "sandbox_";

export function isSandboxPaymentId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(SANDBOX_PAYMENT_PREFIX);
}

/** Ids the retired simulated checkout wrote on invoices it marked PAID before Phase 3c. */
export const LEGACY_SIMULATED_PREFIX = "sim_";

/**
 * A paid tip that no provider confirmed: a sandbox test, or a row from before
 * Phase 3c that became PAID with no payment id at all. No money moved for it.
 */
export function isTestTip(tip: { status: string; gatewayPaymentId: string | null }): boolean {
  return isSandboxPaymentId(tip.gatewayPaymentId) || (tip.status === "PAID" && !tip.gatewayPaymentId);
}

/**
 * An invoice whose payment no provider confirmed: a sandbox test, a PAID row
 * from the retired simulated checkout, a PAID row with no payment id at all
 * (before Phase 3c the invoice sync wrote closed consultations as PAID), or a
 * tip invoice for a test tip. A tip invoice takes its label from its tip, so
 * pass the tip whenever the invoice has one.
 */
export function isTestInvoice(
  inv: { type: string; tipId: string | null; status: string; stripeSessionId: string | null; stripePaymentIntentId: string | null },
  tip?: { status: string; gatewayPaymentId: string | null } | null
): boolean {
  if (isSandboxPaymentId(inv.stripePaymentIntentId)) return true;
  if (
    inv.status === "PAID" &&
    (inv.stripeSessionId?.startsWith(LEGACY_SIMULATED_PREFIX) || inv.stripePaymentIntentId?.startsWith(LEGACY_SIMULATED_PREFIX))
  ) {
    return true;
  }
  if (tip) return isTestTip(tip);
  // Every payment path stores the provider's session id; a paid row without one
  // (or a tip invoice whose tip is gone) has nothing that shows money moved.
  return inv.status === "PAID" && !inv.stripeSessionId && !inv.stripePaymentIntentId && (inv.type !== "TIP" || !inv.tipId);
}

/**
 * A cancelled (VOID) invoice that a provider payment reached anyway: the
 * webhook or the redirect stored the payment ids on it, and the money has to
 * be refunded in the provider's dashboard.
 */
export function invoiceRefundDue(inv: { status: string; stripePaymentIntentId: string | null }): boolean {
  return inv.status === "VOID" && Boolean(inv.stripePaymentIntentId) && !isSandboxPaymentId(inv.stripePaymentIntentId);
}

/** The one answer every payment route gives when it cannot take money. */
export const PAYMENTS_UNAVAILABLE = {
  ok: false,
  code: "payments_unavailable",
  error: "Payments are not available on this server.",
} as const;

/** Tips are thank-you gestures; anything above this is refused rather than charged. */
export const MAX_TIP_INR = 5_000;
/** Consultation fees a doctor may set, in whole rupees. */
export const MAX_FEE_INR = 100_000;
