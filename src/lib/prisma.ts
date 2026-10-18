import { PrismaClient } from "@prisma/client";

/** Bump when platform / ops schema changes (forces a new client after `prisma generate`). */
const PRISMA_CLIENT_VERSION = "20260910-dual-neon-pool";

type PrismaGlobal = {
  prisma?: PrismaClient;
  prismaVersion?: string;
  /** Single in-flight connect so concurrent requests do not race $connect. */
  prismaReady?: Promise<void>;
  prismaAyu?: PrismaClient;
  prismaAyuUrl?: string;
};

const globalForPrisma = globalThis as unknown as PrismaGlobal;

function withConnectionLimit(url: string | undefined, limit: number): string | undefined {
  if (!url?.trim()) return url;
  try {
    const u = new URL(url);
    u.searchParams.set("connection_limit", String(limit));
    if (!u.searchParams.has("pool_timeout")) u.searchParams.set("pool_timeout", "20");
    if (!u.searchParams.has("connect_timeout")) u.searchParams.set("connect_timeout", "30");
    return u.toString();
  } catch {
    return url;
  }
}

/** The local `prisma dev` server runs queries one at a time and wedges when too many connections pile up. */
function isLocalDatabaseUrl(url: string | undefined): boolean {
  try {
    const host = new URL(url ?? "").hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

const LOCAL_DEV_POOL_SIZE = 3;

function createPrismaClient(url?: string, connectionLimit = 5): PrismaClient {
  const limit = isLocalDatabaseUrl(url) ? Math.min(connectionLimit, LOCAL_DEV_POOL_SIZE) : connectionLimit;
  const resolved = withConnectionLimit(url, limit) ?? url;
  return new PrismaClient({
    log: process.env.PRISMA_LOG_QUERIES === "1" ? ["error", "warn"] : ["error"],
    ...(resolved
      ? {
          datasources: {
            db: { url: resolved },
          },
        }
      : {}),
  });
}

function getClient(): PrismaClient {
  if (
    !globalForPrisma.prisma ||
    globalForPrisma.prismaVersion !== PRISMA_CLIENT_VERSION
  ) {
    const old = globalForPrisma.prisma;
    globalForPrisma.prisma = createMainClient();
    globalForPrisma.prismaVersion = PRISMA_CLIENT_VERSION;
    globalForPrisma.prismaReady = undefined;
    void old?.$disconnect().catch(() => undefined);
  }
  return globalForPrisma.prisma;
}

/** Main Soft Wellness database. Keep the pool small (Neon Free, plus the second Ayurveda client). */
function createMainClient(): PrismaClient {
  return createPrismaClient(process.env.DATABASE_URL, 8);
}

/**
 * Proxy so callers always hit the current client instance.
 * Critical after recovery recreates the client — a frozen `export const prisma`
 * would keep pointing at a disconnected engine.
 */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, _receiver) {
    const client = getClient();
    const value = (client as unknown as Record<string | symbol, unknown>)[prop];
    if (typeof value === "function") {
      return (value as (...args: unknown[]) => unknown).bind(client);
    }
    return value;
  },
});

/** Optional second Neon (or any Postgres) dedicated to `ayu_src_*` RAG. */
export function getAyurvedaDatabaseUrl(): string | undefined {
  const u = process.env.DATABASE_URL_AYURVEDA?.trim();
  return u || undefined;
}

function getAyuClient(): PrismaClient {
  const url = getAyurvedaDatabaseUrl();
  if (!url) return getClient();
  if (!globalForPrisma.prismaAyu || globalForPrisma.prismaAyuUrl !== url) {
    const old = globalForPrisma.prismaAyu;
    // Separate Neon — smaller pool; nutrition scans are infrequent + cached.
    globalForPrisma.prismaAyu = createPrismaClient(url, 4);
    globalForPrisma.prismaAyuUrl = url;
    void old?.$disconnect().catch(() => undefined);
  }
  return globalForPrisma.prismaAyu;
}

/**
 * Prisma client for Ayurveda corpus (`ayu_src_*`).
 * Uses `DATABASE_URL_AYURVEDA` when set; otherwise the main `DATABASE_URL`.
 */
