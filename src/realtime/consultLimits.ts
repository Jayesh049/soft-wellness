/**
 * Consultation chat limits, shared by both ways a message arrives: the socket
 * event (consult:message, src/realtime/consultSocket.ts) and the REST fallback
 * (POST /api/platform/consultations/:id/message). One counter per user, so
 * switching transport never doubles the budget.
 *
 * RATE_CONSULT_MESSAGES_PER_MINUTE overrides the default of 30 a minute: room
 * for a quick back-and-forth, too few to flood the other person with messages
 * and notifications.
 */
import { createRateLimiter, envInt, type RateLimitDecision } from "../lib/rateLimit.js";

export const consultMessageLimiter = createRateLimiter({
  name: "consult-messages",
  limit: () => envInt("RATE_CONSULT_MESSAGES_PER_MINUTE", 30),
  windowMs: 60_000
});

/** Count one message attempt by this user, whichever transport carried it. */
export function checkConsultMessage(userId: string): RateLimitDecision {
  return consultMessageLimiter.check(`user:${userId}`);
}

/** Whole seconds until the user may send again (at least 1), for Retry-After and the socket reply. */
export function retryAfterSeconds(decision: RateLimitDecision): number {
  return Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
}
