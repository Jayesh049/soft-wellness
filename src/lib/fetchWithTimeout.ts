/**
 * fetch with a deadline. Every outbound call the server makes (LLM providers,
 * Wikipedia, Hugging Face, the ML sidecars, FHIR servers) goes through here so
 * a stalled upstream can never hold a request handler open indefinitely.
 */

export const DEFAULT_OUTBOUND_TIMEOUT_MS = 15_000;

export class UpstreamTimeoutError extends Error {
  readonly code = "upstream_timeout";
  constructor(url: string, ms: number) {
    super(`Upstream request to ${safeHost(url)} timed out after ${ms} ms.`);
    this.name = "UpstreamTimeoutError";
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "upstream";
  }
}

export async function fetchWithTimeout(
  input: string | URL,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_OUTBOUND_TIMEOUT_MS
): Promise<Response> {
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
  try {
    return await fetch(input, { ...init, signal });
  } catch (e) {
    if (deadline.aborted) throw new UpstreamTimeoutError(String(input), timeoutMs);
    throw e;
  }
}

/** Read a response body as text, refusing anything over `maxBytes`. */
export async function readBoundedText(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel();
    throw new Error(`Upstream response exceeds ${maxBytes} bytes.`);
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(`Upstream response exceeds ${maxBytes} bytes.`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
}