export const prismaAyu: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, _receiver) {
    const client = getAyuClient();
    const value = (client as unknown as Record<string | symbol, unknown>)[prop];
    if (typeof value === "function") {
      return (value as (...args: unknown[]) => unknown).bind(client);
    }
    return value;
  },
});

export function ayurvedaUsesSeparateDatabase(): boolean {
  return Boolean(getAyurvedaDatabaseUrl());
}

/*
 * Ayurveda database breaker. The books also live in the local file store
 * (src/rag/fileCorpusStore.ts), so the database is only a fallback. After one
 * failed read (quota, unreachable, timeout) it is skipped for a cooldown, so a
 * failing database never makes every request wait for the same failure.
 */
let ayuDbSkipUntil = 0;

function envMs(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** True while the Ayurveda database is skipped after a failure. */
export function ayuDbCoolingDown(): boolean {
  return Date.now() < ayuDbSkipUntil;
}

/** Closes the breaker (tests, or an operator who knows the database is back). */
export function resetAyuDbBreaker(): void {
  ayuDbSkipUntil = 0;
}

/**
 * One read from the Ayurveda database through the breaker. Returns null when
 * the database is cooling down, or when this read fails or takes longer than
 * AYURVEDA_DB_TIMEOUT_MS (default 15 s); either of those starts a cooldown of
 * AYURVEDA_DB_COOLDOWN_MS (default 10 minutes).
 */
export async function readAyuDb<T>(label: string, read: () => Promise<T>): Promise<T | null> {
  if (ayuDbCoolingDown()) return null;
  const timeoutMs = envMs("AYURVEDA_DB_TIMEOUT_MS", 15_000);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
    });
    return await Promise.race([read(), timeout]);
  } catch (e) {
    const cooldownMs = envMs("AYURVEDA_DB_COOLDOWN_MS", 10 * 60_000);
    ayuDbSkipUntil = Date.now() + cooldownMs;
    // Prisma messages open with a code frame; keep the line that says what went wrong.
    const lines = (e instanceof Error ? e.message : String(e)).split("\n").map((l) => l.trim()).filter(Boolean);
    const reason = [...lines].reverse().find((l) => /can't reach|error|quota|refused|timed out|no answer/i.test(l)) ?? lines.pop() ?? "";
    const skipped = cooldownMs >= 1000 ? `${Math.round(cooldownMs / 1000)} s` : `${cooldownMs} ms`;
    console.warn(`[ayurveda-db] ${label} failed, the Ayurveda database is skipped for ${skipped}: ${reason.slice(0, 200)}`);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Ensure the query engine is connected (safe under concurrent callers). */
export async function ensurePrismaReady(): Promise<void> {
  if (!globalForPrisma.prismaReady) {
    globalForPrisma.prismaReady = (async () => {
      const delays = [0, 800, 2000];
      let last: unknown;
      for (const waitMs of delays) {
        if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
        try {
          const client = getClient();
          await client.$connect();
          await client.$queryRawUnsafe("SELECT 1");
          return;
        } catch (e) {
          last = e;
        }
      }
      globalForPrisma.prismaReady = undefined;
      throw last;
    })();
  }
  try {
    await globalForPrisma.prismaReady;
  } catch (e) {
    globalForPrisma.prismaReady = undefined;
    throw e;
  }
}

/**
 * Recover after P1001 / "Engine is not yet connected".
 * Recreates the client instead of $disconnect+$connect on a live shared instance
 * (that races other in-flight platform requests).
 */
export async function recoverPrismaConnection(): Promise<boolean> {
  const old = globalForPrisma.prisma;
  globalForPrisma.prismaReady = undefined;
  // Same URL and pool tuning as the client it replaces.
  globalForPrisma.prisma = createMainClient();
  globalForPrisma.prismaVersion = PRISMA_CLIENT_VERSION;
  void old?.$disconnect().catch(() => undefined);
  try {
    await ensurePrismaReady();
    return true;
  } catch {
    return false;
  }
}

export function isPrismaEngineNotConnected(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("Engine is not yet connected") ||
    msg.includes("Response from the Engine was empty") ||
    msg.includes("Engine is not connected")
  );
}
