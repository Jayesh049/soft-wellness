/**
 * Fixed-window rate limiting, in memory. One limiter per route family, keyed
 * by client address (or user id when signed in). Counters live in this process:
 * with several API instances each one enforces the limit on its own share of
 * the traffic, which is still a bound. A shared store (Redis) is the upgrade
 * path when the deployment grows past one instance.
 */

export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Milliseconds until the window resets; 0 when allowed with room to spare. */
  retryAfterMs: number;
};

export type RateLimiter = {
  name: string;
  /** Count one attempt for the key and say whether it is within the limit. */
  check(key: string): RateLimitDecision;
  /** Whether the key is already over the limit, without counting anything. */
  isBlocked(key: string): boolean;
  /** Forget a key (used by tests). */
  reset(key?: string): void;
};

type Window = { count: number; startedAt: number };

/**
 * `limit` may be a function so the value is read from the environment at
 * check time (tests and operators can change it without a restart).
 */
export function createRateLimiter(opts: { name: string; limit: number | (() => number); windowMs: number }): RateLimiter {
  const windows = new Map<string, Window>();
  let lastSweep = Date.now();
  const limitNow = () => (typeof opts.limit === "function" ? opts.limit() : opts.limit);

  function sweep(now: number) {
    if (now - lastSweep < opts.windowMs) return;
    lastSweep = now;
    for (const [key, w] of windows) if (now - w.startedAt > opts.windowMs) windows.delete(key);
  }

  return {
    name: opts.name,
    check(key: string): RateLimitDecision {
      const now = Date.now();
      sweep(now);
      const limit = limitNow();
      const w = windows.get(key);
      if (!w || now - w.startedAt > opts.windowMs) {
        windows.set(key, { count: 1, startedAt: now });
        return { allowed: true, limit, remaining: limit - 1, retryAfterMs: 0 };
      }
      w.count += 1;
      const remaining = Math.max(0, limit - w.count);
      const retryAfterMs = Math.max(0, opts.windowMs - (now - w.startedAt));
      return { allowed: w.count <= limit, limit, remaining, retryAfterMs: w.count <= limit ? 0 : retryAfterMs };
    },
    isBlocked(key: string): boolean {
      const w = windows.get(key);
      if (!w || Date.now() - w.startedAt > opts.windowMs) return false;
      return w.count >= limitNow();
    },
    reset(key?: string) {
      if (key === undefined) windows.clear();
      else windows.delete(key);
    }
  };
}

/** Read a positive integer limit from the environment, else the default. */
export function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
