/**
 * Who is making the current request.
 *
 * Answers are saved from several places deep inside the chat and RAG code,
 * and the LLM quota is charged from inside the provider chain. Rather than
 * pass a user id and a client address through every one of those call chains,
 * the entry point (REST dispatcher, MCP tool call) records them here once and
 * the code that needs them reads them back. Outside a request (scripts) both
 * are null.
 */
import { AsyncLocalStorage } from "node:async_hooks";

type RequestContext = {
  userId: string | null;
  /** Stable key for per-caller limits: "user:<id>", "ip:<address>" or "mcp:<key hash>". */
  callerKey: string | null;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(ctx: RequestContext, run: () => T): T {
  return storage.run(ctx, run);
}

/** Older call sites: a user id only, no separate caller key. */
export function runWithRequestUser<T>(userId: string | null, run: () => T): T {
  return storage.run({ userId, callerKey: userId ? `user:${userId}` : null }, run);
}

/** Signed-in user of the current request, or null when signed out or not in a request. */
export function currentUserId(): string | null {
  return storage.getStore()?.userId ?? null;
}

/** Key the current request's quota and limits are charged to, or null outside a request. */
export function currentCallerKey(): string | null {
  const store = storage.getStore();
  if (!store) return null;
  return store.callerKey ?? (store.userId ? `user:${store.userId}` : null);
}
