/**
 * Who is making the current HTTP request.
 *
 * Answers are saved from several places deep inside the chat and RAG code.
 * Rather than pass a user id through every one of those call chains, the API
 * entry point records the signed-in user here once and the code that saves
 * rows reads it back. Outside an HTTP request (MCP tools, scripts) it is null.
 */
import { AsyncLocalStorage } from "node:async_hooks";

type RequestContext = { userId: string | null };

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestUser<T>(userId: string | null, run: () => T): T {
  return storage.run({ userId }, run);
}

/** Signed-in user of the current request, or null when signed out or not in a request. */
export function currentUserId(): string | null {
  return storage.getStore()?.userId ?? null;
}
