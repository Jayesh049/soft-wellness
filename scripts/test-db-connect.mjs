import "../scripts/load-env-override.mjs";
import { PrismaClient } from "@prisma/client";

const url = process.env.DATABASE_URL ?? "";
const host = url.match(/@([^/]+)/)?.[1] ?? "(unknown)";
console.log("DATABASE_URL host:", host);

const prisma = new PrismaClient();
try {
  await prisma.$connect();
  const count = await prisma.platformUser.count();
  console.log("DB OK — platformUser count:", count);
} catch (e) {
  console.error("DB FAIL:", e.message);
  process.exit(1);
} finally {
  await prisma.$disconnect();
}
