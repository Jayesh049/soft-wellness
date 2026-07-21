/** Map Prisma / DB errors to safe user-facing messages. */

export function isDatabaseUnreachableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("Can't reach database server") ||
    msg.includes("P1001") ||
    msg.includes("Connection timed out") ||
    msg.includes("ECONNREFUSED") ||
    msg.includes("ENOTFOUND")
  );
}

export function userFacingDbError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("exceeded the data transfer quota")) {
    return (
      "The Neon database has exceeded its data-transfer quota. Upgrade the Neon plan, wait for the quota " +
      "to reset, or configure a different PostgreSQL database, then restart the backend."
    );
  }
  if (isDatabaseUnreachableError(err)) {
    return (
      "Database is temporarily unreachable. If you use Neon, open console.neon.tech and wake the project, " +
      "then restart the backend (npm run dev). Wait 10 seconds and try again."
    );
  }
  if (msg.includes("Invalid `prisma.")) {
    return "A database error occurred. Check DATABASE_URL in .env and restart the backend.";
  }
  return msg;
}
