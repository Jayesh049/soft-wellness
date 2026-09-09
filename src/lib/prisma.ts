import { PrismaClient } from "@prisma/client";

/** Bump when platform / ops schema changes (forces a new client after `prisma generate`). */
const PRISMA_CLIENT_VERSION = "20260906-ops-engine-connect";

type PrismaGlobal = {
  prisma?: PrismaClient;
  prismaVersion?: string;
  /** Single in-flight connect so concurrent requests do not race $connect. */
  prismaReady?: Promise<void>;
};

const globalForPrisma = globalThis as unknown as PrismaGlobal;

function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    log: process.env.PRISMA_LOG_QUERIES === "1" ? ["error", "warn"] : ["error"],
  });
}

function getClient(): PrismaClient {
  if (
    !globalForPrisma.prisma ||
    globalForPrisma.prismaVersion !== PRISMA_CLIENT_VERSION
  ) {
    const old = globalForPrisma.prisma;
    globalForPrisma.prisma = createPrismaClient();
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
