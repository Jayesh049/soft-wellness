"use client";

/**
 * What the server says about payments, shared by every Doctors & Patients
 * view so no button promises a payment the server cannot take.
 *
 * PlatformApp loads it from GET /api/platform/billing/config (the `payments`
 * field, built by src/payments/mode.ts), retrying with backoff when that call
 * fails, and provides it here. A later GET /billing/summary carries the same
 * field and refreshes it, and a payment call refused with code
 * "payments_unavailable" switches it off. Until the first answer arrives the
 * status is "not loaded": views show a neutral "checking" line, never
 * "not available".
 */
import { createContext, useContext } from "react";
import { PlatformApiError } from "./platform-api";

export type PaymentsStatus = {
  /** False until the server has answered; nothing is offered or refused before that. */
  loaded: boolean;
  available: boolean;
  provider: "stripe" | "razorpay" | "sandbox" | null;
  /** Invoices can be paid (Stripe Checkout or a sandbox test payment). */
  invoices: boolean;
  /** Tips can be sent. */
  tips: boolean;
  /** No real money moves (provider test keys or sandbox). */
  testMode: boolean;
};

/** Not known yet (signed out, or the first answer has not arrived). */
export const NO_PAYMENTS: PaymentsStatus = {
  loaded: false,
  available: false,
  provider: null,
  invoices: false,
  tips: false,
  testMode: false,
};

/** The server answered: it cannot take payments. */
export const PAYMENTS_OFF: PaymentsStatus = { ...NO_PAYMENTS, loaded: true };

/** The API refuses larger tips (src/payments/mode.ts MAX_TIP_INR). */
export const MAX_TIP_INR = 5000;

export const PaymentsContext = createContext<PaymentsStatus>(NO_PAYMENTS);

export function usePayments(): PaymentsStatus {
  return useContext(PaymentsContext);
}

/** How a view feeds what it learns about payments back to PlatformApp. */
export type PaymentsActions = {
  /** Take the status from a reply that carries a `payments` field (GET /billing/summary); other replies are ignored. */
  fromReply: (data: unknown) => void;
  /** Read a failed payment call: on code "payments_unavailable" payments are switched off and this returns true. */
  noteFailure: (error: unknown) => boolean;
};

export const PaymentsActionsContext = createContext<PaymentsActions>({
  fromReply: () => {},
  noteFailure: (error) => isPaymentsUnavailable(error),
});

export function usePaymentsActions(): PaymentsActions {
  return useContext(PaymentsActionsContext);
}

/** True when the server refused a payment call because it cannot take payments. */
export function isPaymentsUnavailable(error: unknown): boolean {
  return error instanceof PlatformApiError && error.code === "payments_unavailable";
}

/**
 * Waits before each retry when confirming a payment the provider has already reported
 * (POST /tips/verify after Razorpay, POST /billing/verify after Stripe). If every try fails,
 * the provider's webhook still settles the payment.
 */
export const PAYMENT_CONFIRM_RETRY_MS = [2000, 5000, 10000];

/** Payment messages the person must not miss stay up longer than the usual toast. */
export const LONG_TOAST_MS = 9000;

/** A refusal that a retry cannot change (the server answered 4xx), unlike a timeout, an outage or a rate limit. */
export function isFinalRefusal(error: unknown): boolean {
  return error instanceof PlatformApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429;
}

/** The outcome of a call is unknown: it timed out, the network failed, or the server failed (5xx). */
export function isUnknownOutcome(error: unknown): boolean {
  return !(error instanceof PlatformApiError) || error.status >= 500;
}

/** True when a reply carries the server's payments status. */
export function hasPaymentsStatus(data: unknown): data is { payments: Partial<PaymentsStatus> } {
  const p = (data as { payments?: unknown } | null | undefined)?.payments;
  return typeof p === "object" && p !== null;
}

/** Read the status out of a /billing/config or /billing/summary reply; a reply without one means no payments. */
export function paymentsFrom(data: unknown): PaymentsStatus {
  if (!hasPaymentsStatus(data)) return PAYMENTS_OFF;
  const p = data.payments;
  const provider = p.provider === "stripe" || p.provider === "razorpay" || p.provider === "sandbox" ? p.provider : null;
  return {
    loaded: true,
    available: Boolean(p.available),
    provider,
    invoices: Boolean(p.invoices),
    tips: Boolean(p.tips),
    testMode: Boolean(p.testMode),
  };
}

/** One honest sentence about how invoices are paid here. */
export function invoicePaymentNote(p: PaymentsStatus): string {
  if (!p.loaded) return "Checking how invoices can be paid…";
  if (!p.invoices) return "Online payments are not available yet. Invoices stay open until they are paid.";
  if (p.provider === "sandbox") return "Test payments: no money moves.";
  return p.testMode ? "Stripe test checkout: no real money moves." : "Payments are processed by Stripe Checkout.";
}

/** One honest sentence about how tips are paid here. */
export function tipPaymentNote(p: PaymentsStatus): string {
  if (!p.loaded) return "Checking whether tips can be sent…";
  if (!p.tips) return "Tips are not available yet.";
  if (p.provider === "sandbox") return "Test payment: no money moves.";
  const via = p.provider === "razorpay" ? "Razorpay" : "Stripe";
  return p.testMode ? `${via} test mode: no real money moves.` : `Tips are processed by ${via}.`;
}
