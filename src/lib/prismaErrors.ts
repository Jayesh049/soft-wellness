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
  if (isDatabaseUnreachableError(err)) {
    return (
      "Database is temporarily unreachable. If you use Neon, open console.neon.tech and wake the project, " +
      "then restart the backend (npm run dev). Wait 10 seconds and try again."
    );
  }
  const msg = err instanceof Error ? err.message : "Platform API error";
  if (msg.includes("Invalid `prisma.")) {
    return "A database error occurred. Check DATABASE_URL in .env and restart the backend.";
  }
  return msg;
}
