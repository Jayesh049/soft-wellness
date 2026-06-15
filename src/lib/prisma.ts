import { PrismaClient } from "@prisma/client";

/** Bump when PlatformPatient / platform schema changes (forces new client after `prisma generate`). */
const PRISMA_CLIENT_VERSION = "20260524-platform-patient-languages";

type PrismaGlobal = {
  prisma?: PrismaClient;
  prismaVersion?: string;
};

const globalForPrisma = globalThis as unknown as PrismaGlobal;

function createPrismaClient(): PrismaClient {
  return new PrismaClient();
}

/** Neon cold starts can fail the first connect — retry a few times. */
export async function ensurePrismaReady(): Promise<void> {
  const delays = [0, 1500, 3000];
  let last: unknown;
  for (const waitMs of delays) {
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    try {
      await prisma.$connect();
      return;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

if (
  !globalForPrisma.prisma ||
  globalForPrisma.prismaVersion !== PRISMA_CLIENT_VERSION
) {
  void globalForPrisma.prisma?.$disconnect();
  globalForPrisma.prisma = createPrismaClient();
  globalForPrisma.prismaVersion = PRISMA_CLIENT_VERSION;
}

export const prisma = globalForPrisma.prisma;
