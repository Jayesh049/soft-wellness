/** Map Prisma / DB errors to safe user-facing messages. */

function dbUrlHint(): string {
  return (process.env.DATABASE_URL || process.env.DATABASE_URL_DEV || "").toLowerCase();
}

function isLocalDevDbUrl(): boolean {
  const u = dbUrlHint();
  return (
    u.includes("127.0.0.1") ||
    u.includes("localhost") ||
    u.includes(":51214") ||
    u.includes(":51213")
  );
}

export function isDatabaseUnreachableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("Can't reach database server") ||
    msg.includes("P1001") ||
    msg.includes("Connection timed out") ||
    msg.includes("ECONNREFUSED") ||
    msg.includes("ENOTFOUND") ||
    msg.includes("Engine is not yet connected") ||
    msg.includes("Engine is not connected") ||
    msg.includes("Response from the Engine was empty")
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
    if (isLocalDevDbUrl()) {
      return (
        "Local database is temporarily unreachable. Run `npm run db:dev:restart`, wait ~10 seconds, " +
        "then refresh and try again."
      );
    }
    return (
      "Database is temporarily unreachable. If you use Neon, open console.neon.tech and wake the project, " +
      "then restart the backend (npm run dev). Wait 10 seconds and try again."
    );
  }
  // P2022: schema drift (column/table missing) — not a connection/URL problem.
  if (msg.includes("does not exist in the current database") || msg.includes("P2022")) {
    return (
      "Database schema is out of date. From the repo root run `npm run db:push`, " +
      "then restart the backend (`npm run dev`) and try again."
    );
  }
  if (msg.includes("Invalid `prisma.")) {
    return (
      "A database error occurred. For local dev: run `npm run db:dev:status` " +
      "(expect query OK), then `npm run db:push` and restart the backend."
    );
  }
  // Anything else is logged by the caller; the client never sees internal text.
  return "A server error occurred. Please try again shortly.";
}
