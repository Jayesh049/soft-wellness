import "./scripts/load-env-override.mjs";
import { defineConfig } from "prisma/config";

// Prisma Dev reuses `PORT` for its HTTP/stream listener. App `.env` sets
// PORT=3333 for the API — remap so the local DB never steals that port.
const prismaDevPort = process.env.PRISMA_DEV_PORT?.trim();
if (prismaDevPort) process.env.PORT = prismaDevPort;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
});
