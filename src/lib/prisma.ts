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

function createPrismaClient(url?: string, connectionLimit = 5): PrismaClient {
  const resolved = withConnectionLimit(url, connectionLimit) ?? url;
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
    // Main Soft Wellness Neon — keep pool small (Neon Free + second Ayurveda client).
    globalForPrisma.prisma = createPrismaClient(process.env.DATABASE_URL, 8);
    globalForPrisma.prismaVersion = PRISMA_CLIENT_VERSION;
    globalForPrisma.prismaReady = undefined;
    void old?.$disconnect().catch(() => undefined);
  }
  return globalForPrisma.prisma;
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
  globalForPrisma.prisma = createPrismaClient();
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
