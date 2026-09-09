/**
 * Remove legacy demo platform accounts from PostgreSQL.
 * Run: npm run db:purge-demo-users
 */
import "./load-env-override.mjs";
import { prisma } from "../src/lib/prisma.js";

const DEMO_EMAILS = ["patient@demo.com", "doctor@demo.com"];

async function main() {
  const found = await prisma.platformUser.findMany({
    where: { email: { in: DEMO_EMAILS } },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!found.length) {
    process.stdout.write("[purge-demo-users] No demo accounts in the database.\n");
    return;
  }
  const deleted = await prisma.platformUser.deleteMany({
    where: { email: { in: DEMO_EMAILS } },
  });
  process.stdout.write(
    `[purge-demo-users] Removed ${deleted.count} demo account(s): ${found.map((u) => u.email).join(", ")}\n`
  );
}

main()
  .catch((e) => {
    process.stderr.write(`[purge-demo-users] ERROR: ${e?.message ?? String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
